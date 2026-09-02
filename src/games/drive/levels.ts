/**
 * 운전 연습 코스 정의.
 *
 * 코스 기하는 차량 스펙의 함수로 생성한다(buildLevel) — 실제 시험장이 차량
 * 규격에 맞춰 설계되듯, 제동 거리(돌발 정지선), 주차 칸 크기, 골목 폭을
 * 차량에 맞춰야 기차 같은 대형 차량도 모든 코스를 통과할 수 있다.
 * S자 코스의 회전 반경(R=14)은 기차의 최소 회전 반경(~11.4m)보다 크게
 * 잡아 두었다 — 기차로도 '가능은 한' 난이도가 의도된 재미다.
 */

import type { OBB } from './physics';
import { makeRng } from '../../utils/canvas';
import { minTurnRadius, type VehicleSpec } from './vehicles';

export type LevelId = 'stop' | 's-curve' | 't-park' | 'alley';

export interface WallBox extends OBB {
  /** 벽 높이 (m) */
  h: number;
  color?: string;
}

/** 바닥 판(아스팔트)·차선 — 시각 전용, 충돌 없음 */
export interface RoadPlate {
  cx: number;
  cz: number;
  hw: number;
  hl: number;
  angle: number;
}

/** 장식 나무 — 시각 전용, 충돌 없음 (코스 밖 잔디에만 배치) */
export interface Tree {
  x: number;
  z: number;
  /** 크기 배율 */
  s: number;
}

export interface BuiltLevel {
  id: LevelId;
  name: string;
  badge: '초급' | '고급';
  desc: string;
  start: { x: number; z: number; heading: number };
  /** 정차 목표 구역 — 차가 완전히 들어와 멈추면 클리어 */
  goal: OBB;
  walls: WallBox[];
  /** 돌발 정지: 앞범퍼가 triggerZ를 지나면 신호 발동, lineZ 넘으면 실격 */
  surprise?: { triggerZ: number; lineZ: number };
  /** 물컵 미션 (급가속·급정거·급회전 시 물이 쏟아짐) */
  cup: boolean;
  /** 비 — 접지력 저하 */
  rain: boolean;
  /** 동적 장애물: z 위치에서 x가 좌우로 왕복하는 공 */
  crossing?: { x: number; z: number; range: number; speed: number; r: number };
  /** 아스팔트 바닥 판 (시각 전용) */
  roads: RoadPlate[];
  /** 흰 차선·주차선 (시각 전용) */
  lines: RoadPlate[];
  /** 장식 나무 (시각 전용) */
  trees: Tree[];
}

/** 코스 목록 (메뉴 표시용 메타) */
export const LEVEL_META: {
  id: LevelId;
  name: string;
  badge: '초급' | '고급';
  desc: string;
  icon: string;
}[] = [
  { id: 'stop', name: '돌발 정지', badge: '초급', icon: '🚦', desc: '신호가 켜지면 정지선 앞에 멈추세요' },
  { id: 's-curve', name: 'S자 코스', badge: '초급', icon: '〰️', desc: '벽에 닿지 않고 S자 길을 통과하세요' },
  { id: 't-park', name: 'T자 주차', badge: '초급', icon: '🅿️', desc: '후진으로 주차칸에 쏙! 물컵도 조심', },
  { id: 'alley', name: '빗길 골목', badge: '고급', icon: '🌧️', desc: '미끄러운 좁은 골목 — 굴러다니는 공 주의!' },
];

const WALL = 0.2; // 벽 두께 절반

/** (x0,z0)→(x1,z1)을 잇는 벽 */
function wallSeg(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  h = 1.2,
  color?: string,
): WallBox {
  const dx = x1 - x0;
  const dz = z1 - z0;
  return {
    cx: (x0 + x1) / 2,
    cz: (z0 + z1) / 2,
    hw: WALL,
    hl: Math.hypot(dx, dz) / 2,
    angle: Math.atan2(dx, dz),
    h,
    color,
  };
}

