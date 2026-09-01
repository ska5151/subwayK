import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import Train from '../../components/Train';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import {
  playArrive,
  playTrainBgm,
  playTrainStop,
  stopTrainBgm,
  vibrateShort,
} from '../../utils/sound';
import {
  renderStopCardPng,
  stopCardShareText,
  type StopCardData,
} from './resultCard';

/**
 * 기차 정지 타이밍 게임
 *
 * 기차가 0m에서 자동으로 달리고, [정지] 버튼을 누르면 그 시점부터 정확히
 * 제동 거리(맑음 10m / 비·눈 15m)만큼 더 미끄러진 뒤 멈춘다. 최종 정지
 * 위치가 100m 정지선 ±2m 안이면 성공(레벨 업), 밖이면 실패(재도전).
 *
 * 물리 — 제동은 등감속 운동을 해석적으로 푼다: 누른 시점의 속도 v0에 대해
 * 감속도 a = v0²/(2D)로 두면 정확히 D만큼 이동 후 정지한다(적분 오차 없음).
 * 따라서 "90m에서 누르면 정확히 100m에 선다"는 약속이 float 오차 없이 성립.
 *
 * 시뮬레이션 상태는 simRef 하나에 담고 requestAnimationFrame 루프가 갱신하며,
 * 매 프레임 표시용 state로 미러링한다. 루프는 runId(출발 횟수)당 한 번만
 * 시작되어 달리기→제동→정지 전체를 담당한다.
 */

type Weather = 'clear' | 'rain' | 'snow';
type TrainPhase = 'ready' | 'running' | 'braking' | 'result';

interface LevelConfig {
  /** 기본 주행 속도 (m/s) */
  base: number;
  /** 속도 널뛰기(Jitter) 여부 — 레벨 3부터 */
  jitter: boolean;
  weather: Weather;
  /** 제동 거리 (m) — 맑음 10, 비·눈 15 */
  brakeDist: number;
}

interface StopResult {
  kind: 'perfect' | 'success' | 'fail';
  /** 최종 정지(또는 실패 판정 시점) 위치 (m) */
  final: number;
  /** 제동 없이 허용 구간을 지나쳐 버린 실패 */
  overrun?: boolean;
  /** 성공했지만 허용 구간 가장자리(아슬아슬) — 만족도 감점 */
  close?: boolean;
}

/** 시뮬레이션 가변 상태 — rAF 루프 전용, 렌더와 분리 */
interface Sim {
  mode: 'idle' | 'running' | 'braking' | 'stopped';
  pos: number;
  v: number;
  base: number;
  /** 승객 만족도 0~100 */
  sat: number;
  jitterOn: boolean;
  jitterTarget: number;
  jitterNextAt: number;
  /** 제동 거리 (m) */
  D: number;
  /** 제동 시작 시점의 위치·속도·시각·감속도 */
  p0: number;
  v0: number;
  brakeT0: number;
  a: number;
}

const STOP_LINE = 100;
/** 성공 허용 오차 (±m) */
const ZONE = 2;
/** 시각 트랙 끝 (m) — 최악의 실패(빗길 101.9m 제동 → 116.9m)도 카드 안에 담는다 */
const TRACK_END = 118;
/** 레벨 1 기본 속도 (m/s) */
const BASE_SPEED = 11;
/**
 * 기본 속도 상한 (m/s). 성공하려면 폭 4m 창 안에서 눌러야 하므로 유효 타이밍
 * 창은 4/속도 초 — 20m/s면 0.2초로, 그 이상은 반응 게임이 아니라 운 게임이 된다.
 */
const MAX_SPEED = 20;

const WEATHER_INFO: Record<Weather, { icon: string; label: string }> = {
  clear: { icon: '☀️', label: '맑음' },
  rain: { icon: '🌧️', label: '빗길' },
  snow: { icon: '❄️', label: '눈길' },
};

/** 레벨별 차체 색 (순환) */
const TRAIN_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6'];

/** 레벨 난이도를 무작위로 굴린다 */
function rollLevel(level: number): LevelConfig {
  const base =
    level >= 2
      ? Math.min(BASE_SPEED + (level - 1) * 1.5 + Math.random() * 2.5, MAX_SPEED)
      : BASE_SPEED;
  const jitter = level >= 3;
  let weather: Weather = 'clear';
  if (level >= 4) {
    const r = Math.random();
    weather = r < 0.5 ? 'clear' : r < 0.75 ? 'rain' : 'snow';
  }
  return { base, jitter, weather, brakeDist: weather === 'clear' ? 10 : 15 };
}

