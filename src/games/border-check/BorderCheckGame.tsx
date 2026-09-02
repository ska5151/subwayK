import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import {
  playBorderBuzz,
  playBorderCoin,
  playBorderDayEnd,
  playBorderStamp,
  unlockAudio,
  vibrateShort,
} from '../../utils/sound';
import {
  LAST_DAY,
  NATION,
  makeVisitor,
  type DocId,
  type Visitor,
} from './data';
import {
  ENDINGS,
  MAX_WARNINGS,
  initialState,
  reducer,
} from './state';
import {
  borderCardShareText,
  renderBorderCardPng,
  type BorderCardData,
} from './resultCard';

/**
 * 국경 검문소 — 페이퍼스 플리즈 풍 서류 검수 게임
 *
 * 가상 국가 '그란셀'의 국경 검사관이 되어 방문자의 여권·허가증을 규정과
 * 대조하고 승인/거부 도장을 찍는다. 매일 새 규정이 추가되고(5일 근무),
 * 오판 3회면 해고. 거부할 땐 사유까지 골라야 만점 — 사유가 틀리면 급여
 * 절반이다. 서류에 하자가 있는 방문자는 가끔 뇌물을 내미는데, 받으면
 * 돈은 늘지만 기록에 남아 엔딩이 달라진다.
 *
 * 상태는 전부 useReducer(state.ts) 하나로 관리하고, 방문자 생성(랜덤)은
 * 액션 payload로 넘겨 리듀서를 순수하게 유지한다.
 */

const THEME_COLOR = '#b45309'; // amber-700 — 카드·폴백 오버레이 강조색

/** 최고 급여 기록 (localStorage) — 뇌물 제외 정식 급여 기준 */
const BEST_KEY = 'subwayk-border-best:v1';

function loadBest(): number {
  try {
    return Math.max(0, Number(localStorage.getItem(BEST_KEY)) || 0);
  } catch {
    return 0;
  }
}

function saveBest(score: number): number {
  const best = Math.max(loadBest(), score);
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch {
    // 저장 실패는 무시
  }
  return best;
}

/** 종이 서류의 라벨+값 한 칸 */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[9px] font-semibold tracking-wider text-stone-500">
        {label}
      </p>
      <p className="truncate font-mono text-[13px] font-bold text-stone-900">
        {value}
      </p>
    </div>
  );
}

/** 서류 카드 공통 래퍼 — 탭하면 선택(테두리 강조)된다 */
function DocCard({
  docId,
  selected,
  onSelect,
  className,
  children,
}: {
  docId: DocId;
  selected: boolean;
  onSelect: (id: DocId) => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(docId)}
      className={`w-full touch-manipulation rounded-xl p-3 text-left shadow-md ring-2 transition select-none ${
        selected ? 'ring-amber-400' : 'ring-transparent'
      } ${className}`}
    >
      {children}
    </button>
  );
}

