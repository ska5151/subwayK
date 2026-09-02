import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import {
  playPandaBoost,
  playPandaCrash,
  playPandaFail,
  playPandaItem,
  playPandaJump,
  unlockAudio,
  vibrateShort,
} from '../../utils/sound';
import {
  renderPandaCardPng,
  pandaCardShareText,
  type PandaCardData,
} from './resultCard';

/**
 * 팬더 계단 오르기
 *
 * 팬더가 끝없는 계단을 오른다. 다음 계단은 항상 왼쪽 아니면 오른쪽 —
 * 방향을 맞춰 점프(←/→ 키·화면 좌/우 탭·좌우 버튼)하면 한 칸 오르고,
 * 반대 방향을 누르면 허공을 밟아 추락(즉시 게임 오버)한다. 화면(카메라)이
 * 아래로 계속 흘러서 가만히 있으면 팬더가 화면 밖으로 떨어진다.
 *
 * 점프 게이지는 처음부터 조금씩 실시간으로 줄어들고(점수가 높을수록
 * 빨리), 점프에 성공할 때마다 회복된다. 돌에 맞으면 크게 깎이고,
 * 황금 대나무로 한 번에 많이 회복한다. 바닥나면 탈진으로 게임 오버.
 *
 * - 🎋 황금 대나무: 밟으면 게이지 회복
 * - 🪨 굴러오는 돌: 위에서 계단을 타고 굴러 내려온다. 맞으면 게이지 -30.
 *   돌이 반 칸~한 칸쯤 위에 왔을 때 점프하면 체공 중에 돌이 아래로 지나가
 *   피할 수 있다 (STONE_RADIUS·AIR_MS 값이 이 회피 창을 보장하도록 계산됨:
 *   충돌 구간 2×0.35칸을 3.2칸/초로 지나는 데 0.22초 < 체공 0.32초)
 * - 🚀 부스터: 계단을 오를 때마다 차고, 100%에서 발동하면 잠깐 점수 2배
 * - 🔥 콤보: 퍼펙트 존(화면 중간 띠) 안에서 점프하면 콤보가 쌓여 보너스 점수
 *
 * 시뮬레이션 상태는 simRef 하나에 담고 requestAnimationFrame 루프가 갱신하며
 * (기차 정지 게임과 같은 패턴), 매 프레임 표시용 FrameView로 미러링한다.
 */

type PandaPhase = 'ready' | 'playing' | 'over';
type OverReason = 'exhausted' | 'fall' | 'stone' | 'wrongstep';

/* ── 튜닝 상수 — 난이도·손맛은 여기서 조절 ── */
const STEP_H = 44; // 계단 1칸 높이 (px)
const STAIR_T = 10; // 계단 블록 두께 (px) — 팬더가 이 위에 선다
const HOP_PX = 30; // 점프 호(포물선) 최고 높이 (px)
const AIR_MS = 320; // 점프 체공 시간 (ms) — 체공 중에는 돌에 맞지 않는다
/**
 * 게이지 밸런스 — 실시간으로 초당 5씩 줄고, 점프하면 +6씩 회복돼 부지런히
 * 오르는 동안엔 게이지가 유지·회복된다. 점수가 높아지면 감소가 초당 최대
 * 12까지 빨라져 점점 더 빠른 점프를 요구한다.
 */
const JUMP_GAIN = 6; // 점프 성공 시 게이지 회복량
const DRAIN_BASE = 5; // 게이지 초당 기본 감소량
const DRAIN_PER_SCORE = 0.008; // 점수당 추가 감소량 — 점수가 높을수록 빨리 준다
const DRAIN_MAX = 12; // 게이지 초당 감소량 상한
const BAMBOO_HEAL = 18; // 황금 대나무 회복량
const BAMBOO_CHANCE = 0.08; // 계단에 대나무가 놓일 확률
const STONE_DAMAGE = 30; // 돌 충돌 게이지 피해 — 매번 동일하게 전체의 30%
const STONE_RADIUS = 0.35; // 돌 충돌 판정 반경 (계단 단위)
const INVINCIBLE_MS = 1500; // 피격 후 무적 시간 (ms)
const BOOST_PER_CLIMB = 4; // 계단 1칸당 부스터 충전량
const BOOST_DUR_MS = 6000; // 부스터 지속 시간 (ms)
const ZONE_LO = 0.45; // 퍼펙트 존 하한 (씬 높이 비율, 바닥 기준)
const ZONE_HI = 0.7; // 퍼펙트 존 상한
const COMBO_CAP = 10; // 콤보 보너스 점수 상한
const START_IDX = 3; // 시작 계단 번호 (아래에 깔린 계단 수)
const CHASE_RATIO = 0.62; // 팬더가 이 높이(비율)보다 높으면 카메라가 따라 올라간다

/* 난이도 곡선 — 오른 계단 수(h) 기준, 최고 난이도까지 약 3분 */
const scrollSpeedFor = (h: number) => Math.min(0.7 + h * 0.0055, 1.7); // 계단/초
const stoneSpeedFor = (h: number) => Math.min(3.2 + h * 0.003, 4.2); // 계단/초
/** 게이지 초당 감소량 — 점수가 높을수록 빨라진다 */
const drainFor = (score: number) =>
  Math.min(DRAIN_MAX, DRAIN_BASE + score * DRAIN_PER_SCORE);
