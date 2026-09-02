import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ShareFallbackOverlay from '../../components/ShareFallbackOverlay';
import useImageShare from '../../hooks/useImageShare';
import Scene3D, { type DriveResult, type HudData } from './Scene3D';
import DriveControls from './DriveControls';
import { buildLevel, LEVEL_META, type LevelId } from './levels';
import { VEHICLES } from './vehicles';
import type { DriveInput } from './physics';
import {
  driveCardShareText,
  renderDriveCardPng,
  type DriveCardData,
} from './resultCard';

/**
 * 3D 운전 연습 게임 루트.
 * 화면 흐름: 차고(차량·코스 선택) → 주행(3D) → 결과 오버레이(카드 공유).
 * 물리·렌더는 Scene3D, 조작은 DriveControls가 담당하고 여기서는 ref로 잇는다.
 */

const BEST_KEY = 'subwayk-drive-best:v1';
const CART_KEY = 'subwayk-drive-cart:v1';

function loadBests(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** 클리어 시간을 저장하고 신기록 여부를 반환 */
function saveBestTime(key: string, ms: number): boolean {
  const all = loadBests();
  const isNew = !(key in all) || ms < all[key];
  if (isNew) {
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify({ ...all, [key]: ms }));
    } catch {
      // 저장 실패는 무시
    }
  }
  return isNew;
}

function isCartUnlocked(): boolean {
  try {
    return localStorage.getItem(CART_KEY) === '1';
  } catch {
    return false;
  }
}

const fmtSec = (ms: number) => `${(ms / 1000).toFixed(1)}초`;

const INITIAL_HUD: HudData = {
  speedKmh: 0,
  elapsedMs: 0,
  cup: 100,
  signal: false,
  started: false,
};

