import { useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { PerspectiveCamera, type Group, type Mesh } from 'three';
import {
  carOBB,
  obbInside,
  obbOverlap,
  stepCar,
  type CarState,
  type DriveInput,
  type OBB,
} from './physics';
import type { BuiltLevel } from './levels';
import type { VehicleSpec } from './vehicles';
import {
  playCarBrake,
  playCarStart,
  playCarStop,
  vibrateShort,
} from '../../utils/sound';

/** 주행 종료 결과 */
export interface DriveResult {
  kind: 'clear' | 'fail';
  /** 실격 사유 (fail일 때) */
  reason?: string;
  timeMs: number;
  /** 물컵 미션 코스면 남은 물 % (아니면 null) */
  cupLeft: number | null;
}

/** HUD 미러 데이터 — 물리 루프가 매 프레임 갱신, UI는 주기적으로 읽는다 */
export interface HudData {
  speedKmh: number;
  elapsedMs: number;
  cup: number;
  signal: boolean;
  started: boolean;
}

interface Scene3DProps {
  spec: VehicleSpec;
  level: BuiltLevel;
  input: RefObject<DriveInput>;
  hud: RefObject<HudData>;
  onFinish: (r: DriveResult) => void;
}

/** 백미러(후방 뷰) 배치 — GL 뷰포트와 DOM 베젤이 같은 값을 쓴다 (CSS px) */
const MIRROR_TOP = 74;
const MIRROR_W_FRAC = 0.42;
const MIRROR_ASPECT = 2.4;

/** 물리 시뮬레이션 + 메시·카메라 갱신 (Canvas 내부) */
function World({ spec, level, input, hud, onFinish }: Scene3DProps) {
  const carRef = useRef<Group>(null);
  const wheelL = useRef<Group>(null);
  const wheelR = useRef<Group>(null);
  const ballRef = useRef<Mesh>(null);
  /** 신호등 렌더 상태 — 한 판에 최대 두 번만 토글되므로 state 사용 */
  const [signalOn, setSignalOn] = useState(false);

  const sim = useRef({
    car: {
      x: level.start.x,
      z: level.start.z,
      heading: level.start.heading,
      vx: 0,
      vz: 0,
      steer: 0,
    } as CarState,
    t: 0,
    elapsed: 0,
    started: false,
    done: false,
    cup: 100,
    signal: false,
    signalCleared: !level.surprise,
    stopHold: 0,
    prevBrake: 0,
    brakeSoundAt: -10,
    /** 정지음 판정: 최근에 일정 속도 이상으로 달렸는지 */
    wasFast: false,
  });

  useFrame((three, rawDt) => {
    const s = sim.current;
    if (s.done) return;
    const dt = Math.min(rawDt, 0.033); // 탭 전환 등 긴 프레임 방어
    s.t += dt;
    const inp = input.current;

    const finish = (kind: 'clear' | 'fail', reason?: string) => {
      s.done = true;
      onFinish({
        kind,
        reason,
        timeMs: Math.round(s.elapsed * 1000),
        cupLeft: level.cup ? Math.round(s.cup) : null,
      });
    };

    // ── 출발 감지: 첫 엑셀에 타이머 시작 + 출발음
    if (!s.started && inp.accel > 0) {
      s.started = true;
      playCarStart();
    }
    if (s.started) s.elapsed += dt;

    // ── 브레이크음: 밟는 순간(엣지), 주행 중일 때만, 쿨다운 0.8초
    const speedBefore = Math.hypot(s.car.vx, s.car.vz);
    if (
      inp.brake > 0 &&
      s.prevBrake === 0 &&
      speedBefore > 3 &&
      s.t - s.brakeSoundAt > 0.8
    ) {
      playCarBrake();
      s.brakeSoundAt = s.t;
    }
    s.prevBrake = inp.brake;

    // ── 물리 적분
    const grip = level.rain ? 0.45 : 1;
    const res = stepCar(s.car, spec, inp, dt, grip);
    const speed = Math.hypot(s.car.vx, s.car.vz);

    // ── 정지음: 달리다가 완전히 멈추는 전이
    if (speed > 1.5) s.wasFast = true;
    else if (s.wasFast && speed < 0.15) {
      s.wasFast = false;
      playCarStop();
    }

    // ── 물컵 미션: 가속도 초과분만큼 물이 쏟아진다
    if (level.cup && s.started) {
      const over = res.accelMag - 6;
      if (over > 0) s.cup = Math.max(0, s.cup - over * 6 * dt);
      if (s.cup <= 0) {
        finish('fail', '물컵을 쏟았어요! 🥤');
        return;
      }
    }

    // ── 돌발 정지: 트리거 통과 → 신호 발동 → 정지선 전 완전 정지 0.7초 유지
    if (level.surprise && !s.signalCleared) {
      const frontZ = s.car.z + (Math.cos(s.car.heading) * spec.length) / 2;
      if (!s.signal && frontZ > level.surprise.triggerZ) {
        s.signal = true;
        setSignalOn(true);
        vibrateShort();
      }
      if (s.signal) {
        if (frontZ > level.surprise.lineZ) {
          finish('fail', '정지선을 넘었어요! 🚦');
          return;
        }
        if (speed < 0.12) {
          s.stopHold += dt;
          if (s.stopHold > 0.7) {
            s.signalCleared = true;
            s.signal = false;
            setSignalOn(false);
          }
        } else {
          s.stopHold = 0;
        }
      }
    }

    // ── 동적 장애물(공): 골목을 좌우로 왕복
    let ballObb: OBB | null = null;
    if (level.crossing) {
      const c = level.crossing;
      const bx = c.x + Math.sin(s.t * c.speed) * c.range;
      if (ballRef.current) {
        ballRef.current.position.x = bx;
        ballRef.current.rotation.z = -s.t * 4;
      }
      ballObb = { cx: bx, cz: c.z, hw: c.r, hl: c.r, angle: 0 };
    }

    // ── 충돌 = 실격 (면허 시험처럼)
    const car = carOBB(s.car, spec);
    for (const w of level.walls) {
      if (obbOverlap(car, w)) {
        finish('fail', '벽에 부딪혔어요! 💥');
        return;
      }
    }
    if (ballObb && obbOverlap(car, ballObb)) {
      finish('fail', '공에 부딪혔어요! ⚽');
      return;
    }

    // ── 도착: 목표 구역에 완전히 들어와 정지
    if (s.started && s.signalCleared && speed < 0.1 && obbInside(car, level.goal)) {
      finish('clear');
      return;
    }

    // ── 메시·카메라 갱신 (React 상태 없이 직접 변형)
    if (carRef.current) {
      carRef.current.position.set(s.car.x, 0, s.car.z);
      carRef.current.rotation.y = s.car.heading;
    }
    if (wheelL.current) wheelL.current.rotation.y = -s.car.steer;
    if (wheelR.current) wheelR.current.rotation.y = -s.car.steer;

    const fx = Math.sin(s.car.heading);
    const fz = Math.cos(s.car.heading);
    const cam = three.camera;
    const k = 1 - Math.exp(-4 * dt);
    cam.position.x += (s.car.x - fx * spec.camDist - cam.position.x) * k;
    cam.position.y += (spec.camHeight - cam.position.y) * k;
    cam.position.z += (s.car.z - fz * spec.camDist - cam.position.z) * k;
    cam.lookAt(s.car.x, 1.2, s.car.z);

    // ── HUD 미러
    hud.current = {
      speedKmh: Math.round(speed * 3.6),
      elapsedMs: Math.round(s.elapsed * 1000),
      cup: Math.round(s.cup),
      signal: s.signal,
      started: s.started,
    };
  });

  // ── 백미러: 메인 카메라 렌더 후 후방 카메라로 상단 작은 영역을 한 번 더 렌더.
  // priority>0 구독이 있으면 R3F 자동 렌더가 꺼지므로 여기서 둘 다 그린다.
  const mirrorCam = useMemo(() => {
    const cam = new PerspectiveCamera(58, MIRROR_ASPECT, 0.1, 150);
    return cam;
  }, []);
  useFrame(({ gl, scene, camera, size }) => {
    const c = sim.current.car;
    const fx = Math.sin(c.heading);
    const fz = Math.cos(c.heading);
    // 차 지붕 위에서 뒤쪽을 본다 (좌우 반전 없는 후방 카메라 방식)
    mirrorCam.position.set(c.x, spec.height + 1.3, c.z);
    mirrorCam.lookAt(c.x - fx * 14, 0.7, c.z - fz * 14);

    const w = Math.round(size.width * MIRROR_W_FRAC);
    const h = Math.round(w / MIRROR_ASPECT);
    const x = Math.round((size.width - w) / 2);
    const y = size.height - MIRROR_TOP - h; // GL 좌표는 좌하단 원점

    gl.autoClear = true;
    gl.setScissorTest(false);
    gl.setViewport(0, 0, size.width, size.height);
    gl.render(scene, camera);

    gl.autoClear = false;
    gl.clearDepth();
    gl.setScissorTest(true);
    gl.setScissor(x, y, w, h);
    gl.setViewport(x, y, w, h);
    gl.render(scene, mirrorCam);
    gl.setScissorTest(false);
    gl.autoClear = true;
  }, 1);

  const skyColor = level.rain ? '#94a3b8' : '#bae6fd';
  return (
    <>
      <color attach="background" args={[skyColor]} />
      <fog attach="fog" args={[skyColor, 40, 150]} />
      <ambientLight intensity={level.rain ? 0.5 : 0.7} />
      <directionalLight position={[30, 50, 20]} intensity={level.rain ? 0.7 : 1.1} />

      {/* 잔디 바닥 */}
      <mesh rotation-x={-Math.PI / 2} position-y={-0.02}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color={level.rain ? '#5c7355' : '#93bd6b'} />
      </mesh>

      {/* 아스팔트 도로 (비 오면 어둡고 푸르스름한 젖은 노면) */}
      {level.roads.map((p, i) => (
        <mesh key={i} position={[p.cx, 0.005, p.cz]} rotation-y={p.angle}>
          <boxGeometry args={[p.hw * 2, 0.02, p.hl * 2]} />
          <meshStandardMaterial color={level.rain ? '#39445a' : '#4b5563'} />
        </mesh>
      ))}

      {/* 흰 차선·주차선 */}
      {level.lines.map((p, i) => (
        <mesh key={i} position={[p.cx, 0.022, p.cz]} rotation-y={p.angle}>
          <boxGeometry args={[p.hw * 2, 0.012, p.hl * 2]} />
          <meshStandardMaterial color="#f1f5f9" />
        </mesh>
      ))}

      {/* 장식 나무 (충돌 없음 — 코스 밖 잔디) */}
      {level.trees.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]} scale={t.s}>
          <mesh position={[0, 0.7, 0]}>
            <cylinderGeometry args={[0.16, 0.24, 1.4, 8]} />
            <meshStandardMaterial color="#7c5334" />
          </mesh>
          <mesh position={[0, 1.9, 0]}>
            <sphereGeometry args={[1.05, 10, 10]} />
            <meshStandardMaterial color={level.rain ? '#33753f' : '#3e8e4e'} />
          </mesh>
        </group>
      ))}

      {/* 목표 구역 */}
      <mesh
        position={[level.goal.cx, 0.02, level.goal.cz]}
        rotation-y={level.goal.angle}
      >
        <boxGeometry args={[level.goal.hw * 2, 0.04, level.goal.hl * 2]} />
        <meshStandardMaterial color="#22c55e" transparent opacity={0.55} />
      </mesh>

      {/* 돌발 정지선 + 신호등 */}
      {level.surprise && (
        <group>
          <mesh position={[0, 0.03, level.surprise.lineZ]}>
            <boxGeometry args={[8, 0.04, 0.6]} />
            <meshStandardMaterial color="#ef4444" />
          </mesh>
          <mesh position={[5, 1.75, level.surprise.lineZ]}>
            <cylinderGeometry args={[0.08, 0.08, 3.5, 8]} />
            <meshStandardMaterial color="#334155" />
          </mesh>
          <mesh position={[5, 3.6, level.surprise.lineZ]}>
            <sphereGeometry args={[0.45, 16, 16]} />
            <meshStandardMaterial
              color={signalOn ? '#ef4444' : '#1e293b'}
              emissive={signalOn ? '#ef4444' : '#000000'}
              emissiveIntensity={signalOn ? 1.2 : 0}
            />
          </mesh>
        </group>
      )}

      {/* 벽 */}
      {level.walls.map((w, i) => (
        <mesh key={i} position={[w.cx, w.h / 2, w.cz]} rotation-y={w.angle}>
          <boxGeometry args={[w.hw * 2, w.h, w.hl * 2]} />
          <meshStandardMaterial color={w.color ?? '#e2e8f0'} />
        </mesh>
      ))}

      {/* 왕복하는 공 */}
      {level.crossing && (
        <mesh
          ref={ballRef}
          position={[level.crossing.x, level.crossing.r, level.crossing.z]}
        >
          <sphereGeometry args={[level.crossing.r, 16, 16]} />
          <meshStandardMaterial color="#ef4444" />
        </mesh>
      )}

      {/* 차량 */}
      <group
        ref={carRef}
        position={[level.start.x, 0, level.start.z]}
        rotation-y={level.start.heading}
      >
        <VehicleMesh spec={spec} wheelL={wheelL} wheelR={wheelR} />
      </group>
    </>
  );
}

