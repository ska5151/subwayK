import { useEffect, useMemo, useRef, useState } from 'react';
import {
  canPlace,
  cellsOf,
  COLS,
  expandableCells,
  occupancyOf,
  ROWS,
  shapeAt,
} from './logic';
import type {
  GridCell,
  ItemCalc,
  ItemDef,
  OwnedItem,
  PlacedItem,
  Rotation,
} from './types';

/**
 * 가방 그리드 + 대기 아이템(스태시) + 드래그 앤 드롭.
 *
 * 라이브러리 없이 포인터 이벤트로 구현한다 — 다중 칸 모양의 스냅·충돌
 * 판정은 어차피 그리드 수학으로 직접 계산해야 하고, 모바일에서
 * setPointerCapture + touch-action:none 조합이 가장 안정적이다.
 *
 * 조작: 끌어서 배치/이동, 탭(이동 8px 미만)하면 회전, 가방 밖에 놓으면
 * 스태시로 복귀. PC는 드래그 중 R 키로도 회전할 수 있다.
 */

const GAP = 3; // px — 그리드 칸 간격 (좌표 계산에 쓰이므로 CSS와 함께 바꿀 것)
const DRAG_THRESHOLD = 8; // px — 이 미만 이동은 탭(회전)으로 취급

interface DragState {
  uid: number;
  def: ItemDef;
  rotation: Rotation;
  from: 'grid' | 'stash';
  /** 포인터 → 고스트(모양 좌상단) 픽셀 오프셋 */
  grabDx: number;
  grabDy: number;
  /** 터치는 손가락에 가려지지 않게 고스트를 위로 띄운다 */
  lift: number;
  started: boolean;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  cellPx: number;
  /** 스냅된 배치 후보 좌상단 칸 (가방 근처가 아니면 null) */
  hover: GridCell | null;
  valid: boolean;
}

interface BackpackBoardProps {
  placed: PlacedItem[];
  stash: OwnedItem[];
  unlocked: boolean[];
  /** computeStats 결과 — 시너지 발광·배지 표시용 */
  calcByUid: Map<number, ItemCalc>;
  /** 배치 단계에서만 드래그·회전·확장 허용 */
  interactive: boolean;
  expandTokens: number;
  onPlace: (uid: number, origin: GridCell, rotation: Rotation) => void;
  onMove: (uid: number, origin: GridCell, rotation: Rotation) => void;
  onToStash: (uid: number) => void;
  onRotatePlaced: (uid: number) => void;
  onRotateStash: (uid: number) => void;
  onDiscard: (uid: number) => void;
  onExpand: (index: number) => void;
  /** 아이템을 만질 때마다 정보줄에 보여줄 아이템 알림 */
  onInfo: (def: ItemDef) => void;
}

/** 모양의 첫 번째 점유 칸 (이모지를 그리는 기준 칸) */
function anchorOf(shape: number[][]): { r: number; c: number } {
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c]) return { r, c };
  return { r: 0, c: 0 };
}

/** 나침반 화살표 — 회전 각도만큼 돌아간 ↑ */
function CompassArrow({ rotation }: { rotation: Rotation }) {
  return (
    <span
      className="pointer-events-none absolute right-0 top-0 text-[9px] font-black leading-none text-amber-700"
      style={{ transform: `rotate(${rotation}deg)` }}
    >
      ↑
    </span>
  );
}

/** 아이템 모양 미니 렌더링 — 스태시·보상 카드·드래그 고스트 공용 */
export function ShapeMini({
  def,
  rotation,
  cell,
  gap = 2,
  ghost = false,
}: {
  def: ItemDef;
  rotation: Rotation;
  cell: number;
  gap?: number;
  ghost?: boolean;
}) {
  const shape = shapeAt(def.shape, rotation);
  const anchor = anchorOf(shape);
  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns: `repeat(${shape[0].length}, ${cell}px)`,
        gap,
      }}
    >
      {shape.flatMap((row, r) =>
        row.map((v, c) => (
          <div
            key={`${r}-${c}`}
            className={
              v
                ? 'relative grid place-items-center rounded-[4px] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.1)]'
                : ''
            }
            style={{
              width: cell,
              height: cell,
              backgroundColor: v ? def.color : undefined,
              opacity: ghost ? 0.9 : undefined,
            }}
          >
            {v === 1 && r === anchor.r && c === anchor.c && (
              <>
                <span style={{ fontSize: Math.round(cell * 0.58) }}>
                  {def.emoji}
                </span>
                {def.effect === 'COMPASS' && <CompassArrow rotation={rotation} />}
              </>
            )}
          </div>
        )),
      )}
    </div>
  );
}

