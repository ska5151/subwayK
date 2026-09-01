import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Hangul from 'hangul-js';
import { getLineBadge, type Route } from '../../data/subway';
import StartScreen from '../../components/StartScreen';
import SubwayMap from '../../components/SubwayMap';
import WordOverlay from '../../components/WordOverlay';
import TypingBar from '../../components/TypingBar';
import PuzzlePad from '../../components/PuzzlePad';
import ResultModal, { type FinalStats } from '../../components/ResultModal';
import useTimer from '../../hooks/useTimer';
import { formatClock } from '../../utils/format';
import { routeKey, saveRecord, type RecordResult } from '../../utils/records';
import {
  playArrive,
  playBrake,
  playBgm,
  stopBgm,
  vibrateShort,
} from '../../utils/sound';
import type { GameMode, GamePhase } from '../../types';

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

interface SubwayGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function SubwayGame({ onExit }: SubwayGameProps) {
  const [phase, setPhase] = useState<GamePhase>('select');
  /** 시작 화면에서 선택한 경로 (지역·호선·방면) */
  const [route, setRoute] = useState<Route | null>(null);
  /** 시작 화면에서 선택한 입력 방식 (타자 | 퍼즐) */
  const [mode, setMode] = useState<GameMode>('puzzle');
  /**
   * 지금 입력해야 하는 역 인덱스. 0(출발 역)부터 시작 —
   * 출발 역 이름을 입력하는 동안은 승객이 역으로 걸어가는 '탑승 단계'다.
   */
  const [targetIndex, setTargetIndex] = useState(0);
  /** 현재 단어에서 앞에서부터 일치한 자모 개수 */
  const [matched, setMatched] = useState(0);
  const [hasError, setHasError] = useState(false);
  /** 현재 단어 몫으로 입력된 부분만 조립해 보여주는 표시용 텍스트 */
  const [displayText, setDisplayText] = useState('');
  const [typoCount, setTypoCount] = useState(0);
  /** 잘못 입력한 자모 수 (정확도 계산용) */
  const [wrongStrokes, setWrongStrokes] = useState(0);
  /** 무오타 연속 클리어 콤보. 2 이상이면 급행(부스터) 모드 */
  const [combo, setCombo] = useState(0);
  /** 완주 시점에 확정하는 최종 기록 */
  const [finalStats, setFinalStats] = useState<FinalStats | null>(null);
  /** 완주 시 저장한 최고 기록 갱신 결과 */
  const [recordInfo, setRecordInfo] = useState<RecordResult | null>(null);
  /** 퍼즐 모드에서 오답 직후 잠깐 켜지는 오류 플래시 (흔들림 연출용) */
  const [flashError, setFlashError] = useState(false);
  /** 가상 키보드를 제외한 실제 보이는 뷰포트 높이(px). null이면 h-dvh 폴백 */
  const [viewportH, setViewportH] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** 완성한 단어들이 소비한 자모 개수 (입력 스트림에서의 경계) */
  const consumedRef = useRef(0);
  const prevErrorRef = useRef(false);
  /** 현재 단어를 입력하는 동안 오타가 있었는지 (콤보 판정) */
  const wordErrorRef = useRef(false);
  /** 직전 이벤트의 자모 스트림 길이 (오입력 자모 수 집계용) */
  const prevLenRef = useRef(0);
  /** 퍼즐 오답 플래시를 끄는 타이머 */
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { elapsed, start, stop, reset } = useTimer();

