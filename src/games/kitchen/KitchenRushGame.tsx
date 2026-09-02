import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import OrderCard from './OrderCard';
import useGameEngine from './useGameEngine';
import {
  FEVER_STREAK,
  INGREDIENTS,
  INGREDIENT_MAP,
  RECIPE_MAP,
  START_LIVES,
  THEME_COLOR,
} from './constants';
import {
  kitchenCardShareText,
  renderKitchenCardPng,
  type KitchenCardData,
} from './resultCard';

/**
 * 키친 러시 — 초고속 요리 서빙 아케이드.
 *
 * 위에는 손님 주문 큐(주문마다 독립 타이머), 가운데는 조립 중인 접시,
 * 아래는 재료 버튼(모바일 탭)·키보드 단축키(PC). 큐 맨 앞 주문의 레시피
 * 순서대로 재료를 올려 서빙한다. 순서를 틀리면 화면이 흔들리고 남은
 * 시간이 1초 깎이며, 접시가 꼬여 쓰레기통(Backspace)으로 비워야 한다.
 * 시간이 다 된 주문은 실패 — 하트 3개가 다 떨어지면 주방 마감.
 * 퍼펙트 5연속 서빙이면 러시 아워: 점수 2배, 손님은 30% 더 성급해진다.
 *
 * 게임 로직은 useGameEngine, 주문별 타이머 생명주기는 OrderCard가 담당.
 */

interface KitchenRushGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function KitchenRushGame({ onExit }: KitchenRushGameProps) {
  const engine = useGameEngine();
  const {
    phase,
    orders,
    score,
    combo,
    lives,
    fever,
    plate,
    shakeSeq,
    gainPop,
    result,
    best,
  } = engine;

  /** 게임 오버 직후 잠깐 버튼 잠금 — 연타 중 오작동 재시작 방지 */
  const [overLock, setOverLock] = useState(false);
  useEffect(() => {
    if (phase !== 'over') return;
    setOverLock(true);
    const t = setTimeout(() => setOverLock(false), 600);
    return () => clearTimeout(t);
  }, [phase]);

  // ── 오타 페널티: 화면 전체 강한 Shake ──
  const shakeControls = useAnimationControls();
  useEffect(() => {
    if (shakeSeq === 0) return;
    void shakeControls.start({
      x: [0, -10, 10, -10, 10, 0],
      transition: { duration: 0.4 },
    });
  }, [shakeSeq, shakeControls]);

