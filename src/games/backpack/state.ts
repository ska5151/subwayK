/**
 * 백팩 던전 — 게임 상태 머신 (useReducer).
 * 랜덤이 필요한 값(적·보상)은 컴포넌트에서 만들어 payload로 넘겨 리듀서를
 * 순수하게 유지한다 (레포 공통 패턴). 전투 턴(TICK)은 배치 스탯에서 완전히
 * 결정적으로 진행된다.
 */

import { itemById, STARTER_IDS } from './items';
import {
  BASE_HP,
  COLS,
  ROWS,
  canPlace,
  computeStats,
  expandableCells,
  initialUnlocked,
  nextRotation,
  occupancyOf,
  shapeAt,
} from './logic';
import type {
  Enemy,
  GridCell,
  Offer,
  OwnedItem,
  PlacedItem,
  Rotation,
  RunResult,
} from './types';

export type Phase = 'intro' | 'prep' | 'battle' | 'victory' | 'reward' | 'over';

export interface LogLine {
  id: number;
  text: string;
}

export interface GameState {
  phase: Phase;
  /** 현재 준비/전투 중인 웨이브 (1부터) */
  wave: number;
  hp: number;
  placed: PlacedItem[];
  stash: OwnedItem[];
  unlocked: boolean[];
  expandTokens: number;
  enemy: Enemy | null;
  enemyHp: number;
  turn: number;
  log: LogLine[];
  logSeq: number;
  offers: Offer[] | null;
  result: RunResult | null;
  uidSeq: number;
  battleSpeed: 1 | 2;
  totalDmg: number;
  /** 회전·배치 실패 피드백 트리거 (증가할 때마다 흔들림+효과음) */
  denySeq: number;
  /** 직전 턴 전투 수치 — 데미지 플로터 연출용 */
  lastHit: { dealt: number; taken: number; healed: number; seq: number } | null;
}

export type Action =
  | { type: 'START' }
  | { type: 'PLACE'; uid: number; origin: GridCell; rotation: Rotation }
  | { type: 'MOVE'; uid: number; origin: GridCell; rotation: Rotation }
  | { type: 'TO_STASH'; uid: number }
  | { type: 'ROTATE_PLACED'; uid: number }
  | { type: 'ROTATE_STASH'; uid: number }
  | { type: 'DISCARD'; uid: number }
  | { type: 'EXPAND'; index: number }
  | { type: 'START_BATTLE'; enemy: Enemy }
  | { type: 'TICK' }
  | { type: 'OPEN_REWARD'; offers: Offer[] }
  | { type: 'PICK'; index: number }
  | { type: 'TOGGLE_SPEED' }
  | { type: 'RESTART' };

export function initialState(): GameState {
  return {
    phase: 'intro',
    wave: 1,
    hp: BASE_HP,
    placed: [],
    stash: [],
    unlocked: initialUnlocked(),
    expandTokens: 0,
    enemy: null,
    enemyHp: 0,
    turn: 1,
    log: [],
    logSeq: 0,
    offers: null,
    result: null,
    uidSeq: 1,
    battleSpeed: 1,
    totalDmg: 0,
    denySeq: 0,
    lastHit: null,
  };
}

/** 새 모험 시작 상태 — 시작 아이템은 스태시에 담겨 있다 */
function freshRun(): GameState {
  const s = initialState();
  s.phase = 'prep';
  s.stash = STARTER_IDS.map((id, i) => ({
    uid: i + 1,
    def: itemById(id),
    rotation: 0 as Rotation,
  }));
  s.uidSeq = s.stash.length + 1;
  return s;
}

function maxHpOf(placed: PlacedItem[]): number {
  return BASE_HP + computeStats(placed).maxHp;
}

/** 배치 변경 후 체력이 최대치를 넘지 않게 보정 (하트 목걸이 제거 등) */
function clampHp(s: GameState): GameState {
  return { ...s, hp: Math.min(s.hp, maxHpOf(s.placed)) };
}

function pushLog(s: GameState, text: string): void {
  s.log = [...s.log, { id: s.logSeq, text }].slice(-4);
  s.logSeq += 1;
}

