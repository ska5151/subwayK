/** 키친 러시 — 재료·레시피 데이터와 난이도 튜닝 상수 */

export interface Ingredient {
  id: string;
  name: string;
  /** 화면에 보여줄 단축키 라벨 (예: 'B') */
  keyBind: string;
  /** KeyboardEvent.code 값 — 한글 IME 상태에서도 동작하도록 e.key 대신 사용 */
  code: string;
  icon: string;
}

export interface Recipe {
  id: string;
  name: string;
  icon: string;
  /** Ingredient id 순서 — 이 순서 그대로 눌러야 완성 */
  sequence: string[];
}

export type CustomerType = 'NORMAL' | 'VIP' | 'GROUP';
export type OrderStatus = 'WAITING' | 'COOKING' | 'DONE' | 'FAILED';

export interface Order {
  id: string;
  recipeId: string;
  /** 최초 제한 시간 (ms) — 게이지 바 비율 계산용 */
  maxTime: number;
  timeLeft: number;
  status: OrderStatus;
  customerType: CustomerType;
}

export const INGREDIENTS: Ingredient[] = [
  { id: 'bread', name: '빵', keyBind: 'B', code: 'KeyB', icon: '🍞' },
  { id: 'meat', name: '고기', keyBind: 'M', code: 'KeyM', icon: '🥩' },
  { id: 'cheese', name: '치즈', keyBind: 'C', code: 'KeyC', icon: '🧀' },
  { id: 'lettuce', name: '양상추', keyBind: 'L', code: 'KeyL', icon: '🥬' },
  { id: 'tomato', name: '토마토', keyBind: 'T', code: 'KeyT', icon: '🍅' },
  { id: 'shrimp', name: '새우', keyBind: 'S', code: 'KeyS', icon: '🍤' },
];

export const INGREDIENT_MAP: Record<string, Ingredient> = Object.fromEntries(
  INGREDIENTS.map((i) => [i.id, i]),
);

/** 재료 3~5개 — 길수록 제한 시간과 점수가 함께 커진다 */
export const RECIPES: Recipe[] = [
  { id: 'burger', name: '햄버거', icon: '🍔', sequence: ['bread', 'meat', 'cheese', 'bread'] },
  { id: 'salad', name: '샐러드', icon: '🥗', sequence: ['lettuce', 'tomato', 'cheese'] },
  { id: 'pizza', name: '피자', icon: '🍕', sequence: ['bread', 'tomato', 'cheese'] },
  { id: 'taco', name: '타코', icon: '🌮', sequence: ['bread', 'meat', 'lettuce', 'tomato'] },
  { id: 'shrimpburger', name: '새우버거', icon: '🍤', sequence: ['bread', 'shrimp', 'lettuce', 'bread'] },
  { id: 'steak', name: '스테이크', icon: '🥩', sequence: ['meat', 'meat', 'tomato'] },
  { id: 'sandwich', name: '샌드위치', icon: '🥪', sequence: ['bread', 'cheese', 'tomato', 'lettuce', 'bread'] },
];

export const RECIPE_MAP: Record<string, Recipe> = Object.fromEntries(
  RECIPES.map((r) => [r.id, r]),
);

/* ── 튜닝 상수 — 난이도·손맛은 여기서 조절 ── */
export const MAX_QUEUE = 5; // 주문 큐 최대 길이
export const START_LIVES = 3; // 시작 목숨(하트)
export const TICK_MS = 100; // OrderCard 타이머 간격 (ms)
export const PENALTY_MS = 1000; // 오타 시 해당 주문 시간 차감 (ms)

/** 제한 시간 = TIME_BASE + 재료 수 × TIME_PER_ING, 난이도·손님 유형 배율 적용 */
export const TIME_BASE_MS = 4500;
export const TIME_PER_ING_MS = 3300;
export const TIME_MIN_MS = 6000; // 어떤 배율을 곱해도 이보다 짧아지지 않는다
/** 서빙한 접시 수마다 제한 시간이 줄어든다 (하한 0.55배) */
export const DIFF_PER_SERVED = 0.015;
export const DIFF_FLOOR = 0.55;

/** 손님 유형 — VIP는 몹시 급하지만 점수 2배, 단체는 3개 동시 주문 대신 여유 */
export const VIP_TIME_MULT = 0.55;
export const VIP_SCORE_MULT = 2;
export const VIP_CHANCE = 0.18;
export const GROUP_TIME_MULT = 1.25;
export const GROUP_CHANCE = 0.12;
export const GROUP_SIZE = 3;

/** 주문 스폰 간격 (ms) — 서빙 수가 늘수록 짧아진다 */
export const spawnDelayFor = (served: number): number =>
  Math.max(1500, 3600 - served * 45) + Math.random() * 1200;

/** 점수 = (기본 50 + 재료×10 + 남은 시간 보너스) × VIP 배율 × 러시 아워 배율 */
export const DISH_BASE_SCORE = 50;
export const SCORE_PER_ING = 10;
export const TIME_BONUS_PER_SEC = 5;

/**
 * 러시 아워(피버) — 퍼펙트(실수 없이) 5연속 서빙으로 발동. 점수 2배,
 * 대신 모든 주문 타이머가 1.3배 속도로 깎여 대기 시간이 30% 짧아진다.
 * (신규 주문의 제한 시간을 또 줄이면 이중 페널티라 틱 배속 하나로만 적용)
 */
export const FEVER_STREAK = 5;
export const FEVER_DUR_MS = 20000;
export const FEVER_TICK_MULT = 1.3;
export const FEVER_SCORE_MULT = 2;

export const THEME_COLOR = '#f97316'; // orange-500 — 카드·폴백 오버레이 강조색
