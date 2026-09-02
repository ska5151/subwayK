import { useEffect, useRef, useState } from 'react';
import {
  DIFF_FLOOR,
  DIFF_PER_SERVED,
  DISH_BASE_SCORE,
  FEVER_DUR_MS,
  FEVER_SCORE_MULT,
  FEVER_STREAK,
  FEVER_TICK_MULT,
  GROUP_CHANCE,
  GROUP_SIZE,
  GROUP_TIME_MULT,
  MAX_QUEUE,
  PENALTY_MS,
  RECIPES,
  RECIPE_MAP,
  SCORE_PER_ING,
  START_LIVES,
  TICK_MS,
  TIME_BASE_MS,
  TIME_BONUS_PER_SEC,
  TIME_MIN_MS,
  TIME_PER_ING_MS,
  VIP_CHANCE,
  VIP_SCORE_MULT,
  VIP_TIME_MULT,
  spawnDelayFor,
  type CustomerType,
  type Order,
} from './constants';
import {
  playKitchenDone,
  playKitchenFail,
  playKitchenFever,
  playKitchenOver,
  playKitchenTap,
  playKitchenTrash,
  playKitchenWrong,
  unlockAudio,
  vibrateShort,
} from '../../utils/sound';

/**
 * 키친 러시 게임 엔진.
 *
 * 역할 분담 — 주문(orders)·점수 같은 데이터는 이 훅이 소유하고, 100ms
 * 카운트다운 인터벌의 생명주기는 각 OrderCard가 소유한다(카드가 tick을
 * 호출). 키보드 이벤트·인터벌 등 렌더 밖에서 불리는 핸들러가 많으므로
 * 점수·콤보·목숨의 원본은 simRef(가변)에 두고 상태로 미러링해, 같은
 * 프레임에 주문 2개가 동시에 실패해도 목숨이 정확히 깎이게 한다
 * (팬더 계단 오르기의 simRef 패턴).
 */

export type KitchenPhase = 'ready' | 'playing' | 'over';

export interface PlateState {
  /** 조립된 재료 id 순서 (항상 맨 앞 주문의 레시피 대상) */
  placed: string[];
  /** 오타로 꼬인 상태 — 쓰레기통으로 비우기 전까지 재료를 못 올린다 */
  ruined: boolean;
}

export interface GainPop {
  id: number;
  text: string;
  fever: boolean;
}

export interface KitchenResult {
  score: number;
  served: number;
  maxCombo: number;
  vipServed: number;
  failed: number;
  isNewBest: boolean;
  best: number;
}

/** 최고 점수 (localStorage) */
const BEST_KEY = 'subwayk-kitchen-best:v1';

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

/** 핸들러들이 공유하는 가변 원본 — 상태는 이걸 미러링해 그린다 */
interface Sim {
  score: number;
  combo: number;
  maxCombo: number;
  livesLeft: number;
  served: number;
  vipServed: number;
  failed: number;
  feverUntil: number;
  orderSeq: number;
  /** 게임 오버 시각 — 직후 연타로 인한 오작동 재시작 방지용 */
  overAt: number;
}