export default function BackpackBoard(props: BackpackBoardProps) {
  const {
    placed,
    stash,
    unlocked,
    calcByUid,
    interactive,
    expandTokens,
    onDiscard,
    onExpand,
  } = props;

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const updateDrag = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  // 윈도우 리스너에서 항상 최신 props를 읽기 위한 미러 (nback의 ref 패턴)
  const propsRef = useRef(props);
  propsRef.current = props;

  /** 현재 포인터 위치에서 스냅 칸·배치 가능 여부 재계산 */
  const computeHover = (d: DragState, clientX: number, clientY: number): DragState => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return { ...d, x: clientX, y: clientY, hover: null, valid: false };
    const cellPx = (rect.width - GAP * (COLS - 1)) / COLS;
    const step = cellPx + GAP;
    const ghostLeft = clientX - d.grabDx;
    const ghostTop = clientY - d.grabDy - d.lift;
    const ox = Math.round((ghostLeft - rect.left) / step);
    const oy = Math.round((ghostTop - rect.top) / step);
    const shape = shapeAt(d.def.shape, d.rotation);
    const near =
      ox > -shape[0].length && ox < COLS && oy > -shape.length && oy < ROWS;
    const p = propsRef.current;
    const occ = occupancyOf(p.placed, d.from === 'grid' ? d.uid : undefined);
    const origin = { x: ox, y: oy };
    return {
      ...d,
      x: clientX,
      y: clientY,
      cellPx,
      hover: near ? origin : null,
      valid: near && canPlace(shape, origin, p.unlocked, occ),
    };
  };
  const computeHoverRef = useRef(computeHover);
  computeHoverRef.current = computeHover;

  // ── 드래그 진행·종료는 윈도우에서 받는다 (셀에 setPointerCapture를 걸어도 버블링됨) ──
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
      if (!d.started && dist < DRAG_THRESHOLD) return;
      updateDrag(
        computeHoverRef.current({ ...d, started: true }, e.clientX, e.clientY),
      );
    };
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const p = propsRef.current;
      if (!d.started) {
        // 탭 — 회전 + 정보줄 갱신
        if (d.from === 'grid') p.onRotatePlaced(d.uid);
        else p.onRotateStash(d.uid);
        p.onInfo(d.def);
      } else if (d.hover && d.valid) {
        if (d.from === 'stash') p.onPlace(d.uid, d.hover, d.rotation);
        else p.onMove(d.uid, d.hover, d.rotation);
      } else if (d.from === 'grid') {
        // 가방 밖에 놓으면 스태시로 복귀 — 가방 안 무효 위치는 원위치
        const rect = gridRef.current?.getBoundingClientRect();
        const inside =
          rect &&
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        if (!inside) p.onToStash(d.uid);
      }
      updateDrag(null);
    };
    const onCancel = (e: PointerEvent) => {
      const d = dragRef.current;
      if (d && e.pointerId === d.pointerId) updateDrag(null);
    };
    // PC 보너스: 드래그 중 R 키로 회전
    const onKey = (e: KeyboardEvent) => {
      const d = dragRef.current;
      if (!d || e.key.toLowerCase() !== 'r') return;
      e.preventDefault();
      const rotated = { ...d, rotation: ((d.rotation + 90) % 360) as Rotation };
      updateDrag(computeHoverRef.current(rotated, rotated.x, rotated.y));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const startDrag = (
    e: React.PointerEvent,
    item: OwnedItem,
    from: 'grid' | 'stash',
    grabDx: number,
    grabDy: number,
  ) => {
    if (!interactive || dragRef.current) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const rect = gridRef.current?.getBoundingClientRect();
    const cellPx = rect ? (rect.width - GAP * (COLS - 1)) / COLS : 48;
    updateDrag({
      uid: item.uid,
      def: item.def,
      rotation: item.rotation,
      from,
      grabDx,
      grabDy,
      lift: e.pointerType === 'touch' ? 48 : 0,
      started: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      cellPx,
      hover: null,
      valid: false,
    });
  };

  const startFromGrid = (e: React.PointerEvent, item: PlacedItem) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cellPx = (rect.width - GAP * (COLS - 1)) / COLS;
    const step = cellPx + GAP;
    const itemLeft = rect.left + item.origin.x * step;
    const itemTop = rect.top + item.origin.y * step;
    startDrag(e, item, 'grid', e.clientX - itemLeft, e.clientY - itemTop);
  };

  const startFromStash = (e: React.PointerEvent, item: OwnedItem) => {
    const rect = gridRef.current?.getBoundingClientRect();
    const cellPx = rect ? (rect.width - GAP * (COLS - 1)) / COLS : 48;
    startDrag(e, item, 'stash', cellPx / 2, cellPx / 2);
  };

  /* ── 파생 렌더 데이터 ── */
  const occ = useMemo(() => occupancyOf(placed), [placed]);
  const placedByUid = useMemo(
    () => new Map(placed.map((p) => [p.uid, p])),
    [placed],
  );
  const anchorByIdx = useMemo(() => {
    const m = new Map<number, PlacedItem>();
    for (const p of placed) {
      const a = cellsOf(shapeAt(p.def.shape, p.rotation), p.origin)[0];
      m.set(a.y * COLS + a.x, p);
    }
    return m;
  }, [placed]);
  const expandable = useMemo(
    () =>
      interactive && expandTokens > 0
        ? expandableCells(unlocked)
        : new Set<number>(),
    [interactive, expandTokens, unlocked],
  );
  /** 드래그 미리보기 — 칸 인덱스 → 배치 가능 여부 */
  const hoverMarks = useMemo(() => {
    const m = new Map<number, boolean>();
    if (!drag?.started || !drag.hover) return m;
    for (const c of cellsOf(shapeAt(drag.def.shape, drag.rotation), drag.hover)) {
      if (c.x >= 0 && c.x < COLS && c.y >= 0 && c.y < ROWS)
        m.set(c.y * COLS + c.x, drag.valid);
    }
    return m;
  }, [drag]);

  return (
    <div
      className="select-none [-webkit-touch-callout:none]"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* ── 가방 그리드 ── */}
      <div className="mx-auto w-full max-w-[300px] rounded-2xl bg-amber-900/15 p-2 ring-1 ring-amber-900/10">
        <div ref={gridRef} className="grid grid-cols-5 gap-[3px]">
          {Array.from({ length: COLS * ROWS }, (_, idx) => {
            const uid = occ[idx];
            const item = uid !== null ? placedByUid.get(uid) : undefined;
            const calc = uid !== null ? calcByUid.get(uid) : undefined;
            const anchorItem = anchorByIdx.get(idx);
            const isUnlocked = unlocked[idx];
            const canExpand = expandable.has(idx);
            const beingDragged =
              drag?.started === true && drag.from === 'grid' && drag.uid === uid;
            const mark = hoverMarks.get(idx);
            const glow =
              calc &&
              (calc.cursed
                ? 'bpk-cursed 1.6s ease-in-out infinite'
                : calc.buffed || calc.providerActive
                  ? 'bpk-glow 1.6s ease-in-out infinite'
                  : undefined);
            return (
              <div
                key={idx}
                onPointerDown={
                  item && interactive ? (e) => startFromGrid(e, item) : undefined
                }
                onClick={canExpand ? () => onExpand(idx) : undefined}
                className={`relative aspect-square rounded-md ${
                  item
                    ? 'cursor-grab touch-none'
                    : isUnlocked
                      ? 'bg-white/80'
                      : canExpand
                        ? 'cursor-pointer bg-amber-100/60'
                        : 'bg-amber-950/10'
                }`}
                style={
                  item
                    ? {
                        backgroundColor: item.def.color,
                        opacity: beingDragged ? 0.35 : 1,
                        boxShadow: 'inset 0 0 0 2px rgba(0,0,0,0.08)',
                        animation: glow,
                      }
                    : undefined
                }
              >
                {/* 잠긴 칸 — 확장 가능하면 ＋, 아니면 옅은 자물쇠 */}
                {!item && !isUnlocked && (
                  <span
                    className={`absolute inset-0 grid place-items-center ${
                      canExpand
                        ? 'text-lg font-black text-amber-600'
                        : 'text-[11px] opacity-20'
                    }`}
                    style={
                      canExpand
                        ? { animation: 'bpk-expand 1.1s ease-in-out infinite' }
                        : undefined
                    }
                  >
                    {canExpand ? '＋' : '🔒'}
                  </span>
                )}

                {/* 아이템 이모지 (모양의 기준 칸에만) + 시너지 배지 */}
                {anchorItem && !beingDragged && (
                  <span className="pointer-events-none absolute inset-0 grid place-items-center text-2xl">
                    {anchorItem.def.emoji}
                  </span>
                )}
                {anchorItem && anchorItem.def.effect === 'COMPASS' && (
                  <CompassArrow rotation={anchorItem.rotation} />
                )}
                {anchorItem && calc?.buffed && (
                  <span className="pointer-events-none absolute left-0 top-0 text-[10px]">
                    ✨
                  </span>
                )}
                {anchorItem && calc?.cursed && (
                  <span className="pointer-events-none absolute left-0 top-0 text-[10px]">
                    💀
                  </span>
                )}
                {anchorItem && calc && calc.hits > 1 && (
                  <span className="pointer-events-none absolute bottom-0 right-0.5 text-[9px] font-black text-violet-700">
                    ⚡x{calc.hits}
                  </span>
                )}

                {/* 드래그 미리보기 — 초록(배치 가능)/빨강(불가) */}
                {mark !== undefined && (
                  <span
                    className={`pointer-events-none absolute inset-0 rounded-md ${
                      mark
                        ? 'bg-green-400/60 ring-2 ring-green-500'
                        : 'bg-red-400/60 ring-2 ring-red-500'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── 대기 아이템 (스태시) — 배치 단계에서만 ── */}
      {interactive && (
        <div className="mx-auto mt-2 w-full max-w-[300px] rounded-xl bg-white/70 p-2 ring-1 ring-amber-900/10">
          <p className="text-[10px] font-bold text-amber-900/50">
            🧺 대기 아이템 — 끌어서 배치 · 탭하면 회전
          </p>
          <div className="mt-1.5 flex min-h-[40px] flex-wrap items-center gap-2.5">
            {stash.length === 0 && (
              <p className="text-[11px] text-slate-400">
                비었어요 — 전투에서 이기면 아이템을 얻어요
              </p>
            )}
            {stash.map((it) => (
              <div
                key={it.uid}
                onPointerDown={(e) => startFromStash(e, it)}
                className="relative cursor-grab touch-none rounded-lg bg-amber-100/70 p-1.5 ring-1 ring-amber-900/10"
                style={{
                  opacity:
                    drag?.started && drag.from === 'stash' && drag.uid === it.uid
                      ? 0.3
                      : 1,
                }}
              >
                <ShapeMini def={it.def} rotation={it.rotation} cell={18} />
                <button
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onDiscard(it.uid)}
                  aria-label={`${it.def.name} 버리기`}
                  className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-slate-400 text-[9px] font-bold leading-none text-white"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── 드래그 고스트 — 손가락 위에 떠서 따라온다 ── */}
      {drag?.started && (
        <div
          className="pointer-events-none fixed z-50 drop-shadow-lg"
          style={{
            left: drag.x - drag.grabDx,
            top: drag.y - drag.grabDy - drag.lift,
          }}
        >
          <ShapeMini
            def={drag.def}
            rotation={drag.rotation}
            cell={drag.cellPx}
            gap={GAP}
            ghost
          />
        </div>
      )}
    </div>
  );
}
