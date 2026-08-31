import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Hangul from 'hangul-js';
import { getLineBadge, type Route } from './data/subway';
import StartScreen from './components/StartScreen';
import SubwayMap from './components/SubwayMap';
import WordOverlay from './components/WordOverlay';
import TypingBar from './components/TypingBar';
import ResultModal from './components/ResultModal';
import useTimer from './hooks/useTimer';
import { formatClock } from './utils/format';
import type { GamePhase } from './types';

/**
 * 입력 처리 설계 — "누적-슬라이스" 방식
 *
 * 게임 중에는 input을 절대 프로그램으로 비우거나 고치지 않는다(uncontrolled).
 * 모바일 한글 IME 조합 중에 값을 건드리면 잔여 조합(이전 단어의 마지막
 * 글자)이 다음 입력에 섞여 나오기 때문이다. 대신 입력 전체를 자모 스트림으로
 * 펼친 뒤, 완성한 단어들의 자모 개수(consumed)만큼 건너뛴 슬라이스를 현재
 * 목표 역 이름과 비교한다.
 *
 * 레이아웃 — 모든 요소를 문서 흐름에 두고 노선도만 flex-1로 남는 공간을
 * 흡수한다. 루트 높이는 visualViewport 높이로 직접 구동하므로, 가상
 * 키보드가 올라오면 노선도만 줄어들고 헤더·제시어·입력란은 항상 보인다.
 */