/** 원호를 따라 벽 세그먼트를 깐다 (φ: heading 규약 — 점 = 중심 + r(sinφ, cosφ)) */
function arcWalls(
  cx: number,
  cz: number,
  r: number,
  from: number,
  to: number,
  segs: number,
  h = 1.2,
): WallBox[] {
  const walls: WallBox[] = [];
  for (let i = 0; i < segs; i++) {
    const a0 = from + ((to - from) * i) / segs;
    const a1 = from + ((to - from) * (i + 1)) / segs;
    const mid = (a0 + a1) / 2;
    const chord = 2 * r * Math.sin(Math.abs(a1 - a0) / 2);
    walls.push({
      cx: cx + r * Math.sin(mid),
      cz: cz + r * Math.cos(mid),
      hw: WALL,
      hl: chord / 2 + 0.35, // 이웃 세그먼트와 살짝 겹쳐 틈을 막는다
      angle: mid + Math.PI / 2, // 접선 방향
      h,
    });
  }
  return walls;
}

/** (x0,z0)→(x1,z1) 직선 판 (도로 half폭 또는 차선 0.12) */
function plateSeg(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  hw: number,
): RoadPlate {
  const dx = x1 - x0;
  const dz = z1 - z0;
  return {
    cx: (x0 + x1) / 2,
    cz: (z0 + z1) / 2,
    hw,
    hl: Math.hypot(dx, dz) / 2,
    angle: Math.atan2(dx, dz),
  };
}

/** 원호를 따라 판 세그먼트를 깐다 (arcWalls와 같은 파라미터 규약) */
function plateArc(
  cx: number,
  cz: number,
  r: number,
  from: number,
  to: number,
  segs: number,
  hw: number,
): RoadPlate[] {
  const plates: RoadPlate[] = [];
  for (let i = 0; i < segs; i++) {
    const a0 = from + ((to - from) * i) / segs;
    const a1 = from + ((to - from) * (i + 1)) / segs;
    const mid = (a0 + a1) / 2;
    const chord = 2 * r * Math.sin(Math.abs(a1 - a0) / 2);
    plates.push({
      cx: cx + r * Math.sin(mid),
      cz: cz + r * Math.cos(mid),
      hw,
      hl: chord / 2 + 0.4,
      angle: mid + Math.PI / 2,
    });
  }
  return plates;
}

const LINE_W = 0.12; // 차선 절반 폭