/**
 * 스펙 치수로 조립하는 차량 메시 (전방 = +z).
 * 시각 요소는 충돌 박스(길이 L × 폭 W) 안에 머문다 — 위(높이)로의 돌출만 허용.
 */
function VehicleMesh({
  spec,
  wheelL,
  wheelR,
}: {
  spec: VehicleSpec;
  wheelL: RefObject<Group | null>;
  wheelR: RefObject<Group | null>;
}) {
  const { width: W, length: L, height: H, color, id } = spec;
  const isCart = id === 'cart';
  const r = isCart ? 0.14 : Math.min(0.42, H * 0.28); // 바퀴 반지름
  const wheelX = (W / 2) * 0.9;
  const frontZ = spec.wheelBase / 2;
  const glass = '#a5d8ff';
  const dark = '#1f2937';

  // 공통 바퀴: 타이어 + 휠캡 (위치는 감싸는 group이 정한다)
  const wheelMesh = (
    <>
      <mesh rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[r, r, 0.26, 14]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
      <mesh rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[r * 0.55, r * 0.55, 0.28, 10]} />
        <meshStandardMaterial color="#cbd5e1" />
      </mesh>
    </>
  );

  if (isCart) {
    // 쇼핑카트: 아래로 좁아지는 바구니 + 손잡이
    return (
      <group>
        <mesh position={[0, r + 0.35, 0]}>
          <boxGeometry args={[W, 0.5, L]} />
          <meshStandardMaterial color={color} wireframe />
        </mesh>
        <mesh position={[0, r + 0.12, 0]}>
          <boxGeometry args={[W * 0.8, 0.06, L * 0.85]} />
          <meshStandardMaterial color="#cbd5e1" />
        </mesh>
        <mesh position={[0, r + 0.75, -L / 2]}>
          <boxGeometry args={[W * 1.1, 0.06, 0.06]} />
          <meshStandardMaterial color="#ef4444" />
        </mesh>
        {[
          [-wheelX, frontZ],
          [wheelX, frontZ],
          [-wheelX, -frontZ],
          [wheelX, -frontZ],
        ].map(([x, z], i) => (
          <mesh key={i} position={[x, r, z]} rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[r, r, 0.08, 10]} />
            <meshStandardMaterial color="#334155" />
          </mesh>
        ))}
      </group>
    );
  }

  if (id === 'train') {
    // 증기기관차: 프레임 + 보일러(원통) + 굴뚝 + 기관실 + 배장기
    const boilR = H * 0.34;
    const boilY = r + H * 0.18 + boilR;
    return (
      <group>
        <mesh position={[0, r + H * 0.09, 0]}>
          <boxGeometry args={[W, H * 0.18, L]} />
          <meshStandardMaterial color="#334155" />
        </mesh>
        <mesh position={[0, boilY, L * 0.14]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[boilR, boilR, L * 0.6, 18]} />
          <meshStandardMaterial color={color} />
        </mesh>
        <mesh position={[0, boilY + boilR + 0.35, L * 0.34]}>
          <cylinderGeometry args={[0.18, 0.27, 0.7, 10]} />
          <meshStandardMaterial color={dark} />
        </mesh>
        <mesh position={[0, r + H * 0.45, -L * 0.3]}>
          <boxGeometry args={[W, H * 0.75, L * 0.32]} />
          <meshStandardMaterial color={color} />
        </mesh>
        {/* 기관실 창 (앞면) */}
        <mesh position={[0, r + H * 0.62, -L * 0.14 + 0.01]}>
          <boxGeometry args={[W * 0.7, H * 0.2, 0.05]} />
          <meshStandardMaterial color={glass} />
        </mesh>
        <mesh position={[0, r + H * 0.85, -L * 0.3]}>
          <boxGeometry args={[W, 0.12, L * 0.36]} />
          <meshStandardMaterial color={dark} />
        </mesh>
        {/* 배장기(앞 경사판) */}
        <mesh position={[0, r * 0.9, L / 2 - 0.28]} rotation-x={-0.6}>
          <boxGeometry args={[W * 0.9, 0.6, 0.35]} />
          <meshStandardMaterial color="#7f1d1d" />
        </mesh>
        <mesh position={[0, boilY, L / 2 - 0.06]}>
          <sphereGeometry args={[0.2, 10, 10]} />
          <meshStandardMaterial
            color="#ffe066"
            emissive="#ffe066"
            emissiveIntensity={0.7}
          />
        </mesh>
        {/* 바퀴 3축 (앞축 조향) */}
        <group ref={wheelL} position={[-wheelX, r, frontZ]}>
          {wheelMesh}
        </group>
        <group ref={wheelR} position={[wheelX, r, frontZ]}>
          {wheelMesh}
        </group>
        {[0, -frontZ].map((z) =>
          [-wheelX, wheelX].map((x) => (
            <group key={`${x}:${z}`} position={[x, r, z]}>
              {wheelMesh}
            </group>
          )),
        )}
      </group>
    );
  }

  if (id === 'subway') {
    // 지하철: 스커트 + 긴 차체 + 창문 밴드 + 출입문 + 지붕 에어컨
    return (
      <group>
        <mesh position={[0, r + H * 0.08, 0]}>
          <boxGeometry args={[W * 0.94, H * 0.16, L * 0.96]} />
          <meshStandardMaterial color="#334155" />
        </mesh>
        <mesh position={[0, r + H * 0.45, 0]}>
          <boxGeometry args={[W, H * 0.62, L]} />
          <meshStandardMaterial color={color} />
        </mesh>
        {/* 측면 창문 밴드 — 차체보다 1cm 넓어 양옆으로 드러난다 */}
        <mesh position={[0, r + H * 0.55, 0]}>
          <boxGeometry args={[W + 0.02, H * 0.2, L * 0.74]} />
          <meshStandardMaterial color={glass} />
        </mesh>
        {/* 출입문 3쌍 */}
        {[-L * 0.27, 0, L * 0.27].map((z) => (
          <mesh key={z} position={[0, r + H * 0.38, z]}>
            <boxGeometry args={[W + 0.03, H * 0.42, 0.55]} />
            <meshStandardMaterial color={dark} />
          </mesh>
        ))}
        {/* 전면 창 */}
        <mesh position={[0, r + H * 0.58, L / 2 - 0.02]}>
          <boxGeometry args={[W * 0.7, H * 0.22, 0.06]} />
          <meshStandardMaterial color={glass} />
        </mesh>
        {/* 지붕 에어컨 */}
        {[-L * 0.2, L * 0.2].map((z) => (
          <mesh key={z} position={[0, r + H * 0.78, z]}>
            <boxGeometry args={[W * 0.5, 0.18, L * 0.16]} />
            <meshStandardMaterial color="#94a3b8" />
          </mesh>
        ))}
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[side * W * 0.28, r + H * 0.32, L / 2 + 0.01]}
          >
            <boxGeometry args={[W * 0.14, 0.14, 0.05]} />
            <meshStandardMaterial
              color="#ffe066"
              emissive="#ffe066"
              emissiveIntensity={0.6}
            />
          </mesh>
        ))}
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[side * W * 0.28, r + H * 0.32, -L / 2 - 0.005]}
          >
            <boxGeometry args={[W * 0.14, 0.12, 0.04]} />
            <meshStandardMaterial
              color="#ef4444"
              emissive="#ef4444"
              emissiveIntensity={0.4}
            />
          </mesh>
        ))}
        {/* 바퀴 4축 (앞축 조향) */}
        <group ref={wheelL} position={[-wheelX, r, frontZ]}>
          {wheelMesh}
        </group>
        <group ref={wheelR} position={[wheelX, r, frontZ]}>
          {wheelMesh}
        </group>
        {[frontZ * 0.5, -frontZ * 0.5, -frontZ].map((z) =>
          [-wheelX, wheelX].map((x) => (
            <group key={`${x}:${z}`} position={[x, r, z]}>
              {wheelMesh}
            </group>
          )),
        )}
      </group>
    );
  }

  // 승용차·스포츠카: 하부 차체 + 뒤로 물린 캐빈(유리+지붕) — 3박스 실루엣으로
  // 실제 차량의 길이 비례가 드러난다. 스포츠카는 낮고 캐빈이 작고 스포일러.
  const slabH = id === 'sports' ? H * 0.45 : H * 0.4;
  const cabinH = H - slabH;
  const cabinL = id === 'sports' ? L * 0.34 : L * 0.42;
  const cabinZ = id === 'sports' ? -L * 0.12 : -L * 0.05;
  return (
    <group>
      {/* 하부 차체 — 범퍼에서 범퍼까지 전체 길이 */}
      <mesh position={[0, r + slabH / 2, 0]}>
        <boxGeometry args={[W, slabH, L]} />
        <meshStandardMaterial color={color} />
      </mesh>
      {/* 캐빈 유리 */}
      <mesh position={[0, r + slabH + cabinH * 0.4, cabinZ]}>
        <boxGeometry args={[W * 0.82, cabinH * 0.72, cabinL]} />
        <meshStandardMaterial color={glass} />
      </mesh>
      {/* 지붕 */}
      <mesh position={[0, r + slabH + cabinH * 0.82, cabinZ]}>
        <boxGeometry args={[W * 0.84, cabinH * 0.3, cabinL * 1.04]} />
        <meshStandardMaterial color={color} />
      </mesh>
      {/* 앞뒤 범퍼 */}
      {[1, -1].map((side) => (
        <mesh key={side} position={[0, r + H * 0.09, side * (L / 2 - 0.06)]}>
          <boxGeometry args={[W, H * 0.16, 0.12]} />
          <meshStandardMaterial color={dark} />
        </mesh>
      ))}
      {/* 전조등 */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * W * 0.3, r + slabH * 0.72, L / 2 + 0.01]}
        >
          <boxGeometry args={[W * 0.18, 0.13, 0.06]} />
          <meshStandardMaterial
            color="#ffe066"
            emissive="#ffe066"
            emissiveIntensity={0.6}
          />
        </mesh>
      ))}
      {/* 후미등 */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * W * 0.32, r + slabH * 0.72, -L / 2 - 0.005]}
        >
          <boxGeometry args={[W * 0.15, 0.1, 0.05]} />
          <meshStandardMaterial
            color="#ef4444"
            emissive="#ef4444"
            emissiveIntensity={0.5}
          />
        </mesh>
      ))}
      {/* 스포일러 (스포츠카) */}
      {id === 'sports' && (
        <>
          {[-1, 1].map((side) => (
            <mesh
              key={side}
              position={[side * W * 0.3, r + slabH + 0.1, -L / 2 + 0.16]}
            >
              <boxGeometry args={[0.07, 0.22, 0.07]} />
              <meshStandardMaterial color={dark} />
            </mesh>
          ))}
          <mesh position={[0, r + slabH + 0.24, -L / 2 + 0.16]}>
            <boxGeometry args={[W * 0.9, 0.06, 0.32]} />
            <meshStandardMaterial color={dark} />
          </mesh>
        </>
      )}
      {/* 앞바퀴 (조향) + 뒷바퀴 */}
      <group ref={wheelL} position={[-wheelX, r, frontZ]}>
        {wheelMesh}
      </group>
      <group ref={wheelR} position={[wheelX, r, frontZ]}>
        {wheelMesh}
      </group>
      {[-wheelX, wheelX].map((x) => (
        <group key={x} position={[x, r, -frontZ]}>
          {wheelMesh}
        </group>
      ))}
    </group>
  );
}

/** R3F 캔버스 래퍼 — 부모(absolute inset-0 등 크기 있는 컨테이너)를 가득 채운다 */
export default function Scene3D(props: Scene3DProps) {
  const { spec, level } = props;
  const camPos: [number, number, number] = [
    level.start.x - Math.sin(level.start.heading) * spec.camDist,
    spec.camHeight,
    level.start.z - Math.cos(level.start.heading) * spec.camDist,
  ];
  return (
    <>
      <Canvas
        camera={{ position: camPos, fov: 55 }}
        dpr={[1, 2]}
        style={{ touchAction: 'none' }}
      >
        <World {...props} />
      </Canvas>
      {/* 백미러 베젤 — GL 후방 뷰 영역과 같은 좌표에 테두리만 씌운다 */}
      <div
        className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-lg shadow-lg ring-4 ring-slate-800/90"
        style={{
          top: MIRROR_TOP,
          width: `${MIRROR_W_FRAC * 100}%`,
          aspectRatio: `${MIRROR_ASPECT}`,
        }}
      />
    </>
  );
}
