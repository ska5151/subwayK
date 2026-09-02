/**
 * 지면 평면(x,z) 위의 아케이드 차량 물리.
 *
 * 물리 엔진(rapier 등) 대신 자전거 모델 + 접지력 기반 횡슬립을 직접 푼다.
 * 코스 충돌은 실격(즉시 종료)이라 반발·침투 해석이 필요 없고, 주차·S자
 * 게임플레이는 결정적인 커스텀 모델이 튜닝하기도 훨씬 쉽다.
 *
 * 좌표 규약 — three.js rotation.y와 동일: heading(θ)의 전방 벡터는
 * (sin θ, cos θ). θ=0이면 +z를 향하고, 운전자 기준 오른쪽은 -x이므로
 * 오른쪽 조향은 θ를 감소시킨다.
 */

import type { VehicleSpec } from './vehicles';

export interface CarState {
  x: number;
  z: number;
  /** 진행 방위각 (rad) — three.js rotation.y와 동일 */
  heading: number;
  vx: number;
  vz: number;
  /** 현재 앞바퀴 조향각 (rad, +는 오른쪽) */
  steer: number;
}

export interface DriveInput {
  /** 핸들 -1(왼쪽) ~ +1(오른쪽) */
  steer: number;
  /** 엑셀 0~1 */
  accel: number;
  /** 브레이크 0~1 */
  brake: number;
  /** 전진 1 / 후진 -1 */
  gear: 1 | -1;
}

export interface StepResult {
  /** 전방 속도 (m/s, 후진이면 음수) */
  forwardSpeed: number;
  /** 이번 스텝의 가속도 크기 (m/s²) — 물컵 미션 판정용 */
  accelMag: number;
}

/**
 * 한 프레임 물리 적분. car를 제자리에서 갱신하고 계측값을 반환한다.
 * gripScale: 날씨 계수 (맑음 1, 비 0.45)
 */
export function stepCar(
  car: CarState,
  spec: VehicleSpec,
  input: DriveInput,
  dt: number,
  gripScale: number,
): StepResult {
  const pvx = car.vx;
  const pvz = car.vz;

  // ── 조향각 목표 계산
  // ① 입력 곡선 ^1.5: 핸들 중심 부근은 미세하게, 끝까지 돌리면 풀 조향
  const shaped =
    Math.sign(input.steer) * Math.pow(Math.abs(input.steer), 1.5);
  // ② 속도 감응 감쇠: 주차 속도(3m/s) 이하는 풀 조향(T자 주차 보호),
  //    그 이상은 속도에 비례해 조향각을 줄여 고속 급커브를 막는다
  const speedNow = Math.hypot(car.vx, car.vz);
  const fade = 1 / (1 + Math.max(0, speedNow - 3) * spec.steerFade);
  // ③ steerSpeed로 서서히 따라간다 (무거운 차의 둔한 핸들)
  const targetSteer = shaped * spec.steerMax * fade;
  const dSteer = targetSteer - car.steer;
  const maxTurn = spec.steerSpeed * dt;
  car.steer += Math.abs(dSteer) <= maxTurn ? dSteer : Math.sign(dSteer) * maxTurn;

  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);

  // 속도를 전방/횡 성분으로 분해
  let vf = car.vx * fx + car.vz * fz;
  let lx = car.vx - vf * fx;
  let lz = car.vz - vf * fz;

  // ── 엔진(기어 방향) + 브레이크(속도 반대 방향) + 굴림 저항
  vf += input.gear * input.accel * spec.accel * dt;
  if (input.brake > 0) {
    const dec = spec.brakeDecel * input.brake * dt;
    vf = Math.abs(vf) <= dec ? 0 : vf - Math.sign(vf) * dec;
  }
  const roll = (0.8 + 0.015 * vf * vf) * dt;
  vf = Math.abs(vf) <= roll ? 0 : vf - Math.sign(vf) * roll;
  vf = Math.min(spec.maxSpeed, Math.max(-spec.reverseMax, vf));

  // ── 자전거 모델 회전 (오른쪽 조향 = θ 감소). 후진 시 자연히 반대로 돈다
  car.heading -= (vf / spec.wheelBase) * Math.tan(car.steer) * dt;

  // ── 횡슬립: 접지력만큼 횡속도를 죽인다. 접지력이 낮으면(비·카트) 미끄러짐
  const gripEff = Math.min(1, spec.grip * gripScale * 8 * dt);
  lx *= 1 - gripEff;
  lz *= 1 - gripEff;

  // 새 heading 기준으로 전방 속도 재조립
  const nfx = Math.sin(car.heading);
  const nfz = Math.cos(car.heading);
  car.vx = vf * nfx + lx;
  car.vz = vf * nfz + lz;
  car.x += car.vx * dt;
  car.z += car.vz * dt;

  const ax = (car.vx - pvx) / dt;
  const az = (car.vz - pvz) / dt;
  return { forwardSpeed: vf, accelMag: Math.hypot(ax, az) };
}