export function reducer(state: GameState, action: Action): GameState {
  switch (action.type) {
    case 'START':
    case 'RESTART':
      return freshRun();

    case 'PLACE': {
      if (state.phase !== 'prep') return state;
      const item = state.stash.find((i) => i.uid === action.uid);
      if (!item) return state;
      const shape = shapeAt(item.def.shape, action.rotation);
      if (!canPlace(shape, action.origin, state.unlocked, occupancyOf(state.placed)))
        return { ...state, denySeq: state.denySeq + 1 };
      return clampHp({
        ...state,
        stash: state.stash.filter((i) => i.uid !== action.uid),
        placed: [
          ...state.placed,
          { ...item, rotation: action.rotation, origin: action.origin },
        ],
      });
    }

    case 'MOVE': {
      if (state.phase !== 'prep') return state;
      const item = state.placed.find((i) => i.uid === action.uid);
      if (!item) return state;
      const shape = shapeAt(item.def.shape, action.rotation);
      const occ = occupancyOf(state.placed, action.uid);
      if (!canPlace(shape, action.origin, state.unlocked, occ))
        return { ...state, denySeq: state.denySeq + 1 };
      return {
        ...state,
        placed: state.placed.map((i) =>
          i.uid === action.uid
            ? { ...i, rotation: action.rotation, origin: action.origin }
            : i,
        ),
      };
    }

    case 'TO_STASH': {
      if (state.phase !== 'prep') return state;
      const item = state.placed.find((i) => i.uid === action.uid);
      if (!item) return state;
      return clampHp({
        ...state,
        placed: state.placed.filter((i) => i.uid !== action.uid),
        stash: [
          ...state.stash,
          { uid: item.uid, def: item.def, rotation: item.rotation },
        ],
      });
    }

    case 'ROTATE_PLACED': {
      if (state.phase !== 'prep') return state;
      const item = state.placed.find((i) => i.uid === action.uid);
      if (!item) return state;
      const rotation = nextRotation(item.rotation);
      const shape = shapeAt(item.def.shape, rotation);
      // 회전 후 가방 밖으로 밀리면 안쪽으로 당겨 재시도
      const origin = {
        x: Math.max(0, Math.min(item.origin.x, COLS - shape[0].length)),
        y: Math.max(0, Math.min(item.origin.y, ROWS - shape.length)),
      };
      const occ = occupancyOf(state.placed, action.uid);
      if (!canPlace(shape, origin, state.unlocked, occ))
        return { ...state, denySeq: state.denySeq + 1 };
      return {
        ...state,
        placed: state.placed.map((i) =>
          i.uid === action.uid ? { ...i, rotation, origin } : i,
        ),
      };
    }

    case 'ROTATE_STASH': {
      if (state.phase !== 'prep') return state;
      return {
        ...state,
        stash: state.stash.map((i) =>
          i.uid === action.uid ? { ...i, rotation: nextRotation(i.rotation) } : i,
        ),
      };
    }

    case 'DISCARD': {
      if (state.phase !== 'prep') return state;
      return {
        ...state,
        stash: state.stash.filter((i) => i.uid !== action.uid),
      };
    }

    case 'EXPAND': {
      if (state.phase !== 'prep' || state.expandTokens <= 0) return state;
      if (!expandableCells(state.unlocked).has(action.index)) return state;
      const unlocked = state.unlocked.slice();
      unlocked[action.index] = true;
      return { ...state, unlocked, expandTokens: state.expandTokens - 1 };
    }

    case 'START_BATTLE': {
      if (state.phase !== 'prep') return state;
      const s: GameState = {
        ...state,
        phase: 'battle',
        enemy: action.enemy,
        enemyHp: action.enemy.hp,
        turn: 1,
        log: [],
        lastHit: null,
        hp: Math.min(state.hp, maxHpOf(state.placed)),
      };
      pushLog(s, `${action.enemy.emoji} ${action.enemy.name} 등장! (웨이브 ${s.wave})`);
      return s;
    }

    case 'TICK': {
      if (state.phase !== 'battle' || !state.enemy) return state;
      const enemy = state.enemy;
      const stats = computeStats(state.placed);
      const maxHp = BASE_HP + stats.maxHp;
      const s: GameState = { ...state };

      // ── 플레이어 공격 ──
      const atk = Math.max(1, stats.atk);
      const dealt = Math.min(s.enemyHp, atk);
      const chained = [...stats.byUid.values()].some((c) => c.hits > 1);
      s.enemyHp -= atk;
      s.totalDmg += dealt;
      pushLog(s, `${chained ? '⚡연쇄! ' : ''}🗡️ ${dealt} 피해를 입혔다!`);

      if (s.enemyHp <= 0) {
        // 승리 — 소량 자동 회복 후 보상 단계는 컴포넌트가 연다
        s.enemyHp = 0;
        s.phase = 'victory';
        s.wave += 1;
        s.hp = Math.min(maxHp, s.hp + 8);
        pushLog(s, `🎉 ${enemy.name} 처치!`);
        s.lastHit = { dealt, taken: 0, healed: 0, seq: (s.lastHit?.seq ?? 0) + 1 };
        return s;
      }

      // ── 적 반격 (12턴 넘게 끌면 광폭화로 무한 전투 방지) ──
      const enrage = Math.max(0, s.turn - 12) * 2;
      const taken = Math.max(1, enemy.atk + enrage - stats.def);
      s.hp -= taken;
      pushLog(s, `${enemy.emoji} 반격! ${taken} 피해를 입었다`);

      if (s.hp <= 0) {
        s.hp = 0;
        s.phase = 'over';
        s.result = {
          wavesCleared: s.wave - 1,
          totalDmg: s.totalDmg,
          itemCount: s.placed.length,
          atk: stats.atk,
          def: stats.def,
          heal: stats.heal,
          maxHp,
        };
        pushLog(s, '💥 쓰러졌다…');
        s.lastHit = { dealt, taken, healed: 0, seq: (s.lastHit?.seq ?? 0) + 1 };
        return s;
      }

      // ── 물약 회복 ──
      const healed = Math.min(maxHp - s.hp, stats.heal);
      if (healed > 0) {
        s.hp += healed;
        pushLog(s, `🧪 ${healed} 회복`);
      }
      s.turn += 1;
      s.lastHit = { dealt, taken, healed, seq: (s.lastHit?.seq ?? 0) + 1 };
      return s;
    }

    case 'OPEN_REWARD': {
      if (state.phase !== 'victory') return state;
      return { ...state, phase: 'reward', offers: action.offers };
    }

    case 'PICK': {
      if (state.phase !== 'reward' || !state.offers) return state;
      const offer = state.offers[action.index];
      if (!offer) return state;
      const s: GameState = { ...state, phase: 'prep', offers: null };
      if (offer.kind === 'item') {
        s.stash = [
          ...s.stash,
          { uid: s.uidSeq, def: offer.def, rotation: 0 as Rotation },
        ];
        s.uidSeq += 1;
      } else if (offer.kind === 'expand') {
        s.expandTokens += 1;
      } else {
        const maxHp = maxHpOf(s.placed);
        s.hp = Math.min(maxHp, s.hp + Math.round(maxHp * 0.4));
      }
      return s;
    }

    case 'TOGGLE_SPEED':
      return { ...state, battleSpeed: state.battleSpeed === 1 ? 2 : 1 };

    default:
      return state;
  }
}
