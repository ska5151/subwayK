/**
 * 스피드 N-Back — 순수 게임 로직 (덱 생성·판정·점수·티어·공유 텍스트)
 *
 * "지금 켜진 타일이 N번 전과 같은가?"를 판별하는 작업 기억력 게임.
 * 리듀서(state.ts)와 검증 스크립트가 함께 쓰도록 전부 순수 함수로 둔다.
 */

export type Mode = 'single' | 'dual';
export type NLevel = 1 | 2 | 3;

/** 채널(위치/색상) 판정 결과 */
export type Verdict = 'HIT' | 'MISS' | 'FALSE_ALARM' | 'CORRECT_REJECTION';

/** 판정 대상 트라이얼 수 — 전체 트라이얼은 N + 이 값 */
export const JUDGED_TRIALS = 20;
/** N번 전과 일치하는 자극 비율 — 확률이 아니라 개수를 정확히 강제한다 */
export const MATCH_RATE = 0.35;
/** 피버 발동 콤보 (도달할 때마다 보너스 1회) */
export const FEVER_COMBO = 10;
export const FEVER_BONUS = 300;

export const GRID_SIZE = 9;

/** 듀얼 모드 타일 색 — 이름과 네온 hex */
export const TILE_COLORS = [
  { name: '블루', hex: '#38bdf8' },
  { name: '퍼플', hex: '#a78bfa' },
  { name: '에메랄드', hex: '#34d399' },
] as const;

/** 싱글 모드 고정 타일 색 */
export const SINGLE_COLOR = '#22d3ee';

export interface Trial {
  /** 점등 위치 (0~8) */
  pos: number;
  /** 타일 색 (TILE_COLORS 인덱스) — 싱글 모드에선 판정에 안 쓴다 */
  color: number;
  /** N번 전과 위치 일치 여부 (i < N이면 false) */
  posMatch: boolean;
  colorMatch: boolean;
}

export interface ChannelResult {
  verdict: Verdict;
  /** HIT/FALSE_ALARM일 때의 반응속도 (ms) */
  rt: number | null;
}

export interface TrialResult {
  pos: ChannelResult;
  /** 듀얼 모드에만 존재 */
  color: ChannelResult | null;
}

const randInt = (n: number) => Math.floor(Math.random() * n);

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 0..count-1 중 exclude를 제외하고 랜덤 선택 */
function randExcluding(count: number, exclude: number): number {
  const v = randInt(count - 1);
  return v >= exclude ? v + 1 : v;
}

/**
 * 자극 덱 생성 — 판정 대상 트라이얼 중 정확히 round(35%)개가 'N번 전과
 * 일치'하도록 강제 배치한다(완전 랜덤이면 운에 따라 3~11개로 널뛰어서
 * 점수·티어가 불공정해진다). 불일치 자극은 N번 전 값을 제외하고 뽑아
 * 우연한 일치가 절대 없게 한다. 위치·색상 채널은 서로 독립.
 */
export function buildDeck(n: NLevel): Trial[] {
  const total = n + JUDGED_TRIALS;
  const matchCount = Math.round(JUDGED_TRIALS * MATCH_RATE);

  const pickMatchSet = () => {
    const judged = shuffle(
      Array.from({ length: JUDGED_TRIALS }, (_, k) => n + k),
    );
    return new Set(judged.slice(0, matchCount));
  };
  const posMatchAt = pickMatchSet();
  const colorMatchAt = pickMatchSet();

  const deck: Trial[] = [];
  for (let i = 0; i < total; i++) {
    if (i < n) {
      deck.push({
        pos: randInt(GRID_SIZE),
        color: randInt(TILE_COLORS.length),
        posMatch: false,
        colorMatch: false,
      });
      continue;
    }
    const prev = deck[i - n];
    const posMatch = posMatchAt.has(i);
    const colorMatch = colorMatchAt.has(i);
    deck.push({
      pos: posMatch ? prev.pos : randExcluding(GRID_SIZE, prev.pos),
      color: colorMatch
        ? prev.color
        : randExcluding(TILE_COLORS.length, prev.color),
      posMatch,
      colorMatch,
    });
  }
  return deck;
}

/** 한 채널 판정 — 눌렀으면(rt 있음) HIT/오경보, 안 눌렀으면 놓침/올바른 무시 */
export function judgeChannel(match: boolean, rt: number | null): ChannelResult {
  if (rt !== null) return { verdict: match ? 'HIT' : 'FALSE_ALARM', rt };
  return { verdict: match ? 'MISS' : 'CORRECT_REJECTION', rt: null };
}

/** 트라이얼의 모든 채널이 정답(HIT/올바른 무시)인가 — 콤보 판정 기준 */
export function isTrialClean(r: TrialResult): boolean {
  const chans = [r.pos, ...(r.color ? [r.color] : [])];
  return chans.every(
    (c) => c.verdict === 'HIT' || c.verdict === 'CORRECT_REJECTION',
  );
}