const stoneIntervalFor = (h: number) =>
  Math.max(3800, (6500 + Math.random() * 4000) * Math.max(0.5, 1 - h * 0.002));

const THEME_COLOR = '#10b981'; // emerald-500 — 카드·폴백 오버레이 강조색

const REASON_INFO: Record<
  OverReason,
  { emoji: string; title: string; desc: string; card: string }
> = {
  exhausted: {
    emoji: '😵',
    title: '점프 게이지 소진',
    desc: '점프 게이지가 바닥났어요! 부지런히 점프하고 🎋 대나무로 회복하세요',
    card: '점프 게이지 소진',
  },
  fall: {
    emoji: '😱',
    title: '추락',
    desc: '계단 아래로 떨어졌어요! 쉬지 말고 점프하세요',
    card: '계단 아래로 추락',
  },
  stone: {
    emoji: '🪨',
    title: '돌에 부딪힘',
    desc: '굴러오는 돌은 닿기 직전에 점프해서 뛰어넘으세요',
    card: '굴러오는 돌과 충돌',
  },
  wrongstep: {
    emoji: '💫',
    title: '헛디딤!',
    desc: '반대 방향으로 점프했어요! 팬더가 가리키는 쪽이 다음 계단이에요',
    card: '반대 방향으로 헛디딤',
  },
};

interface Stair {
  /** 가로 위치 (씬 폭 %) */
  x: number;
  bamboo: boolean;
}

interface Stone {
  id: number;
  /** 계단 단위 연속 위치 — 시간이 지나며 감소(아래로 굴러 내려옴) */
  pos: number;
}

/** 시뮬레이션 가변 상태 — rAF 루프 전용, 렌더와 분리 */
interface Sim {
  mode: 'idle' | 'playing' | 'over';
  stairs: Stair[];
  pandaIdx: number;
  /** 카메라 위치 — 화면 바닥이 가리키는 월드 y (px) */
  camY: number;
  /** 점프 보간용: 출발/도착 x(%)와 점프 시작 시각 */
  fromX: number;
  toX: number;
  jumpT0: number;
  faceLeft: boolean;
  gauge: number;
  booster: number;
  boosterUntil: number;
  score: number;
  combo: number;
  maxCombo: number;
  bamboo: number;
  stones: Stone[];
  stoneSeq: number;
  nextStoneAt: number;
  invUntil: number;
  /** 게임 오버 시각 — 직후 오작동 재시작 방지용 */
  overAt: number;
}

/**
 * 계단을 upto번까지 생성 — 다음 칸은 항상 왼쪽/오른쪽 중 한쪽으로 확실히
 * 치우친다. 방향을 골라 점프하는 게임이므로 언제나 정답 방향이 존재해야 한다.
 */
function ensureStairs(sim: Sim, upto: number): void {
  while (sim.stairs.length <= upto) {
    const i = sim.stairs.length;
    const prev = i > 0 ? sim.stairs[i - 1].x : 50;
    let dir = Math.random() < 0.5 ? -1 : 1;
    const offset = 10 + Math.random() * 8; // 10~18% — 좌우가 한눈에 구분될 만큼
    if (prev + dir * offset < 14 || prev + dir * offset > 86) dir = -dir;
    const x = Math.min(86, Math.max(14, prev + dir * offset));
    const bamboo =
      i > START_IDX + 3 && !sim.stairs[i - 1].bamboo && Math.random() < BAMBOO_CHANCE;
    sim.stairs.push({ x, bamboo });
  }
}

/**
 * 시뮬레이션 전체를 '게임 시작 전'과 같은 상태로 되돌린다 — 계단 재생성,
 * 팬더·카메라·게이지·점수·콤보·부스터·돌 모두 초기화. mode는 건드리지
 * 않으므로 호출한 쪽에서 idle(대기)/playing(즉시 시작)을 정한다.
 */
function resetSim(sim: Sim, sceneH: number): void {
  sim.stairs = [];
  ensureStairs(sim, 24);
  sim.pandaIdx = START_IDX;
  sim.camY = START_IDX * STEP_H - sceneH * 0.42;
  sim.fromX = sim.toX = sim.stairs[START_IDX].x;
  sim.jumpT0 = -1e9;
  sim.faceLeft = false;
  sim.gauge = 100;
  sim.booster = 0;
  sim.boosterUntil = 0;
  sim.score = 0;
  sim.combo = 0;
  sim.maxCombo = 0;
  sim.bamboo = 0;
  sim.stones = [];
  sim.stoneSeq = 1;
  sim.nextStoneAt = 0;
  sim.invUntil = 0;
}

/** 계단 단위 연속 위치 p의 가로 좌표(%) — 계단 사이는 선형 보간 */
function stairXAt(sim: Sim, p: number): number {
  const i = Math.max(0, Math.floor(p));
  ensureStairs(sim, i + 1);
  const a = sim.stairs[i].x;
  const b = sim.stairs[i + 1].x;
  return a + (b - a) * (p - i);
}

/* ── 표시용 프레임 (매 rAF마다 sim에서 미러링) ── */
interface StairView {
  i: number;
  y: number;
  x: number;
  bamboo: boolean;
}

