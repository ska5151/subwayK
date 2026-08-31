import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { getLineBadge, type Route } from '../data/subway';
import type { RecordResult } from '../utils/records';
import {
  renderTicketPng,
  ticketShareText,
  type TicketData,
} from '../utils/ticket';
import { formatKorean } from '../utils/format';

export interface FinalStats {
  timeMs: number;
  cpm: number;
  accuracy: number;
}

interface ResultModalProps {
  open: boolean;
  route: Route | null;
  stats: FinalStats | null;
  record: RecordResult | null;
  typoCount: number;
  onRetry: () => void;
  onChangeRoute: () => void;
}

/** 게임 결과를 '지하철 승차권' 형태로 보여주고 이미지 공유를 제공하는 모달 */
export default function ResultModal({
  open,
  route,
  stats,
  record,
  typoCount,
  onRetry,
  onChangeRoute,
}: ResultModalProps) {
  const [ticketBlob, setTicketBlob] = useState<Blob | null>(null);
  const [shareMsg, setShareMsg] = useState('');

  const ticketData: TicketData | null = useMemo(() => {
    if (!route || !stats) return null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      regionName: route.regionName,
      lineName: route.lineName,
      badge: getLineBadge({ name: route.lineName }),
      color: route.color,
      directionLabel: route.directionLabel,
      from: route.stations[0],
      to: route.stations[route.stations.length - 1],
      stationCount: route.stations.length,
      timeText: formatKorean(stats.timeMs),
      cpm: stats.cpm,
      accuracy: stats.accuracy,
      typoCount,
      isNewTime: record?.newTime ?? false,
      isNewCpm: record?.newCpm ?? false,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [route, stats, record, typoCount]);

  // 공유 버튼의 사용자 제스처가 만료되지 않도록, 모달이 열릴 때 미리 PNG를 렌더링해 둔다
  useEffect(() => {
    if (!open || !ticketData) {
      setTicketBlob(null);
      setShareMsg('');
      return;
    }
    let alive = true;
    void renderTicketPng(ticketData).then((b) => {
      if (alive) setTicketBlob(b);
    });
    return () => {
      alive = false;
    };
  }, [open, ticketData]);

  const handleShare = async () => {
    if (!ticketData) return;
    const text = ticketShareText(ticketData);
    try {
      if (ticketBlob) {
        const file = new File([ticketBlob], 'subwayk-ticket.png', {
          type: 'image/png',
        });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], text });
          setShareMsg('공유했어요! 🎉');
          return;
        }
        if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': ticketBlob }),
          ]);
          setShareMsg('승차권 이미지를 클립보드에 복사했어요');
          return;
        }
        const url = URL.createObjectURL(ticketBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'subwayk-ticket.png';
        a.click();
        URL.revokeObjectURL(url);
        setShareMsg('승차권 이미지를 저장했어요');
        return;
      }
      await navigator.clipboard.writeText(text);
      setShareMsg('결과를 텍스트로 복사했어요');
    } catch (e) {
      // 사용자가 공유 시트를 닫은 경우는 조용히 무시
      if ((e as DOMException)?.name !== 'AbortError') {
        try {
          await navigator.clipboard.writeText(text);
          setShareMsg('결과를 텍스트로 복사했어요');
        } catch {
          setShareMsg('공유에 실패했어요');
        }
      }
    }
  };

  const anyNew = record?.newTime || record?.newCpm;

  return (
    <AnimatePresence>
      {open && route && stats && ticketData && (
        <motion.div
          className="absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/40 px-6 py-4 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="my-auto w-full max-w-xs overflow-hidden rounded-2xl bg-white text-center shadow-2xl"
            initial={{ scale: 0.85, y: 24, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.9, y: 12, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
          >
            {/* 승차권 상단 밴드 */}
            <div
              className="px-5 py-3 text-white"
              style={{ backgroundColor: route.color }}
            >
              <p className="text-base font-extrabold">🚇 지하철 타자 게임</p>
              <p className="text-[10px] tracking-[0.3em] opacity-80">
                SUBWAY TYPING PASS
              </p>
            </div>

            <div className="px-5 py-4">
              {/* 노선 · 구간 */}
              <div className="flex items-center justify-center gap-1.5">
                <span
                  className="grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold text-white"
                  style={{ backgroundColor: route.color }}
                >
                  {getLineBadge({ name: route.lineName })}
                </span>
                <span className="text-sm font-bold text-slate-700">
                  {route.regionName} {route.lineName} · {route.directionLabel}
                </span>
              </div>
              <p className="mt-1.5 text-lg font-extrabold text-slate-900">
                {ticketData.from} → {ticketData.to}
              </p>

              {/* 절취선 */}
              <div className="my-3 border-t-2 border-dashed border-slate-200" />

              {/* 기록 그리드 */}
              <div className="grid grid-cols-2 gap-y-3 text-center">
                <div>
                  <p className="text-[11px] text-slate-400">소요 시간</p>
                  <p className="text-xl font-extrabold text-slate-900">
                    {ticketData.timeText}
                    {record?.newTime && (
                      <span className="ml-1 align-middle text-[10px] font-bold text-red-500">
                        신기록!
                      </span>
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">평균 타속</p>
                  <p className="text-xl font-extrabold text-slate-900">
                    {stats.cpm}
                    <span className="text-xs font-bold">타/분</span>
                    {record?.newCpm && (
                      <span className="ml-1 align-middle text-[10px] font-bold text-red-500">
                        신기록!
                      </span>
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">정확도</p>
                  <p className="text-xl font-extrabold text-slate-900">
                    {stats.accuracy}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">오타</p>
                  <p className="text-xl font-extrabold text-slate-900">
                    {typoCount}회
                  </p>
                </div>
              </div>

              {/* 신기록 배너 / 내 최고 기록 */}
              {anyNew ? (
                <motion.p
                  className="mt-3 rounded-xl py-2 text-sm font-extrabold text-white"
                  style={{ backgroundColor: route.color }}
                  initial={{ scale: 0.8 }}
                  animate={{ scale: [0.8, 1.06, 1] }}
                >
                  🏆 개인 최고 기록 경신!
                </motion.p>
              ) : (
                record && (
                  <p className="mt-3 text-[11px] text-slate-400">
                    내 최고 기록 {formatKorean(record.best.timeMs)} ·{' '}
                    {record.best.cpm}타/분
                  </p>
                )
              )}

              {/* 바코드 */}
              <div
                className="mx-auto mt-3 h-7 w-44 opacity-80"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(90deg, #0f172a 0 2px, transparent 2px 5px, #0f172a 5px 8px, transparent 8px 10px, #0f172a 10px 11px, transparent 11px 15px)',
                }}
              />
              <p className="mt-1 text-[10px] text-slate-300">
                발행 {ticketData.dateText} · subwayK
              </p>

              {/* 버튼 */}
              <button
                onClick={handleShare}
                className="mt-4 w-full rounded-2xl py-3 text-sm font-bold text-white transition-transform active:scale-95"
                style={{ backgroundColor: route.color }}
              >
                📤 승차권 이미지 공유
              </button>
              <p className="mt-1 h-4 text-[11px] text-slate-400">{shareMsg}</p>
              <div className="mt-1 flex gap-2">
                <button
                  onClick={onRetry}
                  className="flex-1 rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
                >
                  🚇 다시 출발
                </button>
                <button
                  onClick={onChangeRoute}
                  className="flex-1 rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
                >
                  다른 노선 타기
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
