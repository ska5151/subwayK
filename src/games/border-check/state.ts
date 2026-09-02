/**
 * 국경 검문소 — useReducer 상태 머신
 *
 * phase 흐름: ready → briefing → inspect ⇄ (feedback) → daydone → briefing …
 * → over (5일 완주 또는 경고 3장 해고). 방문자 생성처럼 랜덤이 필요한 값은
 * 액션 payload로 받아 리듀서를 순수하게 유지한다.
 */

import {
  DAY_SPECS,
  LAST_DAY,
  RULE_FOR_FLAW,
  gameDateFor,
  rulesForDay,
  type DocId,
  type Rule,
  type Visitor,
} from './data';

export type Phase = 'ready' | 'briefing' | 'inspect' | 'daydone' | 'over';

export interface Feedback {
  kind: 'correct' | 'partial' | 'wrong' | 'bribe';
  /** 찍힌 도장 — 승인/거부 스탬프 표시용 */
  stamp: 'approve' | 'deny';
  title: string;
  detail: string;
  pay: number;
}

export type EndingKey = 'fired' | 'model' | 'honest' | 'shady' | 'corrupt';

export const ENDINGS: Record<EndingKey, { emoji: string; title: string; desc: string }> = {
  fired: {
    emoji: '😨',
    title: '해고 통보',
    desc: '경고장 3장 누적 — 국경관리청에서 해고되었습니다',
  },
  model: {
    emoji: '🏅',
    title: '모범 검사관',
    desc: '경고도 뇌물도 없는 완벽한 근무! 특별 보너스 지급',
  },
  honest: {
    emoji: '🎖️',
    title: '성실 검사관',
    desc: '뇌물 한 푼 받지 않고 5일 근무를 마쳤습니다',
  },
  shady: {
    emoji: '🤫',
    title: '수상한 검사관',
    desc: '몇 번의 은밀한 거래… 아무도 모르겠죠?',
  },
  corrupt: {
    emoji: '🕶️',
    title: '부패 검사관',
    desc: '주머니는 두둑하지만, 소문이 돌기 시작합니다…',
  },
};

export interface OverResult {
  ending: EndingKey;
  fired: boolean;
  /** 근무한 일수 (해고 시 해고된 날) */
  days: number;
  processed: number;
  correct: number;
  /** 정답률 (0~100 정수) — 뇌물 승인은 정답에 안 들어간다 */
  accuracy: number;
  maxCombo: number;
  warnings: number;
  bribes: number;
  bribeMoney: number;
  bonus: number;
  /** 정식 급여 (뇌물 제외, 보너스 포함) — 최고 기록 비교 기준 */
  salary: number;
}

export interface DailyStat {
  processed: number;
  correct: number;
  warnings: number;
  /** 오늘 수입 (뇌물 포함) */
  pay: number;
}

export interface GameState {
  phase: Phase;
  day: number;
  gameDate: string;
  rules: Rule[];
  newRuleIds: string[];
  /** 남은 근무 시간 (초) — 0이 되면 지금 방문자까지만 심사 */
  timeLeft: number;
  visitor: Visitor | null;
  /** 대기 중인 방문자 (실루엣 표시 + 다음 방문자 공급) */
  queue: Visitor[];
  selectedDocId: DocId | null;
  denyOpen: boolean;
  feedback: Feedback | null;
  /** 총 소지금 (급여 + 뇌물) */
  money: number;
  /** 정식 급여 (뇌물 제외) */
  salary: number;
  bribeMoney: number;
  combo: number;
  maxCombo: number;
  warnings: number;
  processed: number;
  correct: number;
  bribes: number;
  daily: DailyStat;
  result: OverResult | null;
}

export const PAY_BASE = 5;
export const PAY_PARTIAL = 3;
export const COMBO_BONUS_CAP = 5;
export const MAX_WARNINGS = 3;
export const PERFECT_BONUS = 50;

const emptyDaily = (): DailyStat => ({ processed: 0, correct: 0, warnings: 0, pay: 0 });

export function initialState(): GameState {
  return {
    phase: 'ready',
    day: 1,
    gameDate: gameDateFor(1),
    rules: rulesForDay(1),
    newRuleIds: DAY_SPECS[0].newRuleIds,
    timeLeft: DAY_SPECS[0].duration,
    visitor: null,
    queue: [],
    selectedDocId: null,
    denyOpen: false,
    feedback: null,
    money: 0,
    salary: 0,
    bribeMoney: 0,
    combo: 0,
    maxCombo: 0,
    warnings: 0,
    processed: 0,
    correct: 0,
    bribes: 0,
    daily: emptyDaily(),
    result: null,
  };
}