/** 빗길 코스의 DOM 비 오버레이 (tsg-rain 키프레임 재사용) */
function RainOverlay() {
  const drops = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 3,
        duration: 0.6 + Math.random() * 0.4,
      })),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {drops.map((d) => (
        <span
          key={d.id}
          className="absolute h-3.5 w-0.5 rotate-12 rounded-full bg-sky-200/60"
          style={{
            left: `${d.left}%`,
            top: -16,
            animation: `tsg-rain ${d.duration}s linear ${d.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

interface DriveGameProps {
  /** 메인 화면(게임 목록)으로 복귀 */
  onExit: () => void;
}

export default function DriveGame({ onExit }: DriveGameProps) {
  const [screen, setScreen] = useState<'garage' | 'driving'>('garage');
  const [vehicleId, setVehicleId] = useState('sedan');
  const [levelId, setLevelId] = useState<LevelId>('stop');
  /** 주행 회차 — Scene3D·조작 UI를 리마운트해 초기화하는 키 */
  const [runId, setRunId] = useState(0);
  const [result, setResult] = useState<
    (DriveResult & { newBest: boolean; cartJustUnlocked: boolean }) | null
  >(null);
  const [hud, setHud] = useState<HudData>(INITIAL_HUD);
  const [bests, setBests] = useState<Record<string, number>>(loadBests);
  const [cartUnlocked, setCartUnlocked] = useState(isCartUnlocked);

  const inputRef = useRef<DriveInput>({ steer: 0, accel: 0, brake: 0, gear: 1 });
  const hudRef = useRef<HudData>({ ...INITIAL_HUD });

  const spec = VEHICLES.find((v) => v.id === vehicleId) ?? VEHICLES[0];
  const level = useMemo(() => buildLevel(levelId, spec), [levelId, spec]);
  const meta = LEVEL_META.find((m) => m.id === levelId)!;

  const resetRun = () => {
    inputRef.current = { steer: 0, accel: 0, brake: 0, gear: 1 };
    hudRef.current = { ...INITIAL_HUD };
    setHud({ ...INITIAL_HUD });
    setResult(null);
    setRunId((i) => i + 1);
  };

  const startRun = (lv: LevelId) => {
    setLevelId(lv);
    resetRun();
    setScreen('driving');
  };

  const handleFinish = (r: DriveResult) => {
    let newBest = false;
    if (r.kind === 'clear') {
      newBest = saveBestTime(`${levelId}:${vehicleId}`, r.timeMs);
      setBests(loadBests());
    }
    let cartJustUnlocked = false;
    if (r.kind === 'clear' && levelId === 'alley' && !cartUnlocked) {
      try {
        localStorage.setItem(CART_KEY, '1');
      } catch {
        // 저장 실패는 무시 — 이번 세션에서는 해금 유지
      }
      setCartUnlocked(true);
      cartJustUnlocked = true;
    }
    setResult({ ...r, newBest, cartJustUnlocked });
  };

  // HUD 미러: 물리 루프가 쓴 ref를 0.1초마다 화면에 반영
  useEffect(() => {
    if (screen !== 'driving') return;
    const t = setInterval(() => setHud({ ...hudRef.current }), 100);
    return () => clearInterval(t);
  }, [screen, runId]);

  // ── 결과 카드 공유 (다른 게임과 같은 공용 플로우) ──
  const cardData: DriveCardData | null = useMemo(() => {
    if (!result) return null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const bestMs = loadBests()[`${levelId}:${vehicleId}`];
    return {
      vehicleName: spec.name,
      vehicleEmoji: spec.emoji,
      levelName: meta.name,
      badge: meta.badge,
      cleared: result.kind === 'clear',
      reason: result.reason,
      timeText: fmtSec(result.timeMs),
      cupLeft: result.cupLeft,
      rain: level.rain,
      bestText: bestMs !== undefined ? fmtSec(bestMs) : '—',
      isNewBest: result.newBest,
      color: spec.color,
      dateText: `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }, [result, levelId, vehicleId, spec, meta, level]);

  const renderCard = useCallback(
    () => (cardData ? renderDriveCardPng(cardData) : Promise.resolve(null)),
    [cardData],
  );
  const shareApi = useImageShare({
    active: !!cardData,
    render: renderCard,
    text: cardData ? driveCardShareText(cardData) : '',
    fileName: 'drive-card.png',
  });

  const nextIdx = LEVEL_META.findIndex((m) => m.id === levelId) + 1;
  const nextMeta = nextIdx < LEVEL_META.length ? LEVEL_META[nextIdx] : null;

  return (
    <div className="relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-white shadow-xl">
      {screen === 'garage' ? (
        /* ── 차고: 차량·코스 선택 ── */
        <>
          <header className="flex flex-none items-center gap-1.5 bg-sky-100 px-3 py-1.5">
            <button
              onClick={onExit}
              aria-label="게임 목록으로 돌아가기"
              className="grid h-7 w-7 place-items-center rounded-full text-slate-500 active:bg-sky-200"
            >
              ←
            </button>
            <span className="text-sm font-bold text-slate-700">
              🚗 3D 운전 연습
            </span>
          </header>

          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <p className="text-xs font-bold text-slate-500">차량 선택</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {VEHICLES.map((v) => {
                const locked = v.hidden && !cartUnlocked;
                const selected = vehicleId === v.id;
                return (
                  <button
                    key={v.id}
                    disabled={locked}
                    onClick={() => setVehicleId(v.id)}
                    className={`rounded-xl border-2 p-2.5 text-left transition-colors ${
                      selected ? 'bg-white' : 'border-slate-200 bg-slate-50'
                    } ${locked ? 'opacity-60' : ''}`}
                    style={selected ? { borderColor: v.color } : undefined}
                  >
                    <span className="block text-sm font-bold text-slate-800">
                      {locked ? '🔒 ???' : `${v.emoji} ${v.name}`}
                      {v.hidden && !locked && (
                        <span className="ml-1 text-[10px] text-purple-500">
                          ✨히든
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[10px] leading-snug text-slate-400">
                      {locked ? '고급 코스를 클리어하면 해금!' : v.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="mt-4 text-xs font-bold text-slate-500">코스 선택</p>
            <div className="mt-1.5 flex flex-col gap-2">
              {LEVEL_META.map((m) => {
                const best = bests[`${m.id}:${vehicleId}`];
                return (
                  <button
                    key={m.id}
                    onClick={() => startRun(m.id)}
                    className="flex items-center gap-3 rounded-xl border-2 border-slate-200 bg-white px-3 py-2.5 text-left active:scale-[0.98]"
                  >
                    <span className="text-2xl">{m.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                        {m.name}
                        <span
                          className={`rounded-full px-1.5 py-px text-[9px] font-bold ${
                            m.badge === '초급'
                              ? 'bg-sky-100 text-sky-600'
                              : 'bg-red-100 text-red-600'
                          }`}
                        >
                          {m.badge}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[10px] text-slate-400">
                        {m.desc}
                      </span>
                    </span>
                    <span className="text-right text-[10px] text-slate-400">
                      {best !== undefined ? (
                        <>
                          🏆
                          <br />
                          {fmtSec(best)}
                        </>
                      ) : (
                        '▶'
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-center text-[10px] text-slate-300">
              코스 크기와 정지선은 선택한 차량의 규격·제동력에 맞춰 조정돼요
            </p>
          </div>
        </>
      ) : (
        /* ── 주행 화면 ── */
        <div className="relative flex-1 bg-slate-800">
          <Scene3D
            key={`scene-${runId}`} // 형제인 DriveControls와 key가 겹치면 안 된다
            spec={spec}
            level={level}
            input={inputRef}
            hud={hudRef}
            onFinish={handleFinish}
          />
          {level.rain && <RainOverlay />}

          {/* HUD */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-3 pt-2">
            <div className="flex items-center justify-between">
              <button
                onClick={() => {
                  setResult(null);
                  setScreen('garage');
                }}
                className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full bg-white/85 text-slate-600 shadow active:scale-95"
                aria-label="코스 목록으로"
              >
                ←
              </button>
              <span className="rounded-full bg-white/85 px-3 py-1 text-xs font-bold text-slate-700 shadow">
                {meta.icon} {meta.name} · {spec.emoji} {spec.name}
              </span>
              <span className="rounded-full bg-white/85 px-2.5 py-1 font-mono text-xs font-bold text-slate-700 tabular-nums shadow">
                {fmtSec(hud.elapsedMs)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-center gap-2">
              <span className="rounded-full bg-slate-900/70 px-2.5 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
                {hud.speedKmh} km/h
              </span>
              {level.cup && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    hud.cup > 50
                      ? 'bg-sky-100/90 text-sky-700'
                      : hud.cup > 25
                        ? 'bg-amber-100/90 text-amber-700'
                        : 'bg-red-100/90 text-red-600'
                  }`}
                >
                  🥤 {hud.cup}%
                </span>
              )}
              {level.rain && (
                <span className="rounded-full bg-sky-100/90 px-2.5 py-0.5 text-xs font-bold text-sky-700">
                  🌧️ 빗길
                </span>
              )}
            </div>
          </div>

          {/* 돌발 정지 경고 */}
          {hud.signal && !result && (
            // top-40: 백미러(상단 중앙) 아래에 표시
            <div className="pointer-events-none absolute inset-x-0 top-40 z-20 flex justify-center">
              <span className="animate-pulse rounded-2xl bg-red-600/95 px-5 py-2 text-lg font-extrabold text-white shadow-xl">
                🚨 멈추세요!
              </span>
            </div>
          )}

          {/* 출발 안내 */}
          {!hud.started && !result && (
            <div className="pointer-events-none absolute inset-x-0 bottom-44 z-20 flex justify-center">
              <span className="rounded-full bg-slate-900/70 px-4 py-1.5 text-sm font-bold text-white">
                🟢 엑셀을 밟아 출발하세요!
              </span>
            </div>
          )}

          <DriveControls key={`controls-${runId}`} input={inputRef} />

          {/* ── 결과 오버레이 ── */}
          <AnimatePresence>
            {result && (
              <motion.div
                key="result"
                className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 px-8 backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <motion.div
                  className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl"
                  initial={{ scale: 0.85, y: 20, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                >
                  <p className="text-3xl">
                    {result.kind === 'clear' ? '🎉' : '💥'}
                  </p>
                  <h2 className="mt-1 text-xl font-extrabold text-slate-800">
                    {result.kind === 'clear' ? '코스 클리어!' : '실격!'}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    {result.kind === 'clear' ? (
                      <>
                        기록 {fmtSec(result.timeMs)}
                        {result.newBest && (
                          <span className="ml-1 text-[11px] font-bold text-red-500">
                            신기록!
                          </span>
                        )}
                        {result.cupLeft !== null && (
                          <span className="ml-1">🥤 {result.cupLeft}%</span>
                        )}
                      </>
                    ) : (
                      result.reason
                    )}
                  </p>
                  {result.cartJustUnlocked && (
                    <p className="mt-2 rounded-xl bg-purple-50 py-1.5 text-xs font-bold text-purple-600">
                      ✨ 히든 차량 '쇼핑카트' 해금!
                    </p>
                  )}
                  {result.kind === 'clear' && nextMeta ? (
                    <button
                      onClick={() => startRun(nextMeta.id)}
                      className="mt-3 w-full rounded-2xl py-3 text-base font-bold text-white transition-transform active:scale-95"
                      style={{ backgroundColor: spec.color }}
                    >
                      다음 코스: {nextMeta.name}
                    </button>
                  ) : result.kind === 'fail' ? (
                    <button
                      onClick={resetRun}
                      className="mt-3 w-full rounded-2xl py-3 text-base font-bold text-white transition-transform active:scale-95"
                      style={{ backgroundColor: spec.color }}
                    >
                      다시 도전
                    </button>
                  ) : null}
                  <button
                    onClick={shareApi.share}
                    className="mt-2 w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
                  >
                    📤 결과 카드 공유
                  </button>
                  <p className="mt-1 h-4 text-[11px] text-slate-400">
                    {shareApi.shareMsg}
                  </p>
                  <button
                    onClick={() => {
                      setResult(null);
                      setScreen('garage');
                    }}
                    className="w-full rounded-2xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700 transition-transform active:scale-95"
                  >
                    코스 목록
                  </button>
                </motion.div>
              </motion.div>
            )}

            {result && shareApi.fallbackOpen && (
              <ShareFallbackOverlay
                key="share-fallback"
                imageUrl={shareApi.imageUrl}
                copyMsg={shareApi.copyMsg}
                accentColor={spec.color}
                onCopyText={shareApi.copyShareText}
                onClose={shareApi.closeFallback}
              />
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