interface StoneView {
  id: number;
  y: number;
  x: number;
  /** 팬더에게 접근 중 — 위험 강조 표시 */
  near: boolean;
  rot: number;
}

interface FrameView {
  stairs: StairView[];
  stones: StoneView[];
  /** 계단 0번 아래 땅 높이 (px, 0이면 화면 밖) */
  groundH: number;
  pandaY: number;
  pandaX: number;
  faceLeft: boolean;
  /** 점프 체공 중 — 팬더 스프라이트가 점프 포즈로 바뀐다 */
  airborne: boolean;
  invincible: boolean;
  gauge: number;
  boosterPct: number;
  boosterOn: boolean;
  boosterReady: boolean;
  score: number;
  height: number;
}

function buildFrame(sim: Sim, now: number, sceneH: number): FrameView {
  const lo = Math.max(0, Math.floor(sim.camY / STEP_H) - 1);
  const hi = Math.ceil((sim.camY + sceneH) / STEP_H) + 1;
  ensureStairs(sim, hi + 1);

  const stairs: StairView[] = [];
  for (let i = lo; i <= hi; i++) {
    stairs.push({
      i,
      y: i * STEP_H - sim.camY,
      x: sim.stairs[i].x,
      bamboo: sim.stairs[i].bamboo,
    });
  }

  const t = Math.min(1, (now - sim.jumpT0) / AIR_MS);
  const hop = Math.sin(Math.PI * t) * HOP_PX;
  const boosterOn = now < sim.boosterUntil;
  const airborne = t < 1;
  // 착지 중엔 다음 계단 쪽을 바라본다 — 어느 방향을 누를지 알려주는 힌트
  let faceLeft = sim.faceLeft;
  if (!airborne) {
    ensureStairs(sim, sim.pandaIdx + 1);
    faceLeft = sim.stairs[sim.pandaIdx + 1].x < sim.stairs[sim.pandaIdx].x;
  }

  return {
    stairs,
    stones: sim.stones.map((s) => ({
      id: s.id,
      y: s.pos * STEP_H - sim.camY + STAIR_T,
      x: stairXAt(sim, s.pos),
      near: s.pos - sim.pandaIdx > -0.6 && s.pos - sim.pandaIdx < 1.8,
      rot: -((s.pos * 260) % 360),
    })),
    groundH: Math.max(0, -sim.camY),
    pandaY: sim.pandaIdx * STEP_H - sim.camY + STAIR_T + hop,
    pandaX: sim.fromX + (sim.toX - sim.fromX) * t,
    faceLeft,
    airborne,
    invincible: now < sim.invUntil,
    gauge: sim.gauge,
    boosterPct: boosterOn
      ? ((sim.boosterUntil - now) / BOOST_DUR_MS) * 100
      : sim.booster,
    boosterOn,
    boosterReady: !boosterOn && sim.booster >= 100,
    score: sim.score,
    height: sim.pandaIdx - START_IDX,
  };
}

/**
 * 팬더 스프라이트 (SVG) — 체공 중엔 팔을 번쩍 들고 다리를 접는 점프 포즈,
 * 착지 중엔 진행 방향(기본 오른쪽)으로 한 팔을 뻗어 다음 계단을 가리킨다.
 * 눈동자도 오른쪽으로 치우쳐 있어 방향이 읽힌다. 좌우 반전은 바깥 래퍼의
 * scaleX가 담당하므로 이 그림은 항상 오른쪽을 향한다.
 */
