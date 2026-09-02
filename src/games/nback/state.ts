/**
 * 스피드 N-Back — useReducer 상태 머신
 *
 * phase 흐름: ready → playing(트라이얼 반복) → over. 자극 덱은 컴포넌트가
 * 생성해 START payload로 넘기고(리듀서 순수 유지), 타이머(점등·트라이얼
 * 종료)는 컴포넌트 useEffect가 잡고 TRIAL_END만 디스패치한다.
 *
 * 템포(interval) 변경은 전부 TRIAL_END에서만 일어난다 — 트라이얼 도중에
 * 바뀌면 진행 중인 타이머 이펙트가 리셋되어 점등이 꼬인다.
 */

import {
  FEVER_COMBO,
  buildOverResult,
  isTrialClean,
  judgeChannel,
  type Mode,
  type NLevel,
  type OverResult,
  type Trial,
  type TrialResult,
} from './logic';

export type Phase = 'ready' | 'playing' | 'over';

/** 기본 자극 간격 (ms) — 빠른 판정 연속으로 단축, 오답이면 복귀 */
export const BASE_INTERVAL = 1400;
export const MIN_INTERVAL = 800;
export const SPEED_STEP = 100;
/** '빠른 판정' 기준 반응속도 (ms) */
export const FAST_RT = 350;
/** 인터벌 단축에 필요한 연속 빠른 판정 수 */
export const FAST_STREAK_N = 3;
/** 이보다 빠른 입력은 물리적으로 불가능한 반응 — 이전 트라이얼의 잔여 입력으로 보고 무시 */
export const MIN_VALID_RT = 60;

export interface GameState {
  phase: Phase;
  mode: Mode;
  n: NLevel;
  deck: Trial[];
  /** 현재 트라이얼 인덱스 */
  idx: number;
  /** 현재 트라이얼의 자극 간격 (ms) */
  interval: number;
  fastStreak: number;
  combo: number;
  maxCombo: number;
  feverCount: number;
  /** 현재 트라이얼에서 누른 채널의 반응속도 (ms) — 안 눌렀으면 null */
  pressedPos: number | null;
  pressedColor: number | null;
  /** 누른 즉시 피드백용 — seq가 바뀔 때마다 효과음·플래시 */
  lastPress: { seq: number; channel: 'pos' | 'color'; ok: boolean } | null;
  /** 화면 쉐이크 트리거 (오경보·놓침) */
  shakeSeq: number;
  /** 놓침(MISS) 효과음 트리거 — 오경보 소리는 lastPress가 담당 */
  missSeq: number;
  /** 판정 대상 트라이얼의 결과 (앞의 N개 제외) */
  results: TrialResult[];
  result: OverResult | null;
}

export function initialState(): GameState {
  return {
    phase: 'ready',
    mode: 'single',
    n: 2,
    deck: [],
    idx: 0,
    interval: BASE_INTERVAL,
    fastStreak: 0,
    combo: 0,
    maxCombo: 0,
    feverCount: 0,
    pressedPos: null,
    pressedColor: null,
    lastPress: null,
    shakeSeq: 0,
    missSeq: 0,
    results: [],
    result: null,
  };
}

export type GameAction =
  | { type: 'SET_MODE'; mode: Mode }
  | { type: 'SET_N'; n: NLevel }
  | { type: 'START'; deck: Trial[] }
  | { type: 'PRESS'; channel: 'pos' | 'color'; rt: number }
  | { type: 'TRIAL_END' }
  | { type: 'RESTART' };

export function reducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'SET_MODE': {
      if (state.phase !== 'ready') return state;
      return { ...state, mode: action.mode };
    }

    case 'SET_N': {
      if (state.phase !== 'ready') return state;
      return { ...state, n: action.n };
    }

    case 'START': {
      if (state.phase !== 'ready') return state;
      return {
        ...initialState(),
        mode: state.mode,
        n: state.n,
        phase: 'playing',
        deck: action.deck,
      };
    }

    case 'PRESS': {
      const t = state.deck[state.idx];
      if (state.phase !== 'playing' || !t) return state;
      // 앞의 N개는 '기억' 구간 — 판정 대상이 아니다
      if (state.idx < state.n) return state;
      if (action.channel === 'color' && state.mode !== 'dual') return state;
      if (action.rt < MIN_VALID_RT) return state;
      // 같은 채널 중복 입력 무시
      if (action.channel === 'pos' ? state.pressedPos !== null : state.pressedColor !== null) {
        return state;
      }
      const ok = action.channel === 'pos' ? t.posMatch : t.colorMatch;
      return {
        ...state,
        pressedPos: action.channel === 'pos' ? action.rt : state.pressedPos,
        pressedColor:
          action.channel === 'color' ? action.rt : state.pressedColor,
        lastPress: {
          seq: (state.lastPress?.seq ?? 0) + 1,
          channel: action.channel,
          ok,
        },
        // 오경보는 누른 즉시 콤보가 깨진다 (쉐이크 동반) — 템포 복귀는 TRIAL_END에서
        combo: ok ? state.combo : 0,
        shakeSeq: ok ? state.shakeSeq : state.shakeSeq + 1,
      };
    }

    case 'TRIAL_END': {
      const t = state.deck[state.idx];
      if (state.phase !== 'playing' || !t) return state;

      let s: GameState = {
        ...state,
        pressedPos: null,
        pressedColor: null,
      };

      if (state.idx >= state.n) {
        const pos = judgeChannel(t.posMatch, state.pressedPos);
        const color =
          state.mode === 'dual'
            ? judgeChannel(t.colorMatch, state.pressedColor)
            : null;
        const tr: TrialResult = { pos, color };
        const channels = [pos, ...(color ? [color] : [])];
        s.results = [...state.results, tr];

        if (isTrialClean(tr)) {
          const combo = state.combo + 1;
          s.combo = combo;
          s.maxCombo = Math.max(state.maxCombo, combo);
          // 정확히 피버 콤보에 '도달'하는 순간만 보너스 1회
          if (combo === FEVER_COMBO) s.feverCount = state.feverCount + 1;
          // 빠른 판정 연속 → 템포 가속. CR만 있는 트라이얼(입력 없음)은 유지
          const hits = channels.filter((c) => c.verdict === 'HIT');
          if (hits.length > 0) {
            const allFast = hits.every((c) => (c.rt ?? Infinity) <= FAST_RT);
            s.fastStreak = allFast ? state.fastStreak + 1 : 0;
            if (s.fastStreak >= FAST_STREAK_N) {
              s.interval = Math.max(MIN_INTERVAL, state.interval - SPEED_STEP);
              s.fastStreak = 0;
            }
          }
        } else {
          // 오답 — 콤보·가속 모두 원점 (강한 긴장감)
          s.combo = 0;
          s.fastStreak = 0;
          s.interval = BASE_INTERVAL;
          const missed = channels.some((c) => c.verdict === 'MISS');
          const falseAlarm = channels.some((c) => c.verdict === 'FALSE_ALARM');
          if (missed) {
            s.missSeq = state.missSeq + 1;
            // 오경보 쉐이크는 PRESS에서 이미 — 놓침만 있으면 여기서
            if (!falseAlarm) s.shakeSeq = state.shakeSeq + 1;
          }
        }
      }

      const nextIdx = state.idx + 1;
      if (nextIdx >= state.deck.length) {
        s = {
          ...s,
          phase: 'over',
          result: buildOverResult(s.results, s.maxCombo, s.feverCount),
        };
      } else {
        s.idx = nextIdx;
      }
      return s;
    }

    case 'RESTART': {
      return { ...initialState(), mode: state.mode, n: state.n };
    }
  }
}