export function buildLevel(id: LevelId, spec: VehicleSpec): BuiltLevel {
  const meta = LEVEL_META.find((m) => m.id === id)!;
  const L = spec.length;
  const base = { id, name: meta.name, badge: meta.badge, desc: meta.desc };

  if (id === 'stop') {
    // ── 직선 도로 + 돌발 정지 신호. 정지선은 차량의 제동 능력에 맞춰 배치
    const half = 4;
    const trigger = 24;
    const line =
      trigger +
      0.9 * spec.maxSpeed + // 반응 시간 여유
      (spec.maxSpeed * spec.maxSpeed) / (2 * spec.brakeDecel) + // 제동 거리
      4;
    const goalHl = L / 2 + 2.5;
    const goalZ = line + 10 + goalHl;
    const end = goalZ + goalHl + 3;
    const rng = makeRng('stop' + spec.id);
    const trees: Tree[] = [];
    for (let z = 3; z < end - 2; z += 8) {
      for (const side of [1, -1]) {
        if (rng() < 0.8) {
          trees.push({
            x: side * (half + 3 + rng() * 5),
            z: z + rng() * 3,
            s: 0.8 + rng() * 0.6,
          });
        }
      }
    }
    return {
      ...base,
      start: { x: 0, z: L / 2 + 1, heading: 0 },
      goal: { cx: 0, cz: goalZ, hw: half, hl: goalHl, angle: 0 },
      walls: [
        wallSeg(-half, -0.5, -half, end),
        wallSeg(half, -0.5, half, end),
        wallSeg(-half, -0.5, half, -0.5),
        wallSeg(-half, end, half, end),
      ],
      surprise: { triggerZ: trigger, lineZ: line },
      cup: false,
      rain: false,
      roads: [plateSeg(0, -0.5, 0, end, half)],
      lines: [
        plateSeg(-(half - 0.35), 0, -(half - 0.35), end, LINE_W),
        plateSeg(half - 0.35, 0, half - 0.35, end, LINE_W),
      ],
      trees,
    };
  }

  if (id === 's-curve') {
    // ── 두 개의 접한 원호(R=14, 통로 폭 8)로 만든 S자. 진입로는 차 길이만큼
    const R = 14;
    const half = 4;
    const lead = L + 6;
    const c1 = { x: -R, z: lead };
    const c2 = { x: -R, z: lead + 2 * R };
    const exitLen = L + 8;
    const end = lead + 2 * R + exitLen;
    const goalHl = L / 2 + 2;
    const rng = makeRng('scurve' + spec.id);
    const trees: Tree[] = [];
    for (let z = 2; z < lead; z += 7) {
      for (const side of [1, -1]) {
        trees.push({
          x: side * (half + 3 + rng() * 3),
          z: z + rng() * 2,
          s: 0.8 + rng() * 0.6,
        });
      }
    }
    // S자 안쪽 '눈' 두 곳 (원 중심 근처 = 코스 밖)
    for (let i = 0; i < 3; i++) {
      trees.push({ x: c1.x + rng() * 6 - 3, z: c1.z + rng() * 6 - 3, s: 0.9 + rng() * 0.7 });
      trees.push({ x: c2.x + rng() * 6 - 3, z: c2.z + rng() * 6 - 3, s: 0.9 + rng() * 0.7 });
    }
    for (let z = lead + 2 * R + 2; z < end; z += 7) {
      for (const side of [1, -1]) {
        trees.push({
          x: -2 * R + side * (half + 3 + rng() * 3),
          z,
          s: 0.8 + rng() * 0.6,
        });
      }
    }
    return {
      ...base,
      start: { x: 0, z: L / 2 + 1, heading: 0 },
      goal: { cx: -2 * R, cz: end - goalHl - 1, hw: half, hl: goalHl, angle: 0 },
      walls: [
        // 진입 직선
        wallSeg(-half, -0.5, -half, lead),
        wallSeg(half, -0.5, half, lead),
        wallSeg(-half, -0.5, half, -0.5),
        // 원호 A (오른쪽 커브): 안쪽 r-4, 바깥 r+4
        ...arcWalls(c1.x, c1.z, R - half, Math.PI / 2, 0, 6),
        ...arcWalls(c1.x, c1.z, R + half, Math.PI / 2, 0, 9),
        // 원호 B (왼쪽 커브)
        ...arcWalls(c2.x, c2.z, R - half, Math.PI, Math.PI * 1.5, 6),
        ...arcWalls(c2.x, c2.z, R + half, Math.PI, Math.PI * 1.5, 9),
        // 탈출 직선
        wallSeg(-2 * R + half, lead + 2 * R, -2 * R + half, end),
        wallSeg(-2 * R - half, lead + 2 * R, -2 * R - half, end),
        wallSeg(-2 * R - half, end, -2 * R + half, end),
      ],
      cup: false,
      rain: false,
      roads: [
        plateSeg(0, -0.5, 0, lead, half),
        ...plateArc(c1.x, c1.z, R, Math.PI / 2, 0, 12, half),
        ...plateArc(c2.x, c2.z, R, Math.PI, Math.PI * 1.5, 12, half),
        plateSeg(-2 * R, lead + 2 * R, -2 * R, end, half),
      ],
      lines: [
        plateSeg(-(half - 0.35), 0, -(half - 0.35), lead, LINE_W),
        plateSeg(half - 0.35, 0, half - 0.35, lead, LINE_W),
        ...plateArc(c1.x, c1.z, R - half + 0.35, Math.PI / 2, 0, 12, LINE_W),
        ...plateArc(c1.x, c1.z, R + half - 0.35, Math.PI / 2, 0, 12, LINE_W),
        ...plateArc(c2.x, c2.z, R - half + 0.35, Math.PI, Math.PI * 1.5, 12, LINE_W),
        ...plateArc(c2.x, c2.z, R + half - 0.35, Math.PI, Math.PI * 1.5, 12, LINE_W),
        plateSeg(-2 * R - half + 0.35, lead + 2 * R, -2 * R - half + 0.35, end, LINE_W),
        plateSeg(-2 * R + half - 0.35, lead + 2 * R, -2 * R + half - 0.35, end, LINE_W),
      ],
      trees,
    };
  }

  if (id === 't-park') {
    // ── T자 주차: 가로 도로 위쪽에 수직 주차 포켓. 칸 크기는 차량 규격 비례
    const pw = Math.max(2.6, spec.width * 1.9); // 포켓 폭
    const pd = L * 1.55; // 포켓 깊이
    const roadHalf = Math.max(3.5, minTurnRadius(spec) * 0.55);
    const roadLen = L * 1.8 + 8;
    const openHalf = pw / 2 + 0.4;
    const yellow = '#fbbf24';
    const rng = makeRng('tpark' + spec.id);
    const trees: Tree[] = [];
    for (let x = -roadLen + 2; x < roadLen - 1; x += 8) {
      trees.push({
        x: x + rng() * 3,
        z: -roadHalf - 3 - rng() * 4,
        s: 0.8 + rng() * 0.6,
      });
    }
    for (const side of [1, -1]) {
      for (let i = 0; i < 3; i++) {
        trees.push({
          x: side * (openHalf + 4 + rng() * 6),
          z: roadHalf + 2 + rng() * pd,
          s: 0.8 + rng() * 0.6,
        });
      }
    }
    return {
      ...base,
      start: { x: -roadLen + L / 2 + 2, z: 0, heading: Math.PI / 2 },
      goal: { cx: 0, cz: roadHalf + pd / 2, hw: pw / 2, hl: pd / 2, angle: 0 },
      walls: [
        // 도로 남쪽 벽 / 북쪽 벽(포켓 입구 양옆)
        wallSeg(-roadLen, -roadHalf, roadLen, -roadHalf),
        wallSeg(-roadLen, roadHalf, -openHalf, roadHalf),
        wallSeg(openHalf, roadHalf, roadLen, roadHalf),
        // 도로 양 끝
        wallSeg(-roadLen, -roadHalf, -roadLen, roadHalf),
        wallSeg(roadLen, -roadHalf, roadLen, roadHalf),
        // 주차 포켓 (노란 벽)
        wallSeg(-openHalf, roadHalf, -openHalf, roadHalf + pd + 0.4, 0.9, yellow),
        wallSeg(openHalf, roadHalf, openHalf, roadHalf + pd + 0.4, 0.9, yellow),
        wallSeg(-openHalf, roadHalf + pd + 0.4, openHalf, roadHalf + pd + 0.4, 0.9, yellow),
      ],
      cup: true,
      rain: false,
      roads: [
        plateSeg(-roadLen, 0, roadLen, 0, roadHalf),
        plateSeg(0, roadHalf, 0, roadHalf + pd + 0.3, openHalf),
      ],
      lines: [
        // 도로 가장자리 선 (북쪽은 포켓 입구를 비운다)
        plateSeg(-roadLen, -(roadHalf - 0.35), roadLen, -(roadHalf - 0.35), LINE_W),
        plateSeg(-roadLen, roadHalf - 0.35, -openHalf, roadHalf - 0.35, LINE_W),
        plateSeg(openHalf, roadHalf - 0.35, roadLen, roadHalf - 0.35, LINE_W),
        // 주차칸 흰 선
        plateSeg(-(pw / 2 - 0.12), roadHalf + 0.1, -(pw / 2 - 0.12), roadHalf + pd - 0.2, LINE_W),
        plateSeg(pw / 2 - 0.12, roadHalf + 0.1, pw / 2 - 0.12, roadHalf + pd - 0.2, LINE_W),
        plateSeg(-(pw / 2 - 0.12), roadHalf + pd - 0.2, pw / 2 - 0.12, roadHalf + pd - 0.2, LINE_W),
      ],
      trees,
    };
  }

  // ── 빗길 골목 (고급): 폭이 차량에 맞춰 좁아지는 지그재그 + 왕복하는 공
  //
  // 대형 차량 보정 — 긴 차체가 코너를 돌면 차체 중앙이 안쪽으로 파고든다
  // (사기타 s = R - √(R²-(L/2)²), R = 최소 회전 반경). 기차는 s≈1.4m라
  // 이만큼 폭 여유를 더하지 않으면 물리적으로 통과가 불가능하다.
  // 지그재그 구간도 차 길이에 비례해 늘여 꺾임 각을 완만하게 만든다.
  const R = minTurnRadius(spec);
  const hl2 = L / 2;
  const sag = R > hl2 ? R - Math.sqrt(R * R - hl2 * hl2) : hl2;
  const half = (spec.width + 2.6) / 2 + Math.max(0, sag - 0.3);
  const jog = 8; // 차선 이동량
  const jogSpan = 14 + Math.max(0, L - 5) * 1.2; // 지그재그 z 길이
  const ballSpan = Math.max(14, L + 4); // 공 구간 길이
  const s1 = 16;
  const s2 = s1 + jogSpan;
  const s3 = s2 + ballSpan;
  const s4 = s3 + jogSpan;
  const exitLen = L + 8;
  // 중심선 경유점: 직진 → 오른쪽 지그 → 직진(공) → 왼쪽 지그 → 직진
  const pts: [number, number][] = [
    [0, -0.5],
    [0, s1],
    [jog, s2],
    [jog, s3],
    [0, s4],
    [0, s4 + exitLen],
  ];
  // 골목 벽은 건물처럼 높게(3m), 콘크리트 톤
  const alleyWall = '#8a8f98';
  const walls: WallBox[] = [wallSeg(-half, -0.5, half, -0.5, 3, alleyWall)];
  const roads: RoadPlate[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const th = Math.atan2(x1 - x0, z1 - z0);
    // 왼쪽 방향 = (cosθ, -sinθ). 겹침 1.5로 모서리 틈을 막는다
    const px = Math.cos(th);
    const pz = -Math.sin(th);
    const len = Math.hypot(x1 - x0, z1 - z0);
    roads.push({
      cx: (x0 + x1) / 2,
      cz: (z0 + z1) / 2,
      hw: half + 0.3,
      hl: len / 2 + 1,
      angle: th,
    });
    for (const side of [1, -1]) {
      walls.push({
        cx: (x0 + x1) / 2 + side * px * (half + WALL),
        cz: (z0 + z1) / 2 + side * pz * (half + WALL),
        hw: WALL,
        hl: len / 2 + 1.5,
        angle: th,
        h: 3,
        color: alleyWall,
      });
    }
  }
  const end = s4 + exitLen;
  walls.push(wallSeg(-half, end, half, end, 3, alleyWall));
  const goalHl = L / 2 + 2;
  const rng = makeRng('alley' + spec.id);
  const trees: Tree[] = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      trees.push({
        x: side * (half + 4 + rng() * 6),
        z: rng() * end,
        s: 0.8 + rng() * 0.6,
      });
    }
  }
  return {
    ...base,
    start: { x: 0, z: L / 2 + 1, heading: 0 },
    goal: { cx: 0, cz: end - goalHl - 1, hw: half, hl: goalHl, angle: 0 },
    walls,
    cup: false,
    rain: true,
    crossing: {
      x: jog,
      z: s2 + ballSpan / 2,
      range: Math.max(0.8, half - 0.7),
      speed: 1.6,
      r: 0.55,
    },
    roads,
    lines: [],
    trees,
  };
}