function PandaSprite({ airborne }: { airborne: boolean }) {
  return (
    <svg width="44" height="44" viewBox="0 0 64 64" aria-label="팬더">
      {/* 팔 — 점프: 만세 / 착지: 왼팔 내리고 오른팔로 진행 방향 가리키기 */}
      {airborne ? (
        <>
          <ellipse cx="17" cy="34" rx="4.5" ry="8" fill="#1f2937" transform="rotate(38 17 34)" />
          <ellipse cx="47" cy="34" rx="4.5" ry="8" fill="#1f2937" transform="rotate(-38 47 34)" />
        </>
      ) : (
        <>
          <ellipse cx="19" cy="46" rx="4.5" ry="8" fill="#1f2937" transform="rotate(-30 19 46)" />
          <ellipse cx="47" cy="38" rx="4.5" ry="8" fill="#1f2937" transform="rotate(-70 47 38)" />
        </>
      )}
      {/* 몸통 */}
      <ellipse cx="32" cy="45" rx="13" ry="11.5" fill="#ffffff" stroke="#334155" strokeWidth="1.5" />
      {/* 다리 — 점프: 접기 / 착지: 펴기 */}
      {airborne ? (
        <>
          <ellipse cx="25" cy="53" rx="5.5" ry="4" fill="#1f2937" />
          <ellipse cx="39" cy="53" rx="5.5" ry="4" fill="#1f2937" />
        </>
      ) : (
        <>
          <ellipse cx="26" cy="56" rx="4.5" ry="6" fill="#1f2937" />
          <ellipse cx="38" cy="56" rx="4.5" ry="6" fill="#1f2937" />
        </>
      )}
      {/* 귀 */}
      <circle cx="19" cy="10" r="6" fill="#1f2937" />
      <circle cx="45" cy="10" r="6" fill="#1f2937" />
      {/* 얼굴 */}
      <circle cx="32" cy="20" r="15" fill="#ffffff" stroke="#334155" strokeWidth="1.5" />
      {/* 눈 무늬 + 눈동자 */}
      <ellipse cx="25" cy="19" rx="4.5" ry="6" fill="#1f2937" transform="rotate(-12 25 19)" />
      <ellipse cx="39" cy="19" rx="4.5" ry="6" fill="#1f2937" transform="rotate(12 39 19)" />
      <circle cx="27.3" cy="18" r="1.8" fill="#ffffff" />
      <circle cx="40" cy="18" r="1.8" fill="#ffffff" />
      {/* 코·입 — 살짝 오른쪽으로 치우쳐 진행 방향을 향한다 */}
      <ellipse cx="33" cy="26" rx="2.2" ry="1.6" fill="#1f2937" />
      <path
        d="M33 28 q-2.5 3 -5 1.2 M33 28 q2.5 3 5 1.2"
        stroke="#334155"
        strokeWidth="1.3"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 최고 점수 (localStorage) */
const BEST_KEY = 'subwayk-panda-best:v1';

function loadBest(): number {
  try {
    return Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0);
  } catch {
    return 0;
  }
}

function saveBest(score: number): number {
  const best = Math.max(loadBest(), score);
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch {
    // 저장 실패는 무시
  }
  return best;
}

interface OverResult {
  reason: OverReason;
  score: number;
  height: number;
  maxCombo: number;
  bamboo: number;
  isNewBest: boolean;
}

interface PandaStairsGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function PandaStairsGame({ onExit }: PandaStairsGameProps) {
  const [phase, setPhase] = useState<PandaPhase>('ready');
  /** 시작 횟수 — rAF 루프를 구동하는 키 */
  const [runId, setRunId] = useState(0);
  const [frame, setFrame] = useState<FrameView | null>(null);
  const [result, setResult] = useState<OverResult | null>(null);
  const [best, setBest] = useState(loadBest);
  /** 팬더 옆에 떠오르는 팝업 — 퍼펙트 '+N'(주황) 또는 피격 '-30'(빨강) */
  const [pop, setPop] = useState<{ id: number; text: string; bad?: boolean } | null>(
    null,
  );
  /** 게임 오버 직후 잠깐 버튼 잠금 — 점프 연타 중 오작동 재시작 방지 */
  const [overLock, setOverLock] = useState(false);

  const sceneRef = useRef<HTMLDivElement>(null);
  const popSeq = useRef(0);
  const simRef = useRef<Sim>({
    mode: 'idle',
    stairs: [],
    pandaIdx: START_IDX,
    camY: 0,
    fromX: 50,
    toX: 50,
    jumpT0: -1e9,
    faceLeft: false,
    gauge: 100,
    booster: 0,
    boosterUntil: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    bamboo: 0,
    stones: [],
    stoneSeq: 1,
    nextStoneAt: 0,
    invUntil: 0,
    overAt: 0,
  });

  const sceneHeight = () => sceneRef.current?.clientHeight ?? 480;

  /** 게임 오버 확정 — 기록 저장·실패음 */
  const finish = (reason: OverReason) => {
    const sim = simRef.current;
    if (sim.mode !== 'playing') return;
    sim.mode = 'over';
    sim.overAt = performance.now();
    playPandaFail();
    vibrateShort();
    const isNewBest = sim.score > loadBest();
    setBest(saveBest(sim.score));
    setResult({
      reason,
      score: sim.score,
      height: sim.pandaIdx - START_IDX,
      maxCombo: sim.maxCombo,
      bamboo: sim.bamboo,
      isNewBest,
    });
    setPhase('over');
  };
  // rAF 루프는 runId 시점의 클로저에 갇히므로, 항상 최신 finish를 ref로 노출
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // ── 시뮬레이션 루프: 시작(runId)마다 구동, 게임 오버/언마운트 시 종료 ──
  useEffect(() => {
    if (runId === 0) return;
    let raf = 0;
    let last: number | null = null;

    const step = (now: number) => {
      const sim = simRef.current;
      if (sim.mode !== 'playing') return;
      const sceneH = sceneRef.current?.clientHeight ?? 480;
      // 탭 전환 등으로 프레임이 오래 멈춰도 한 번에 50ms까지만 진행
      const dt = last === null ? 0 : Math.min((now - last) / 1000, 0.05);
      last = now;
      const h = sim.pandaIdx - START_IDX;

      // 카메라: 일정 속도로 상승 + 팬더가 화면 위쪽에 있으면 부드럽게 따라잡기
      sim.camY += scrollSpeedFor(h) * STEP_H * dt;
      const chase = sim.pandaIdx * STEP_H - sceneH * CHASE_RATIO;
      if (chase > sim.camY) sim.camY += (chase - sim.camY) * Math.min(1, dt * 6);

      // 게이지: 시간이 지날수록 계속 줄어든다 — 점수가 높을수록 빨리.
      // (회복은 점프 성공·황금 대나무로만)
      sim.gauge -= drainFor(sim.score) * dt;
      if (sim.gauge <= 0) {
        sim.gauge = 0;
        setFrame(buildFrame(sim, now, sceneH));
        finishRef.current('exhausted');
        return;
      }

      // 돌: 스폰 → 굴러 내려옴 → 충돌/화면 밖 제거
      if (now >= sim.nextStoneAt && sim.stones.length < 2) {
        const top = Math.ceil((sim.camY + sceneH) / STEP_H) + 2;
        ensureStairs(simRef.current, top + 2);
        sim.stones.push({ id: sim.stoneSeq++, pos: top });
        sim.nextStoneAt = now + stoneIntervalFor(h);
      }
      for (const s of sim.stones) s.pos -= stoneSpeedFor(h) * dt;
      const airborne = now - sim.jumpT0 < AIR_MS;
      const hit = sim.stones.find(
        (s) => Math.abs(s.pos - sim.pandaIdx) < STONE_RADIUS,
      );
      if (hit && !airborne && now >= sim.invUntil) {
        sim.stones = sim.stones.filter((s) => s !== hit);
        sim.gauge -= STONE_DAMAGE;
        sim.combo = 0;
        sim.invUntil = now + INVINCIBLE_MS;
        playPandaCrash();
        vibrateShort();
        // 매번 똑같이 -30 깎인다는 걸 눈으로 확인할 수 있게 표시
        popSeq.current += 1;
        setPop({ id: popSeq.current, text: `-${STONE_DAMAGE}`, bad: true });
        if (sim.gauge <= 0) {
          sim.gauge = 0;
          setFrame(buildFrame(sim, now, sceneH));
          finishRef.current('stone');
          return;
        }
      }
      sim.stones = sim.stones.filter((s) => s.pos * STEP_H - sim.camY > -STEP_H * 1.5);

      // 추락 판정 — 팬더가 선 계단이 화면 바닥 아래로 사라짐
      if (sim.pandaIdx * STEP_H - sim.camY < -STEP_H * 0.6) {
        setFrame(buildFrame(sim, now, sceneH));
        finishRef.current('fall');
        return;
      }

      setFrame(buildFrame(sim, now, sceneH));
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [runId]);

  // 첫 진입: 시작 오버레이 뒤에 계단·팬더가 보이도록 초기 프레임을 한 번 그린다
  useEffect(() => {
    const sim = simRef.current;
    const sceneH = sceneRef.current?.clientHeight ?? 480;
    resetSim(sim, sceneH);
    setFrame(buildFrame(sim, performance.now(), sceneH));
  }, []);

  // 게임 오버 직후 0.6초간 결과 버튼 잠금
  useEffect(() => {
    if (phase !== 'over') return;
    setOverLock(true);
    const t = setTimeout(() => setOverLock(false), 600);
    return () => clearTimeout(t);
  }, [phase]);

  // 퍼펙트 팝업 자동 제거
  useEffect(() => {
    if (!pop) return;
    const t = setTimeout(() => setPop(null), 700);
    return () => clearTimeout(t);
  }, [pop]);

  const startGame = () => {
    const sim = simRef.current;
    const now = performance.now();
    // 게임 오버 직후 점프 연타로 곧바로 재시작되는 사고 방지
    if (sim.mode === 'over' && now - sim.overAt < 600) return;
    // 효과음이 rAF 루프(제스처 밖)에서 처음 울려도 무음이 되지 않도록 미리 깨움
    unlockAudio();
    resetSim(sim, sceneHeight());
    sim.mode = 'playing';
    sim.nextStoneAt = now + 8000; // 첫 돌은 8초 뒤부터
    setResult(null);
    setPop(null);
    setPhase('playing');
    setRunId((id) => id + 1);
  };

  /**
   * 실패 후 '다시 도전' — 곧바로 게임을 굴리지 않고, 처음 들어왔을 때와
   * 똑같은 시작 안내 화면(초기화된 씬 + '오르기 시작!' 버튼)으로 되돌린다.
   */
  const resetToReady = () => {
    const sim = simRef.current;
    const now = performance.now();
    if (sim.mode === 'over' && now - sim.overAt < 600) return;
    const sceneH = sceneHeight();
    resetSim(sim, sceneH);
    sim.mode = 'idle';
    setResult(null);
    setPop(null);
    setPhase('ready');
    setFrame(buildFrame(sim, now, sceneH));
  };

  /**
   * 점프 — 다음 계단이 있는 방향(dir: -1 왼쪽, +1 오른쪽)을 맞추면 한 칸
   * 오르며 게이지가 조금 회복되고, 반대 방향이면 허공을 밟아 즉시 게임 오버.
   * onPointerDown으로 받아 터치 지연을 없앤다.
   */
  const handleJump = (dir: -1 | 1) => {
    const sim = simRef.current;
    if (sim.mode !== 'playing') return;
    const now = performance.now();
    const sceneH = sceneHeight();

    playPandaJump();
    ensureStairs(sim, sim.pandaIdx + 4);
    const correctDir =
      sim.stairs[sim.pandaIdx + 1].x >= sim.stairs[sim.pandaIdx].x ? 1 : -1;
    if (dir !== correctDir) {
      // 반대 방향 → 계단이 없는 허공으로 점프해 추락
      sim.faceLeft = dir === -1;
      finish('wrongstep');
      return;
    }

    // 점프 성공 → 게이지 소폭 회복
    sim.gauge = Math.min(100, sim.gauge + JUMP_GAIN);

    // 퍼펙트 존 판정 — 점프하는 순간의 화면 높이 기준
    const y = sim.pandaIdx * STEP_H - sim.camY;
    const perfect = y >= sceneH * ZONE_LO && y <= sceneH * ZONE_HI;
    sim.combo = perfect ? sim.combo + 1 : 0;
    sim.maxCombo = Math.max(sim.maxCombo, sim.combo);

    const boosterOn = now < sim.boosterUntil;
    const gain =
      (1 + (perfect ? Math.min(sim.combo, COMBO_CAP) : 0)) * (boosterOn ? 2 : 1);
    sim.score += gain;
    if (!boosterOn) sim.booster = Math.min(100, sim.booster + BOOST_PER_CLIMB);
    if (perfect && sim.combo >= 2) {
      popSeq.current += 1;
      setPop({ id: popSeq.current, text: `🔥 x${sim.combo} +${gain}` });
    }

    // 한 칸 위로 (체공 중 연타도 현재 위치에서 자연스럽게 이어진다)
    const t = Math.min(1, (now - sim.jumpT0) / AIR_MS);
    const curX = sim.fromX + (sim.toX - sim.fromX) * t;
    sim.pandaIdx += 1;
    ensureStairs(sim, sim.pandaIdx + 4);
    sim.fromX = curX;
    sim.toX = sim.stairs[sim.pandaIdx].x;
    sim.faceLeft = sim.toX < curX;
    sim.jumpT0 = now;

    // 황금 대나무 획득
    const stair = sim.stairs[sim.pandaIdx];
    if (stair.bamboo) {
      stair.bamboo = false;
      sim.bamboo += 1;
      sim.gauge = Math.min(100, sim.gauge + BAMBOO_HEAL);
      playPandaItem();
    }
  };

  /** 부스터 발동 — 게이지 100%일 때만, 지속 시간 동안 점수 2배 */
  const handleBoost = () => {
    const sim = simRef.current;
    if (sim.mode !== 'playing') return;
    const now = performance.now();
    if (now < sim.boosterUntil || sim.booster < 100) return;
    sim.booster = 0;
    sim.boosterUntil = now + BOOST_DUR_MS;
    playPandaBoost();
    vibrateShort();
  };

  // ── 키보드: ←/→ 방향 점프, 스페이스 부스터, 대기·결과 화면에선 스페이스/엔터로 시작 ──
  const jumpRef = useRef(handleJump);
  jumpRef.current = handleJump;
  const boostRef = useRef(handleBoost);
  boostRef.current = handleBoost;
  const startRef = useRef(startGame);
  startRef.current = startGame;
  const resetRef = useRef(resetToReady);
  resetRef.current = resetToReady;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const keys = ['ArrowLeft', 'ArrowRight', ' ', 'Enter'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      const sim = simRef.current;
      if (sim.mode === 'playing') {
        if (e.key === 'ArrowLeft') jumpRef.current(-1);
        else if (e.key === 'ArrowRight') jumpRef.current(1);
        else if (e.key === ' ') boostRef.current();
      } else if (e.key === ' ' || e.key === 'Enter') {
        // 결과 화면에선 시작 안내 화면으로 복귀, 대기 화면에선 게임 시작
        if (sim.mode === 'over') resetRef.current();
        else startRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── 결과 이미지('등반 기록증') 공유 — 다른 게임과 같은 공용 플로우 ──
  const cardData: PandaCardData | null = useMemo(() => {
    if (!result) return null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      score: result.score,
      reasonText: REASON_INFO[result.reason].card,
      height: result.height,
      maxCombo: result.maxCombo,
      bamboo: result.bamboo,
      bestScore: best,
      isNewBest: result.isNewBest,
      color: THEME_COLOR,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [result, best]);

  const renderCard = useCallback(
    () => (cardData ? renderPandaCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: phase === 'over' && !!cardData,
    render: renderCard,
    text: cardData ? pandaCardShareText(cardData) : '',
    fileName: 'panda-climb-record.png',
  });

  const f = frame;
  const gaugeVal = f?.gauge ?? 100;
  const gaugeColor =
    gaugeVal > 50 ? 'bg-emerald-400' : gaugeVal > 25 ? 'bg-amber-400' : 'bg-red-400';
  const reason = result ? REASON_INFO[result.reason] : null;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-white shadow-xl">
      {/* ── 헤더 ── */}
      <header className="flex flex-none items-center justify-between bg-emerald-100 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onExit}
            aria-label="게임 목록으로 돌아가기"
            className="grid h-7 w-7 place-items-center rounded-full text-slate-500 active:bg-emerald-200"
          >
            ←
          </button>
          <span className="text-sm font-bold text-slate-700">
            🐼 팬더 계단 오르기
          </span>
        </div>
        <span className="rounded-lg bg-white/80 px-2 py-0.5 text-sm font-extrabold text-slate-700 shadow-sm">
          🏆 {best.toLocaleString()}
        </span>
      </header>

      {/* ── 상태 줄: 점프 게이지 ── */}
      <div className="flex flex-none items-center gap-2 border-b border-slate-100 px-3 py-1.5 text-xs">
        <span className="font-semibold text-slate-600">❤️ 점프</span>
        <span className="relative h-3 flex-1 overflow-hidden rounded-full bg-slate-200">
          <span
            className={`absolute inset-y-0 left-0 rounded-full ${gaugeColor} transition-[width] duration-150`}
            style={{ width: `${gaugeVal}%` }}
          />
        </span>
      </div>

      {/* ── 씬: 대나무 숲 하늘 + 계단 + 팬더 (좌/우 절반 탭 = 방향 점프) ── */}
      <div
        ref={sceneRef}
        onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => {
          const rect = e.currentTarget.getBoundingClientRect();
          handleJump(e.clientX < rect.left + rect.width / 2 ? -1 : 1);
        }}
        className="relative flex-1 touch-manipulation overflow-hidden bg-gradient-to-b from-emerald-100 via-lime-50 to-emerald-50 select-none"
        style={{ WebkitTouchCallout: 'none' }}
      >
        {/* 배경 장식 */}
        <span className="absolute top-[12%] left-[12%] text-2xl opacity-50">☁️</span>
        <span className="absolute top-[6%] right-[18%] text-xl opacity-40">☁️</span>
        <span className="absolute top-[30%] right-[6%] text-2xl opacity-30">🎋</span>
        <span className="absolute top-[45%] left-[4%] text-xl opacity-30">🎋</span>

        {/* 퍼펙트 존 — 이 띠 안에서 점프하면 콤보 */}
        <div
          className="pointer-events-none absolute inset-x-0 border-y border-dashed border-emerald-400/50 bg-emerald-200/15"
          style={{
            bottom: `${ZONE_LO * 100}%`,
            height: `${(ZONE_HI - ZONE_LO) * 100}%`,
          }}
        >
          <span className="absolute top-0.5 right-2 text-[9px] font-bold tracking-widest text-emerald-500/70">
            PERFECT ZONE
          </span>
        </div>

        {f && (
          <>
            {/* 땅 (시작 지점 아래) */}
            {f.groundH > 0 && (
              <div
                className="absolute inset-x-0 bottom-0 border-t-4 border-lime-400/70 bg-lime-200/80 text-center"
                style={{ height: f.groundH }}
              >
                <span className="text-lg opacity-70">🌱 🎍 🌱</span>
              </div>
            )}

            {/* 계단 */}
            {f.stairs.map((s) => (
              <div key={s.i}>
                <div
                  data-stair
                  className="absolute w-14 -translate-x-1/2 rounded-full bg-gradient-to-b from-emerald-500 to-emerald-700 shadow-sm"
                  style={{ left: `${s.x}%`, bottom: s.y, height: STAIR_T }}
                />
                {s.bamboo && (
                  <span
                    className="absolute grid h-7 w-7 place-items-center rounded-full bg-amber-200/90 text-sm ring-2 ring-amber-400"
                    style={{
                      left: `${s.x}%`,
                      bottom: s.y + STAIR_T + 2,
                      transform: 'translateX(-50%)',
                      animation: 'psg-glow 1.2s ease-in-out infinite',
                    }}
                  >
                    🎋
                  </span>
                )}
              </div>
            ))}

            {/* 굴러오는 돌 */}
            {f.stones.map((s) => (
              <span
                key={s.id}
                className="absolute z-10 text-2xl"
                style={{
                  left: `${s.x}%`,
                  bottom: s.y,
                  transform: `translateX(-50%) rotate(${s.rot}deg) ${s.near ? 'scale(1.25)' : ''}`,
                  filter: s.near
                    ? 'drop-shadow(0 0 6px rgba(239,68,68,0.8))'
                    : undefined,
                }}
              >
                🪨
              </span>
            ))}

            {/* 팬더 — 체공 중엔 점프 포즈, 착지 중엔 다음 계단 쪽을 바라본다 */}
            <span
              data-panda
              className="absolute z-20 -translate-x-1/2"
              style={{ left: `${f.pandaX}%`, bottom: f.pandaY }}
            >
              {f.boosterOn && (
                <span className="absolute -inset-2 rounded-full bg-orange-400/40 blur-md" />
              )}
              <span
                className="relative block"
                style={{
                  transform: f.faceLeft ? 'scaleX(-1)' : undefined,
                  animation: f.invincible
                    ? 'psg-blink 0.25s linear infinite'
                    : undefined,
                }}
              >
                <PandaSprite airborne={f.airborne} />
              </span>
            </span>

            {/* 점수 오버레이 */}
            <div className="pointer-events-none absolute inset-x-0 top-2 z-30 text-center">
              <p className="font-mono text-3xl font-extrabold text-slate-700 tabular-nums drop-shadow-sm">
                {f.score.toLocaleString()}
              </p>
              <p className="text-xs font-semibold text-slate-400">
                계단 {f.height}칸
                {f.boosterOn && (
                  <span className="ml-1.5 animate-pulse rounded-full bg-orange-400 px-1.5 py-px font-extrabold text-white">
                    🚀 x2
                  </span>
                )}
              </p>
            </div>

            {/* 퍼펙트 콤보 팝업 */}
            <AnimatePresence>
              {pop && (
                <motion.span
                  key={pop.id}
                  className={`pointer-events-none absolute z-30 -translate-x-1/2 text-sm font-extrabold drop-shadow-sm ${
                    pop.bad ? 'text-red-500' : 'text-orange-500'
                  }`}
                  style={{ left: `${f.pandaX}%`, bottom: f.pandaY + 48 }}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: -14 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.5, ease: 'easeOut' }}
                >
                  {pop.text}
                </motion.span>
              )}
            </AnimatePresence>
          </>
        )}
      </div>

      {/* ── 조작 버튼: 왼쪽 점프 · 부스터 · 오른쪽 점프 ── */}
      <div className="flex flex-none gap-2 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          onPointerDown={() => handleJump(-1)}
          disabled={phase !== 'playing'}
          className="flex-1 touch-manipulation rounded-3xl bg-emerald-500 py-5 text-xl font-extrabold text-white shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40"
        >
          ⬅️ 점프
        </button>
        <button
          onPointerDown={handleBoost}
          disabled={phase !== 'playing' || !(f?.boosterReady || f?.boosterOn)}
          className={`relative w-24 touch-manipulation overflow-hidden rounded-3xl py-5 text-xs font-extrabold shadow-lg transition-transform select-none active:scale-95 ${
            f?.boosterReady
              ? 'animate-pulse bg-orange-500 text-white'
              : 'bg-slate-200 text-slate-500 disabled:opacity-70'
          }`}
        >
          {/* 충전/남은 시간 게이지 */}
          {!f?.boosterReady && (
            <span
              className="absolute inset-y-0 left-0 bg-orange-300/70"
              style={{ width: `${f?.boosterPct ?? 0}%` }}
            />
          )}
          <span className="relative z-10">
            🚀{' '}
            {f?.boosterOn
              ? 'x2!'
              : f?.boosterReady
                ? '발동!'
                : `${Math.floor(f?.boosterPct ?? 0)}%`}
          </span>
        </button>
        <button
          onPointerDown={() => handleJump(1)}
          disabled={phase !== 'playing'}
          className="flex-1 touch-manipulation rounded-3xl bg-emerald-500 py-5 text-xl font-extrabold text-white shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40"
        >
          점프 ➡️
        </button>
      </div>

      {/* ── 시작 안내 오버레이 ── */}
      {phase === 'ready' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🐼</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">
              팬더 계단 오르기
            </h2>
            <ul className="mt-3 space-y-1.5 text-left text-sm text-slate-600">
              <li>
                ⬅️➡️ <b>다음 계단 방향</b>(팬더가 가리키는 쪽!)으로 점프 —
                반대쪽을 누르면 추락!
              </li>
              <li>
                ❤️ 게이지는 조금씩 계속 줄어요(점수가 높을수록 빨리) —
                점프하면 회복! 바닥나면 <b>탈진</b>
              </li>
              <li>🎋 황금 대나무를 밟으면 게이지 크게 회복</li>
              <li>
                🪨 굴러오는 돌은 <b>닿기 직전 점프</b>로 뛰어넘으세요 — 맞으면
                게이지가 크게 깎여요!
              </li>
              <li>🚀 부스터가 가득 차면 잠깐 점수 2배!</li>
            </ul>
            <p className="mt-2 text-[11px] text-slate-400">
              PC는 ←/→ 점프 · 스페이스 부스터
            </p>
            <p className="mt-2 text-xs text-slate-400">
              🏆 최고 기록 {best.toLocaleString()}점
            </p>
            <button
              onClick={startGame}
              className="mt-3 w-full rounded-2xl bg-emerald-500 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              오르기 시작!
            </button>
          </div>
        </div>
      )}

      {/* ── 결과 오버레이 ── */}
      <AnimatePresence>
        {phase === 'over' && result && reason && (
          <motion.div
            key="result"
            className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            // 등장만 지연(실패음과 타이밍 맞춤) — 퇴장은 즉시, 시작 화면을 가리지 않게
            exit={{ opacity: 0, transition: { duration: 0.2, delay: 0 } }}
            transition={{ delay: 0.15 }}
          >
            <motion.div
              className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.15 }}
            >
              <p className="text-3xl">{reason.emoji}</p>
              <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                {reason.title}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">{reason.desc}</p>
              <p className="mt-3 font-mono text-3xl font-extrabold text-slate-800 tabular-nums">
                {result.score.toLocaleString()}
                <span className="text-base font-bold text-slate-400">점</span>
              </p>
              <p className="mt-1 text-xs text-slate-400">
                계단 {result.height}칸 · 🔥 콤보 x{result.maxCombo} · 🎋{' '}
                {result.bamboo}개
              </p>
              {result.isNewBest ? (
                <p className="mt-1.5 text-sm font-extrabold text-amber-500">
                  🏆 새로운 최고 기록!
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-400">
                  🏆 최고 기록 {best.toLocaleString()}점
                </p>
              )}
              <button
                onClick={resetToReady}
                disabled={overLock}
                className="mt-3 w-full rounded-2xl bg-emerald-500 py-3 text-base font-bold text-white transition-transform active:scale-95 disabled:opacity-50"
              >
                다시 도전
              </button>
              <button
                onClick={shareApi.share}
                disabled={overLock}
                className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95 disabled:opacity-50"
              >
                📤 기록 이미지 공유
              </button>
              <p className="mt-1 h-4 text-[11px] text-slate-400">
                {shareApi.shareMsg}
              </p>
            </motion.div>
          </motion.div>
        )}

        {phase === 'over' && shareApi.fallbackOpen && (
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
