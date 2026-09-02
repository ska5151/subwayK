/** 백팩 던전 — 회전·충돌 판정·시너지 스탯 계산 (전부 순수 함수, 리듀서·UI 공용) */

import type {
  GridCell,
  ItemCalc,
  ItemShape,
  PlacedItem,
  Rotation,
  RunResult,
  TotalStats,
} from './types';

export const COLS = 5;
export const ROWS = 5;
export const CELLS = COLS * ROWS;

/** 아이템 없이 시작하는 기본 체력 */
export const BASE_HP = 40;

/** 시작 가방 — 5x5 프레임의 중앙 3x3만 해금 */
export function initialUnlocked(): boolean[] {
  const arr = Array<boolean>(CELLS).fill(false);
  for (let y = 1; y <= 3; y++)
    for (let x = 1; x <= 3; x++) arr[y * COLS + x] = true;
  return arr;
}

/** 모양을 시계 방향 90도 회전 */
export function rotateShapeCW(shape: ItemShape): ItemShape {
  const rows = shape.length;
  const cols = shape[0].length;
  const out: number[][] = Array.from({ length: cols }, () =>
    Array<number>(rows).fill(0),
  );
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) out[c][rows - 1 - r] = shape[r][c];
  return out;
}

/** 회전 각도가 적용된 모양 */
export function shapeAt(shape: ItemShape, rotation: Rotation): ItemShape {
  let s = shape;
  for (let i = 0; i < rotation / 90; i++) s = rotateShapeCW(s);
  return s;
}

export function nextRotation(r: Rotation): Rotation {
  return ((r + 90) % 360) as Rotation;
}

/** 모양이 차지하는 절대 그리드 칸 목록 */
export function cellsOf(shape: ItemShape, origin: GridCell): GridCell[] {
  const cells: GridCell[] = [];
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c]) cells.push({ x: origin.x + c, y: origin.y + r });
  return cells;
}

/** 배치 아이템들의 점유 맵 — 칸 인덱스 → uid (빈 칸은 null) */
export function occupancyOf(
  placed: PlacedItem[],
  excludeUid?: number,
): (number | null)[] {
  const occ = Array<number | null>(CELLS).fill(null);
  for (const p of placed) {
    if (p.uid === excludeUid) continue;
    for (const c of cellsOf(shapeAt(p.def.shape, p.rotation), p.origin))
      occ[c.y * COLS + c.x] = p.uid;
  }
  return occ;
}

/**
 * 다중 칸 충돌 판정 — 모양의 모든 칸이 ① 가방 범위 안 ② 해금된 칸
 * ③ 다른 아이템과 겹치지 않아야 배치할 수 있다.
 */
export function canPlace(
  shape: ItemShape,
  origin: GridCell,
  unlocked: boolean[],
  occ: (number | null)[],
): boolean {
  for (const c of cellsOf(shape, origin)) {
    if (c.x < 0 || c.x >= COLS || c.y < 0 || c.y >= ROWS) return false;
    const idx = c.y * COLS + c.x;
    if (!unlocked[idx] || occ[idx] !== null) return false;
  }
  return true;
}

/** 어떤 아이템과 상하좌우로 맞닿은 다른 아이템 uid 집합 */
export function adjacentUids(
  item: PlacedItem,
  occ: (number | null)[],
): Set<number> {
  const out = new Set<number>();
  for (const c of cellsOf(shapeAt(item.def.shape, item.rotation), item.origin)) {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = c.x + dx;
      const y = c.y + dy;
      if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
      const uid = occ[y * COLS + x];
      if (uid !== null && uid !== item.uid) out.add(uid);
    }
  }
  return out;
}

/** 나침반 화살표의 방향 벡터 — 회전 0도는 위쪽 */
export function directionOf(rotation: Rotation): GridCell {
  switch (rotation) {
    case 0:
      return { x: 0, y: -1 };
    case 90:
      return { x: 1, y: 0 };
    case 180:
      return { x: 0, y: 1 };
    default:
      return { x: -1, y: 0 };
  }
}

/**
 * 시너지 스탯 계산 — 배치 상태에서 파생되는 종합 전투력.
 * 적용 순서(순서가 결과를 결정한다):
 *   ① 나침반: 앞 칸 아이템의 기본 스탯 ×2 (여러 개면 중첩)
 *   ② 숫돌: 인접 무기 공격 +2 (가산)
 *   ③ 악마의 단검: 인접 물약 회복 0
 *   ④ 마나석: 인접 연쇄 무기(지팡이) 공격 횟수 +1
 * 총 공격력은 아이템별 (공격력 × 공격 횟수)의 합.
 */
