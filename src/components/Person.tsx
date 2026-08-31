import { motion } from 'framer-motion';

interface PersonProps {
  /** 걷는 중 여부 (false면 서 있는 자세) */
  walking: boolean;
}

const GAIT = { duration: 0.4, repeat: Infinity, ease: 'linear' as const };

/** 오른쪽(출발 역 방향)을 향해 서 있거나 걸어가는 승객 실루엣 */
export default function Person({ walking }: PersonProps) {
  return (
    <motion.div
      animate={walking ? { y: [0, -1.5, 0] } : { y: 0 }}
      transition={walking ? GAIT : { duration: 0.2 }}
    >
      <svg width="26" height="42" viewBox="0 0 26 42" fill="none">
        {/* 머리 */}
        <circle cx="14" cy="7" r="5.5" fill="#334155" />
        {/* 몸통 */}
        <rect x="9.5" y="13.5" width="9" height="14" rx="4.5" fill="#334155" />
        {/* 팔 (걸을 때 앞뒤로 흔들림) */}
        <motion.line
          x1="14"
          y1="17"
          y2="25"
          animate={walking ? { x2: [19, 9, 19] } : { x2: 16 }}
          transition={walking ? GAIT : { duration: 0.2 }}
          stroke="#334155"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        {/* 다리 (가위걸음) */}
        <motion.line
          x1="12.5"
          y1="27"
          y2="40"
          animate={walking ? { x2: [7, 17, 7] } : { x2: 11 }}
          transition={walking ? GAIT : { duration: 0.2 }}
          stroke="#334155"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <motion.line
          x1="15.5"
          y1="27"
          y2="40"
          animate={walking ? { x2: [20, 10, 20] } : { x2: 17 }}
          transition={walking ? GAIT : { duration: 0.2 }}
          stroke="#334155"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
}
