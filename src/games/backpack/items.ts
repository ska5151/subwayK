/** 백팩 던전 — 아이템 카탈로그·적 생성·보상 선택지 (랜덤 생성은 컴포넌트에서 호출해 payload로 전달) */

import type { Enemy, ItemDef, Offer } from './types';

/* 칸 배경색 — 종류별 파스텔 (DOM·캔버스 결과 카드 공용) */
const C_WEAPON = '#fecdd3'; // rose-200
const C_ARMOR = '#bae6fd'; // sky-200
const C_POTION = '#bbf7d0'; // green-200
const C_ACC = '#fde68a'; // amber-200
const C_CURSED = '#ddd6fe'; // violet-200

/**
 * 아이템 카탈로그. shape는 회전 0도 기준 — [[1,0],[1,1]]은 ㄴ자.
 * 스탯 수치는 웨이브별 적 성장(makeEnemy)과 맞물려 있으니 함께 조절할 것.
 */
export const ITEMS: ItemDef[] = [
  // ── 무기 ──
  {
    id: 'dagger',
    name: '단검',
    emoji: '🔪',
    kind: 'WEAPON',
    shape: [[1]],
    stats: { atk: 4 },
    desc: '작고 가벼운 기본 무기 (공격 +4)',
    color: C_WEAPON,
    tier: 1,
  },
  {
    id: 'sword',
    name: '장검',
    emoji: '🗡️',
    kind: 'WEAPON',
    shape: [[1], [1]],
    stats: { atk: 8 },
    desc: '두 칸짜리 믿음직한 검 (공격 +8)',
    color: C_WEAPON,
    tier: 1,
  },
  {
    id: 'axe',
    name: '전투 도끼',
    emoji: '🪓',
    kind: 'WEAPON',
    shape: [
      [1, 0],
      [1, 1],
    ],
    stats: { atk: 11 },
    desc: 'ㄴ자 모양의 묵직한 도끼 (공격 +11)',
    color: C_WEAPON,
    tier: 2,
  },
  {
    id: 'greatsword',
    name: '대검',
    emoji: '⚔️',
    kind: 'WEAPON',
    shape: [[1], [1], [1]],
    stats: { atk: 14 },
    desc: '세 칸을 차지하는 거대한 검 (공격 +14)',
    color: C_WEAPON,
    tier: 2,
  },
  {
    id: 'bow',
    name: '요정의 활',
    emoji: '🏹',
    kind: 'WEAPON',
    shape: [
      [1, 1, 1],
      [0, 1, 0],
    ],
    stats: { atk: 16 },
    desc: 'ㅜ자 모양의 큰 활 (공격 +16)',
    color: C_WEAPON,
    tier: 2,
  },
  {
    id: 'staff',
    name: '뇌전 지팡이',
    emoji: '🔱',
    kind: 'WEAPON',
    shape: [[1], [1]],
    stats: { atk: 7 },
    chain: true,
    desc: '⚡ 인접한 마나석 1개당 턴마다 1회 더 공격!',
    color: C_WEAPON,
    tier: 2,
  },
  {
    id: 'dragonblade',
    name: '용의 검',
    emoji: '🐉',
    kind: 'WEAPON',
    shape: [
      [0, 1],
      [1, 1],
      [1, 0],
    ],
    stats: { atk: 22 },
    desc: 'S자로 굽이치는 전설의 검 (공격 +22)',
    color: C_WEAPON,
    tier: 3,
  },
  {
    id: 'demon-dagger',
    name: '악마의 단검',
    emoji: '😈',
    kind: 'WEAPON',
    shape: [[1]],
    stats: { atk: 15 },
    effect: 'CURSED',
    desc: '💀 공격 +15! 하지만 인접 물약의 회복이 0이 된다',
    color: C_CURSED,
    tier: 3,
  },

  // ── 방어구 ──
  {
    id: 'cap',
    name: '가죽 모자',
    emoji: '🧢',
    kind: 'ARMOR',
    shape: [[1]],
    stats: { def: 2 },
    desc: '없는 것보단 나은 모자 (방어 +2)',
    color: C_ARMOR,
    tier: 1,
  },
  {
    id: 'wood-shield',
    name: '나무 방패',
    emoji: '🛡️',
    kind: 'ARMOR',
    shape: [
      [1, 1],
      [1, 1],
    ],
    stats: { def: 6 },
    desc: 'ㅁ자로 든든한 방패 (방어 +6)',
    color: C_ARMOR,
    tier: 1,
  },
  {
    id: 'iron-armor',
    name: '강철 갑옷',
    emoji: '🦺',
    kind: 'ARMOR',
    shape: [
      [0, 1, 0],
      [1, 1, 1],
    ],
    stats: { def: 10 },
    desc: 'ㅗ자 모양의 갑옷 (방어 +10)',
    color: C_ARMOR,
    tier: 2,
  },
  {
    id: 'rune-shield',
    name: '룬 방패',
    emoji: '🔰',
    kind: 'ARMOR',
    shape: [
      [1, 1],
      [1, 1],
    ],
    stats: { def: 12, maxHp: 10 },
    desc: '고대 룬이 새겨진 방패 (방어 +12, 체력 +10)',
    color: C_ARMOR,
    tier: 3,
  },

  // ── 물약 ──
  {
    id: 'potion',
    name: '회복 물약',
    emoji: '🧪',
    kind: 'POTION',
    shape: [[1]],
    stats: { heal: 2 },
    desc: '턴마다 체력 2 회복',
    color: C_POTION,
    tier: 1,
  },
  {
    id: 'holy-water',
    name: '성수',
    emoji: '⚗️',
    kind: 'POTION',
    shape: [[1], [1]],
    stats: { heal: 4 },
    desc: '턴마다 체력 4 회복',
    color: C_POTION,
    tier: 2,
  },
  {
    id: 'grail',
    name: '생명의 성배',
    emoji: '🏆',
    kind: 'POTION',
    shape: [[1]],
    stats: { heal: 3, maxHp: 8 },
    desc: '턴마다 3 회복 + 최대 체력 +8',
    color: C_POTION,
    tier: 3,
  },

  // ── 장신구 (시너지 제공자) ──
  {
    id: 'whetstone',
    name: '숫돌',
    emoji: '⚒️',
    kind: 'ACCESSORY',
    shape: [[1]],
    stats: {},
    effect: 'SHARPEN',
    desc: '✨ 인접한(상하좌우) 무기의 공격 +2',
    color: C_ACC,
    tier: 1,
  },
  {
    id: 'mana-stone',
    name: '마나석',
    emoji: '🔮',
    kind: 'ACCESSORY',
    shape: [[1]],
    stats: {},
    effect: 'MANA',
    desc: '⚡ 인접한 지팡이가 턴마다 1회 더 공격',
    color: C_ACC,
    tier: 2,
  },
  {
    id: 'compass',
    name: '마법 나침반',
    emoji: '🧭',
    kind: 'ACCESSORY',
    shape: [[1]],
    stats: {},
    effect: 'COMPASS',
    desc: '🎯 화살표 방향 앞 칸 아이템의 기본 스탯 2배 (탭해서 회전)',
    color: C_ACC,
    tier: 2,
  },
  {
    id: 'heart-amulet',
    name: '하트 목걸이',
    emoji: '📿',
    kind: 'ACCESSORY',
    shape: [[1]],
    stats: { maxHp: 12 },
    desc: '최대 체력 +12',
    color: C_ACC,
    tier: 2,
  },
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

export function itemById(id: string): ItemDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown item: ${id}`);
  return def;
}

/** 새 모험의 시작 아이템 (스태시에 담겨 시작) */
export const STARTER_IDS = ['dagger', 'cap', 'potion'];

/* ── 적 ── */

const ENEMIES: Enemy[] = [
  { name: '초록 슬라임', emoji: '🟢', hp: 14, atk: 3 },
  { name: '동굴 박쥐', emoji: '🦇', hp: 26, atk: 5 },
  { name: '성난 멧돼지', emoji: '🐗', hp: 42, atk: 7 },
  { name: '해골 병사', emoji: '💀', hp: 58, atk: 9 },
  { name: '좀비 기사', emoji: '🧟', hp: 78, atk: 11 },
  { name: '늑대인간', emoji: '🐺', hp: 98, atk: 14 },
  { name: '흑마법사', emoji: '🧙', hp: 120, atk: 17 },
  { name: '새끼 드래곤', emoji: '🐲', hp: 145, atk: 20 },
];

const NIGHTMARE_PREFIX = ['심연의', '악몽의', '칠흑의', '광란의', '불멸의'];

/** 웨이브별 적 생성 — 8웨이브 이후는 강화 변형이 무한히 이어진다 */
export function makeEnemy(wave: number): Enemy {
  const base = ENEMIES[Math.min(wave, ENEMIES.length) - 1];
  if (wave <= ENEMIES.length) return { ...base };
  const over = wave - ENEMIES.length;
  const prefix =
    NIGHTMARE_PREFIX[Math.floor(Math.random() * NIGHTMARE_PREFIX.length)];
  return {
    name: `${prefix} ${base.name}`,
    emoji: base.emoji,
    hp: base.hp + over * 32,
    atk: base.atk + Math.round(over * 3.5),
  };
}

/* ── 보상 선택지 ── */

/** 웨이브에 따라 등장 가능한 최고 티어 */
function tierCap(wave: number): 1 | 2 | 3 {
  if (wave <= 2) return 1;
  if (wave <= 5) return 2;
  return 3;
}

function pickWeightedItem(wave: number, excludeIds: Set<string>): ItemDef {
  const cap = tierCap(wave);
  const pool: ItemDef[] = [];
  for (const it of ITEMS) {
    if (it.tier > cap || excludeIds.has(it.id)) continue;
    // 현재 최고 티어 아이템이 더 자주 나오도록 가중치 3배
    const weight = it.tier === cap ? 3 : 1;
    for (let i = 0; i < weight; i++) pool.push(it);
  }
  return pool[Math.floor(Math.random() * pool.length)] ?? ITEMS[0];
}

/**
 * 전투 승리 보상 3택1 생성.
 * 잠긴 칸이 남았으면 절반 확률로 '가방 확장'이, 체력이 낮으면 '회복'이 끼어든다.
 */
export function makeOffers(
  wave: number,
  hpRatio: number,
  lockedLeft: number,
): Offer[] {
  const offers: Offer[] = [];
  if (lockedLeft > 0 && Math.random() < 0.55) offers.push({ kind: 'expand' });
  if (hpRatio < 0.45) offers.push({ kind: 'heal' });
  const used = new Set<string>();
  while (offers.length < 3) {
    const def = pickWeightedItem(wave, used);
    used.add(def.id);
    offers.push({ kind: 'item', def });
  }
  // 확장·회복이 항상 앞에 몰리지 않게 섞는다
  for (let i = offers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [offers[i], offers[j]] = [offers[j], offers[i]];
  }
  return offers;
}