export function computeStats(placed: PlacedItem[]): TotalStats {
  const occ = occupancyOf(placed);
  const byUid = new Map<number, ItemCalc>();
  for (const p of placed) {
    byUid.set(p.uid, {
      uid: p.uid,
      atk: p.def.stats.atk ?? 0,
      def: p.def.stats.def ?? 0,
      heal: p.def.stats.heal ?? 0,
      maxHp: p.def.stats.maxHp ?? 0,
      hits: 1,
      buffed: false,
      cursed: false,
      providerActive: false,
    });
  }
  const byUidItem = new Map(placed.map((p) => [p.uid, p]));

  // ① 나침반 — 화살표 앞 칸의 아이템 기본 스탯 2배
  for (const p of placed) {
    if (p.def.effect !== 'COMPASS') continue;
    const anchor = cellsOf(shapeAt(p.def.shape, p.rotation), p.origin)[0];
    const dir = directionOf(p.rotation);
    const tx = anchor.x + dir.x;
    const ty = anchor.y + dir.y;
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) continue;
    const targetUid = occ[ty * COLS + tx];
    if (targetUid === null || targetUid === p.uid) continue;
    const t = byUid.get(targetUid);
    if (!t) continue;
    t.atk *= 2;
    t.def *= 2;
    t.heal *= 2;
    t.maxHp *= 2;
    t.buffed = true;
    const self = byUid.get(p.uid);
    if (self) self.providerActive = true;
  }

  // ② 숫돌 — 인접 무기 공격 +2
  for (const p of placed) {
    if (p.def.effect !== 'SHARPEN') continue;
    let hit = false;
    for (const uid of adjacentUids(p, occ)) {
      const other = byUidItem.get(uid);
      const calc = byUid.get(uid);
      if (!other || !calc || other.def.kind !== 'WEAPON') continue;
      calc.atk += 2;
      calc.buffed = true;
      hit = true;
    }
    const self = byUid.get(p.uid);
    if (self && hit) self.providerActive = true;
  }

  // ③ 악마의 단검 — 인접 물약 회복 봉인
  for (const p of placed) {
    if (p.def.effect !== 'CURSED') continue;
    for (const uid of adjacentUids(p, occ)) {
      const other = byUidItem.get(uid);
      const calc = byUid.get(uid);
      if (!other || !calc || other.def.kind !== 'POTION') continue;
      calc.heal = 0;
      calc.cursed = true;
      const self = byUid.get(p.uid);
      if (self) self.providerActive = true;
    }
  }

  // ④ 마나석 — 인접 지팡이 공격 횟수 +1
  for (const p of placed) {
    if (p.def.effect !== 'MANA') continue;
    let hit = false;
    for (const uid of adjacentUids(p, occ)) {
      const other = byUidItem.get(uid);
      const calc = byUid.get(uid);
      if (!other || !calc || !other.def.chain) continue;
      calc.hits += 1;
      calc.buffed = true;
      hit = true;
    }
    const self = byUid.get(p.uid);
    if (self && hit) self.providerActive = true;
  }

  let atk = 0;
  let def = 0;
  let heal = 0;
  let maxHp = 0;
  for (const c of byUid.values()) {
    atk += c.atk * c.hits;
    def += c.def;
    heal += c.heal;
    maxHp += c.maxHp;
  }
  return { atk, def, heal, maxHp, byUid };
}

/** 확장권으로 해제 가능한 칸 — 잠겨 있으면서 해금 칸과 맞닿은 칸 */
export function expandableCells(unlocked: boolean[]): Set<number> {
  const out = new Set<number>();
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const idx = y * COLS + x;
      if (unlocked[idx]) continue;
      const near =
        (x > 0 && unlocked[idx - 1]) ||
        (x < COLS - 1 && unlocked[idx + 1]) ||
        (y > 0 && unlocked[idx - COLS]) ||
        (y < ROWS - 1 && unlocked[idx + COLS]);
      if (near) out.add(idx);
    }
  }
  return out;
}

/* ── 결과 티어·공유 문구 ── */

export interface Tier {
  emoji: string;
  name: string;
}

export function tierFor(wavesCleared: number): Tier {
  if (wavesCleared <= 0) return { emoji: '🥔', name: '짐꾼 지망생' };
  if (wavesCleared <= 2) return { emoji: '🎒', name: '초보 모험가' };
  if (wavesCleared <= 4) return { emoji: '🗡️', name: '견습 용사' };
  if (wavesCleared <= 6) return { emoji: '⚔️', name: '던전 정복자' };
  if (wavesCleared <= 8) return { emoji: '🛡️', name: '백팩 마스터' };
  if (wavesCleared <= 11) return { emoji: '👑', name: '전설의 백팩 히어로' };
  return { emoji: '🐉', name: '가방 그 자체' };
}

export function backpackShareText(
  result: RunResult,
  bestWave: number,
  isNewBest: boolean,
): string {
  const tier = tierFor(result.wavesCleared);
  const lines = [
    '🎒 백팩 던전 — 인벤토리 로그라이크',
    `${tier.emoji} ${tier.name} · 웨이브 ${result.wavesCleared} 클리어`,
    `💥 누적 피해 ${result.totalDmg.toLocaleString()} · 🧰 아이템 ${result.itemCount}개`,
    `🗡️ 공격 ${result.atk} · 🛡️ 방어 ${result.def} · 🧪 회복 ${result.heal}/턴`,
    isNewBest
      ? '🏆 새로운 최고 기록!'
      : `🏆 최고 기록 웨이브 ${bestWave}`,
  ];
  return lines.join('\n');
}
