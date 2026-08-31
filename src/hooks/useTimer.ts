import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 게임용 스톱워치 훅.
 * start() 시점부터 100ms 간격으로 elapsed(ms)를 갱신한다.
 */
export default function useTimer() {
  const [elapsed, setElapsed] = useState(0);
  const startTimeRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clear = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const start = useCallback(() => {
    startTimeRef.current = performance.now();
    setElapsed(0);
    clear();
    intervalRef.current = setInterval(() => {
      if (startTimeRef.current !== null) {
        setElapsed(performance.now() - startTimeRef.current);
      }
    }, 100);
  }, []);

  /** 정지하고 최종 기록(ms)을 반환 */
  const stop = useCallback(() => {
    clear();
    if (startTimeRef.current === null) return 0;
    const final = performance.now() - startTimeRef.current;
    setElapsed(final);
    return final;
  }, []);

  const reset = useCallback(() => {
    clear();
    startTimeRef.current = null;
    setElapsed(0);
  }, []);

  // 언마운트 시 인터벌 정리
  useEffect(() => clear, []);

  return { elapsed, start, stop, reset };
}