export type GameAction =
  | { type: 'BRIEFING' }
  | { type: 'START_DAY'; queue: Visitor[] }
  | { type: 'TICK'; dt: number }
  | { type: 'SELECT_DOCUMENT'; documentId: DocId }
  | { type: 'APPROVE' }
  | { type: 'OPEN_DENY' }
  | { type: 'CLOSE_DENY' }
  | { type: 'DENY'; reason: string }
  | { type: 'ACCEPT_BRIBE' }
  | { type: 'SUBMIT_DECISION'; fresh: Visitor }
  | { type: 'END_DAY' }
  | { type: 'RESTART' };

function buildResult(s: GameState, fired: boolean): OverResult {
  const bonus = !fired && s.bribes === 0 && s.warnings === 0 ? PERFECT_BONUS : 0;
  const ending: EndingKey = fired
    ? 'fired'
    : s.bribes === 0 && s.warnings === 0
      ? 'model'
      : s.bribes === 0
        ? 'honest'
        : s.bribes <= 2
          ? 'shady'
          : 'corrupt';
  return {
    ending,
    fired,
    days: s.day,
    processed: s.processed,
    correct: s.correct,
    accuracy: s.processed > 0 ? Math.round((s.correct / s.processed) * 100) : 100,
    maxCombo: s.maxCombo,
    warnings: s.warnings,
    bribes: s.bribes,
    bribeMoney: s.bribeMoney,
    bonus,
    salary: s.salary + bonus,
  };
}

/** 정답 급여 — 기본 + 연속 정답 보너스 (최대 +5) */
const payFor = (combo: number) => PAY_BASE + Math.min(combo, COMBO_BONUS_CAP);

