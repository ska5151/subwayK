import { AnimatePresence, motion } from 'framer-motion';
import { formatKorean } from '../utils/format';

interface ResultModalProps {
  open: boolean;
  /** 총 소요 시간 (ms) */
  timeMs: number;
  /** 통과한 정거장 수 */
  stationCount: number;
  /** 오타 횟수 */
  typoCount: number;
  lastStation: string;
  /** 완주한 경로 설명 (예: '대구 2호선 · 영남대방면') */
  routeLabel: string;
  /** 노선 색 */
  color: string;
  onRetry: () => void;
  onChangeRoute: () => void;
}

export default function ResultModal({
  open,
  timeMs,
  stationCount,
  typoCount,
  lastStation,
  routeLabel,
  color,
  onRetry,
  onChangeRoute,
}: ResultModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="w-full max-w-xs rounded-3xl bg-white px-6 py-7 text-center shadow-2xl"
            initial={{ scale: 0.8, y: 24, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.9, y: 12, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
          >
            <div className="text-4xl">🎉</div>
            <h2 className="mt-2 text-xl font-extrabold text-slate-800">
              {lastStation}역 도착!
            </h2>
            <p className="mt-1 text-sm text-slate-400">{routeLabel} 완주</p>

            <div className="mt-4 rounded-2xl bg-slate-50 py-4">
              <p className="text-xs font-medium text-slate-400">총 소요 시간</p>
              <p className="mt-1 text-3xl font-extrabold" style={{ color }}>
                {formatKorean(timeMs)}
              </p>
            </div>

            <div className="mt-3 flex justify-center gap-6 text-sm text-slate-500">
              <span>
                정거장 <b className="text-slate-700">{stationCount}개</b>
              </span>
              <span>
                오타 <b className="text-slate-700">{typoCount}회</b>
              </span>
            </div>

            <button
              onClick={onRetry}
              className="mt-5 w-full rounded-2xl py-3.5 text-base font-bold text-white transition-transform active:scale-95"
              style={{ backgroundColor: color }}
            >
              🚇 다시 출발하기
            </button>
            <button
              onClick={onChangeRoute}
              className="mt-2 w-full rounded-2xl bg-slate-100 py-3 text-sm font-bold text-slate-600 transition-transform active:scale-95"
            >
              다른 노선 타기
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
