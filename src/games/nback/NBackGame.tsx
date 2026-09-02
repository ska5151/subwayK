import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import { copyText } from '../../utils/browser';
import {
  playNbackFever,
  playNbackHit,
  playNbackMiss,
  playNbackTick,
  unlockAudio,
  vibrateShort,
} from '../../utils/sound';
import {
  FEVER_COMBO,
  SINGLE_COLOR,
  TILE_COLORS,
  buildDeck,
  nbackShareText,
  type Mode,
  type NLevel,
  type Verdict,
} from './logic';
import {
  BASE_INTERVAL,
  initialState,
  reducer,
} from './state';
import { renderNbackCardPng, type NbackCardData } from './resultCard';

/**
 * 스피드 N-Back — 작업 기억력 두뇌 트레이닝 아케이드
 *
 * 3×3 네온 격자에 자극이 차례로 점등되고, "지금 위치가 N번 전과 같은가?"를
 * 버튼(모바일)·Space/J(PC)로 판별한다. 듀얼 모드는 타일 색상 일치를
 * F키/오른쪽 버튼으로 동시 판정. 연속 정답 콤보(HIT+올바른 무시)와
 * 10콤보 피버 보너스, 빠른 판정 3연속마다 템포 가속(1400→800ms, 오답 시
 * 복귀)으로 긴장감을 만든다.
 *
 * 상태는 useReducer(state.ts) 하나로 관리하고, 자극 덱 생성(랜덤)은 START
 * payload로, 점등·트라이얼 종료 타이머는 컴포넌트 이펙트가 잡는다.
 * 반응속도는 자극 렌더 시점(performance.now)과 입력 시점의 차이로 잰다.
 */

const THEME_COLOR = '#7c3aed'; // violet-600 — 카드·폴백 오버레이 강조색

/** 조합(모드×N)별 최고 기록 (localStorage) */
const BEST_KEY = 'subwayk-nback-best:v1';

interface BestRec {
  score: number;
  /** 최단 평균 반응속도 (ms) */
  rt: number | null;
}

function loadBestMap(): Record<string, BestRec> {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    return raw ? (JSON.parse(raw) as Record<string, BestRec>) : {};
  } catch {
    return {};
  }
}

function bestFor(mode: Mode, n: NLevel): BestRec | null {
  return loadBestMap()[`${mode}-${n}`] ?? null;
}

function saveBest(mode: Mode, n: NLevel, score: number, rt: number | null): BestRec {
  const map = loadBestMap();
  const key = `${mode}-${n}`;
  const prev = map[key];
  const rec: BestRec = {
    score: Math.max(prev?.score ?? 0, score),
    rt:
      prev?.rt != null && rt != null
        ? Math.min(prev.rt, rt)
        : (rt ?? prev?.rt ?? null),
  };
  map[key] = rec;
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(map));
  } catch {
    // 저장 실패는 무시
  }
  return rec;
}

/** 워들 그리드 DOM 표시용 판정 색 */
const VERDICT_BG: Record<Verdict, string> = {
  HIT: 'bg-green-500',
  CORRECT_REJECTION: 'bg-slate-600',
  FALSE_ALARM: 'bg-red-500',
  MISS: 'bg-orange-500',
};

const N_OPTIONS: Array<{ n: NLevel; label: string }> = [
  { n: 1, label: '1-Back 워밍업' },
  { n: 2, label: '2-Back 표준' },
  { n: 3, label: '3-Back 지옥' },
];

