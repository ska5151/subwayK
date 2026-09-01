import { useEffect, useRef, useState } from 'react';
import type { GamePhase } from '../types';

interface PuzzleTile {
  /** 원래 자모 순서상 위치 (중복 자모 구분용 고유 id) */
  id: number;
  jamo: string;
}

interface PuzzlePadProps {
  phase: GamePhase;
  /** 목표 역 이름의 자모 배열 (정답 순서) */
  jamos: string[];
  /** 앞에서부터 맞힌 자모 개수 */
  matched: number;
  /** 오답 직후 잠깐 켜지는 오류 플래시 */
  flashError: boolean;
  /** 노선 색 */
  color: string;
  /** 실시간 평균 타속 (타/분, 자모 기준) */
  cpm: number;
  /** 실시간 정확도 (%) */
  accuracy: number;
  /** 무오타 연속 클리어 콤보 */
  combo: number;
  /** 정답 조각을 눌렀을 때 */
  onCorrect: () => void;
  /** 오답 조각을 눌렀을 때 */
  onWrong: () => void;
}

/** 자모 조각을 무작위로 섞는다. 섞은 결과가 정답 순서 그대로면 다시 섞는다. */
function shuffleTiles(jamos: string[]): PuzzleTile[] {
  const tiles = jamos.map((jamo, id) => ({ id, jamo }));
  for (let attempt = 0; attempt < 5; attempt++) {
    for (let i = tiles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
    }
    if (tiles.some((t, i) => t.jamo !== jamos[i])) break;
  }
  return tiles;
}

/**
 * 퍼즐 모드 입력판 — 타자 대신 뒤죽박죽 섞인 자모 조각을 순서대로 터치한다.
 * 조각 배치는 마운트 시 한 번 섞으므로, 역(단어)이 바뀔 때는 부모가 key로
 * 리마운트해 새 퍼즐을 만든다.
 */
export default function PuzzlePad({
  phase,
  jamos,
  matched,
  flashError,
  color,
  cpm,
  accuracy,
  combo,
  onCorrect,
  onWrong,
}: PuzzlePadProps) {
  const [tiles] = useState(() => shuffleTiles(jamos));
  /** 이미 맞혀서 사라진 조각 id 집합 */
  const [usedIds, setUsedIds] = useState<ReadonlySet<number>>(new Set());
  /** 방금 잘못 누른 조각 id (빨간 플래시 연출) */
  const [wrongId, setWrongId] = useState<number | null>(null);
  const wrongTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (wrongTimerRef.current !== null) clearTimeout(wrongTimerRef.current);
    },
    [],
  );

  const handleTap = (tile: PuzzleTile) => {
    if (phase === 'finished' || usedIds.has(tile.id)) return;
    if (tile.jamo === jamos[matched]) {
      setUsedIds((prev) => new Set(prev).add(tile.id));
      onCorrect();
    } else {
      setWrongId(tile.id);
      if (wrongTimerRef.current !== null) clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = setTimeout(() => setWrongId(null), 350);
      onWrong();
    }
  };

  // 긴 역명(동대문역사문화공원 등)은 조각을 작게 줄여 판이 화면을 덮지 않게 한다
  const small = tiles.length > 16;

  return (
    <div className="flex-none bg-white px-4 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
      <div
        className={`flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border-2 px-3 py-2.5 transition-colors ${
          flashError ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-slate-50'
        }`}
      >
        {tiles.map((tile) => {
          const used = usedIds.has(tile.id);
          const wrong = wrongId === tile.id;
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => handleTap(tile)}
              disabled={used || phase === 'finished'}
              aria-label={`자모 조각 ${tile.jamo}`}
              className={`flex items-center justify-center border-2 font-bold transition-all duration-150 ${
                small
                  ? 'h-8 min-w-[26px] rounded-lg px-1 text-sm'
                  : 'h-10 min-w-[34px] rounded-xl px-1.5 text-lg'
              } ${
                used
                  ? 'pointer-events-none scale-75 border-transparent opacity-0'
                  : wrong
                    ? 'border-red-400 bg-red-100 text-red-500'
                    : 'border-slate-200 bg-white text-slate-800 shadow-sm active:scale-90'
              }`}
            >
              {tile.jamo}
            </button>
          );
        })}
      </div>

      {/* 상태 힌트 / 실시간 타속·정확도 */}
      <p
        className={`mt-0.5 h-4 text-center text-[11px] tabular-nums ${flashError ? 'font-semibold text-red-500' : 'text-slate-400'}`}
      >
        {flashError ? (
          '🚨 앗, 다른 조각이에요! 순서에 맞는 조각을 찾아보세요'
        ) : phase === 'ready' ? (
          '출발 역의 자모 조각을 순서대로 누르세요 — 첫 조각에 타이머 시작!'
        ) : phase === 'playing' ? (
          <>
            ⚡ <b className="text-slate-600">{cpm}</b>타/분 · 정확도{' '}
            <b className="text-slate-600">{accuracy}%</b>
            {combo >= 2 ? (
              <b style={{ color }}> · 🚄급행 ×{combo}</b>
            ) : combo === 1 ? (
              ' · 콤보 1'
            ) : null}
          </>
        ) : (
          ''
        )}
      </p>
    </div>
  );
}