interface BorderCheckGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function BorderCheckGame({ onExit }: BorderCheckGameProps) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  /** 근무 중 '오늘의 규정' 시트 표시 여부 (보는 동안에도 시간은 흐른다!) */
  const [rulesOpen, setRulesOpen] = useState(false);
  const [best, setBest] = useState(loadBest);
  const [isNewBest, setIsNewBest] = useState(false);

  const v = state.visitor;
  const fb = state.feedback;
  const feedbackOpen = fb !== null;
  const canAct = state.phase === 'inspect' && !!v && !feedbackOpen;

  // ── 근무 시간 타이머 — 심사 중에만 흐른다 (판정 결과·거부 사유 선택 중엔 정지) ──
  useEffect(() => {
    if (state.phase !== 'inspect' || feedbackOpen || state.denyOpen) return;
    const iv = setInterval(() => dispatch({ type: 'TICK', dt: 0.2 }), 200);
    return () => clearInterval(iv);
  }, [state.phase, feedbackOpen, state.denyOpen]);

  // ── 판정 결과 효과음 ──
  useEffect(() => {
    if (!fb) return;
    if (fb.kind === 'correct') playBorderStamp(fb.stamp === 'approve');
    else if (fb.kind === 'partial') playBorderStamp(false);
    else if (fb.kind === 'bribe') playBorderCoin();
    else {
      playBorderBuzz();
      vibrateShort();
    }
  }, [fb]);

  // ── 정답·뇌물 피드백은 잠깐 보여주고 자동으로 다음 방문자 (오판은 탭 대기) ──
  useEffect(() => {
    if (!fb || fb.kind === 'wrong' || fb.kind === 'partial') return;
    const t = setTimeout(
      () => dispatch({ type: 'SUBMIT_DECISION', fresh: makeVisitor(state.day) }),
      fb.kind === 'bribe' ? 1400 : 900,
    );
    return () => clearTimeout(t);
  }, [fb, state.day]);

  // ── 하루 마감·게임 종료 사운드 ──
  useEffect(() => {
    if (state.phase === 'daydone') playBorderDayEnd();
    else if (state.phase === 'over') {
      if (state.result?.fired) playBorderBuzz();
      else playBorderDayEnd();
    }
  }, [state.phase, state.result]);

  // ── 최고 기록 갱신 — 뇌물 제외 정식 급여 기준 ──
  useEffect(() => {
    if (state.phase !== 'over' || !state.result) return;
    const nb = state.result.salary > loadBest();
    setIsNewBest(nb);
    setBest(saveBest(state.result.salary));
  }, [state.phase, state.result]);

  const startDay = () => {
    unlockAudio();
    const queue: Visitor[] = Array.from({ length: 4 }, () => makeVisitor(state.day));
    dispatch({ type: 'START_DAY', queue });
  };

  const submitNext = () =>
    dispatch({ type: 'SUBMIT_DECISION', fresh: makeVisitor(state.day) });

  const restart = () => {
    setIsNewBest(false);
    dispatch({ type: 'RESTART' });
  };

  const selectDoc = (documentId: DocId) =>
    dispatch({ type: 'SELECT_DOCUMENT', documentId });

  // ── 결과 이미지('근무 평가서') 공유 — 다른 게임과 같은 공용 플로우 ──
  const cardData: BorderCardData | null = useMemo(() => {
    if (state.phase !== 'over' || !state.result) return null;
    const r = state.result;
    const e = ENDINGS[r.ending];
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      endingEmoji: e.emoji,
      endingTitle: e.title,
      reasonText: r.fired
        ? `${r.days}일차 해고 (경고 ${r.warnings}장)`
        : `${LAST_DAY}일 근무 완수`,
      salary: r.salary,
      days: r.days,
      processed: r.processed,
      accuracy: r.accuracy,
      maxCombo: r.maxCombo,
      warnings: r.warnings,
      bribeMoney: r.bribeMoney,
      bestScore: best,
      isNewBest,
      fired: r.fired,
      color: THEME_COLOR,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [state.phase, state.result, best, isNewBest]);

  const renderCard = useCallback(
    () => (cardData ? renderBorderCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: state.phase === 'over' && !!cardData,
    render: renderCard,
    text: cardData ? borderCardShareText(cardData) : '',
    fileName: 'border-inspection-report.png',
  });

  const secs = Math.ceil(state.timeLeft);
  const timeText = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const timeUp = state.phase === 'inspect' && state.timeLeft <= 0;
  const result = state.result;
  const ending = result ? ENDINGS[result.ending] : null;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-stone-900 shadow-xl">
      {/* ── 헤더 ── */}
      <header className="flex flex-none items-center justify-between bg-stone-800 px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onExit}
            aria-label="게임 목록으로 돌아가기"
            className="grid h-7 w-7 place-items-center rounded-full text-stone-400 active:bg-stone-700"
          >
            ←
          </button>
          <span className="text-sm font-bold text-stone-100">
            🛂 국경 검문소
            <span className="ml-1.5 rounded bg-stone-700 px-1.5 py-px text-[10px] font-extrabold text-amber-400">
              {state.day}일차
            </span>
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-extrabold">
          <span
            className={`rounded-lg px-2 py-0.5 ${
              state.warnings >= 2
                ? 'animate-pulse bg-red-900/70 text-red-300'
                : 'bg-stone-700 text-stone-300'
            }`}
          >
            ⚠️ {state.warnings}/{MAX_WARNINGS}
          </span>
          <span className="rounded-lg bg-stone-700 px-2 py-0.5 text-amber-300 tabular-nums">
            ₩{state.money.toLocaleString()}
          </span>
        </div>
      </header>

      {/* ── 상태 줄: 오늘 날짜(만료일 대조 기준!)·남은 시간·대기열·규정 ── */}
      <div className="flex flex-none items-center gap-2 border-b border-stone-700 bg-stone-800/70 px-3 py-1.5 text-[11px] font-semibold text-stone-300">
        <span className="rounded bg-amber-900/50 px-1.5 py-0.5 font-mono font-bold text-amber-300">
          📅 {state.gameDate}
        </span>
        <span
          className={`font-mono tabular-nums ${
            timeUp
              ? 'font-extrabold text-red-400'
              : secs <= 10 && state.phase === 'inspect'
                ? 'animate-pulse font-extrabold text-red-400'
                : ''
          }`}
        >
          ⏱ {timeUp ? '마감!' : timeText}
        </span>
        {state.combo >= 2 && (
          <span className="font-extrabold text-orange-400">🔥x{state.combo}</span>
        )}
        <span className="ml-auto text-stone-500">
          대기 {'👤'.repeat(Math.min(state.queue.length, 3))}
        </span>
        <button
          onClick={() => setRulesOpen(true)}
          className="rounded-lg bg-stone-700 px-2 py-1 font-bold text-stone-200 active:scale-95"
        >
          📋 규정
        </button>
      </div>

      {/* ── 씬: 방문자 부스 + 서류 ── */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {v ? (
          <motion.div
            key={v.id}
            initial={{ x: 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="flex flex-col gap-2.5"
          >
            {/* 방문자 부스 */}
            <div className="flex items-start gap-3 rounded-2xl bg-stone-800 p-3 ring-1 ring-stone-700">
              <span className="grid h-16 w-16 flex-none place-items-center rounded-xl bg-stone-700 text-5xl">
                {v.face}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold text-stone-400">
                  방문 목적 · <b className="text-stone-200">{v.purpose}</b>
                </p>
                <p className="mt-1 rounded-xl rounded-tl-sm bg-stone-700 px-3 py-2 text-[13px] leading-snug text-stone-100">
                  “{v.speech}”
                </p>
                {v.bribe > 0 && (
                  <p className="mt-1 text-[11px] font-bold text-amber-400">
                    💰 방문자가 ₩{v.bribe}을 슬쩍 내밀었다…
                  </p>
                )}
              </div>
            </div>

            {/* 여권 */}
            <DocCard
              docId="passport"
              selected={state.selectedDocId === 'passport'}
              onSelect={selectDoc}
              className="bg-amber-50"
            >
              <div className="flex items-center justify-between border-b border-amber-200 pb-1.5">
                <span className="text-[11px] font-black tracking-widest text-amber-900">
                  여권 · PASSPORT
                </span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                  style={{ backgroundColor: v.country.color }}
                >
                  {v.country.name}
                </span>
              </div>
              <div className="mt-2 flex gap-3">
                <span className="grid h-16 w-14 flex-none place-items-center rounded-md bg-stone-200 text-4xl ring-1 ring-stone-300">
                  {v.passport.photo}
                </span>
                <div className="grid flex-1 grid-cols-2 gap-x-2 gap-y-1.5">
                  <Field label="이름" value={v.passport.name} />
                  <Field label="국적" value={v.country.name} />
                  <Field label="생년월일" value={v.birth} />
                  <Field label="여권번호" value={v.passport.no} />
                  <Field label="만료일" value={v.passport.expiry} />
                </div>
              </div>
            </DocCard>

            {/* 입국 허가증 (2일차부터) */}
            {state.day >= 2 &&
              (v.permit ? (
                <DocCard
                  docId="permit"
                  selected={state.selectedDocId === 'permit'}
                  onSelect={selectDoc}
                  className="bg-emerald-50"
                >
                  <div className="flex items-center justify-between border-b border-emerald-200 pb-1.5">
                    <span className="text-[11px] font-black tracking-widest text-emerald-900">
                      입국 허가증 · ENTRY PERMIT
                    </span>
                    <span className="-rotate-6 rounded-md border-2 border-emerald-700/60 px-1.5 py-0.5 text-[9px] font-black text-emerald-700/80">
                      {NATION} 국경청
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
                    <Field label="이름" value={v.permit.name} />
                    <Field label="여권번호" value={v.permit.passportNo} />
                    <Field label="입국 목적" value={v.permit.purpose} />
                    <Field label="만료일" value={v.permit.expiry} />
                  </div>
                </DocCard>
              ) : (
                <div className="rounded-xl border-2 border-dashed border-red-400/50 bg-stone-800 p-3 text-center">
                  <p className="text-sm font-bold text-red-300">
                    입국 허가증 미제출
                  </p>
                </div>
              ))}

            {/* 취업 허가증 (5일차, 취업 목적 방문자가 소지한 경우만 — 없으면 직접 눈치채야 한다) */}
            {v.workPermit && (
              <DocCard
                docId="workPermit"
                selected={state.selectedDocId === 'workPermit'}
                onSelect={selectDoc}
                className="bg-sky-50"
              >
                <div className="flex items-center justify-between border-b border-sky-200 pb-1.5">
                  <span className="text-[11px] font-black tracking-widest text-sky-900">
                    취업 허가증 · WORK PERMIT
                  </span>
                  <span className="-rotate-6 rounded-md border-2 border-sky-700/60 px-1.5 py-0.5 text-[9px] font-black text-sky-700/80">
                    {NATION} 노동청
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5">
                  <Field label="이름" value={v.workPermit.name} />
                  <Field label="직종" value={v.workPermit.job} />
                  <Field label="고용주" value={v.workPermit.employer} />
                </div>
              </DocCard>
            )}
          </motion.div>
        ) : (
          // 방문자 없음(브리핑·마감·결과 화면 뒤) — 반투명 오버레이에 비쳐
          // 보이므로 아무것도 그리지 않는다 (빈 부스)
          null
        )}
      </div>

      {/* ── 판정 버튼: 거부 · (뇌물) · 승인 ── */}
      <div className="flex flex-none gap-2 bg-stone-900 px-3 pt-2 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
        <button
          onClick={() => dispatch({ type: 'OPEN_DENY' })}
          disabled={!canAct}
          className="flex-1 touch-manipulation rounded-2xl bg-red-700 py-4 text-lg font-extrabold text-white shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40"
        >
          ⛔ 거부
        </button>
        {canAct && v!.bribe > 0 && (
          <button
            onClick={() => dispatch({ type: 'ACCEPT_BRIBE' })}
            className="w-20 touch-manipulation rounded-2xl bg-amber-500 py-4 text-sm font-extrabold text-stone-900 shadow-lg transition-transform select-none active:scale-95"
          >
            💰 ₩{v!.bribe}
          </button>
        )}
        <button
          onClick={() => dispatch({ type: 'APPROVE' })}
          disabled={!canAct}
          className="flex-1 touch-manipulation rounded-2xl bg-emerald-700 py-4 text-lg font-extrabold text-white shadow-lg transition-transform select-none active:scale-95 disabled:opacity-40"
        >
          ✅ 승인
        </button>
      </div>

      {/* ── 판정 결과(도장) 오버레이 ── */}
      <AnimatePresence>
        {fb && (
          <motion.div
            key={`fb-${state.processed}`}
            className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/60 px-8"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
          >
            <motion.div
              initial={{ scale: 2.4, opacity: 0, rotate: -20 }}
              animate={{ scale: 1, opacity: 1, rotate: -8 }}
              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
              className={`rounded-xl border-4 px-6 py-2 text-3xl font-black tracking-widest ${
                fb.stamp === 'approve'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-red-500 text-red-400'
              }`}
            >
              {fb.stamp === 'approve' ? '입국 승인' : '입국 거부'}
            </motion.div>

            {fb.kind === 'correct' && (
              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 }}
                className="mt-4 text-2xl font-extrabold text-amber-300"
              >
                +₩{fb.pay}
                {state.combo >= 2 && (
                  <span className="ml-1.5 text-sm text-orange-400">
                    🔥x{state.combo}
                  </span>
                )}
              </motion.p>
            )}

            {fb.kind === 'bribe' && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 }}
                className="mt-4 w-full max-w-xs rounded-2xl bg-stone-800 p-3 text-center ring-1 ring-amber-500/40"
              >
                <p className="text-sm font-extrabold text-amber-300">{fb.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-stone-300">
                  {fb.detail}
                </p>
              </motion.div>
            )}

            {(fb.kind === 'wrong' || fb.kind === 'partial') && (
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className={`mt-4 w-full max-w-xs rounded-2xl p-4 text-center ${
                  fb.kind === 'wrong' ? 'bg-red-950/95 ring-1 ring-red-500/50' : 'bg-amber-950/95 ring-1 ring-amber-500/50'
                }`}
              >
                <p
                  className={`text-base font-extrabold ${
                    fb.kind === 'wrong' ? 'text-red-300' : 'text-amber-300'
                  }`}
                >
                  {fb.title}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-stone-200">
                  {fb.detail}
                </p>
                {fb.kind === 'wrong' ? (
                  <p className="mt-2 text-xs font-bold text-red-400">
                    경고 {state.warnings}/{MAX_WARNINGS}
                    {state.warnings >= MAX_WARNINGS && ' — 해고 위기!'}
                  </p>
                ) : (
                  <p className="mt-2 text-xs font-bold text-amber-400">
                    +₩{fb.pay} (급여 절반)
                  </p>
                )}
                <button
                  onClick={submitNext}
                  className="mt-3 w-full touch-manipulation rounded-2xl bg-stone-100 py-2.5 text-sm font-extrabold text-stone-800 transition-transform select-none active:scale-95"
                >
                  {state.warnings >= MAX_WARNINGS
                    ? '결과 확인 →'
                    : state.timeLeft <= 0
                      ? '근무 마감 →'
                      : '다음 방문자 →'}
                </button>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 거부 사유 선택 시트 ── */}
      <AnimatePresence>
        {state.denyOpen && (
          <motion.div
            key="deny"
            className="absolute inset-0 z-50 flex items-end bg-black/50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => dispatch({ type: 'CLOSE_DENY' })}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="w-full rounded-t-3xl bg-stone-800 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-center text-sm font-extrabold text-stone-100">
                ⛔ 거부 사유를 선택하세요
              </p>
              <p className="mt-0.5 text-center text-[11px] text-stone-400">
                사유가 정확해야 급여를 다 받아요
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {state.rules.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => dispatch({ type: 'DENY', reason: r.id })}
                    className="touch-manipulation rounded-xl bg-stone-700 px-2 py-3 text-[13px] font-bold text-stone-100 transition-transform select-none active:scale-95"
                  >
                    {r.short}
                  </button>
                ))}
              </div>
              <button
                onClick={() => dispatch({ type: 'CLOSE_DENY' })}
                className="mt-3 w-full touch-manipulation rounded-2xl bg-stone-900 py-2.5 text-sm font-bold text-stone-400 transition-transform select-none active:scale-95"
              >
                취소
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 오늘의 규정 시트 ── */}
      <AnimatePresence>
        {rulesOpen && (
          <motion.div
            key="rules"
            className="absolute inset-0 z-50 flex items-end bg-black/50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setRulesOpen(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="max-h-[70%] w-full overflow-y-auto rounded-t-3xl bg-stone-800 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-center text-sm font-extrabold text-stone-100">
                📋 오늘의 규정 — {state.day}일차
              </p>
              <ul className="mt-3 space-y-2">
                {state.rules.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-start gap-2 rounded-xl bg-stone-700/60 px-3 py-2 text-[13px] leading-snug text-stone-100"
                  >
                    <span className="mt-px">•</span>
                    <span>
                      {r.text}
                      {state.newRuleIds.includes(r.id) && (
                        <span className="ml-1.5 rounded bg-amber-500 px-1 py-px text-[9px] font-black text-stone-900">
                          NEW
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => setRulesOpen(false)}
                className="mt-3 w-full touch-manipulation rounded-2xl bg-amber-600 py-2.5 text-sm font-bold text-white transition-transform select-none active:scale-95"
              >
                닫기
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── 시작 안내 오버레이 ── */}
      {state.phase === 'ready' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 px-8 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🛂</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">
              국경 검문소
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {NATION} 국경관리청 · 서류 검사관 채용
            </p>
            <ul className="mt-3 space-y-1.5 text-left text-sm text-slate-600">
              <li>
                🔍 방문자의 서류를 <b>오늘의 규정</b>과 대조해 ✅ 승인 / ⛔ 거부
                도장을 찍으세요
              </li>
              <li>
                📅 만료일은 <b>화면 위 오늘 날짜</b>와 비교!
              </li>
              <li>
                ⛔ 거부할 땐 <b>사유</b>까지 정확해야 급여를 다 받아요
              </li>
              <li>
                ⚠️ 오판 <b>3번</b>이면 해고 — 5일을 버티세요
              </li>
              <li>
                💰 가끔 뇌물이 들어와요… 받을지는 당신의 선택 (기록에 남아 엔딩이
                바뀝니다)
              </li>
            </ul>
            <p className="mt-2 text-xs text-slate-400">
              🏆 최고 급여 ₩{best.toLocaleString()}
            </p>
            <button
              onClick={() => {
                unlockAudio();
                dispatch({ type: 'BRIEFING' });
              }}
              className="mt-3 w-full rounded-2xl bg-amber-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              출근하기
            </button>
          </div>
        </div>
      )}

      {/* ── 일일 브리핑 오버레이 ── */}
      {state.phase === 'briefing' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 px-8 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-2xl bg-stone-800 p-5 shadow-2xl ring-1 ring-stone-600">
            <p className="text-center text-3xl">📋</p>
            <h2 className="mt-1 text-center text-lg font-extrabold text-stone-100">
              {state.day}일차 근무 규정
            </h2>
            <p className="mt-0.5 text-center font-mono text-xs text-stone-400">
              {state.gameDate}
            </p>
            <ul className="mt-3 space-y-1.5">
              {state.rules.map((r) => {
                const isNew = state.newRuleIds.includes(r.id);
                return (
                  <li
                    key={r.id}
                    className={`flex items-start gap-1.5 text-[13px] leading-snug ${
                      isNew ? 'font-bold text-amber-300' : 'text-stone-300'
                    }`}
                  >
                    <span className="mt-px">•</span>
                    <span>
                      {r.text}
                      {isNew && (
                        <span className="ml-1.5 rounded bg-amber-500 px-1 py-px text-[9px] font-black text-stone-900">
                          NEW
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <button
              onClick={startDay}
              className="mt-4 w-full rounded-2xl bg-amber-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              근무 시작
            </button>
          </div>
        </div>
      )}

      {/* ── 하루 마감 오버레이 ── */}
      {state.phase === 'daydone' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 px-8 backdrop-blur-[2px]">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🌙</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">
              {state.day}일차 근무 종료
            </h2>
            <div className="mt-3 space-y-1.5 text-sm text-slate-600">
              <p className="flex justify-between">
                <span>처리 인원</span>
                <b>{state.daily.processed}명</b>
              </p>
              <p className="flex justify-between">
                <span>정확한 판정</span>
                <b>{state.daily.correct}명</b>
              </p>
              <p className="flex justify-between">
                <span>경고장</span>
                <b className={state.daily.warnings > 0 ? 'text-red-500' : ''}>
                  +{state.daily.warnings}장 (누적 {state.warnings}/{MAX_WARNINGS})
                </b>
              </p>
              <p className="flex justify-between">
                <span>오늘 수입</span>
                <b className="text-amber-600">₩{state.daily.pay.toLocaleString()}</b>
              </p>
            </div>
            <button
              onClick={() => dispatch({ type: 'END_DAY' })}
              className="mt-4 w-full rounded-2xl bg-amber-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              {state.day >= LAST_DAY ? '최종 평가 보기' : '다음 날 출근하기'}
            </button>
          </div>
        </div>
      )}

      {/* ── 최종 결과 오버레이 ── */}
      <AnimatePresence>
        {state.phase === 'over' && result && ending && (
          <motion.div
            key="result"
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 px-8 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ delay: 0.15 }}
          >
            <motion.div
              className="max-h-full w-full max-w-xs overflow-y-auto rounded-2xl bg-white p-5 text-center shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.15 }}
            >
              <p className="text-3xl">{ending.emoji}</p>
              <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                {ending.title}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">{ending.desc}</p>
              <p className="mt-3 font-mono text-3xl font-extrabold text-slate-800 tabular-nums">
                ₩{result.salary.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {result.days}일 근무 · {result.processed}명 처리 · 정확도{' '}
                {result.accuracy}% · 🔥x{result.maxCombo}
              </p>
              {result.bribeMoney > 0 && (
                <p className="mt-1 text-xs font-bold text-amber-600">
                  💰 뇌물 ₩{result.bribeMoney.toLocaleString()} (기록에 남음)
                </p>
              )}
              {result.bonus > 0 && (
                <p className="mt-1 text-xs font-bold text-emerald-600">
                  ✨ 완벽 근무 보너스 +₩{result.bonus}
                </p>
              )}
              {isNewBest ? (
                <p className="mt-1.5 text-sm font-extrabold text-amber-500">
                  🏆 새로운 최고 급여!
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-400">
                  🏆 최고 급여 ₩{best.toLocaleString()}
                </p>
              )}
              <button
                onClick={restart}
                className="mt-3 w-full rounded-2xl bg-amber-600 py-3 text-base font-bold text-white transition-transform active:scale-95"
              >
                다시 도전
              </button>
              <button
                onClick={shareApi.share}
                className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
              >
                📤 평가서 이미지 공유
              </button>
              <p className="mt-1 h-4 text-[11px] text-slate-400">
                {shareApi.shareMsg}
              </p>
            </motion.div>
          </motion.div>
        )}

        {state.phase === 'over' && shareApi.fallbackOpen && (
          <ShareFallbackOverlay
            key="share-fallback"
            imageUrl={shareApi.imageUrl}
            copyMsg={shareApi.copyMsg}
            accentColor={THEME_COLOR}
            onCopyText={shareApi.copyShareText}
            onClose={shareApi.closeFallback}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