interface NBackGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function NBackGame({ onExit }: NBackGameProps) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  /** 시작 카운트다운 (3→2→1, null이면 비활성) */
  const [countdown, setCountdown] = useState<number | null>(null);
  /** 현재 자극 점등 여부 (소등 후에도 입력은 트라이얼 끝까지 유효) */
  const [lit, setLit] = useState(false);
  const [best, setBest] = useState<BestRec | null>(() => bestFor('single', 2));
  const [isNewBest, setIsNewBest] = useState(false);
  const [copyMsg, setCopyMsg] = useState('');

  /** 자극이 화면에 나타난 시각 — 반응속도 측정 기준 */
  const shownAtRef = useRef(0);
  const shakeControls = useAnimationControls();

  const trial = state.deck[state.idx] ?? null;
  const feverActive = state.combo >= FEVER_COMBO;
  const judging = state.phase === 'playing' && state.idx >= state.n;
  const result = state.result;

  // ── 트라이얼 타이머: 점등 → (interval-350ms 후) 소등 → (interval 후) 판정 확정 ──
  // interval은 리듀서가 TRIAL_END에서만 바꾸므로 트라이얼 도중 리셋되지 않는다
  useEffect(() => {
    if (state.phase !== 'playing') return;
    shownAtRef.current = performance.now();
    setLit(true);
    playNbackTick();
    // 반응속도는 '타일이 실제로 그려진 시점' 기준 — 이펙트 실행과 페인트
    // 사이의 프레임 지연(~16ms+)을 rAF로 보정한다
    const raf = requestAnimationFrame(() => {
      shownAtRef.current = performance.now();
    });
    const t1 = setTimeout(
      () => setLit(false),
      Math.min(1000, Math.max(400, state.interval - 350)),
    );
    const t2 = setTimeout(() => dispatch({ type: 'TRIAL_END' }), state.interval);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [state.phase, state.idx, state.interval]);

  useEffect(() => {
    if (state.phase !== 'playing') setLit(false);
  }, [state.phase]);

  // ── 카운트다운 → 덱 생성 후 시작 ──
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      dispatch({ type: 'START', deck: buildDeck(state.n) });
      return;
    }
    const t = setTimeout(() => setCountdown(countdown - 1), 700);
    return () => clearTimeout(t);
  }, [countdown, state.n]);

  // ── 즉각 피드백: 입력 효과음(정답 블립/오답 버저) ──
  useEffect(() => {
    if (!state.lastPress) return;
    if (state.lastPress.ok) playNbackHit();
    else {
      playNbackMiss();
      vibrateShort();
    }
  }, [state.lastPress]);

  // ── 놓침(MISS) 효과음 — 오경보 소리는 위 lastPress가 담당 ──
  useEffect(() => {
    if (state.missSeq === 0) return;
    playNbackMiss();
    vibrateShort();
  }, [state.missSeq]);

  // ── 오답 화면 쉐이크 ──
  useEffect(() => {
    if (state.shakeSeq === 0) return;
    void shakeControls.start({
      x: [0, -10, 10, -6, 6, 0],
      transition: { duration: 0.35 },
    });
  }, [state.shakeSeq, shakeControls]);

  // ── 피버 발동 팡파르 ──
  useEffect(() => {
    if (state.feverCount === 0) return;
    playNbackFever();
  }, [state.feverCount]);

  // ── 모드·N 변경 시 해당 조합의 최고 기록 표시 ──
  useEffect(() => {
    setBest(bestFor(state.mode, state.n));
  }, [state.mode, state.n]);

  // ── 종료: 최고 기록 갱신 + 팡파르 ──
  useEffect(() => {
    if (state.phase !== 'over' || !state.result) return;
    playNbackFever();
    const prev = bestFor(state.mode, state.n);
    setIsNewBest(state.result.score > (prev?.score ?? 0));
    setBest(saveBest(state.mode, state.n, state.result.score, state.result.avgRt));
  }, [state.phase, state.result, state.mode, state.n]);

  const startGame = () => {
    if (state.phase !== 'ready' || countdown !== null) return;
    unlockAudio();
    setCopyMsg('');
    setCountdown(3);
  };

  const restart = () => {
    setIsNewBest(false);
    setCopyMsg('');
    dispatch({ type: 'RESTART' });
  };

  const press = (channel: 'pos' | 'color') => {
    const rt = Math.round(performance.now() - shownAtRef.current);
    dispatch({ type: 'PRESS', channel, rt });
  };

  // ── 키보드: Space/J 위치, F 색상, 대기·결과 화면에선 Space/Enter ──
  const pressRef = useRef(press);
  pressRef.current = press;
  const startRef = useRef(startGame);
  startRef.current = startGame;
  const restartRef = useRef(restart);
  restartRef.current = restart;
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (![' ', 'j', 'f', 'enter'].includes(k)) return;
      e.preventDefault();
      if (phaseRef.current === 'playing') {
        if (k === ' ' || k === 'j') pressRef.current('pos');
        else if (k === 'f') pressRef.current('color');
      } else if (k === ' ' || k === 'enter') {
        if (phaseRef.current === 'ready') startRef.current();
        else restartRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── 결과 이미지('두뇌 트레이닝 리포트') 공유 — 공용 플로우 ──
  const modeText = `${state.n}-Back · ${state.mode === 'dual' ? '위치+색상 듀얼' : '위치 집중'}`;

  const cardData: NbackCardData | null = useMemo(() => {
    if (state.phase !== 'over' || !result) return null;
    const now = new Date();
    const pad = (nn: number) => String(nn).padStart(2, '0');
    return {
      tierEmoji: result.tier.emoji,
      tierName: result.tier.name,
      modeText,
      score: result.score,
      accuracy: result.accuracy,
      avgRt: result.avgRt,
      maxCombo: result.maxCombo,
      feverCount: result.feverCount,
      posRow: result.posRow,
      colorRow: result.colorRow,
      bestScore: best?.score ?? 0,
      isNewBest,
      color: THEME_COLOR,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [state.phase, result, modeText, best, isNewBest]);

  const shareText = result
    ? nbackShareText(state.n, state.mode, result, isNewBest)
    : '';

  const renderCard = useCallback(
    () => (cardData ? renderNbackCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: state.phase === 'over' && !!cardData,
    render: renderCard,
    text: shareText,
    fileName: 'nback-neuro-report.png',
  });

  /** 워들 스타일 이모지 결과를 클립보드로 */
  const copyResultText = async () => {
    setCopyMsg(
      (await copyText(shareText))
        ? '결과를 클립보드에 복사했어요! 📋'
        : '복사에 실패했어요',
    );
  };

  const speed = BASE_INTERVAL / state.interval;
  const progress =
    state.deck.length > 0 ? Math.min(1, state.idx / state.deck.length) : 0;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-slate-950 shadow-xl">
      {/* ── 헤더 ── */}
      <header className="flex flex-none items-center justify-between bg-slate-900 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onExit}
            aria-label="게임 목록으로 돌아가기"
            className="grid h-7 w-7 place-items-center rounded-full text-slate-400 active:bg-slate-800"
          >
            ←
          </button>
          <span className="text-sm font-bold text-slate-100">
            🧠 스피드 N-Back
            <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-px text-[10px] font-extrabold text-cyan-400">
              {state.n}-Back{state.mode === 'dual' ? ' 듀얼' : ''}
            </span>
          </span>
        </div>
        <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-sm font-extrabold text-cyan-300 tabular-nums">
          🏆 {(best?.score ?? 0).toLocaleString()}
        </span>
      </header>

      {/* ── 상태 줄: 진행·템포·콤보 ── */}
      <div className="flex flex-none items-center gap-2 border-b border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px] font-semibold text-slate-400">
        <span className="tabular-nums">
          {state.phase === 'playing'
            ? `${Math.min(state.idx + 1, state.deck.length)}/${state.deck.length}`
            : `판정 20타일`}
        </span>
        <span
          className={`font-mono tabular-nums ${speed > 1.01 ? 'font-extrabold text-cyan-400' : ''}`}
        >
          ⚡x{speed.toFixed(1)}
        </span>
        {state.combo >= 2 && (
          <span className="font-extrabold text-orange-400">🔥x{state.combo}</span>
        )}
        {feverActive && (
          <span className="animate-pulse font-extrabold text-violet-400">
            FEVER!
          </span>
        )}
      </div>
      {/* 진행 바 */}
      <div className="h-0.5 flex-none bg-slate-800">
        <div
          className="h-full bg-cyan-400 transition-[width] duration-300"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      {/* ── 씬: 콤보 뱃지 + 3×3 네온 격자 ── */}
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6">
        {/* 피버 배경 연출 */}
        {feverActive && (
          <div className="pointer-events-none absolute inset-0 animate-pulse bg-gradient-to-b from-violet-900/30 via-transparent to-cyan-900/30" />
        )}

        {/* 콤보 뱃지 */}
        <div className="grid h-10 place-items-center">
          <AnimatePresence>
            {state.phase === 'playing' && state.combo >= 2 && (
              <motion.span
                key={state.combo}
                initial={{ scale: 0.4, opacity: 0, y: 8 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                className={`rounded-full px-3 py-1 text-sm font-black ${
                  feverActive
                    ? 'bg-violet-500 text-white shadow-[0_0_16px_rgba(167,139,250,0.8)]'
                    : 'bg-slate-800 text-orange-400'
                }`}
              >
                🔥 x{state.combo}
                {feverActive && ' FEVER!'}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        {/* 격자 — 오답 시 쉐이크 (그리드는 리마운트되지 않는다) */}
        <motion.div animate={shakeControls} className="w-full max-w-[300px]">
          <div
            className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900/80 p-3 ring-1 ring-slate-700"
            style={{
              animation: feverActive
                ? 'nbk-fever 0.8s ease-in-out infinite'
                : state.combo >= 5
                  ? 'nbk-glow 1.2s ease-in-out infinite'
                  : undefined,
            }}
          >
            {Array.from({ length: 9 }, (_, i) => {
              const active =
                lit && state.phase === 'playing' && trial !== null && trial.pos === i;
              const hex =
                state.mode === 'dual' && trial !== null
                  ? TILE_COLORS[trial.color].hex
                  : SINGLE_COLOR;
              // 이번 트라이얼에서 정답 입력을 이미 맞힌 타일은 흰 테두리 플래시
              const hitRing =
                active &&
                ((state.pressedPos !== null && trial.posMatch) ||
                  (state.pressedColor !== null && trial.colorMatch));
              return (
                <div
                  key={i}
                  className="aspect-square rounded-xl bg-slate-800/70 ring-1 ring-slate-700 transition-all duration-100"
                  style={
                    active
                      ? {
                          backgroundColor: hex,
                          boxShadow: `0 0 26px ${hex}${hitRing ? ', inset 0 0 0 3px rgba(255,255,255,0.95)' : ''}`,
                          transform: 'scale(1.05)',
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        </motion.div>

        {/* 안내 줄 */}
        <p className="mt-3 h-5 text-center text-xs font-semibold text-slate-500">
          {state.phase === 'playing' &&
            (judging
              ? `${state.n}번 전과 같으면 탭!`
              : `👀 위치를 기억하세요… (${state.idx + 1}/${state.n})`)}
        </p>
      </div>

      {/* ── 판정 버튼 ── */}
      <div className="flex flex-none gap-2 bg-slate-950 px-3 pt-2 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
        <button
          onPointerDown={() => press('pos')}
          disabled={!judging}
          className={`flex-1 touch-manipulation rounded-2xl py-5 text-lg font-extrabold shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40 ${
            state.pressedPos !== null
              ? 'bg-cyan-800 text-cyan-200'
              : 'bg-cyan-600 text-white'
          }`}
        >
          {state.phase === 'playing' && !judging
            ? '👀 기억하세요…'
            : state.pressedPos !== null
              ? '🎯 입력 완료'
              : '🎯 위치 일치!'}
        </button>
        {state.mode === 'dual' && (
          <button
            onPointerDown={() => press('color')}
            disabled={!judging}
            className={`flex-1 touch-manipulation rounded-2xl py-5 text-lg font-extrabold shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40 ${
              state.pressedColor !== null
                ? 'bg-violet-800 text-violet-200'
                : 'bg-violet-600 text-white'
            }`}
          >
            {state.phase === 'playing' && !judging
              ? '👀 기억하세요…'
              : state.pressedColor !== null
                ? '🎨 입력 완료'
                : '🎨 색상 일치!'}
          </button>
        )}
      </div>

      {/* ── 카운트다운 오버레이 ── */}
      <AnimatePresence>
        {countdown !== null && countdown > 0 && (
          <motion.div
            key={`cd-${countdown}`}
            className="absolute inset-0 z-40 grid place-items-center bg-slate-950/70"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.span
              initial={{ scale: 2.2, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 400, damping: 22 }}
              className="text-7xl font-black text-cyan-300 drop-shadow-[0_0_24px_rgba(34,211,238,0.7)]"
            >
              {countdown}
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 시작 안내 오버레이 ── */}
      {state.phase === 'ready' && countdown === null && (
        <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-slate-950/80 px-6 py-4 backdrop-blur-[2px]">
          <div className="my-auto w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🧠</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">
              스피드 N-Back
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              작업 기억력 두뇌 트레이닝
            </p>
            <ul className="mt-3 space-y-1.5 text-left text-sm text-slate-600">
              <li>🔦 3×3 칸에 불이 차례로 켜져요</li>
              <li>
                🎯 지금 위치가 <b>{state.n}번 전과 같으면</b> 버튼 탭! 다르면
                가만히
              </li>
              {state.mode === 'dual' && (
                <li>
                  🎨 <b>색상 일치</b>는 오른쪽 버튼으로 따로 판정!
                </li>
              )}
              <li>🔥 연속 정답 콤보 — 10콤보에 피버 보너스!</li>
              <li>⚡ 빠르고 정확하면 점점 빨라져요 (틀리면 원위치)</li>
            </ul>

            {/* 난이도(N)·모드 선택 */}
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {N_OPTIONS.map((o) => (
                <button
                  key={o.n}
                  onClick={() => dispatch({ type: 'SET_N', n: o.n })}
                  className={`rounded-xl px-1 py-2 text-[11px] font-bold transition ${
                    state.n === o.n
                      ? 'bg-violet-600 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                onClick={() => dispatch({ type: 'SET_MODE', mode: 'single' })}
                className={`rounded-xl py-2 text-[11px] font-bold transition ${
                  state.mode === 'single'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                🎯 위치만
              </button>
              <button
                onClick={() => dispatch({ type: 'SET_MODE', mode: 'dual' })}
                className={`rounded-xl py-2 text-[11px] font-bold transition ${
                  state.mode === 'dual'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                🎯+🎨 듀얼
              </button>
            </div>

            <p className="mt-2 text-xs text-slate-400">
              🏆 이 조합 최고 {(best?.score ?? 0).toLocaleString()}점
              {best?.rt != null && ` · 최단 반응 ${best.rt}ms`}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              PC는 Space/J 위치 · F 색상
            </p>
            <button
              onClick={startGame}
              className="mt-3 w-full rounded-2xl bg-violet-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              훈련 시작
            </button>
          </div>
        </div>
      )}

      {/* ── 결과 오버레이 ── */}
      <AnimatePresence>
        {state.phase === 'over' && result && (
          <motion.div
            key="result"
            className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-slate-950/80 px-6 py-4 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ delay: 0.2 }}
          >
            <motion.div
              className="my-auto w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.2 }}
            >
              <p className="text-3xl">{result.tier.emoji}</p>
              <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                {result.tier.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">{modeText}</p>
              <p className="mt-2 font-mono text-3xl font-extrabold text-slate-800 tabular-nums">
                {result.score.toLocaleString()}
                <span className="text-base font-bold text-slate-400">점</span>
              </p>
              <p className="mt-1 text-xs text-slate-400">
                정확도 {result.accuracy}% · 반응{' '}
                {result.avgRt !== null ? `${result.avgRt}ms` : '—'} · 🔥x
                {result.maxCombo}
                {result.feverCount > 0 && ` · ⚡피버 ${result.feverCount}회`}
              </p>

              {/* 워들 스타일 판정 그리드 */}
              <div className="mt-2.5 flex flex-col items-center gap-1">
                {[result.verdicts.slice(0, 10), result.verdicts.slice(10)].map(
                  (row, ri) => (
                    <div key={ri} className="flex gap-1">
                      {row.map((v, i) => (
                        <span
                          key={i}
                          className={`h-4 w-4 rounded-sm ${VERDICT_BG[v]}`}
                        />
                      ))}
                    </div>
                  ),
                )}
              </div>
              <p className="mt-1 text-[10px] text-slate-400">
                🟩적중 ⬛올바른 무시 🟥오경보 🟧놓침
              </p>

              {isNewBest ? (
                <p className="mt-1.5 text-sm font-extrabold text-amber-500">
                  🏆 새로운 최고 기록!
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-400">
                  🏆 이 조합 최고 {(best?.score ?? 0).toLocaleString()}점
                </p>
              )}
              <button
                onClick={restart}
                className="mt-3 w-full rounded-2xl bg-violet-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
              >
                다시 도전
              </button>
              <button
                onClick={shareApi.share}
                className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
              >
                📤 리포트 이미지 공유
              </button>
              <button
                onClick={copyResultText}
                className="mt-1.5 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
              >
                📋 결과 텍스트 복사
              </button>
              <p className="mt-1 h-4 text-[11px] text-slate-400">
                {copyMsg || shareApi.shareMsg}
              </p>
            </motion.div>
          </motion.div>
        )}

        {state.phase === 'over' && shareApi.fallbackOpen && (
          <ShareFallbackOverlay
            key="share-fallback"
            imageUrl={shareApi.imageUrl}
            copyMsg={shareApi.copyMsg}
            accentColor={THEME_COLOR}
            onCopyText={shareApi.copyShareText}
            onClose={shareApi.closeFallback}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
