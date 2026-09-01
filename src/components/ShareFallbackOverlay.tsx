import { motion } from 'framer-motion';

interface ShareFallbackOverlayProps {
  /** 결과 이미지 데이터 URL (준비 전이면 null) */
  imageUrl: string | null;
  copyMsg: string;
  /** 닫기 버튼 색 (게임 테마색) */
  accentColor: string;
  onCopyText: () => void;
  onClose: () => void;
}

/**
 * '길게 눌러 저장' 폴백 오버레이 — 공유 시트를 못 쓰는 인앱 브라우저용.
 * 스크롤되는 모달 컨테이너의 자식이 아니라 형제로 두어 항상 화면 전체를
 * 덮는다. AnimatePresence 안에서 key와 함께 조건부 렌더링할 것.
 */
export default function ShareFallbackOverlay({
  imageUrl,
  copyMsg,
  accentColor,
  onCopyText,
  onClose,
}: ShareFallbackOverlayProps) {
  return (
    <motion.div
      className="absolute inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-900/70 px-6 py-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="my-auto w-full max-w-xs rounded-2xl bg-white p-4 text-center shadow-2xl">
        <p className="text-sm font-extrabold text-slate-800">
          📌 이미지를 길게 눌러 저장하세요
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          이 브라우저는 바로 공유를 지원하지 않아요.
          <br />
          저장한 이미지를 카카오톡 등에서 공유해 주세요 (PC는 우클릭)
        </p>
        {imageUrl && (
          <img
            src={imageUrl}
            alt="게임 결과 이미지"
            className="mt-3 w-full rounded-xl ring-1 ring-slate-200"
          />
        )}
        <button
          onClick={onCopyText}
          className="mt-3 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
        >
          📋 결과 텍스트 복사
        </button>
        <p className="mt-1 h-4 text-[11px] text-slate-400">{copyMsg}</p>
        <button
          onClick={onClose}
          className="mt-1 w-full rounded-2xl py-2.5 text-sm font-bold text-white transition-transform active:scale-95"
          style={{ backgroundColor: accentColor }}
        >
          닫기
        </button>
      </div>
    </motion.div>
  );
}
