/** 백팩 던전 — 인벤토리 퍼즐 자동 전투 로그라이크의 타입 정의 */

/** 시계 방향 회전 각도 */
export type Rotation = 0 | 90 | 180 | 270;

export type ItemKind = 'WEAPON' | 'ARMOR' | 'POTION' | 'ACCESSORY';

/**
 * 특수 효과 종류
 * - SHARPEN: 인접(상하좌우) 무기 공격력 +2 (숫돌)
 * - COMPASS: 화살표 방향 앞 칸 아이템의 기본 스탯 2배 (마법 나침반)
 * - CURSED: 인접 물약의 회복 무효화 — 대신 자신의 공격력이 높다 (악마의 단검)
 * - MANA: 인접한 연쇄(chain) 무기의 턴당 공격 횟수 +1 (마나석)
 */
export type ItemEffect = 'SHARPEN' | 'COMPASS' | 'CURSED' | 'MANA';

export interface GridCell {
  x: number;
  y: number;
}

/** 아이템 모양 — shape[행][열], 1이 차지하는 칸 (회전 0도 기준) */
export type ItemShape = number[][];

export interface ItemStats {
  atk: number;
  def: number;
  /** 턴당 회복량 */
  heal: number;
  /** 최대 체력 보너스 */
  maxHp: number;
}

export interface ItemDef {
  id: string;
  name: string;
  emoji: string;
  kind: ItemKind;
  shape: ItemShape;
  stats: Partial<ItemStats>;
  effect?: ItemEffect;
  /** 마나석 시너지를 받는 연쇄 무기 (지팡이) */
  chain?: boolean;
  /** 카드·정보줄에 보여줄 한 줄 설명 */
  desc: string;
  /** 가방 칸 배경색 (DOM·캔버스 공용 hex) */
  color: string;
  /** 등장 시기 — 웨이브가 오를수록 높은 티어가 보상에 나온다 */
  tier: 1 | 2 | 3;
}

/** 스태시(대기 열)에 있는 아이템 인스턴스 */
export interface OwnedItem {
  uid: number;
  def: ItemDef;
  rotation: Rotation;
}

/** 가방에 배치된 아이템 — origin은 회전 적용 후 모양의 좌상단 그리드 좌표 */
export interface PlacedItem extends OwnedItem {
  origin: GridCell;
}

/** 아이템 하나의 시너지 반영 결과 (UI 강조·전투 계산 공용) */
export interface ItemCalc extends ItemStats {
  uid: number;
  /** 턴당 공격 횟수 (마나석 연쇄로 증가) */
  hits: number;
  /** 나침반·숫돌 버프를 받는 중 */
  buffed: boolean;
  /** 악마의 단검에게 회복을 봉인당함 */
  cursed: boolean;
  /** 시너지 제공자(숫돌 등)의 효과가 실제로 발동 중 */
  providerActive: boolean;
}

/** 배치 상태에서 파생되는 종합 전투 스탯 */
export interface TotalStats extends ItemStats {
  byUid: Map<number, ItemCalc>;
}

export interface Enemy {
  name: string;
  emoji: string;
  hp: number;
  atk: number;
}

/** 전투 승리 보상 선택지 */
export type Offer =
  | { kind: 'item'; def: ItemDef }
  | { kind: 'expand' }
  | { kind: 'heal' };

export interface RunResult {
  wavesCleared: number;
  totalDmg: number;
  itemCount: number;
  atk: number;
  def: number;
  heal: number;
  maxHp: number;
}
