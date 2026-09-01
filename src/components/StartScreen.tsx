import { useMemo, useState } from 'react';
import {
  REGIONS,
  getDirections,
  getLineBadge,
  type Route,
} from '../data/subway';
import { getRecord, routeKey } from '../utils/records';
import { formatKorean } from '../utils/format';
import { isKakaoTalkInApp, openInExternalBrowser } from '../utils/browser';
import type { GameMode } from '../types';

interface StartScreenProps {
  onStart: (route: Route, mode: GameMode) => void;
}

/** 입력 방식 선택지 — 기본은 퍼즐 */
const MODES: { id: GameMode; icon: string; label: string; desc: string }[] = [
  { id: 'puzzle', icon: '🧩', label: '퍼즐 맞추기', desc: '자모 조각을 순서대로 터치' },
  { id: 'typing', icon: '⌨️', label: '타자 입력', desc: '키보드로 직접 입력' },
];

const selectClass =
  'w-full appearance-none rounded-xl border-2 border-slate-200 bg-white px-4 py-3 text-base font-semibold text-slate-800 outline-none focus:border-slate-400';

/** 지역 → 호선 → 방면을 고르고 게임을 시작하는 첫 화면 */
export default function StartScreen({ onStart }: StartScreenProps) {
  const [regionId, setRegionId] = useState('daegu');
  const [lineId, setLineId] = useState('daegu-2');
  const [dirIndex, setDirIndex] = useState(0);
  const [mode, setMode] = useState<GameMode>('puzzle');

  const region = REGIONS.find((r) => r.id === regionId) ?? REGIONS[0];
  const line = region.lines.find((l) => l.id === lineId) ?? region.lines[0];
  const directions = useMemo(() => getDirections(line), [line]);
  const direction = directions[dirIndex] ?? directions[0];

  const handleRegionChange = (id: string) => {
    const next = REGIONS.find((r) => r.id === id) ?? REGIONS[0];
    setRegionId(next.id);
    setLineId(next.lines[0].id);
    setDirIndex(0);
  };

  const handleLineChange = (id: string) => {
    setLineId(id);
    setDirIndex(0);
  };

  const handleStart = () => {
    onStart(
      {
        regionName: region.name,
        lineId: line.id,
        lineName: line.name,
        color: line.color,
        directionLabel: direction.label,
        stations: direction.stations,
      },
      mode,
    );
  };

  const first = direction.stations[0];
  const last = direction.stations[direction.stations.length - 1];
  const best = getRecord(routeKey(line.id, direction.label, mode));

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-gradient-to-b from-sky-100 via-sky-50 to-white px-6 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* 타이틀 */}
      <div className="text-center">
        <div className="text-4xl">🚇</div>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-800">
          지하철 타자 게임
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          역 이름을 입력해 종점까지 완주해 보세요
        </p>
      </div>

      {/* 콤보박스 3종 */}
      <div className="mt-7 flex flex-col gap-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-slate-500">
            지역
          </span>
          <select
            className={selectClass}
            value={regionId}
            onChange={(e) => handleRegionChange(e.target.value)}
          >
            {REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-slate-500">
            호선
          </span>
          <select
            className={selectClass}
            value={line.id}
            onChange={(e) => handleLineChange(e.target.value)}
          >
            {region.lines.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-slate-500">
            방면
          </span>
          <select
            className={selectClass}
            value={dirIndex}
            onChange={(e) => setDirIndex(Number(e.target.value))}
          >
            {directions.map((d, i) => (
              <option key={d.label} value={i}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <div>
          <span className="mb-1.5 block text-xs font-bold text-slate-500">
            입력 방식
          </span>
          <div className="grid grid-cols-2 gap-2">
            {MODES.map((m) => {
              const selected = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  aria-pressed={selected}
                  className={`rounded-xl border-2 px-3 py-2.5 text-left transition-colors ${
                    selected ? 'bg-white' : 'border-slate-200 bg-white/60'
                  }`}
                  style={selected ? { borderColor: line.color } : undefined}
                >
                  <span className="block text-sm font-bold text-slate-800">
                    {m.icon} {m.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-400">
                    {m.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 선택한 경로 요약 + 내 최고 기록 */}
      <div className="mt-5 rounded-2xl bg-white/80 px-4 py-3 text-sm shadow-sm">
        <div className="flex items-center justify-center gap-2">
          <span
            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white"
            style={{ backgroundColor: line.color }}
          >
            {getLineBadge(line)}
          </span>
          <span className="font-bold text-slate-700">
            {first} → {last}
          </span>
          <span className="text-slate-400">
            {direction.stations.length}개 역{line.loop ? ' · 순환' : ''}
          </span>
        </div>
        <p className="mt-1.5 text-center text-xs text-slate-400">
          {best
            ? `🏆 내 최고 기록 ${formatKorean(best.timeMs)} · ${best.cpm}타/분`
            : '아직 기록이 없어요 — 첫 완주에 도전해 보세요!'}
        </p>
      </div>

      {/* 카카오톡 인앱 브라우저 안내 — 완주 후에는 페이지를 벗어나면 결과가
          사라지므로, 게임 시작 전인 이 화면에서 외부 브라우저 탈출을 권한다 */}
      {isKakaoTalkInApp() && (
        <div className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-center ring-1 ring-amber-200">
          <p className="text-xs font-semibold text-amber-800">
            카카오톡 안 브라우저에서는 완주 승차권 공유가 제한될 수 있어요
          </p>
          <button
            type="button"
            onClick={openInExternalBrowser}
            className="mt-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-white transition-transform active:scale-95"
          >
            🌐 외부 브라우저에서 열기
          </button>
        </div>
      )}

      {/* 게임 시작 버튼 */}
      <button
        onClick={handleStart}
        className="mt-auto w-full rounded-2xl py-4 text-lg font-bold text-white shadow-lg transition-transform active:scale-95"
        style={{ backgroundColor: line.color }}
      >
        게임 시작
      </button>
    </div>
  );
}