export function reducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'BRIEFING': {
      if (state.phase !== 'ready') return state;
      return { ...state, phase: 'briefing' };
    }

    case 'START_DAY': {
      if (state.phase !== 'briefing') return state;
      const [first, ...rest] = action.queue;
      return {
        ...state,
        phase: 'inspect',
        timeLeft: DAY_SPECS[state.day - 1].duration,
        visitor: first,
        queue: rest,
        selectedDocId: 'passport',
        denyOpen: false,
        feedback: null,
        daily: emptyDaily(),
      };
    }

    case 'TICK': {
      if (state.phase !== 'inspect' || state.feedback || state.denyOpen) return state;
      return { ...state, timeLeft: Math.max(0, state.timeLeft - action.dt) };
    }

    case 'SELECT_DOCUMENT': {
      return { ...state, selectedDocId: action.documentId };
    }

    case 'OPEN_DENY': {
      if (state.phase !== 'inspect' || !state.visitor || state.feedback) return state;
      return { ...state, denyOpen: true };
    }

    case 'CLOSE_DENY': {
      return { ...state, denyOpen: false };
    }

    case 'APPROVE': {
      const v = state.visitor;
      if (state.phase !== 'inspect' || !v || state.feedback) return state;
      if (!v.flaw) {
        const pay = payFor(state.combo);
        const combo = state.combo + 1;
        return {
          ...state,
          combo,
          maxCombo: Math.max(state.maxCombo, combo),
          money: state.money + pay,
          salary: state.salary + pay,
          processed: state.processed + 1,
          correct: state.correct + 1,
          daily: {
            ...state.daily,
            processed: state.daily.processed + 1,
            correct: state.daily.correct + 1,
            pay: state.daily.pay + pay,
          },
          feedback: {
            kind: 'correct',
            stamp: 'approve',
            title: '정확한 판정!',
            detail: '서류에 문제가 없었습니다',
            pay,
          },
        };
      }
      return {
        ...state,
        combo: 0,
        warnings: state.warnings + 1,
        processed: state.processed + 1,
        daily: {
          ...state.daily,
          processed: state.daily.processed + 1,
          warnings: state.daily.warnings + 1,
        },
        feedback: {
          kind: 'wrong',
          stamp: 'approve',
          title: '⚠️ 경고장 발부',
          detail: v.flawText,
          pay: 0,
        },
      };
    }

    case 'DENY': {
      const v = state.visitor;
      if (state.phase !== 'inspect' || !v || state.feedback) return state;
      // 문제 없는 방문자를 거부 — 사유가 무엇이든 오판
      if (!v.flaw) {
        return {
          ...state,
          denyOpen: false,
          combo: 0,
          warnings: state.warnings + 1,
          processed: state.processed + 1,
          daily: {
            ...state.daily,
            processed: state.daily.processed + 1,
            warnings: state.daily.warnings + 1,
          },
          feedback: {
            kind: 'wrong',
            stamp: 'deny',
            title: '⚠️ 경고장 발부',
            detail: '서류에 아무 문제가 없었습니다 — 정당한 사유 없는 거부',
            pay: 0,
          },
        };
      }
      // 정확한 사유로 거부 — 만점
      if (RULE_FOR_FLAW[v.flaw] === action.reason) {
        const pay = payFor(state.combo);
        const combo = state.combo + 1;
        return {
          ...state,
          denyOpen: false,
          combo,
          maxCombo: Math.max(state.maxCombo, combo),
          money: state.money + pay,
          salary: state.salary + pay,
          processed: state.processed + 1,
          correct: state.correct + 1,
          daily: {
            ...state.daily,
            processed: state.daily.processed + 1,
            correct: state.daily.correct + 1,
            pay: state.daily.pay + pay,
          },
          feedback: {
            kind: 'correct',
            stamp: 'deny',
            title: '정확한 판정!',
            detail: v.flawText,
            pay,
          },
        };
      }
      // 거부는 맞지만 사유가 틀림 — 급여 절반, 경고는 없음
      return {
        ...state,
        denyOpen: false,
        combo: 0,
        money: state.money + PAY_PARTIAL,
        salary: state.salary + PAY_PARTIAL,
        processed: state.processed + 1,
        correct: state.correct + 1,
        daily: {
          ...state.daily,
          processed: state.daily.processed + 1,
          correct: state.daily.correct + 1,
          pay: state.daily.pay + PAY_PARTIAL,
        },
        feedback: {
          kind: 'partial',
          stamp: 'deny',
          title: '거부는 맞지만, 사유가 달라요',
          detail: `실제 문제: ${v.flawText}`,
          pay: PAY_PARTIAL,
        },
      };
    }

    case 'ACCEPT_BRIBE': {
      const v = state.visitor;
      if (state.phase !== 'inspect' || !v || v.bribe <= 0 || state.feedback) {
        return state;
      }
      return {
        ...state,
        denyOpen: false,
        combo: 0,
        money: state.money + v.bribe,
        bribeMoney: state.bribeMoney + v.bribe,
        bribes: state.bribes + 1,
        processed: state.processed + 1,
        daily: {
          ...state.daily,
          processed: state.daily.processed + 1,
          pay: state.daily.pay + v.bribe,
        },
        feedback: {
          kind: 'bribe',
          stamp: 'approve',
          title: '💰 뇌물 수령',
          detail: `₩${v.bribe}을 챙기고 도장을 찍었다… 아무도 못 봤겠지`,
          pay: v.bribe,
        },
      };
    }

    case 'SUBMIT_DECISION': {
      if (!state.feedback) return state;
      if (state.warnings >= MAX_WARNINGS) {
        return {
          ...state,
          feedback: null,
          denyOpen: false,
          visitor: null,
          phase: 'over',
          result: buildResult(state, true),
        };
      }
      if (state.timeLeft <= 0) {
        return { ...state, feedback: null, denyOpen: false, visitor: null, phase: 'daydone' };
      }
      const [next, ...rest] = state.queue;
      return {
        ...state,
        feedback: null,
        denyOpen: false,
        visitor: next,
        queue: [...rest, action.fresh],
        selectedDocId: 'passport',
      };
    }

    case 'END_DAY': {
      if (state.phase !== 'daydone') return state;
      if (state.day >= LAST_DAY) {
        const result = buildResult(state, false);
        return {
          ...state,
          phase: 'over',
          result,
          money: state.money + result.bonus,
          salary: state.salary + result.bonus,
        };
      }
      const day = state.day + 1;
      return {
        ...state,
        day,
        phase: 'briefing',
        gameDate: gameDateFor(day),
        rules: rulesForDay(day),
        newRuleIds: DAY_SPECS[day - 1].newRuleIds,
        timeLeft: DAY_SPECS[day - 1].duration,
        visitor: null,
        queue: [],
      };
    }

    case 'RESTART': {
      return initialState();
    }
  }
}