  // 언마운트 시 오답 플래시 타이머 정리
  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current);
    },
    [],
  );

  // 언마운트(메인 화면 복귀) 시 배경음악 정지 — 게임 밖에서 BGM이 남지 않도록
  useEffect(() => () => stopBgm(), []);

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
  const express = combo >= 2;

  /** 목표 역 이름의 자모 배열 (예: '대구' -> ['ㄷ','ㅐ','ㄱ','ㅜ']) */
  const targetJamos = useMemo(
    () => Hangul.disassemble(targetWord),
    [targetWord],
  );

  /**
   * 열차 위치 (역 단위 실수).
   * 탑승 단계(targetIndex 0)에는 열차가 출발 역에 정차해 있고 승객이 걸어간다.
   * 이후에는 자모 하나를 맞힐 때마다 다음 역을 향해 비례 전진하고,
   * 역 이름을 완성하는 순간 정확히 다음 역에 도착한다.
   */
  const boarding = !finished && targetIndex === 0;
  const fraction = targetJamos.length > 0 ? matched / targetJamos.length : 0;
  const trainPos = finished
    ? stations.length - 1
    : boarding
      ? 0
      : targetIndex - 1 + fraction;
  /** 출발 역 입력 진행도 (승객 걷기 위치) */
  const personProgress = boarding ? fraction : 1;
  const arrivedCount = finished ? stations.length : targetIndex;

  // 실시간 타속(자모 기준 타/분)·정확도. 시작 직후 1초는 0으로 표시(수치 폭주 방지)
  const correctJamos = consumedRef.current + matched;
  const cpm =
    phase === 'playing' && elapsed >= 1000
      ? Math.round(correctJamos / (elapsed / 60000))
      : 0;
  // floor: 오입력이 1개라도 있으면 반올림으로 100%가 되지 않도록 보장
  const accuracy =
    correctJamos + wrongStrokes > 0
      ? Math.floor((correctJamos / (correctJamos + wrongStrokes)) * 100)
      : 100;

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

    // ── 통계·연출 계측 (매칭 알고리즘과 독립) ──
    // 델타를 상수로 먼저 확정한다: 업데이터 함수는 나중에 실행될 수 있어
    // 그 안에서 ref를 읽으면 아래의 동기 갱신 이후 값(차이 0)을 보게 된다.
    const grew = all.length - prevLenRef.current;
    if (errored) {
      wordErrorRef.current = true;
      // 스트림이 길어진 채 오류면 그만큼 오입력 자모로 집계
      if (grew > 0) setWrongStrokes((w) => w + grew);
    }
    prevLenRef.current = all.length;

    // 오타 카운트: 정상 → 오류로 전환되는 순간에만 1회 집계 + 브레이크 연출
    if (errored && !prevErrorRef.current) {
      setTypoCount((c) => c + 1);
      setCombo(0);
      playBrake();
    }
    prevErrorRef.current = errored;

    // 콤보: 이번 이벤트로 완성한 역 수 (무오타면 적립, 오타 있었으면 리셋)
    const wordsCompleted = idx - targetIndex + (done ? 1 : 0);
    if (wordsCompleted > 0) {
      if (wordErrorRef.current) setCombo(0);
      else setCombo((c) => c + wordsCompleted);
      wordErrorRef.current = false;
      playArrive(); // 한 이벤트에 여러 역을 완성해도 차임은 1회
    }

    setMatched(done ? 0 : m);
    setHasError(errored);
    setDisplayText(done ? '' : Hangul.assemble(cur));
    if (idx !== targetIndex) setTargetIndex(idx);

    if (done) {
      // 최종 기록은 stop()의 반환값으로 확정 (state는 비동기라 부정확)
      const finalMs = stop();
      const totalJamos = consumed;
      const finalCpm =
        finalMs > 0 ? Math.round(totalJamos / (finalMs / 60000)) : 0;
      const finalAcc =
        totalJamos + wrongStrokes > 0
          ? Math.floor((totalJamos / (totalJamos + wrongStrokes)) * 100)
          : 100;
      setFinalStats({ timeMs: finalMs, cpm: finalCpm, accuracy: finalAcc });
      if (route) {
        setRecordInfo(
          saveRecord(
            routeKey(route.lineId, route.directionLabel, mode),
            finalMs,
            finalCpm,
          ),
        );
      }
      setPhase('finished');
      inputRef.current?.blur(); // 결과 모달을 위해 키보드 내림
    }
  };

  /** 퍼즐 모드: 순서에 맞는 자모 조각을 눌렀을 때 */
  const handlePuzzleCorrect = () => {
    if (phase === 'finished') return;
    // 첫 조각 → 게임 시작 + 타이머 가동
    if (phase === 'ready') {
      setPhase('playing');
      start();
    }

    const m = matched + 1;
    if (m < targetJamos.length) {
      setMatched(m);
      return;
    }

    // ── 단어(역 이름) 완성 ──
    consumedRef.current += targetJamos.length;
    if (wordErrorRef.current) setCombo(0);
    else setCombo((c) => c + 1);
    wordErrorRef.current = false;
    setMatched(0);
    playArrive();
    vibrateShort(); // 퍼즐 모드는 키보드 진동이 없으므로 도착 햅틱을 준다

    if (targetIndex < stations.length - 1) {
      setTargetIndex(targetIndex + 1);
      return;
    }

    // 종점 도착 — 최종 기록 확정 (타자 모드와 동일한 집계 기준)
    const finalMs = stop();
    const totalJamos = consumedRef.current;
    const finalCpm =
      finalMs > 0 ? Math.round(totalJamos / (finalMs / 60000)) : 0;
    const finalAcc =
      totalJamos + wrongStrokes > 0
        ? Math.floor((totalJamos / (totalJamos + wrongStrokes)) * 100)
        : 100;
    setFinalStats({ timeMs: finalMs, cpm: finalCpm, accuracy: finalAcc });
    if (route) {
      setRecordInfo(
        saveRecord(
          routeKey(route.lineId, route.directionLabel, mode),
          finalMs,
          finalCpm,
        ),
      );
    }
    setPhase('finished');
  };

  /** 퍼즐 모드: 순서에 맞지 않는 자모 조각을 눌렀을 때 */
  const handlePuzzleWrong = () => {
    if (phase === 'finished') return;
    // 오답이어도 첫 조각이면 게임은 시작된다 (타자 모드의 첫 타와 동일)
    if (phase === 'ready') {
      setPhase('playing');
      start();
    }
    wordErrorRef.current = true;
    setWrongStrokes((w) => w + 1);
    setTypoCount((c) => c + 1);
    setCombo(0);
    playBrake();
    setFlashError(true);
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      setFlashError(false);
      flashTimerRef.current = null;
    }, 400);
  };

  /** 게임 상태 초기화 (경로는 유지) */
  const resetGame = () => {
    reset();
    setTargetIndex(0);
    setMatched(0);
    setHasError(false);
    setDisplayText('');
    setTypoCount(0);
    setWrongStrokes(0);
    setCombo(0);
    setFinalStats(null);
    setRecordInfo(null);
    setFlashError(false);
    consumedRef.current = 0;
    prevErrorRef.current = false;
    wordErrorRef.current = false;
    prevLenRef.current = 0;
    if (flashTimerRef.current !== null) {
      clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    // 게임이 진행 중이 아닌 시점이므로 이때만 DOM 값을 직접 비운다
    if (inputRef.current) inputRef.current.value = '';
  };

  /** 시작 화면에서 경로·입력 방식 선택 완료 */
  const handleStart = (selected: Route, selectedMode: GameMode) => {
    setRoute(selected);
    setMode(selectedMode);
    resetGame();
    setPhase('ready');
    // 배경음악 시작 — 클릭(사용자 제스처) 핸들러 안이라 자동재생 정책에 걸리지 않는다
    playBgm();
    // 퍼즐 모드는 키보드가 필요 없으므로 포커스(가상 키보드)를 띄우지 않는다
    if (selectedMode === 'typing') {
      setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
    }
  };

  /** 같은 경로로 재도전 */
  const handleRetry = () => {
    resetGame();
    setPhase('ready');
    if (mode === 'typing') {
      setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
    }
  };

  /** 시작 화면으로 복귀 */
  const handleBackToSelect = () => {
    inputRef.current?.blur();
    stopBgm();
    resetGame();
    setPhase('select');
  };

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
        <StartScreen onStart={handleStart} onExit={onExit} />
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
                🚉 {arrivedCount}/{stations.length}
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
              boarding={boarding}
              personProgress={personProgress}
              express={express}
              combo={combo}
              errorTick={typoCount}
            />
          </div>

          {/* ── 제시어 카드 ── */}
          <WordOverlay
            targetWord={targetWord}
            jamos={targetJamos}
            matched={matched}
            hasError={mode === 'puzzle' ? flashError : hasError}
            color={color}
            chipLabel={boarding ? '출발 역' : '다음 역'}
          />

          {/* ── 입력란: 타자(키보드) 또는 퍼즐(자모 조각) ── */}
          {mode === 'puzzle' ? (
            <PuzzlePad
              key={targetIndex} // 역이 바뀌면 리마운트해 새 퍼즐을 섞는다
              phase={phase}
              jamos={targetJamos}
              matched={matched}
              flashError={flashError}
              color={color}
              cpm={cpm}
              accuracy={accuracy}
              combo={combo}
              onCorrect={handlePuzzleCorrect}
              onWrong={handlePuzzleWrong}
            />
          ) : (
            <TypingBar
              phase={phase}
              hasError={hasError}
              displayText={displayText}
              color={color}
              cpm={cpm}
              accuracy={accuracy}
              combo={combo}
              onChange={handleChange}
              inputRef={inputRef}
            />
          )}

          {/* ── 게임 결과: 승차권 카드 ── */}
          <ResultModal
            open={finished}
            route={route}
            stats={finalStats}
            record={recordInfo}
            typoCount={typoCount}
            onRetry={handleRetry}
            onChangeRoute={handleBackToSelect}
          />
        </>
      )}
    </div>
  );
}
