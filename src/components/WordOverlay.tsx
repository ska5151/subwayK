import { motion } from 'framer-motion';

interface WordOverlayProps {
  /** 현재 목표 역 이름 (예: '반월당') */
  targetWord: string;
  /** 목표 역 이름의 자모 배열 */
  jamos: string[];
  /** 앞에서부터 일치한 자모 개수 */
  matched: number;
  hasError: boolean;
  /** 노선 색 */
  color: string;
  /** 칩 라벨 ('출발 역' | '다음 역') */
  chipLabel: string;
}

/** 노선도와 입력란 사이에 놓이는 제시어(다음 역 + 자모 타일) 카드 — 컴팩트 */
export default function WordOverlay({
  targetWord,
  jamos,
  matched,
  hasError,
  color,
  chipLabel,
}: WordOverlayProps) {
  // 긴 역명(동대문역사문화공원 등)은 타일을 더 작게 줄여 한 줄에 가깝게 유지
  const small = jamos.length > 16;
  return (
    <div className="flex flex-none justify-center px-3 py-1">
      <div className="flex max-w-full flex-col items-center gap-1 rounded-xl bg-white px-3 py-1.5 shadow-sm ring-1 ring-slate-100">
        <div className="flex items-center gap-1.5">
          <span
            className="rounded-full px-2 py-px text-[10px] font-bold text-white"
            style={{ backgroundColor: color }}
          >
            {chipLabel}
          </span>
          <span className="text-sm font-extrabold tracking-wide text-slate-800">
            {targetWord}
          </span>
        </div>

        {/* 자모 타일 — 입력 진행도에 따라 연하게(30%) → 진하게(100%) */}
        <motion.div
          className="flex max-w-full flex-wrap items-center justify-center gap-[2px]"
          animate={hasError ? { x: [0, -6, 6, -3, 3, 0] } : { x: 0 }}
          transition={{ duration: 0.35 }}
        >
          {jamos.map((jamo, i) => {
            const done = i < matched;
            return (
              <span
                key={`${targetWord}-${i}`}
                className={`flex items-center justify-center rounded-md font-bold transition-all duration-200 ${
                  small
                    ? 'h-5 min-w-[14px] text-[11px]'
                    : 'h-6 min-w-[18px] text-[13px]'
                } ${
                  done
                    ? 'text-white opacity-100 shadow-sm'
                    : 'bg-slate-100 text-slate-500 opacity-30'
                }`}
                style={done ? { backgroundColor: color } : undefined}
              >
                {jamo}
              </span>
            );
          })}
        </motion.div>
      </div>
    </div>
  );
}
