import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import { copyText } from '../../utils/browser';
import {
  playBpkAttack,
  playBpkDeny,
  playBpkExpand,
  playBpkHurt,
  playBpkLose,
  playBpkPick,
  playBpkPlace,
  playBpkRotate,
  playBpkWin,
  unlockAudio,
  vibrateShort,
} from '../../utils/sound';
import BackpackBoard, { ShapeMini } from './BackpackBoard';
import { makeEnemy, makeOffers } from './items';
import { backpackShareText, BASE_HP, computeStats, tierFor } from './logic';
import { initialState, reducer } from './state';
import { renderBackpackCardPng, type BackpackCardData } from './resultCard';
import type { GridCell, ItemDef, Rotation } from './types';

/**
 * 백팩 던전 — 인벤토리 퍼즐 자동 전투 로그라이크 (Backpack Hero 풍)
 *
 * 테트리스 모양 아이템을 가방(5x5, 중앙 3x3부터 시작)에 배치하고,
 * 배치에서 파생된 스탯(computeStats, useMemo)으로 웨이브제 자동 전투를
 * 벌인다. 승리 보상으로 아이템 또는 가방 확장권을 골라 성장하고,
 * 시너지(숫돌·마나석·나침반·악마의 단검)로 배치 퍼즐의 깊이를 만든다.
 *
 * 상태는 useReducer(state.ts) 하나로 관리하고, 랜덤(적·보상)은 컴포넌트가
 * 만들어 payload로 넘긴다. 드래그 앤 드롭은 BackpackBoard가 담당한다.
 */

const THEME_COLOR = '#d97706'; // amber-600 — 카드·폴백 오버레이 강조색

const BEST_KEY = 'subwayk-backpack-best:v1';

interface BestRec {
  wave: number;
  dmg: number;
}

function loadBest(): BestRec {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    return raw ? (JSON.parse(raw) as BestRec) : { wave: 0, dmg: 0 };
  } catch {
    return { wave: 0, dmg: 0 };
  }
}

function saveBest(wave: number, dmg: number): BestRec {
  const prev = loadBest();
  const rec: BestRec = {
    wave: Math.max(prev.wave, wave),
    dmg: Math.max(prev.dmg, dmg),
  };
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(rec));
  } catch {
    // 저장 실패는 무시
  }
  return rec;
}

