import { useRef, useState, type RefObject } from 'react';
import type { DriveInput } from './physics';

/**
 * 주행 조작 오버레이 — 왼쪽 가상 핸들, 오른쪽 기어·페달.
 * 모든 값은 input ref에 직접 쓴다(물리 루프가 매 프레임 읽음).
 * 포인터 캡처를 걸어 손가락이 버튼 밖으로 미끄러져도 입력이 유지·해제된다.
 */

const MAX_DEG = 140; // 핸들 최대 회전각 (한쪽)

function SteeringWheel({ input }: { input: RefObject<DriveInput> }) {
  const [angle, setAngle] = useState(0);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startPointer: number; startAngle: number } | null>(null);

  const pointerAngle = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return (
      (Math.atan2(
        e.clientY - (r.top + r.height / 2),
        e.clientX - (r.left + r.width / 2),
      ) *
        180) /
      Math.PI
    );
  };

  const apply = (deg: number) => {
    setAngle(deg);
    input.current.steer = deg / MAX_DEG;
  };

  return (
    <div
      ref={ref}
      // shrink-0: flex에서 가로만 줄어들어 타원이 되는 것을 막는다 (정원 유지)
      className="pointer-events-auto relative h-28 w-28 shrink-0 select-none"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { startPointer: pointerAngle(e), startAngle: angle };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        // 화면 좌표는 y가 아래라 시계 방향(오른쪽) 회전 = 각도 증가
        let d = pointerAngle(e) - drag.current.startPointer;
        d = ((d + 540) % 360) - 180; // ±180 경계 정규화
        apply(
          Math.max(-MAX_DEG, Math.min(MAX_DEG, drag.current.startAngle + d)),
        );
      }}
      onPointerUp={() => {
        drag.current = null;
        setDragging(false);
        apply(0); // 손을 떼면 핸들 복원
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
        apply(0);
      }}
    >
      {/* 핸들 본체 */}
      <div
        className="absolute inset-0 rounded-full border-[10px] border-slate-700 bg-slate-900/20 shadow-lg"
        style={{
          transform: `rotate(${angle}deg)`,
          transition: dragging ? 'none' : 'transform 0.25s ease-out',
        }}
      >
        {/* 스포크 3개 + 허브 */}
        <div className="absolute top-1/2 left-1 h-1.5 w-[calc(100%-8px)] -translate-y-1/2 rounded bg-slate-700" />
        <div className="absolute top-1/2 left-1/2 h-[46%] w-1.5 origin-top -translate-x-1/2 rotate-0 rounded bg-slate-700" />
        <div className="absolute top-1/2 left-1/2 grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-slate-700 text-[10px] font-bold text-white">
          🚗
        </div>
      </div>
    </div>
  );
}

function Pedal({
  label,
  className,
  onDown,
  onUp,
}: {
  label: string;
  className: string;
  onDown: () => void;
  onUp: () => void;
}) {
  return (
    <button
      className={`pointer-events-auto shrink-0 touch-manipulation rounded-2xl text-sm font-extrabold text-white shadow-lg select-none active:scale-95 ${className}`}
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      // 결과 오버레이가 누른 도중 뜨면 브라우저가 pointerup 없이 캡처를
      // 회수할 수 있다 — 이때도 반드시 페달을 놓는다 (입력 고착 방지)
      onLostPointerCapture={onUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

export default function DriveControls({
  input,
}: {
  input: RefObject<DriveInput>;
}) {
  const [gear, setGear] = useState<1 | -1>(1);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <SteeringWheel input={input} />

      <div className="flex shrink-0 items-end gap-1.5">
        {/* 기어 (전진/후진) */}
        <button
          onClick={() => {
            const next = gear === 1 ? -1 : 1;
            setGear(next);
            input.current.gear = next;
          }}
          className={`pointer-events-auto mb-1 grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-xl text-base font-extrabold text-white shadow-lg select-none active:scale-95 ${
            gear === 1 ? 'bg-sky-600' : 'bg-purple-600'
          }`}
        >
          {gear === 1 ? 'D' : 'R'}
        </button>
        <Pedal
          label="브레이크"
          className="h-20 w-16 bg-red-500"
          onDown={() => {
            input.current.brake = 1;
          }}
          onUp={() => {
            input.current.brake = 0;
          }}
        />
        <Pedal
          label="엑셀"
          className="h-28 w-16 bg-emerald-500"
          onDown={() => {
            input.current.accel = 1;
          }}
          onUp={() => {
            input.current.accel = 0;
          }}
        />
      </div>
    </div>
  );
}
