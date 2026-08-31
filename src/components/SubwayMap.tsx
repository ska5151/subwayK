import { AnimatePresence, motion } from 'framer-motion';
import Train from './Train';
import Person from './Person';

/** 승객의 걷기 시작 위치 / 탑승 위치 (출발 역 기준 px) */
const PERSON_START_X = -150;
const PERSON_BOARD_X = -46;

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
  /** 탑승 단계 (출발 역 이름을 입력하는 중 — 승객이 걸어간다) */
  boarding: boolean;
  /** 출발 역 이름의 입력 진행도 0~1 (승객 걷기 위치) */
  personProgress: number;
  /** 급행(부스터) 모드 — 이동이 빨라지고 바람 이펙트가 켜진다 */
  express: boolean;
  /** 콤보 수 (급행 배지 표시용) */
  combo: number;
  /** 오타 누적 수 — 값이 바뀔 때마다 열차 덜컹거림 + 화면 붉은 플래시 */
  errorTick: number;
}

export default function SubwayMap({
  stations,
  color,
  trainPos,
  targetIndex,
  playing,
  finished,
  boarding,
  personProgress,
  express,
  combo,
  errorTick,
}: SubwayMapProps) {
  // 역 사이 간격: 가장 긴 역명이 겹치지 않도록 경로별로 계산
  const longest = stations.reduce((a, b) => Math.max(a, b.length), 0);
  const gap = Math.max(110, longest * 12 + 16);
  const totalWidth = (stations.length - 1) * gap;

  // 출발/정차의 가속-감속 이징. 급행 모드에서는 더 빠르게 질주.
  // 카메라(트랙)와 열차가 같은 트랜지션을 공유해야 화면 중앙에 고정돼 보인다.
  const trainTransition = {
    type: 'tween' as const,
    duration: express ? 0.4 : 0.7,
    ease: [0.45, 0.05, 0.25, 1] as [number, number, number, number],
  };

  // 승객 위치(px, 출발 역 기준)와 카메라 초점
  const personX =
    PERSON_START_X + (PERSON_BOARD_X - PERSON_START_X) * personProgress;
  const trainX = trainPos * gap;
  const focusX = boarding ? personX : trainX;

  return (
    <div className="relative h-full overflow-hidden bg-gradient-to-b from-sky-100 via-sky-50 to-emerald-50">
      {/* 배경 구름 장식 */}
      <motion.div
        className="absolute top-[18%] left-[10%] h-5 w-16 rounded-full bg-white/80 blur-[1px]"
        animate={{ x: [0, 26, 0] }}
        transition={{ duration: express ? 5 : 14, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute top-[26%] right-[12%] h-4 w-12 rounded-full bg-white/70 blur-[1px]"
        animate={{ x: [0, -20, 0] }}
        transition={{ duration: express ? 6 : 18, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* 급행 배지 */}
      {express && (
        <motion.div
          className="absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-full px-3 py-0.5 text-xs font-bold text-white shadow"
          style={{ backgroundColor: color }}
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
        >
          🚄 급행 콤보 ×{combo}
        </motion.div>
      )}

      {/* 카메라 앵커: 화면 가로 중앙이 초점(승객 또는 열차) 위치 */}
      <div className="absolute top-[60%] left-1/2">
        {/* 월드(노선) 전체 — 초점만큼 왼쪽으로 이동(카메라 팔로우) */}
        <motion.div
          className="relative"
          animate={{ x: -focusX }}
          transition={trainTransition}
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
            animate={{ width: Math.max(trainX, 0) }}
            transition={trainTransition}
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

          {/* 승객 — 출발 역 이름을 입력하는 동안 역으로 걸어가 탑승 */}
          <AnimatePresence>
            {boarding && (
              <motion.div
                className="absolute bottom-1"
                animate={{ x: personX, opacity: 1 }}
                initial={{ x: PERSON_START_X, opacity: 1 }}
                exit={{ opacity: 0, y: -6 }}
                transition={trainTransition}
              >
                {/* 센터링은 별도 래퍼로 (framer의 x 트랜스폼과 충돌 방지) */}
                <div className="-translate-x-1/2">
                  <Person walking={playing && personProgress > 0} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 열차 — 월드 좌표에서 이동 (카메라와 같은 트랜지션으로 화면 중앙 고정) */}
          <motion.div
            className="absolute bottom-1"
            animate={{ x: trainX }}
            transition={trainTransition}
          >
            {/* 급행 모드: 열차 뒤 바람 줄기 (열차 후미) */}
            {express && (
              <div className="pointer-events-none absolute top-2 -left-14">
                {[0, 1, 2].map((i) => (
                  <motion.div
                    key={i}
                    className="absolute h-[3px] rounded-full bg-white/80"
                    style={{ top: i * 9 - 4, width: 26 + i * 8 }}
                    animate={{ x: [-20, -80], opacity: [0.9, 0] }}
                    transition={{
                      duration: 0.45,
                      repeat: Infinity,
                      delay: i * 0.12,
                      ease: 'easeOut',
                    }}
                  />
                ))}
              </div>
            )}
            {/* 센터링 래퍼 + 오타 시 덜컹거림 (errorTick 키로 재생) */}
            <div className="-translate-x-1/2">
              <motion.div
                key={errorTick}
                animate={
                  errorTick > 0
                    ? { x: [0, -6, 5, -3, 2, 0], y: [0, 2, -1, 1, 0] }
                    : undefined
                }
                transition={{ duration: 0.35 }}
              >
                <Train
                  moving={playing && !boarding}
                  color={color}
                  express={express}
                />
              </motion.div>
            </div>
          </motion.div>
        </motion.div>
      </div>

      {/* 오타 시 붉은 플래시 (비상 정지 느낌) */}
      {errorTick > 0 && (
        <motion.div
          key={`flash-${errorTick}`}
          className="pointer-events-none absolute inset-0 bg-red-500"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.18, 0] }}
          transition={{ duration: 0.4 }}
        />
      )}
    </div>
  );
}