/** 도달한 최고 레벨 (localStorage) */
const BEST_KEY = 'subwayk-trainstop-best:v1';

function loadBest(): number {
  try {
    return Math.max(1, Number(localStorage.getItem(BEST_KEY)) || 1);
  } catch {
    return 1;
  }
}

function saveBest(level: number): number {
  const best = Math.max(loadBest(), level);
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch {
    // 저장 실패는 무시
  }
  return best;
}

/**
 * 최종 정지 위치 판정. 화면에 0.1m 단위로 보여주므로 판정도 같은 반올림
 * 값으로 한다 — 97.96m가 "98.0m인데 실패"로 보이는 불일치를 막는다.
 * 퍼펙트는 표시값 기준 정확히 100.0m.
 */
function evaluate(final: number): StopResult {
  const r = Math.round(final * 10) / 10;
  if (r === STOP_LINE) return { kind: 'perfect', final };
  if (r >= STOP_LINE - ZONE && r <= STOP_LINE + ZONE) {
    return { kind: 'success', final, close: Math.abs(r - STOP_LINE) >= 1.5 };
  }
  return { kind: 'fail', final };
}

/** 비·눈 파티클 레이어 (CSS 애니메이션, 씬 전체 오버레이) */
function WeatherLayer({ weather }: { weather: Weather }) {
  const drops = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 3,
        duration:
          weather === 'rain' ? 0.6 + Math.random() * 0.4 : 2.5 + Math.random() * 2,
      })),
    [weather],
  );
  if (weather === 'clear') return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {drops.map((d) => (
        <span
          key={d.id}
          className={
            weather === 'rain'
              ? 'absolute h-3.5 w-0.5 rotate-12 rounded-full bg-sky-500/50'
              : 'absolute h-1.5 w-1.5 rounded-full bg-white/90'
          }
          style={{
            left: `${d.left}%`,
            top: -16,
            animation: `${weather === 'rain' ? 'tsg-rain' : 'tsg-snow'} ${d.duration}s linear ${d.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

/** 퍼펙트 정차 폭죽 — 중심에서 사방으로 터지는 파티클 한 발 */
function Fireworks() {
  const parts = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        id: i,
        angle: (i / 26) * Math.PI * 2 + Math.random() * 0.2,
        // 결과 카드(폭 ~320px)에 가려지지 않도록 카드 밖까지 날아간다
        dist: 110 + Math.random() * 100,
        color: ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#e879f9'][i % 5],
        size: 4 + Math.random() * 6,
        delay: Math.random() * 0.15,
      })),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
      {parts.map((p) => (
        <motion.span
          key={p.id}
          className="absolute rounded-full"
          style={{ width: p.size, height: p.size, backgroundColor: p.color }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
          animate={{
            x: Math.cos(p.angle) * p.dist,
            y: Math.sin(p.angle) * p.dist - 24,
            opacity: 0,
            scale: 0.4,
          }}
          transition={{ duration: 0.9, delay: p.delay, ease: 'easeOut' }}
        />
      ))}
    </div>
  );
}

/** 승객 만족도 게이지 (색·이모지가 구간별로 바뀐다) */
function SatGauge({ value }: { value: number }) {
  const face = value >= 80 ? '😊' : value >= 50 ? '😐' : value >= 25 ? '😟' : '😡';
  const barColor =
    value >= 66 ? 'bg-emerald-400' : value >= 33 ? 'bg-amber-400' : 'bg-red-400';
  return (
    <span className="flex items-center gap-1" title="승객 만족도">
      <span className="text-sm">{face}</span>
      <span className="h-2 w-14 overflow-hidden rounded-full bg-slate-200">
        <span
          className={`block h-full rounded-full ${barColor} transition-[width] duration-300`}
          style={{ width: `${value}%` }}
        />
      </span>
    </span>
  );
}

interface TrainStopGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function TrainStopGame({ onExit }: TrainStopGameProps) {
  const [phase, setPhase] = useState<TrainPhase>('ready');
  const [level, setLevel] = useState(1);
  const [config, setConfig] = useState<LevelConfig>(() => rollLevel(1));
  /** 출발 횟수 — rAF 루프와 시작 배너를 구동하는 키 */
  const [runId, setRunId] = useState(0);
  const [pos, setPos] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [sat, setSat] = useState(100);
  /** 연속 퍼펙트 콤보 (퍼펙트가 아닌 결과가 나오면 리셋) */
  const [combo, setCombo] = useState(0);
  const [result, setResult] = useState<StopResult | null>(null);
  const [best, setBest] = useState(loadBest);
  /** 브레이크를 누른 횟수 — 화면 흔들림 재생 키 */
  const [shakeTick, setShakeTick] = useState(0);
  /** 레벨 시작 직후 잠깐 보이는 날씨·제동 거리 배너 */
  const [bannerOn, setBannerOn] = useState(false);

  const simRef = useRef<Sim>({
    mode: 'idle',
    pos: 0,
    v: 0,
    base: BASE_SPEED,
    sat: 100,
    jitterOn: false,
    jitterTarget: 0,
    jitterNextAt: 0,
    D: 10,
    p0: 0,
    v0: 0,
    brakeT0: 0,
    a: 0,
  });

  /** 정지(또는 실패) 확정 — 만족도 정산·콤보·기록·효과음 */
  const finish = (res: StopResult) => {
    const sim = simRef.current;
    sim.mode = 'stopped';
    if (res.kind === 'perfect') {
      sim.sat = Math.min(100, sim.sat + 15);
      setCombo((c) => c + 1);
      setBest(saveBest(level + 1));
      playArrive();
    } else if (res.kind === 'success') {
      // 아슬아슬한 정차는 -10, 여유 있는 정차는 +5 (안내 문구와 일치)
      sim.sat = res.close
        ? Math.max(0, sim.sat - 10)
        : Math.min(100, sim.sat + 5);
      setCombo(0);
      setBest(saveBest(level + 1));
      playArrive();
    } else {
      setCombo(0);
      if (res.overrun) playTrainStop(); // 지나침: 뒤늦은 급브레이크 연출
    }
    setPos(sim.pos);
    setSpeed(0);
    setSat(Math.round(sim.sat));
    setResult(res);
    setPhase('result');
  };
  // rAF 루프는 runId 시점의 클로저에 갇히므로, 항상 최신 finish를 ref로 노출
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // ── 시뮬레이션 루프: 출발(runId)마다 시작, 정지/실패/언마운트 시 종료 ──
  useEffect(() => {
    if (runId === 0) return;
    let raf = 0;
    let last: number | null = null;

    const step = (now: number) => {
      const sim = simRef.current;
      // 탭 전환 등으로 프레임이 오래 멈춰도 한 번에 50ms까지만 진행
      const dt = last === null ? 0 : Math.min((now - last) / 1000, 0.05);
      last = now;

      if (sim.mode === 'running') {
        if (sim.jitterOn) {
          if (now >= sim.jitterNextAt) {
            sim.jitterTarget = sim.base * (0.55 + Math.random() * 0.9);
            sim.jitterNextAt = now + 700 + Math.random() * 900;
          }
          const prev = sim.v;
          sim.v += (sim.jitterTarget - sim.v) * Math.min(1, dt * 2.5);
          // 속도가 널뛴 만큼 승객 만족도가 서서히 깎인다
          sim.sat = Math.max(0, sim.sat - Math.abs(sim.v - prev) * 0.35);
        } else {
          sim.v = sim.base;
        }
        sim.pos += sim.v * dt;
        if (sim.pos > STOP_LINE + ZONE) {
          // 제동 없이 허용 구간을 지나침 — 즉시 실패
          finishRef.current({ kind: 'fail', final: sim.pos, overrun: true });
          return;
        }
      } else if (sim.mode === 'braking') {
        const tau = (now - sim.brakeT0) / 1000;
        if (tau >= sim.v0 / sim.a) {
          // 등감속 종료 — 정확히 p0 + D 에 정지
          sim.pos = sim.p0 + sim.D;
          sim.v = 0;
          finishRef.current(evaluate(sim.pos));
          return;
        }
        sim.pos = sim.p0 + sim.v0 * tau - (sim.a * tau * tau) / 2;
        sim.v = sim.v0 - sim.a * tau;
      }

      setPos(sim.pos);
      setSpeed(sim.v);
      setSat(Math.round(sim.sat));
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [runId]);

  // 레벨 시작 배너 2.2초 표시
  useEffect(() => {
    if (runId === 0) return;
    setBannerOn(true);
    const t = setTimeout(() => setBannerOn(false), 2200);
    return () => clearTimeout(t);
  }, [runId]);

  // ── 결과 이미지('정차 기록증') 공유 — 지하철 승차권과 같은 공용 플로우 ──
  const cardData: StopCardData | null = useMemo(() => {
    if (!result) return null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const w = WEATHER_INFO[config.weather];
    return {
      level,
      resultLabel:
        result.kind === 'perfect'
          ? 'PERFECT!'
          : result.kind === 'success'
            ? '레벨 업 성공!'
            : '게임 오버',
      finalText: result.overrun
        ? '정지선 지나침'
        : `${result.final.toFixed(1)}m 정차`,
      weatherText: `${w.icon} ${w.label} · 제동 거리 ${config.brakeDist}m`,
      combo,
      satisfaction: sat,
      bestLevel: best,
      isPerfect: result.kind === 'perfect',
      isFail: result.kind === 'fail',
      color: TRAIN_COLORS[(level - 1) % TRAIN_COLORS.length],
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [result, level, config, combo, sat, best]);

  const renderCard = useCallback(
    () => (cardData ? renderStopCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: phase === 'result' && !!cardData,
    render: renderCard,
    text: cardData ? stopCardShareText(cardData) : '',
    fileName: 'train-stop-record.png',
  });

  // 언마운트(메인 화면 복귀) 시 배경음악 정지 — 게임 밖에서 BGM이 남지 않도록
  useEffect(() => () => stopTrainBgm(), []);

  /** 레벨 출발. 실패 후 재도전이면 새 승객이 타므로 만족도를 100으로 리셋 */
  const startLevel = (nextLevel: number, resetSat: boolean) => {
    // 배경음악 시작 — 출발 버튼(사용자 제스처) 안이라 자동재생 정책에 걸리지
    // 않는다. 이미 재생 중이면 그대로 이어진다(레벨 사이에 끊기지 않음).
    playTrainBgm();
    const cfg = rollLevel(nextLevel);
    const sim = simRef.current;
    sim.mode = 'running';
    sim.pos = 0;
    sim.v = cfg.base;
    sim.base = cfg.base;
    sim.jitterOn = cfg.jitter;
    sim.jitterTarget = cfg.base;
    sim.jitterNextAt = performance.now() + 1200; // 출발 직후 1.2초는 널뛰기 유예
    sim.D = cfg.brakeDist;
    if (resetSat) sim.sat = 100;
    setConfig(cfg);
    setLevel(nextLevel);
    setResult(null);
    setPos(0);
    setSpeed(cfg.base);
    setSat(Math.round(sim.sat));
    setPhase('running');
    setRunId((id) => id + 1);
  };

  /**
   * 브레이크. onClick 대신 onPointerDown — 손가락이 닿는 순간 반응해야
   * 타이밍 게임의 수십 ms 지연을 없앨 수 있다.
   */
  const handleBrake = () => {
    const sim = simRef.current;
    if (phase !== 'running' || sim.mode !== 'running') return;
    sim.mode = 'braking';
    sim.p0 = sim.pos;
    sim.v0 = Math.max(sim.v, 0.1);
    sim.brakeT0 = performance.now();
    sim.a = (sim.v0 * sim.v0) / (2 * sim.D); // 정확히 D만큼 이동 후 정지하는 감속도
    setPhase('braking');
    setShakeTick((t) => t + 1);
    playTrainStop();
    vibrateShort();
  };

  const weather = WEATHER_INFO[config.weather];
  const trainColor = TRAIN_COLORS[(level - 1) % TRAIN_COLORS.length];
  const kmh = Math.round(speed * 3.6);
  const running = phase === 'running' || phase === 'braking';
  const skyClass =
    config.weather === 'clear'
      ? 'from-sky-200 to-sky-50'
      : config.weather === 'rain'
        ? 'from-slate-400 to-slate-200'
        : 'from-slate-300 to-slate-100';

  /** m → 트랙 좌표(%) */
  const toPct = (m: number) => (m / TRACK_END) * 100;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-white shadow-xl">
      {/* ── 헤더 ── */}
      <header className="flex flex-none items-center justify-between bg-sky-100 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onExit}
            aria-label="게임 목록으로 돌아가기"
            className="grid h-7 w-7 place-items-center rounded-full text-slate-500 active:bg-sky-200"
          >
            ←
          </button>
          <span className="text-sm font-bold text-slate-700">
            🚄 기차 정지 타이밍
          </span>
        </div>
        <span className="rounded-lg bg-white/80 px-2 py-0.5 text-sm font-extrabold text-slate-700 shadow-sm">
          Lv.{level}
        </span>
      </header>

      {/* ── 상태 줄: 날씨 · 제동 거리 · 콤보 · 승객 만족도 ── */}
      <div className="flex flex-none items-center justify-between border-b border-slate-100 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-600">
            {weather.icon} {weather.label}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 font-bold ${
              config.brakeDist > 10
                ? 'bg-amber-100 text-amber-700'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            🛑 제동 {config.brakeDist}m
          </span>
          {combo > 0 && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 font-bold text-orange-600">
              🔥 퍼펙트 x{combo}
            </span>
          )}
        </div>
        <SatGauge value={sat} />
      </div>

      {/* ── 씬: 하늘 + 날씨 + 트랙 + 기차 ── */}
      <div className={`relative flex-1 overflow-hidden bg-gradient-to-b ${skyClass}`}>
        <WeatherLayer weather={config.weather} />

        {/* 레벨 시작 배너 */}
        <AnimatePresence>
          {bannerOn && (
            <motion.div
              className="absolute inset-x-0 top-4 z-20 flex justify-center"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
            >
              <span className="rounded-full bg-slate-800/85 px-4 py-1.5 text-sm font-bold text-white shadow-lg">
                {config.weather === 'clear'
                  ? `레벨 ${level} 출발! · 제동 거리 ${config.brakeDist}m`
                  : `${weather.icon} ${weather.label} 주의! 제동 거리 ${config.brakeDist}m`}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 브레이크 순간 화면 흔들림 — key 교체로 애니메이션 재생 */}
        <motion.div
          key={shakeTick}
          className="absolute inset-0"
          animate={
            shakeTick > 0 ? { x: [0, -5, 5, -3, 3, 0], y: [0, 2, -2, 1, 0] } : undefined
          }
          transition={{ duration: 0.35 }}
        >
          {/* 트랙 좌표계: 가로 전체 = 0 ~ TRACK_END(m) */}
          <div className="absolute inset-x-3 bottom-5 h-28">
            {/* 허용 구간 (98~102m) */}
            <div
              className="absolute bottom-2 h-12 rounded-sm border-x-2 border-emerald-400/70 bg-emerald-300/35"
              style={{
                left: `${toPct(STOP_LINE - ZONE)}%`,
                width: `${toPct(ZONE * 2)}%`,
              }}
            />
            {/* 100m 정지선 */}
            <div
              className="absolute bottom-2 h-20 w-0.5 bg-red-500"
              style={{ left: `${toPct(STOP_LINE)}%` }}
            >
              <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-red-500 px-1 py-px text-[9px] font-bold whitespace-nowrap text-white">
                100m
              </span>
            </div>
            {/* 거리 눈금 */}
            {[0, 20, 40, 60, 80].map((m) => (
              <div
                key={m}
                className="absolute bottom-0 w-px"
                style={{ left: `${toPct(m)}%` }}
              >
                <span className="absolute bottom-3 h-2 w-px bg-slate-400/70" />
                <span className="absolute bottom-[-4px] left-1 text-[9px] text-slate-400">
                  {m}
                </span>
              </div>
            ))}
            {/* 레일 */}
            <div className="absolute inset-x-0 bottom-2 h-1.5 rounded-full bg-slate-500/70" />

            {/* 기차 — 앞머리가 현재 위치를 가리키도록 -100% 이동 */}
            <div
              className="absolute bottom-3 -translate-x-full"
              style={{ left: `${Math.min(toPct(pos), 100)}%` }}
            >
              <Train
                moving={running && speed > 0.3}
                color={trainColor}
                express={kmh >= 60}
              />
              {/* 제동 불꽃 — 바퀴 위치에서 뒤로 튄다 */}
              {phase === 'braking' && speed > 0.5 && (
                <div className="pointer-events-none absolute bottom-0 left-2 flex gap-4">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="relative">
                      {[0, 1, 2].map((j) => (
                        <span
                          key={j}
                          className="absolute h-1 w-1.5 rounded-full"
                          style={{
                            backgroundColor: j % 2 ? '#fbbf24' : '#fb923c',
                            animation: `tsg-spark 0.3s ease-out ${(i * 3 + j) * 0.07}s infinite`,
                          }}
                        />
                      ))}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </div>

      {/* ── 계기판: 이동 거리 · 속도 ── */}
      <div className="flex flex-none items-center justify-around border-t border-slate-100 py-2">
        <div className="text-center">
          <p className="text-[11px] text-slate-400">이동 거리</p>
          <p className="font-mono text-2xl font-extrabold text-slate-800 tabular-nums">
            {pos.toFixed(1)}
            <span className="text-sm font-bold text-slate-400"> m</span>
          </p>
        </div>
        <div className="text-center">
          <p className="text-[11px] text-slate-400">속도</p>
          <p className="font-mono text-2xl font-extrabold text-slate-800 tabular-nums">
            {kmh}
            <span className="text-sm font-bold text-slate-400"> km/h</span>
          </p>
        </div>
      </div>

      {/* ── 브레이크 버튼 ── */}
      <div className="flex-none px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          onPointerDown={handleBrake}
          disabled={phase !== 'running'}
          className="w-full touch-manipulation rounded-3xl bg-red-500 py-5 text-2xl font-extrabold text-white shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40"
        >
          🛑 정지 (브레이크)
        </button>
      </div>

      {/* ── 시작 안내 오버레이 ── */}
      {phase === 'ready' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🚄</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">
              기차 정지 타이밍
            </h2>
            <ul className="mt-3 space-y-1.5 text-left text-sm text-slate-600">
              <li>🚂 기차는 저절로 달려요</li>
              <li>
                🛑 브레이크를 밟으면 <b>10m</b> 더 미끄러져요 (비·눈길은{' '}
                <b>15m</b>!)
              </li>
              <li>
                🎯 <b>98~102m</b> 사이에 멈추면 성공, 딱 <b>100.0m</b>는 퍼펙트!
              </li>
            </ul>
            <p className="mt-3 text-xs text-slate-400">🏆 최고 기록 Lv.{best}</p>
            <button
              onClick={() => startLevel(1, true)}
              className="mt-3 w-full rounded-2xl bg-red-500 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              출발!
            </button>
          </div>
        </div>
      )}

      {/* ── 결과 오버레이 ── */}
      <AnimatePresence>
        {phase === 'result' && result && (
          <motion.div
            key="result"
            className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            {result.kind === 'perfect' && <Fireworks />}
            <motion.div
              className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            >
              {result.kind === 'fail' ? (
                <>
                  <p className="text-3xl">💥</p>
                  <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                    게임 오버
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    {result.overrun
                      ? '정지선을 지나쳐 버렸어요!'
                      : result.final > STOP_LINE
                        ? `${result.final.toFixed(1)}m — 너무 늦게 밟았어요`
                        : `${result.final.toFixed(1)}m — 너무 일찍 밟았어요`}
                  </p>
                  <p className="mt-2 text-xs text-slate-400">
                    🏆 최고 기록 Lv.{best}
                  </p>
                  <button
                    onClick={() => startLevel(level, true)}
                    className="mt-3 w-full rounded-2xl bg-red-500 py-3 text-base font-bold text-white transition-transform active:scale-95"
                  >
                    레벨 {level} 재도전
                  </button>
                  <button
                    onClick={shareApi.share}
                    className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
                  >
                    📤 기록 이미지 공유
                  </button>
                  <p className="mt-1 h-4 text-[11px] text-slate-400">
                    {shareApi.shareMsg}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-3xl">{result.kind === 'perfect' ? '🎆' : '🎉'}</p>
                  <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                    {result.kind === 'perfect' ? 'PERFECT!' : '레벨 업!'}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    {result.final.toFixed(1)}m 정차
                    {result.kind === 'perfect' && combo > 1 && (
                      <span className="ml-1 font-bold text-orange-500">
                        🔥 콤보 x{combo}
                      </span>
                    )}
                  </p>
                  {result.close && (
                    <p className="mt-1 text-xs font-semibold text-amber-600">
                      아슬아슬! 승객들이 깜짝 놀랐어요 (만족도 -10)
                    </p>
                  )}
                  <button
                    onClick={() => startLevel(level + 1, false)}
                    className="mt-3 w-full rounded-2xl bg-red-500 py-3 text-base font-bold text-white transition-transform active:scale-95"
                  >
                    레벨 {level + 1} 출발
                  </button>
                  <button
                    onClick={shareApi.share}
                    className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
                  >
                    📤 기록 이미지 공유
                  </button>
                  <p className="mt-1 h-4 text-[11px] text-slate-400">
                    {shareApi.shareMsg}
                  </p>
                </>
              )}
            </motion.div>
          </motion.div>
        )}

        {phase === 'result' && shareApi.fallbackOpen && (
          <ShareFallbackOverlay
            key="share-fallback"
            imageUrl={shareApi.imageUrl}
            copyMsg={shareApi.copyMsg}
            accentColor={trainColor}
            onCopyText={shareApi.copyShareText}
            onClose={shareApi.closeFallback}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