/** 텍스트 공유용 트라이얼 대표 판정 — 나쁜 판정(오경보>놓침)이 우선 */
export function trialVerdict(r: TrialResult): Verdict {
  const chans = [r.pos, ...(r.color ? [r.color] : [])];
  if (chans.some((c) => c.verdict === 'FALSE_ALARM')) return 'FALSE_ALARM';
  if (chans.some((c) => c.verdict === 'MISS')) return 'MISS';
  if (chans.some((c) => c.verdict === 'HIT')) return 'HIT';
  return 'CORRECT_REJECTION';
}

export interface Tier {
  emoji: string;
  name: string;
}

/**
 * 점수 → 두뇌 티어. 컷은 시뮬레이션으로 잡았다: 아무것도 안 누르면(정답률
 * 65%) 어느 조합에서도 언랭크에 머물고, 만점 근처(정확 100% + 평균 반응
 * 400ms 이하 + 풀콤보)만 사이버 브레인에 닿는다.
 */
export function tierFor(score: number): Tier {
  if (score >= 11600) return { emoji: '⚡', name: '사이버 브레인' };
  if (score >= 10600) return { emoji: '💎', name: '마스터 뉴런' };
  if (score >= 9600) return { emoji: '🥇', name: '골드 뉴런' };
  if (score >= 8300) return { emoji: '🥈', name: '실버 뉴런' };
  if (score >= 7500) return { emoji: '🥉', name: '브론즈 뉴런' };
  return { emoji: '🥚', name: '미각성 뉴런' };
}

export interface OverResult {
  score: number;
  tier: Tier;
  /** 정답률 (0~100 정수) */
  accuracy: number;
  /** HIT 평균 반응속도 (ms) — HIT이 없으면 null */
  avgRt: number | null;
  maxCombo: number;
  feverCount: number;
  counts: { hit: number; miss: number; fa: number; cr: number };
  /** 트라이얼 대표 판정 (텍스트 공유용, 판정 대상만) */
  verdicts: Verdict[];
  /** 카드용 채널별 판정 행 */
  posRow: Verdict[];
  colorRow: Verdict[] | null;
}

/**
 * 최종 결과 계산 — 종합 인지 지수:
 * 정확도% × 100 + max(0, 1000 − 평균반응속도ms) + 최대콤보 × 50 + 피버 보너스
 */
export function buildOverResult(
  results: TrialResult[],
  maxCombo: number,
  feverCount: number,
): OverResult {
  const channels = results.flatMap((r) => [r.pos, ...(r.color ? [r.color] : [])]);
  const counts = { hit: 0, miss: 0, fa: 0, cr: 0 };
  const rts: number[] = [];
  for (const c of channels) {
    if (c.verdict === 'HIT') {
      counts.hit++;
      if (c.rt !== null) rts.push(c.rt);
    } else if (c.verdict === 'MISS') counts.miss++;
    else if (c.verdict === 'FALSE_ALARM') counts.fa++;
    else counts.cr++;
  }
  const accuracy =
    channels.length > 0
      ? ((counts.hit + counts.cr) / channels.length) * 100
      : 0;
  const avgRt =
    rts.length > 0
      ? Math.round(rts.reduce((a, b) => a + b, 0) / rts.length)
      : null;
  const score =
    Math.round(accuracy * 100) +
    (avgRt !== null ? Math.max(0, 1000 - avgRt) : 0) +
    maxCombo * 50 +
    feverCount * FEVER_BONUS;

  return {
    score,
    tier: tierFor(score),
    accuracy: Math.round(accuracy),
    avgRt,
    maxCombo,
    feverCount,
    counts,
    verdicts: results.map(trialVerdict),
    posRow: results.map((r) => r.pos.verdict),
    colorRow: results.every((r) => r.color)
      ? results.map((r) => r.color!.verdict)
      : null,
  };
}

const VERDICT_EMOJI: Record<Verdict, string> = {
  HIT: '🟩',
  CORRECT_REJECTION: '⬛',
  FALSE_ALARM: '🟥',
  MISS: '🟧',
};

/** 워들 스타일 클립보드 공유 텍스트 — 판정 이력을 이모지 그리드로 */
export function nbackShareText(
  n: NLevel,
  mode: Mode,
  r: OverResult,
  isNewBest: boolean,
): string {
  // 이모지 10개씩 줄바꿈 (문자열 인덱싱은 서로게이트 페어를 깨므로 배열로 자른다)
  const cells = r.verdicts.map((v) => VERDICT_EMOJI[v]);
  const lines: string[] = [];
  for (let i = 0; i < cells.length; i += 10) {
    lines.push(cells.slice(i, i + 10).join(''));
  }
  const grid = lines.join('\n');
  const modeText = mode === 'dual' ? ' 듀얼' : '';
  const best = isNewBest ? ' 🏆신기록!' : '';
  return (
    `🧠 스피드 ${n}-Back${modeText} 결과${best}\n` +
    `등급: ${r.tier.emoji} ${r.tier.name} | 점수: ${r.score.toLocaleString()}점\n` +
    `정확도 ${r.accuracy}% · 평균 반응 ${r.avgRt !== null ? `${r.avgRt}ms` : '—'} · 🔥x${r.maxCombo}\n\n` +
    grid
  );
}