interface BackpackGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function BackpackGame({ onExit }: BackpackGameProps) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [best, setBest] = useState<BestRec>(loadBest);
  const [isNewBest, setIsNewBest] = useState(false);
  const [copyMsg, setCopyMsg] = useState('');
  /** 정보줄 — 마지막으로 만진 아이템 */
  const [infoDef, setInfoDef] = useState<ItemDef | null>(null);

  // 배치 상태에서 파생되는 종합 스탯 (요구사항: useMemo 파생 상태)
  const stats = useMemo(() => computeStats(state.placed), [state.placed]);
  const maxHp = BASE_HP + stats.maxHp;

  // 다음 상대 미리보기 — 전투 시작 시 이 적을 그대로 payload로 넘긴다
  const nextEnemy = useMemo(() => makeEnemy(state.wave), [state.wave]);

  /* ── 자동 전투 루프 ── */
  useEffect(() => {
    if (state.phase !== 'battle') return;
    const iv = setInterval(
      () => dispatch({ type: 'TICK' }),
      900 / state.battleSpeed,
    );
    return () => clearInterval(iv);
  }, [state.phase, state.battleSpeed]);

  // ── 턴 효과음: 내 공격 → (맞았으면) 잠시 뒤 피격음 ──
  useEffect(() => {
    if (!state.lastHit) return;
    playBpkAttack();
    if (state.lastHit.taken > 0) {
      const t = setTimeout(playBpkHurt, 280);
      return () => clearTimeout(t);
    }
  }, [state.lastHit]);

  // ── 승리 → 팡파르 후 보상 선택지 열기 (랜덤은 여기서 만들어 payload로) ──
  useEffect(() => {
    if (state.phase !== 'victory') return;
    playBpkWin();
    const t = setTimeout(() => {
      const locked = state.unlocked.filter((u) => !u).length;
      dispatch({
        type: 'OPEN_REWARD',
        offers: makeOffers(state.wave, state.hp / maxHp, locked),
      });
    }, 1100);
    return () => clearTimeout(t);
  }, [state.phase, state.wave, state.hp, state.unlocked, maxHp]);

  // ── 패배 → 최고 기록 갱신 ──
  useEffect(() => {
    if (state.phase !== 'over' || !state.result) return;
    playBpkLose();
    const prev = loadBest();
    setIsNewBest(state.result.wavesCleared > prev.wave);
    setBest(saveBest(state.result.wavesCleared, state.result.totalDmg));
  }, [state.phase, state.result]);

  // ── 배치·회전 실패 피드백 ──
  useEffect(() => {
    if (state.denySeq === 0) return;
    playBpkDeny();
    vibrateShort();
  }, [state.denySeq]);

  const startRun = () => {
    unlockAudio();
    setCopyMsg('');
    setIsNewBest(false);
    setInfoDef(null);
    dispatch({ type: 'START' });
  };

  // ── 키보드: 인트로·결과 화면에서 Space/Enter ──
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  const startRef = useRef(startRun);
  startRef.current = startRun;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
      if (phaseRef.current !== 'intro' && phaseRef.current !== 'over') return;
      e.preventDefault();
      startRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ── 보드 콜백 ── */
  const onPlace = (uid: number, origin: GridCell, rotation: Rotation) => {
    playBpkPlace();
    dispatch({ type: 'PLACE', uid, origin, rotation });
  };
  const onMove = (uid: number, origin: GridCell, rotation: Rotation) => {
    playBpkPlace();
    dispatch({ type: 'MOVE', uid, origin, rotation });
  };
  const onToStash = (uid: number) => {
    playBpkRotate();
    dispatch({ type: 'TO_STASH', uid });
  };
  const onRotatePlaced = (uid: number) => {
    playBpkRotate();
    dispatch({ type: 'ROTATE_PLACED', uid });
  };
  const onRotateStash = (uid: number) => {
    playBpkRotate();
    dispatch({ type: 'ROTATE_STASH', uid });
  };
  const onDiscard = (uid: number) => {
    playBpkRotate();
    dispatch({ type: 'DISCARD', uid });
  };
  const onExpand = (index: number) => {
    playBpkExpand();
    dispatch({ type: 'EXPAND', index });
  };

  const startBattle = () => {
    unlockAudio();
    dispatch({ type: 'START_BATTLE', enemy: nextEnemy });
  };

  const pickOffer = (index: number) => {
    playBpkPick();
    dispatch({ type: 'PICK', index });
  };

  /* ── 결과 이미지('모험 리포트') 공유 — 공용 플로우 ── */
  const result = state.result;
  // 참조를 고정하지 않으면 cardData → useImageShare 이펙트가 매 렌더마다
  // 재실행되어 캔버스를 무한히 다시 그린다
  const tier = useMemo(() => tierFor(result?.wavesCleared ?? 0), [result]);

  const cardData: BackpackCardData | null = useMemo(() => {
    if (state.phase !== 'over' || !result) return null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      tierEmoji: tier.emoji,
      tierName: tier.name,
      wavesCleared: result.wavesCleared,
      totalDmg: result.totalDmg,
      atk: result.atk,
      def: result.def,
      heal: result.heal,
      itemCount: result.itemCount,
      placed: state.placed,
      unlocked: state.unlocked,
      isNewBest,
      color: THEME_COLOR,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [state.phase, result, state.placed, state.unlocked, tier, isNewBest]);

  const shareText = result
    ? backpackShareText(result, best.wave, isNewBest)
    : '';

  const renderCard = useCallback(
    () => (cardData ? renderBackpackCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: state.phase === 'over' && !!cardData,
    render: renderCard,
    text: shareText,
    fileName: 'backpack-adventure-report.png',
  });

  const copyResultText = async () => {
    setCopyMsg(
      (await copyText(shareText))
        ? '결과를 클립보드에 복사했어요! 📋'
        : '복사에 실패했어요',
    );
  };

  const inBattle = state.phase === 'battle' || state.phase === 'victory';
  const hpRatio = maxHp > 0 ? state.hp / maxHp : 0;
  const enemyRatio = state.enemy ? state.enemyHp / state.enemy.hp : 0;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-amber-50 shadow-xl">
      {/* ── 헤더 ── */}
      <header className="flex flex-none items-center justify-between bg-amber-900 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onExit}
            aria-label="게임 목록으로 돌아가기"
            className="grid h-7 w-7 place-items-center rounded-full text-amber-200/80 active:bg-amber-800"
          >
            ←
          </button>
          <span className="text-sm font-bold text-amber-50">
            🎒 백팩 던전
            <span className="ml-1.5 rounded bg-amber-800 px-1.5 py-px text-[10px] font-extrabold text-amber-300">
              웨이브 {state.wave}
            </span>
          </span>
        </div>
        <span className="rounded-lg bg-amber-800 px-2 py-0.5 text-sm font-extrabold text-amber-300 tabular-nums">
          🏆 웨이브 {best.wave}
        </span>
      </header>

      {/* ── 상태 줄: 체력 바 + 종합 스탯 (실시간 시너지 반영) ── */}
      <div className="flex flex-none items-center gap-2 border-b border-amber-200 bg-amber-100/80 px-3 py-1.5">
        <span className="text-sm">❤️</span>
        <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-amber-200">
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${
              hpRatio > 0.35 ? 'bg-green-500' : 'bg-red-500'
            }`}
            style={{ width: `${Math.max(0, hpRatio) * 100}%` }}
          />
        </div>
        <span className="text-[11px] font-extrabold text-amber-900 tabular-nums">
          {state.hp}/{maxHp}
        </span>
        <span className="ml-1 flex gap-1.5 text-[11px] font-extrabold text-amber-900/80 tabular-nums">
          <span>⚔️{stats.atk}</span>
          <span>🛡️{stats.def}</span>
          <span>🧪{stats.heal}</span>
        </span>
      </div>

      {/* ── 본문 ── */}
      <div className="flex-1 overflow-y-auto px-3 pb-2 pt-2">
        {/* 전투 패널 또는 다음 상대 미리보기 */}
        {inBattle && state.enemy ? (
          <div className="relative mx-auto mb-2 w-full max-w-[300px] rounded-xl bg-white/80 p-2.5 ring-1 ring-amber-900/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <motion.span
                  key={`e${state.lastHit?.seq ?? 0}`}
                  initial={{ scale: 1.25, rotate: -6 }}
                  animate={{ scale: 1, rotate: 0 }}
                  className="text-3xl"
                >
                  {state.enemy.emoji}
                </motion.span>
                <div>
                  <p className="text-xs font-extrabold text-slate-700">
                    {state.enemy.name}
                  </p>
                  <p className="text-[10px] text-slate-400 tabular-nums">
                    공격 {state.enemy.atk} · {state.turn}턴째
                  </p>
                </div>
              </div>
              <button
                onClick={() => dispatch({ type: 'TOGGLE_SPEED' })}
                className={`rounded-lg px-2 py-1 text-[11px] font-extrabold ${
                  state.battleSpeed === 2
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                ⏩x{state.battleSpeed}
              </button>
            </div>
            {/* 적 체력 바 */}
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-red-500 transition-[width] duration-300"
                style={{ width: `${Math.max(0, enemyRatio) * 100}%` }}
              />
            </div>
            <p className="mt-0.5 text-right text-[10px] font-bold text-slate-400 tabular-nums">
              {Math.max(0, state.enemyHp)}/{state.enemy.hp}
            </p>
            {/* 데미지 플로터 */}
            <AnimatePresence>
              {state.lastHit && state.lastHit.dealt > 0 && (
                <motion.span
                  key={`f${state.lastHit.seq}`}
                  initial={{ y: 6, opacity: 1 }}
                  animate={{ y: -16, opacity: 0 }}
                  transition={{ duration: 0.9 }}
                  className="pointer-events-none absolute right-3 top-1 text-sm font-black text-red-500"
                >
                  -{state.lastHit.dealt}
                </motion.span>
              )}
            </AnimatePresence>
            {/* 전투 로그 */}
            <div className="mt-1 space-y-px">
              {state.log.map((l) => (
                <p key={l.id} className="truncate text-[11px] text-slate-500">
                  {l.text}
                </p>
              ))}
            </div>
          </div>
        ) : (
          state.phase === 'prep' && (
            <div className="mx-auto mb-2 flex w-full max-w-[300px] items-center justify-between rounded-xl bg-white/70 px-3 py-2 ring-1 ring-amber-900/10">
              <span className="text-xs font-bold text-slate-600">
                다음 상대: {nextEnemy.emoji} {nextEnemy.name}
              </span>
              <span className="text-[11px] font-extrabold text-slate-400 tabular-nums">
                HP {nextEnemy.hp} · ⚔️{nextEnemy.atk}
              </span>
            </div>
          )
        )}

        {/* 가방 보드 (배치·드래그·확장) */}
        <BackpackBoard
          placed={state.placed}
          stash={state.stash}
          unlocked={state.unlocked}
          calcByUid={stats.byUid}
          interactive={state.phase === 'prep'}
          expandTokens={state.expandTokens}
          onPlace={onPlace}
          onMove={onMove}
          onToStash={onToStash}
          onRotatePlaced={onRotatePlaced}
          onRotateStash={onRotateStash}
          onDiscard={onDiscard}
          onExpand={onExpand}
          onInfo={setInfoDef}
        />

        {/* 정보줄 — 확장 안내 > 아이템 설명 > 기본 힌트 */}
        <p className="mx-auto mt-1.5 w-full max-w-[300px] text-center text-[11px] leading-relaxed text-amber-900/60">
          {state.phase === 'prep' && state.expandTokens > 0
            ? `🧰 확장권 ${state.expandTokens}개 — 반짝이는 ＋ 칸을 탭해 가방을 넓히세요!`
            : infoDef
              ? `${infoDef.emoji} ${infoDef.name} — ${infoDef.desc}`
              : '아이템을 끌어 배치하고, 탭하면 회전해요'}
        </p>
      </div>

      {/* ── 하단 버튼 ── */}
      <div className="flex-none bg-amber-50 px-3 pt-1 pb-[max(0.8rem,env(safe-area-inset-bottom))]">
        {state.phase === 'prep' && (
          <button
            onClick={startBattle}
            className="w-full touch-manipulation rounded-2xl bg-amber-600 py-3.5 text-base font-extrabold text-white shadow-lg transition-transform select-none active:scale-95"
          >
            ⚔️ 웨이브 {state.wave} 전투 시작
          </button>
        )}
        {inBattle && (
          <p className="py-2 text-center text-xs font-bold text-amber-900/50">
            {state.phase === 'victory'
              ? '🎉 승리! 전리품을 챙기는 중…'
              : '⚔️ 자동 전투 진행 중 — 가방의 시너지를 지켜보세요'}
          </p>
        )}
      </div>

      {/* ── 승리 배너 ── */}
      <AnimatePresence>
        {state.phase === 'victory' && (
          <motion.div
            key="victory"
            className="pointer-events-none absolute inset-0 z-30 grid place-items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.span
              initial={{ scale: 0.4 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 400, damping: 18 }}
              className="rounded-2xl bg-amber-600/95 px-6 py-3 text-2xl font-black text-white shadow-2xl"
            >
              🎉 처치!
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 시작 안내 오버레이 ── */}
      {state.phase === 'intro' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-amber-950/80 px-6 py-4 backdrop-blur-[2px]">
          <div className="my-auto w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🎒</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">
              백팩 던전
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              인벤토리 퍼즐 × 자동 전투 로그라이크
            </p>
            <ul className="mt-3 space-y-1.5 text-left text-sm text-slate-600">
              <li>🧩 테트리스 모양 아이템을 가방에 배치하세요</li>
              <li>
                🔄 <b>탭하면 회전</b> · 끌어서 배치 (PC는 드래그 중 R)
              </li>
              <li>✨ 숫돌·마나석·나침반… 옆에 놓는 위치가 곧 전략!</li>
              <li>⚔️ 전투는 자동 — 배치한 스탯으로 싸워요</li>
              <li>🧰 이기면 보상: 새 아이템 또는 가방 확장</li>
            </ul>
            <p className="mt-3 text-xs text-slate-400">
              🏆 최고 기록 웨이브 {best.wave}
              {best.dmg > 0 && ` · 누적 피해 ${best.dmg.toLocaleString()}`}
            </p>
            <button
              onClick={startRun}
              className="mt-3 w-full rounded-2xl bg-amber-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              모험 시작
            </button>
          </div>
        </div>
      )}

      {/* ── 보상 선택 오버레이 ── */}
      <AnimatePresence>
        {state.phase === 'reward' && state.offers && (
          <motion.div
            key="reward"
            className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-amber-950/80 px-6 py-4 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
          >
            <motion.div
              className="my-auto w-full max-w-xs rounded-2xl bg-white p-4 shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            >
              <h2 className="text-center text-base font-extrabold text-slate-800">
                🎁 전리품을 하나 고르세요
              </h2>
              <div className="mt-3 flex flex-col gap-2">
                {state.offers.map((offer, i) => (
                  <button
                    key={i}
                    onClick={() => pickOffer(i)}
                    className="flex items-center gap-3 rounded-xl border-2 border-slate-200 bg-white px-3 py-2.5 text-left transition-transform active:scale-95"
                  >
                    {offer.kind === 'item' ? (
                      <>
                        <span className="grid w-14 flex-none place-items-center">
                          <ShapeMini def={offer.def} rotation={0} cell={13} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-slate-800">
                            {offer.def.emoji} {offer.def.name}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                            {offer.def.desc}
                          </span>
                        </span>
                      </>
                    ) : offer.kind === 'expand' ? (
                      <>
                        <span className="w-14 flex-none text-center text-2xl">
                          🧰
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-slate-800">
                            가방 확장권
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                            잠긴 칸 1개를 골라 가방을 넓혀요
                          </span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="w-14 flex-none text-center text-2xl">
                          💖
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-slate-800">
                            여신의 축복
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                            최대 체력의 40%를 회복해요
                          </span>
                        </span>
                      </>
                    )}
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 결과 오버레이 ── */}
      <AnimatePresence>
        {state.phase === 'over' && result && (
          <motion.div
            key="result"
            className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-amber-950/80 px-6 py-4 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ delay: 0.4 }}
          >
            <motion.div
              className="my-auto w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.4 }}
            >
              <p className="text-3xl">{tier.emoji}</p>
              <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                {tier.name}
              </h2>
              <p className="mt-2 font-mono text-3xl font-extrabold text-slate-800 tabular-nums">
                웨이브 {result.wavesCleared}
                <span className="text-base font-bold text-slate-400"> 클리어</span>
              </p>
              <p className="mt-1 text-xs text-slate-400">
                💥 누적 피해 {result.totalDmg.toLocaleString()} · 🧰 아이템{' '}
                {result.itemCount}개
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                ⚔️{result.atk} · 🛡️{result.def} · 🧪{result.heal}/턴
              </p>

              {isNewBest ? (
                <p className="mt-2 text-sm font-extrabold text-amber-500">
                  🏆 새로운 최고 기록!
                </p>
              ) : (
                <p className="mt-2 text-xs text-slate-400">
                  🏆 최고 기록 웨이브 {best.wave}
                </p>
              )}
              <button
                onClick={startRun}
                className="mt-3 w-full rounded-2xl bg-amber-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
              >
                다시 도전
              </button>
              <button
                onClick={shareApi.share}
                className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
              >
                📤 모험 리포트 이미지 공유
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