export default function useGameEngine() {
  const [phase, setPhase] = useState<KitchenPhase>('ready');
  /** 시작 횟수 — 스폰 루프를 다시 구동하는 키 */
  const [runId, setRunId] = useState(0);
  const [orders, setOrders] = useState<Order[]>([]);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [lives, setLives] = useState(START_LIVES);
  const [fever, setFever] = useState(false);
  const [plate, setPlate] = useState<PlateState>({ placed: [], ruined: false });
  /** 오타 페널티 화면 흔들기 트리거 — 증가할 때마다 한 번 흔든다 */
  const [shakeSeq, setShakeSeq] = useState(0);
  const [gainPop, setGainPop] = useState<GainPop | null>(null);
  const [result, setResult] = useState<KitchenResult | null>(null);
  const [best, setBest] = useState(loadBest);

  const simRef = useRef<Sim>({
    score: 0,
    combo: 0,
    maxCombo: 0,
    livesLeft: START_LIVES,
    served: 0,
    vipServed: 0,
    failed: 0,
    feverUntil: 0,
    orderSeq: 1,
    overAt: 0,
  });
  // 렌더 밖(인터벌·keydown)에서 불리는 핸들러용 최신 상태 미러
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const feverRef = useRef(fever);
  feverRef.current = fever;

  /** 접시 원본 — 연속 키 입력이 렌더보다 빨라도 조립 순서가 어긋나지 않게 */
  const plateRef = useRef<PlateState>({ placed: [], ruined: false });
  /** 완료/실패 확정된 주문 id — 같은 주문의 이중 처리(StrictMode 포함) 방지 */
  const finalizedRef = useRef(new Set<string>());
  /** 오타가 났던 주문 id — 완성해도 퍼펙트(콤보)로 치지 않는다 */
  const spoiledRef = useRef(new Set<string>());
  /** 완료/실패 카드 지연 제거 타이머들 — 재시작·언마운트 시 모두 해제 */
  const removalRef = useRef(new Set<number>());
  const feverTimeoutRef = useRef<number | null>(null);
  const popSeqRef = useRef(0);

  const syncPlate = () =>
    setPlate({ placed: [...plateRef.current.placed], ruined: plateRef.current.ruined });

  /** 지금 조리 대상 — 큐에서 가장 앞의 아직 살아있는 주문 */
  const frontOrder = (): Order | undefined =>
    ordersRef.current.find(
      (o) =>
        !finalizedRef.current.has(o.id) &&
        (o.status === 'WAITING' || o.status === 'COOKING'),
    );

  /** 완료(✅)/실패(😡) 연출을 잠깐 보여준 뒤 카드를 큐에서 제거 */
  const scheduleRemoval = (id: string, delay: number) => {
    const t = window.setTimeout(() => {
      removalRef.current.delete(t);
      setOrders((prev) => prev.filter((o) => o.id !== id));
    }, delay);
    removalRef.current.add(t);
  };

  const startFever = () => {
    simRef.current.feverUntil = performance.now() + FEVER_DUR_MS;
    setFever(true);
    playKitchenFever();
    vibrateShort();
    if (feverTimeoutRef.current !== null) clearTimeout(feverTimeoutRef.current);
    feverTimeoutRef.current = window.setTimeout(() => {
      feverTimeoutRef.current = null;
      simRef.current.feverUntil = 0;
      simRef.current.combo = 0; // 러시 아워가 끝나면 콤보도 처음부터
      setFever(false);
      setCombo(0);
    }, FEVER_DUR_MS);
  };

  const finishGame = () => {
    const sim = simRef.current;
    phaseRef.current = 'over';
    sim.overAt = performance.now();
    if (feverTimeoutRef.current !== null) {
      clearTimeout(feverTimeoutRef.current);
      feverTimeoutRef.current = null;
    }
    sim.feverUntil = 0;
    setFever(false);
    const isNewBest = sim.score > loadBest();
    const b = saveBest(sim.score);
    setBest(b);
    setResult({
      score: sim.score,
      served: sim.served,
      maxCombo: sim.maxCombo,
      vipServed: sim.vipServed,
      failed: sim.failed,
      isNewBest,
      best: b,
    });
    setPhase('over');
    playKitchenOver();
  };

  /** 주문 실패 확정 — 하트 차감, 맨 앞 주문이었다면 접시도 비운다 */
  const failOrder = (id: string) => {
    const sim = simRef.current;
    if (phaseRef.current !== 'playing') return;
    if (finalizedRef.current.has(id)) return;
    const wasFront = frontOrder()?.id === id;
    finalizedRef.current.add(id);
    spoiledRef.current.delete(id);
    setOrders((prev) =>
      prev.map((o) => (o.id === id ? { ...o, status: 'FAILED', timeLeft: 0 } : o)),
    );
    if (wasFront) {
      plateRef.current.placed = [];
      plateRef.current.ruined = false;
      syncPlate();
    }
    sim.combo = 0;
    setCombo(0);
    sim.failed += 1;
    sim.livesLeft -= 1;
    setLives(Math.max(0, sim.livesLeft));
    playKitchenFail();
    vibrateShort();
    scheduleRemoval(id, 900);
    if (sim.livesLeft <= 0) finishGame();
  };

  const completeOrder = (order: Order) => {
    const sim = simRef.current;
    if (finalizedRef.current.has(order.id)) return;
    finalizedRef.current.add(order.id);
    const recipe = RECIPE_MAP[order.recipeId];
    const perfect = !spoiledRef.current.has(order.id);
    spoiledRef.current.delete(order.id);
    const feverOn = feverRef.current;

    const base =
      DISH_BASE_SCORE +
      recipe.sequence.length * SCORE_PER_ING +
      Math.round(order.timeLeft / 1000) * TIME_BONUS_PER_SEC;
    const mult =
      (order.customerType === 'VIP' ? VIP_SCORE_MULT : 1) *
      (feverOn ? FEVER_SCORE_MULT : 1);
    const gain = base * mult;

    sim.score += gain;
    setScore(sim.score);
    sim.served += 1;
    if (order.customerType === 'VIP') sim.vipServed += 1;
    if (perfect) {
      sim.combo += 1;
      sim.maxCombo = Math.max(sim.maxCombo, sim.combo);
    } else {
      sim.combo = 0;
    }
    setCombo(sim.combo);

    plateRef.current.placed = [];
    plateRef.current.ruined = false;
    syncPlate();
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, status: 'DONE' } : o)),
    );
    scheduleRemoval(order.id, 700);
    popSeqRef.current += 1;
    setGainPop({ id: popSeqRef.current, text: `+${gain.toLocaleString()}`, fever: feverOn });
    playKitchenDone();
    if (perfect && sim.combo >= FEVER_STREAK && !feverOn) startFever();
  };

  /**
   * 주문 타이머 1틱 — 각 OrderCard의 setInterval이 100ms마다 호출한다.
   * 러시 아워 중에는 1.3배 빨리 깎여 대기 시간이 30% 짧아진다.
   */
  const tick = (orderId: string) => {
    if (phaseRef.current !== 'playing') return;
    if (finalizedRef.current.has(orderId)) return;
    const o = ordersRef.current.find((x) => x.id === orderId);
    if (!o || (o.status !== 'WAITING' && o.status !== 'COOKING')) return;
    const dms = TICK_MS * (feverRef.current ? FEVER_TICK_MULT : 1);
    if (o.timeLeft - dms <= 0) {
      failOrder(orderId);
      return;
    }
    setOrders((prev) =>
      prev.map((x) =>
        x.id === orderId ? { ...x, timeLeft: Math.max(0, x.timeLeft - dms) } : x,
      ),
    );
  };

  /**
   * 재료 입력 — 맨 앞 주문의 레시피 순서와 맞으면 접시에 쌓고, 틀리면
   * 접시가 꼬이고(쓰레기통으로만 복구) 그 주문의 남은 시간이 1초 깎인다.
   * 꼬인 상태의 추가 입력은 버저만 울리고 페널티를 더 주지 않는다.
   */
  const pressIngredient = (ingId: string) => {
    if (phaseRef.current !== 'playing') return;
    const pl = plateRef.current;
    if (pl.ruined) {
      playKitchenWrong();
      return;
    }
    const front = frontOrder();
    if (!front) return;
    const recipe = RECIPE_MAP[front.recipeId];
    const expected = recipe.sequence[pl.placed.length];

    if (ingId === expected) {
      pl.placed = [...pl.placed, ingId];
      syncPlate();
      playKitchenTap();
      if (front.status === 'WAITING') {
        setOrders((prev) =>
          prev.map((o) => (o.id === front.id ? { ...o, status: 'COOKING' } : o)),
        );
      }
      if (pl.placed.length >= recipe.sequence.length) completeOrder(front);
      return;
    }

    // 오타 — 접시 꼬임 + 화면 흔들기 + 해당 주문 시간 1초 차감 + 콤보 리셋
    spoiledRef.current.add(front.id);
    pl.ruined = true;
    syncPlate();
    simRef.current.combo = 0;
    setCombo(0);
    setShakeSeq((s) => s + 1);
    playKitchenWrong();
    vibrateShort();
    if (front.timeLeft <= PENALTY_MS) {
      failOrder(front.id);
    } else {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === front.id ? { ...o, timeLeft: o.timeLeft - PENALTY_MS } : o,
        ),
      );
    }
  };

  /** 쓰레기통 — 접시를 비우고 처음부터 다시 조립 (꼬임 해제) */
  const trash = () => {
    if (phaseRef.current !== 'playing') return;
    const pl = plateRef.current;
    if (pl.placed.length === 0 && !pl.ruined) return;
    pl.placed = [];
    pl.ruined = false;
    syncPlate();
    playKitchenTrash();
  };

  /** 새 손님 스폰 — 낮은 확률로 단체(3주문 동시)·VIP가 섞인다 */
  const spawn = () => {
    const sim = simRef.current;
    if (phaseRef.current !== 'playing') return;
    const room = MAX_QUEUE - ordersRef.current.length;
    if (room <= 0) return;

    const makeOrder = (type: CustomerType): Order => {
      const recipe = RECIPES[Math.floor(Math.random() * RECIPES.length)];
      const diff = Math.max(DIFF_FLOOR, 1 - sim.served * DIFF_PER_SERVED);
      const typeMult =
        type === 'VIP' ? VIP_TIME_MULT : type === 'GROUP' ? GROUP_TIME_MULT : 1;
      const maxTime = Math.max(
        TIME_MIN_MS,
        Math.round((TIME_BASE_MS + recipe.sequence.length * TIME_PER_ING_MS) * diff * typeMult),
      );
      return {
        id: `o${sim.orderSeq++}`,
        recipeId: recipe.id,
        maxTime,
        timeLeft: maxTime,
        status: 'WAITING',
        customerType: type,
      };
    };

    const batch: Order[] =
      room >= GROUP_SIZE && Math.random() < GROUP_CHANCE
        ? Array.from({ length: GROUP_SIZE }, () => makeOrder('GROUP'))
        : [makeOrder(Math.random() < VIP_CHANCE ? 'VIP' : 'NORMAL')];
    setOrders((prev) => [...prev, ...batch]);
  };
  const spawnRef = useRef(spawn);
  spawnRef.current = spawn;

  // ── 주문 스폰 루프: 시작(runId)마다 구동, 서빙할수록 간격이 짧아진다 ──
  useEffect(() => {
    if (phase !== 'playing') return;
    let t = 0;
    const loop = (delay: number) => {
      t = window.setTimeout(() => {
        spawnRef.current();
        loop(spawnDelayFor(simRef.current.served));
      }, delay);
    };
    loop(600);
    return () => clearTimeout(t);
  }, [phase, runId]);

  // 점수 획득 팝업 자동 제거
  useEffect(() => {
    if (!gainPop) return;
    const t = setTimeout(() => setGainPop(null), 800);
    return () => clearTimeout(t);
  }, [gainPop]);

  // 언마운트 시 카드 제거·피버 타이머 정리
  useEffect(() => {
    const removals = removalRef.current;
    return () => {
      removals.forEach((t) => clearTimeout(t));
      removals.clear();
      if (feverTimeoutRef.current !== null) clearTimeout(feverTimeoutRef.current);
    };
  }, []);

  /** 게임 재시작 공통 초기화 */
  const resetAll = () => {
    const sim = simRef.current;
    removalRef.current.forEach((t) => clearTimeout(t));
    removalRef.current.clear();
    if (feverTimeoutRef.current !== null) {
      clearTimeout(feverTimeoutRef.current);
      feverTimeoutRef.current = null;
    }
    finalizedRef.current.clear();
    spoiledRef.current.clear();
    Object.assign(sim, {
      score: 0,
      combo: 0,
      maxCombo: 0,
      livesLeft: START_LIVES,
      served: 0,
      vipServed: 0,
      failed: 0,
      feverUntil: 0,
      orderSeq: 1,
    });
    plateRef.current.placed = [];
    plateRef.current.ruined = false;
    syncPlate();
    setOrders([]);
    setScore(0);
    setCombo(0);
    setLives(START_LIVES);
    setFever(false);
    setGainPop(null);
  };

  const start = () => {
    // 게임 오버 직후 버튼 연타로 곧바로 재시작되는 사고 방지
    if (phaseRef.current === 'over' && performance.now() - simRef.current.overAt < 600)
      return;
    // 효과음이 인터벌(제스처 밖)에서 처음 울려도 무음이 되지 않도록 미리 깨움
    unlockAudio();
    resetAll();
    setResult(null);
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((id) => id + 1);
  };

  /** 결과 화면 → 처음 들어왔을 때와 같은 시작 안내 화면으로 복귀 */
  const resetToReady = () => {
    if (phaseRef.current === 'over' && performance.now() - simRef.current.overAt < 600)
      return;
    resetAll();
    setResult(null);
    phaseRef.current = 'ready';
    setPhase('ready');
  };

  return {
    phase,
    orders,
    score,
    combo,
    lives,
    fever,
    plate,
    shakeSeq,
    gainPop,
    result,
    best,
    start,
    resetToReady,
    pressIngredient,
    trash,
    tick,
  };
}