export default function App() {
  const [phase, setPhase] = useState<GamePhase>('select');
  /** 시작 화면에서 선택한 경로 (지역·호선·방면) */
  const [route, setRoute] = useState<Route | null>(null);
  /** 지금 입력해야 하는(=이동 목표) 역 인덱스. 기점에서 출발하므로 1부터 시작 */
  const [targetIndex, setTargetIndex] = useState(1);
  /** 현재 단어에서 앞에서부터 일치한 자모 개수 */
  const [matched, setMatched] = useState(0);
  const [hasError, setHasError] = useState(false);
  /** 현재 단어 몫으로 입력된 부분만 조립해 보여주는 표시용 텍스트 */
  const [displayText, setDisplayText] = useState('');
  const [typoCount, setTypoCount] = useState(0);
  /** 가상 키보드를 제외한 실제 보이는 뷰포트 높이(px). null이면 h-dvh 폴백 */
  const [viewportH, setViewportH] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** 완성한 단어들이 소비한 자모 개수 (입력 스트림에서의 경계) */
  const consumedRef = useRef(0);
  const prevErrorRef = useRef(false);
  const { elapsed, start, stop, reset } = useTimer();

  // 루트 높이를 visualViewport에 맞추고, 브라우저가 포커스된 입력창을
  // 보이려고 밀어 올린 스크롤을 원위치시킨다(레이아웃상 항상 키보드 위에 있음).
  // iOS는 키보드가 뷰포트를 덮는 방식이라 resize 외에 scroll 이벤트도 필요하다.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      setViewportH(vv.height);
      window.scrollTo(0, 0);
      if (rootRef.current) {
        rootRef.current.scrollTop = 0;
        rootRef.current.scrollLeft = 0;
      }
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
    };
  }, []);

  const finished = phase === 'finished';
  const stations = route?.stations ?? [];
  const color = route?.color ?? '#00b140';
  const targetWord = stations[targetIndex] ?? '';

  /** 목표 역 이름의 자모 배열 (예: '대구' -> ['ㄷ','ㅐ','ㄱ','ㅜ']) */
  const targetJamos = useMemo(
    () => Hangul.disassemble(targetWord),
    [targetWord],
  );

  /**
   * 열차 위치 (역 단위 실수).
   * 자모 하나를 맞힐 때마다 다음 역을 향해 비례 전진하고,
   * 역 이름을 완성하는 순간 정확히 다음 역에 도착한다.
   */
  const fraction = targetJamos.length > 0 ? matched / targetJamos.length : 0;
  const trainPos = finished ? stations.length - 1 : targetIndex - 1 + fraction;
  const arrivedCount = finished ? stations.length - 1 : targetIndex - 1;

  const handleChange = (raw: string) => {
    if (phase === 'finished' || stations.length === 0) return;

    // 첫 타자 → 게임 시작 + 타이머 가동
    if (phase === 'ready' && raw.length > 0) {
      setPhase('playing');
      start();
    }

    const all = Hangul.disassemble(raw);
    // 백스페이스로 이전 단어 영역까지 지웠으면 경계를 현재 길이로 클램프(자가 복구)
    let consumed = Math.min(consumedRef.current, all.length);
    let idx = targetIndex;
    let done = false;

    const matchLen = (t: string[]) => {
      let m = 0;
      while (
        consumed + m < all.length &&
        m < t.length &&
        all[consumed + m] === t[m]
      ) {
        m++;
      }
      return m;
    };

    let tj = Hangul.disassemble(stations[idx]);
    let m = matchLen(tj);

    // 단어 완성 → 경계 이동. 한 이벤트에 여러 자모가 와도 연쇄 처리한다.
    while (m === tj.length) {
      consumed += tj.length;
      if (idx >= stations.length - 1) {
        done = true; // 종점 도착
        break;
      }
      idx += 1;
      tj = Hangul.disassemble(stations[idx]);
      m = matchLen(tj);
    }

    consumedRef.current = consumed;
    const cur = all.slice(consumed);
    const errored = !done && m < cur.length;

    // 오타 카운트: 정상 → 오류로 전환되는 순간에만 1회 집계
    if (errored && !prevErrorRef.current) setTypoCount((c) => c + 1);
    prevErrorRef.current = errored;

    setMatched(done ? 0 : m);
    setHasError(errored);
    setDisplayText(done ? '' : Hangul.assemble(cur));
    if (idx !== targetIndex) setTargetIndex(idx);
    if (done) {
      stop();
      setPhase('finished');
      inputRef.current?.blur(); // 결과 모달을 위해 키보드 내림
    }
  };

  /** 게임 상태 초기화 (경로는 유지) */
  const resetGame = () => {
    reset();
    setTargetIndex(1);
    setMatched(0);
    setHasError(false);
    setDisplayText('');
    setTypoCount(0);
    consumedRef.current = 0;
    prevErrorRef.current = false;
    // 게임이 진행 중이 아닌 시점이므로 이때만 DOM 값을 직접 비운다
    if (inputRef.current) inputRef.current.value = '';
  };

  /** 시작 화면에서 경로 선택 완료 */
  const handleStart = (selected: Route) => {
    setRoute(selected);
    resetGame();
    setPhase('ready');
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
  };

  /** 같은 경로로 재도전 */
  const handleRetry = () => {
    resetGame();
    setPhase('ready');
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
  };

  /** 시작 화면으로 복귀 */
  const handleBackToSelect = () => {
    inputRef.current?.blur();
    resetGame();
    setPhase('select');
  };

  const routeLabel = route
    ? `${route.regionName} ${route.lineName} · ${route.directionLabel}`
    : '';

  return (
    <div
      ref={rootRef}
      className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-white shadow-xl"
      style={
        {
          ...(viewportH !== null ? { height: `${viewportH}px` } : {}),
          '--line-color': color,
        } as CSSProperties
      }
    >
      {phase === 'select' || !route ? (
        <StartScreen onStart={handleStart} />
      ) : (
        <>
          {/* ── 헤더 ── */}
          <header className="flex flex-none items-center justify-between bg-sky-100 px-3 py-1.5">
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleBackToSelect}
                aria-label="노선 선택으로 돌아가기"
                className="grid h-7 w-7 place-items-center rounded-full text-slate-500 active:bg-sky-200"
              >
                ←
              </button>
              <span
                className="grid h-6 w-6 place-items-center rounded-full text-[13px] font-bold text-white"
                style={{ backgroundColor: color }}
              >
                {getLineBadge({ name: route.lineName })}
              </span>
              <span className="text-sm font-bold text-slate-700">
                {route.regionName} {route.lineName}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <span className="font-medium">
                🚉 {arrivedCount}/{stations.length - 1}
              </span>
              <span className="rounded-lg bg-white/80 px-2 py-0.5 font-mono font-semibold tabular-nums shadow-sm">
                {formatClock(elapsed)}
              </span>
            </div>
          </header>

          {/* ── 노선도 + 열차: 남는 공간을 모두 흡수, 키보드가 뜨면 여기만 줄어든다 ── */}
          <div className="relative min-h-[80px] flex-1">
            <SubwayMap
              stations={stations}
              color={color}
              trainPos={trainPos}
              targetIndex={targetIndex}
              playing={phase === 'playing'}
              finished={finished}
            />
          </div>

          {/* ── 제시어 카드 ── */}
          <WordOverlay
            targetWord={targetWord}
            jamos={targetJamos}
            matched={matched}
            hasError={hasError}
            color={color}
          />

          {/* ── 입력란 ── */}
          <TypingBar
            phase={phase}
            hasError={hasError}
            displayText={displayText}
            color={color}
            onChange={handleChange}
            inputRef={inputRef}
          />

          {/* ── 게임 결과 ── */}
          <ResultModal
            open={finished}
            timeMs={elapsed}
            stationCount={stations.length - 1}
            typoCount={typoCount}
            lastStation={stations[stations.length - 1] ?? ''}
            routeLabel={routeLabel}
            color={color}
            onRetry={handleRetry}
            onChangeRoute={handleBackToSelect}
          />
        </>
      )}
    </div>
  );
}
