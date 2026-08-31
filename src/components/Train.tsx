import { motion } from 'framer-motion';

interface TrainProps {
  /** 주행 중 여부 (미세한 흔들림 연출) */
  moving: boolean;
  /** 노선 색 (차체 색) */
  color: string;
  /** 급행(부스터) 모드 — 전조등이 밝아지고 진동이 빨라진다 */
  express: boolean;
}

/** 오른쪽을 향해 달리는 열차 (측면 뷰 SVG) */
export default function Train({ moving, color, express }: TrainProps) {
  return (
    <motion.div
      animate={moving ? { y: [0, -1.5, 0.5, 0] } : { y: 0 }}
      transition={
        moving
          ? {
              duration: express ? 0.22 : 0.4,
              repeat: Infinity,
              ease: 'easeInOut',
            }
          : { duration: 0.2 }
      }
    >
      <svg width="76" height="43" viewBox="0 0 184 104" fill="none">
        {/* 급행 모드: 전조등 빛줄기 */}
        {express && (
          <>
            <polygon
              points="176,58 184,50 184,78 176,74"
              fill="#ffe066"
              opacity="0.5"
            />
            <circle cx="172" cy="66" r="11" fill="#ffe066" opacity="0.35" />
          </>
        )}
        {/* 바닥 그림자 */}
        <ellipse cx="92" cy="98" rx="78" ry="6" fill="#000" opacity="0.08" />
        {/* 차체 */}
        <path
          d="M10 14 H154 C170 14 180 26 180 44 V72 C180 80 174 86 166 86 H18 C10 86 4 80 4 72 V20 C4 16.7 6.7 14 10 14 Z"
          fill={color}
        />
        {/* 하단 스커트 */}
        <path
          d="M4 62 H180 V72 C180 80 174 86 166 86 H18 C10 86 4 80 4 72 Z"
          fill="#f1f5f9"
        />
        {/* 창문 3개 */}
        <rect x="20" y="26" width="36" height="26" rx="6" fill="#d9f2ff" />
        <rect x="66" y="26" width="36" height="26" rx="6" fill="#d9f2ff" />
        <rect x="112" y="26" width="40" height="26" rx="6" fill="#d9f2ff" />
        {/* 전조등 */}
        <circle
          cx="172"
          cy="66"
          r={express ? 6.5 : 5}
          fill={express ? '#fff3b0' : '#ffe066'}
        />
        {/* 출입문 라인 */}
        <line
          x1="61" y1="18" x2="61" y2="60"
          stroke="rgba(0,0,0,0.18)" strokeWidth="3"
        />
        <line
          x1="107" y1="18" x2="107" y2="60"
          stroke="rgba(0,0,0,0.18)" strokeWidth="3"
        />
        {/* 바퀴 */}
        <circle cx="38" cy="90" r="9" fill="#334155" />
        <circle cx="92" cy="90" r="9" fill="#334155" />
        <circle cx="146" cy="90" r="9" fill="#334155" />
        <circle cx="38" cy="90" r="3.5" fill="#94a3b8" />
        <circle cx="92" cy="90" r="3.5" fill="#94a3b8" />
        <circle cx="146" cy="90" r="3.5" fill="#94a3b8" />
      </svg>
    </motion.div>
  );
}