  // ── 키보드: 재료 단축키(B/M/C/L/T/S)·Backspace 쓰레기통, 대기·결과 화면은 스페이스/엔터 ──
  // e.key는 한글 IME에서 'ㅠ' 등으로 바뀌므로 물리 키 기준인 e.code를 쓴다.
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const pressRef = useRef(engine.pressIngredient);
  pressRef.current = engine.pressIngredient;
  const trashRef = useRef(engine.trash);
  trashRef.current = engine.trash;
  const startRef = useRef(engine.start);
  startRef.current = engine.start;
  const resetRef = useRef(engine.resetToReady);
  resetRef.current = engine.resetToReady;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (phaseRef.current === 'playing') {
        if (e.code === 'Backspace') {
          // 일부 브라우저는 Backspace로 뒤로 가기 — 반드시 막는다
          e.preventDefault();
          trashRef.current();
          return;
        }
        const ing = INGREDIENTS.find((i) => i.code === e.code);
        if (ing) {
          e.preventDefault();
          pressRef.current(ing.id);
        }
        return;
      }
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        // 결과 화면에선 시작 안내 화면으로 복귀, 대기 화면에선 게임 시작
        if (phaseRef.current === 'over') resetRef.current();
        else startRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── 결과 이미지('영업 성적표') 공유 — 다른 게임과 같은 공용 플로우 ──
  const cardData: KitchenCardData | null = useMemo(() => {
    if (!result) return null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      score: result.score,
      served: result.served,
      maxCombo: result.maxCombo,
      vipServed: result.vipServed,
      failed: result.failed,
      bestScore: result.best,
      isNewBest: result.isNewBest,
      color: THEME_COLOR,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [result]);

  const renderCard = useCallback(
    () => (cardData ? renderKitchenCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: phase === 'over' && !!cardData,
    render: renderCard,
    text: cardData ? kitchenCardShareText(cardData) : '',
    fileName: 'kitchen-rush-report.png',
  });

  /** 지금 조리 대상 — 큐 맨 앞의 살아있는 주문 */
  const front = orders.find((o) => o.status === 'WAITING' || o.status === 'COOKING');
  const frontRecipe = front ? RECIPE_MAP[front.recipeId] : null;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-white shadow-xl select-none">
      {/* 게임 본체 — 오타 시 이 래퍼가 통째로 흔들린다 (오버레이는 제외) */}
      <motion.div animate={shakeControls} className="flex h-full min-h-0 flex-col">
        {/* ── 헤더 ── */}
        <header className="flex flex-none items-center justify-between bg-orange-100 px-3 py-1.5">
          <div className="flex items-center gap-1.5">
            <button
              onClick={onExit}
              aria-label="게임 목록으로 돌아가기"
              className="grid h-7 w-7 place-items-center rounded-full text-slate-500 active:bg-orange-200"
            >
              ←
            </button>
            <span className="text-sm font-bold text-slate-700">🍳 키친 러시</span>
          </div>
          <span className="rounded-lg bg-white/80 px-2 py-0.5 text-sm font-extrabold text-slate-700 shadow-sm">
            🏆 {best.toLocaleString()}
          </span>
        </header>

        {/* ── 상태 줄: 하트 · 점수 · 콤보/러시 아워 ── */}
        <div className="flex flex-none items-center justify-between border-b border-slate-100 px-3 py-1.5 text-sm">
          <span className="tracking-tight">
            {Array.from({ length: START_LIVES }, (_, i) => (
              <span key={i}>{i < lives ? '❤️' : '🖤'}</span>
            ))}
          </span>
          <span className="font-mono text-lg font-extrabold text-slate-800 tabular-nums">
            {score.toLocaleString()}
          </span>
          <span className="min-w-[88px] text-right">
            {fever ? (
              <span className="animate-pulse rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-extrabold text-white">
                🔥 러시 아워 x2
              </span>
            ) : combo > 0 ? (
              <span className="text-xs font-extrabold text-orange-500">
                🔥 콤보 x{combo}
                <span className="ml-0.5 font-semibold text-slate-400">
                  /{FEVER_STREAK}
                </span>
              </span>
            ) : (
              <span className="text-[11px] text-slate-300">콤보 없음</span>
            )}
          </span>
        </div>

        {/* ── 주문 큐 ── */}
        <div className="flex h-[108px] flex-none items-center gap-1.5 overflow-x-auto overflow-y-hidden bg-slate-50 px-2">
          <AnimatePresence initial={false}>
            {orders.map((o) => (
              <OrderCard
                key={o.id}
                order={o}
                running={phase === 'playing'}
                isFront={o.id === front?.id}
                progress={o.id === front?.id ? plate.placed.length : 0}
                onTick={engine.tick}
              />
            ))}
          </AnimatePresence>
          {orders.length === 0 && (
            <p className="w-full text-center text-xs text-slate-300">
              곧 손님이 몰려와요…
            </p>
          )}
        </div>

        {/* ── 주방(조립 중인 접시) — 러시 아워엔 네온 톤으로 돌변 ── */}
        <div
          className={`relative min-h-0 flex-1 overflow-hidden transition-colors duration-500 ${
            fever
              ? 'bg-gradient-to-b from-fuchsia-950 via-purple-950 to-slate-950'
              : 'bg-gradient-to-b from-orange-50 via-amber-50 to-white'
          }`}
        >
          {fever && (
            <div className="pointer-events-none absolute inset-0 animate-pulse bg-red-500/10 ring-4 ring-red-500/60 ring-inset" />
          )}

          {front && frontRecipe ? (
            <div className="flex h-full flex-col items-center px-4 py-2">
              {/* 현재 주문 가이드 */}
              <div className="w-full max-w-[280px] rounded-xl bg-white/95 px-3 py-1.5 text-center shadow-sm">
                <p className="text-[10px] font-semibold text-slate-400">
                  지금 만드는 요리
                  {front.customerType === 'VIP' && (
                    <span className="ml-1 rounded bg-amber-400 px-1 text-[9px] font-extrabold text-white">
                      👑 VIP 점수 x2
                    </span>
                  )}
                  {front.customerType === 'GROUP' && (
                    <span className="ml-1 rounded bg-sky-200 px-1 text-[9px] font-extrabold text-sky-700">
                      단체 주문
                    </span>
                  )}
                </p>
                <p className="text-sm font-extrabold text-slate-800">
                  {frontRecipe.icon} {frontRecipe.name}
                </p>
                {/* 레시피 순서 — 완료는 진하게, 다음 재료는 크게 강조 */}
                <div className="mt-0.5 flex items-center justify-center gap-1 text-lg">
                  {frontRecipe.sequence.map((ingId, i) => (
                    <span
                      key={i}
                      className={
                        i < plate.placed.length
                          ? 'opacity-100'
                          : i === plate.placed.length && !plate.ruined
                            ? 'scale-125 animate-bounce'
                            : 'opacity-30'
                      }
                    >
                      {INGREDIENT_MAP[ingId].icon}
                    </span>
                  ))}
                </div>
              </div>

              {/* 접시 — 올린 재료가 아래에서 위로 쌓인다
                  (🍽️ 이모지는 일부 기기에서 흑백 대형 글리프로 깨져 CSS 타원으로 그린다) */}
              <div className="relative mt-auto mb-1 h-36 w-36 flex-none">
                <span
                  className={`absolute bottom-1 left-1/2 h-8 w-32 -translate-x-1/2 rounded-[50%] border-4 shadow-md ${
                    fever ? 'border-fuchsia-300/60 bg-white/90' : 'border-slate-200 bg-white'
                  }`}
                />
                {plate.placed.map((ingId, i) => (
                  <motion.span
                    key={`${i}-${ingId}`}
                    className="absolute left-1/2 z-10 -translate-x-1/2 text-4xl drop-shadow-sm"
                    style={{ bottom: 22 + i * 15 }}
                    initial={{ scale: 0, y: -22, opacity: 0 }}
                    animate={{ scale: 1, y: 0, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 22 }}
                  >
                    {INGREDIENT_MAP[ingId].icon}
                  </motion.span>
                ))}
                {/* 접시 꼬임 — 쓰레기통으로만 복구 */}
                {plate.ruined && (
                  <motion.div
                    className="absolute inset-x-[-40px] bottom-2 z-30 rounded-xl bg-red-500 px-2 py-2 text-center text-white shadow-lg"
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                  >
                    <p className="text-lg leading-5">💥</p>
                    <p className="text-xs font-extrabold">레시피가 꼬였어요!</p>
                    <p className="text-[10px] font-semibold opacity-90">
                      🗑️ 쓰레기통으로 비우고 처음부터
                    </p>
                  </motion.div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid h-full place-items-center">
              <p
                className={`text-sm font-semibold ${fever ? 'text-fuchsia-200' : 'text-slate-300'}`}
              >
                🧑‍🍳 손님을 기다리는 중…
              </p>
            </div>
          )}

          {/* 점수 획득 팝업 */}
          <AnimatePresence>
            {gainPop && (
              <motion.span
                key={gainPop.id}
                className={`pointer-events-none absolute inset-x-0 top-1/3 z-30 text-center text-2xl font-extrabold drop-shadow ${
                  gainPop.fever ? 'text-fuchsia-300' : 'text-orange-500'
                }`}
                initial={{ opacity: 0, y: 10, scale: 0.8 }}
                animate={{ opacity: 1, y: -18, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: 'easeOut' }}
              >
                {gainPop.text}
                {gainPop.fever && ' 🔥'}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        {/* ── 재료 버튼 + 쓰레기통 ── */}
        <div className="flex-none px-2 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-6 gap-1">
            {INGREDIENTS.map((ing) => (
              <button
                key={ing.id}
                onPointerDown={() => engine.pressIngredient(ing.id)}
                disabled={phase !== 'playing'}
                className="touch-manipulation rounded-xl border-2 border-slate-200 bg-white pt-1.5 pb-1 shadow-sm transition-transform select-none active:scale-90 active:border-orange-300 disabled:opacity-40"
              >
                <span className="block text-2xl leading-7">{ing.icon}</span>
                <span className="block text-[9px] font-bold text-slate-500">
                  {ing.name}
                </span>
                <span className="mx-auto mt-0.5 block w-fit rounded bg-slate-100 px-1 text-[9px] font-extrabold text-slate-400">
                  {ing.keyBind}
                </span>
              </button>
            ))}
          </div>
          <button
            onPointerDown={engine.trash}
            disabled={phase !== 'playing'}
            className={`mt-1.5 w-full touch-manipulation rounded-xl py-2.5 text-sm font-extrabold transition-transform select-none active:scale-95 disabled:opacity-40 ${
              plate.ruined
                ? 'animate-pulse bg-red-500 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            🗑️ 접시 비우기 <span className="text-[10px] font-bold">[Backspace]</span>
          </button>
        </div>
      </motion.div>

      {/* ── 시작 안내 오버레이 ── */}
      {phase === 'ready' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-slate-900/40 px-8 py-4 backdrop-blur-[2px]">
          <div className="my-auto w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-3xl">🍳</p>
            <h2 className="mt-1 text-lg font-extrabold text-slate-800">키친 러시</h2>
            <ul className="mt-3 space-y-1.5 text-left text-sm text-slate-600">
              <li>
                🧾 위에 쌓이는 주문을 <b>맨 앞(왼쪽)부터</b> 레시피 순서대로
                재료를 눌러 완성하세요
              </li>
              <li>
                💥 순서를 틀리면 접시가 꼬이고 <b>남은 시간 -1초</b> — 🗑️
                쓰레기통으로 비워야 다시 만들 수 있어요
              </li>
              <li>
                ⏰ 시간이 다 된 주문은 실패! ❤️ 3개가 다 떨어지면 <b>주방 마감</b>
              </li>
              <li>👑 VIP는 몹시 급하지만 점수 2배</li>
              <li>
                🔥 실수 없이 <b>{FEVER_STREAK}연속 서빙</b>하면 러시 아워 —
                점수 x2, 대신 손님들이 30% 더 성급해져요!
              </li>
            </ul>
            <p className="mt-2 text-[11px] text-slate-400">
              PC는 키보드 B/M/C/L/T/S · Backspace 쓰레기통
            </p>
            <p className="mt-2 text-xs text-slate-400">
              🏆 최고 기록 {best.toLocaleString()}점
            </p>
            <button
              onClick={engine.start}
              className="mt-3 w-full rounded-2xl bg-orange-500 py-3 text-base font-bold text-white transition-transform active:scale-95"
            >
              영업 시작!
            </button>
          </div>
        </div>
      )}

      {/* ── 결과 오버레이 ── */}
      <AnimatePresence>
        {phase === 'over' && result && (
          <motion.div
            key="result"
            className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2, delay: 0 } }}
            transition={{ delay: 0.15 }}
          >
            <motion.div
              className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl"
              initial={{ scale: 0.85, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.15 }}
            >
              <p className="text-3xl">🧑‍🍳</p>
              <h2 className="mt-1 text-xl font-extrabold text-slate-800">주방 마감!</h2>
              <p className="mt-1.5 text-sm text-slate-500">
                주문을 놓쳐 하트를 모두 잃었어요
              </p>
              <p className="mt-3 font-mono text-3xl font-extrabold text-slate-800 tabular-nums">
                {result.score.toLocaleString()}
                <span className="text-base font-bold text-slate-400">점</span>
              </p>
              <p className="mt-1 text-xs text-slate-400">
                🍽️ {result.served}접시 · 🔥 콤보 x{result.maxCombo} · 👑 VIP{' '}
                {result.vipServed}명
              </p>
              {result.isNewBest ? (
                <p className="mt-1.5 text-sm font-extrabold text-amber-500">
                  🏆 새로운 최고 기록!
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-400">
                  🏆 최고 기록 {result.best.toLocaleString()}점
                </p>
              )}
              <button
                onClick={engine.resetToReady}
                disabled={overLock}
                className="mt-3 w-full rounded-2xl bg-orange-500 py-3 text-base font-bold text-white transition-transform active:scale-95 disabled:opacity-50"
              >
                다시 도전
              </button>
              <button
                onClick={shareApi.share}
                disabled={overLock}
                className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95 disabled:opacity-50"
              >
                📤 성적표 이미지 공유
              </button>
              <p className="mt-1 h-4 text-[11px] text-slate-400">
                {shareApi.shareMsg}
              </p>
            </motion.div>
          </motion.div>
        )}

        {phase === 'over' && shareApi.fallbackOpen && (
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