// ── OBB 충돌 (SAT) ─────────────────────────────────────────────

/**
 * 지면 위 회전 사각형. angle은 rotation.y 규약 — 로컬 x축(폭)은
 * (cos a, -sin a), 로컬 z축(길이)은 (sin a, cos a)로 매핑된다.
 */
export interface OBB {
  cx: number;
  cz: number;
  /** 폭 절반 (로컬 x) */
  hw: number;
  /** 길이 절반 (로컬 z) */
  hl: number;
  angle: number;
}

export function carOBB(car: CarState, spec: VehicleSpec): OBB {
  return {
    cx: car.x,
    cz: car.z,
    hw: spec.width / 2,
    hl: spec.length / 2,
    angle: car.heading,
  };
}

function project(o: OBB, axX: number, axZ: number): [number, number] {
  const s = Math.sin(o.angle);
  const c = Math.cos(o.angle);
  const center = o.cx * axX + o.cz * axZ;
  const r =
    Math.abs(c * axX - s * axZ) * o.hw + Math.abs(s * axX + c * axZ) * o.hl;
  return [center - r, center + r];
}

/** 분리축 정리(SAT)로 두 OBB의 겹침 여부 판정 */
export function obbOverlap(a: OBB, b: OBB): boolean {
  for (const o of [a, b]) {
    const s = Math.sin(o.angle);
    const c = Math.cos(o.angle);
    // 각 OBB의 로컬 x·z축이 후보 분리축
    for (const [axX, axZ] of [
      [c, -s],
      [s, c],
    ] as const) {
      const [amin, amax] = project(a, axX, axZ);
      const [bmin, bmax] = project(b, axX, axZ);
      if (amax < bmin || bmax < amin) return false; // 분리축 발견 → 안 겹침
    }
  }
  return true; // 네 축 모두에서 겹침 → 충돌
}

/** a(차)가 b(목표 구역) 안에 완전히 들어왔는지 — 네 모서리 포함 검사 */
export function obbInside(a: OBB, b: OBB): boolean {
  const sa = Math.sin(a.angle);
  const ca = Math.cos(a.angle);
  const sb = Math.sin(b.angle);
  const cb = Math.cos(b.angle);
  for (const dx of [-1, 1]) {
    for (const dz of [-1, 1]) {
      // 차 모서리의 월드 좌표 (로컬 x축 = (ca,-sa), z축 = (sa,ca))
      const wx = a.cx + dx * a.hw * ca + dz * a.hl * sa;
      const wz = a.cz - dx * a.hw * sa + dz * a.hl * ca;
      // 목표 구역 로컬 좌표로 변환
      const rx = wx - b.cx;
      const rz = wz - b.cz;
      const localX = rx * cb - rz * sb;
      const localZ = rx * sb + rz * cb;
      if (Math.abs(localX) > b.hw || Math.abs(localZ) > b.hl) return false;
    }
  }
  return true;
}
