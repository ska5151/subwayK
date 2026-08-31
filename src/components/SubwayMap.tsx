import { motion } from 'framer-motion';
import Train from './Train';

/** 출발/정차의 가속-감속 느낌을 주는 이징 커브 */
const TRAIN_TRANSITION = {
  type: 'tween' as const,
  duration: 0.7,
  ease: [0.45, 0.05, 0.25, 1] as [number, number, number, number],
};

interface SubwayMapProps {
  stations: string[];
  /** 노선 색 */
  color: string;
  /** 열차의 현재 위치 (역 단위 실수. 예: 3.42 = 3번 역과 4번 역 사이 42% 지점) */
  trainPos: number;
  /** 현재 입력 목표인 역 인덱스 */
  targetIndex: number;
  playing: boolean;
  finished: boolean;
}

export default function SubwayMap({
  stations,
  color,
  trainPos,
  targetIndex,
  playing,
  finished,
}: SubwayMapProps) {
  // 역 사이 간격: 가장 긴 역명이 겹치지 않도록 경로별로 계산
  const longest = stations.reduce((a, b) => Math.max(a, b.length), 0);
  const gap = Math.max(110, longest * 12 + 16);
  const totalWidth = (stations.length - 1) * gap;

  return (
    <div className="relative h-full overflow-hidden bg-gradient-to-b from-sky-100 via-sky-50 to-emerald-50">
      {/* 배경 구름 장식 */}
      <motion.div
        className="absolute top-[18%] left-[10%] h-5 w-16 rounded-full bg-white/80 blur-[1px]"
        animate={{ x: [0, 26, 0] }}
        transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute top-[26%] right-[12%] h-4 w-12 rounded-full bg-white/70 blur-[1px]"
        animate={{ x: [0, -20, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* 카메라 앵커: 화면 가로 중앙이 열차의 현재 위치 */}
      <div className="absolute top-[60%] left-1/2">
        {/* 노선 트랙 — 열차 위치만큼 왼쪽으로 이동(카메라 팔로우) */}
        <motion.div
          className="relative"
          animate={{ x: -trainPos * gap }}
          transition={TRAIN_TRANSITION}
        >
          {/* 전체 노선 (회색 바탕) */}
          <div
            className="absolute -translate-y-1/2 rounded-full bg-slate-300/70"
            style={{ width: totalWidth, height: 8 }}
          />
          {/* 지나온 노선 (노선색) */}
          <motion.div
            className="absolute -translate-y-1/2 rounded-full"
            style={{ height: 8, backgroundColor: color }}
            animate={{ width: Math.max(trainPos * gap, 0) }}
            transition={TRAIN_TRANSITION}
          />

          {/* 역 마커 + 역명 (순환선은 같은 이름이 두 번 나올 수 있어 인덱스 키 사용) */}
          {stations.map((name, i) => {
            const passed = trainPos >= i - 0.001;
            const isTarget = !finished && i === targetIndex;
            return (
              <div key={i} className="absolute top-0" style={{ left: i * gap }}>
                {/* 목표 역 펄스 링 */}
                {isTarget && (
                  <motion.div
                    className="absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{ backgroundColor: `${color}33` }}
                    animate={{ scale: [0.6, 1.15, 0.6] }}
                    transition={{ duration: 1.6, repeat: Infinity }}
                  />
                )}
                {/* 역 점 */}
                <div
                  className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 bg-white transition-colors duration-300"
                  style={{
                    borderColor: passed ? color : '#cbd5e1',
                  }}
                />
                {/* 역명 */}
                <div
                  className={`absolute top-4 left-1/2 -translate-x-1/2 text-[11px] whitespace-nowrap transition-all duration-300 ${
                    isTarget
                      ? 'scale-110 font-bold'
                      : passed
                        ? 'font-medium text-slate-600'
                        : 'text-slate-400'
                  }`}
                  style={isTarget ? { color } : undefined}
                >
                  {name}
                </div>
              </div>
            );
          })}
        </motion.div>

        {/* 열차 — 카메라 기준 고정 (트랙이 흘러가며 이동감 표현) */}
        <div className="absolute bottom-1 left-0 -translate-x-1/2">
          <Train moving={playing} color={color} />
        </div>
      </div>
    </div>
  );
}
