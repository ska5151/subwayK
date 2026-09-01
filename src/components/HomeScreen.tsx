import type { GameDef } from '../games';

interface HomeScreenProps {
  games: GameDef[];
  onSelect: (id: string) => void;
}

/** 메인 화면 — 게임 목록을 보여주고, 선택하면 해당 게임으로 진입한다 */
export default function HomeScreen({ games, onSelect }: HomeScreenProps) {
  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-white shadow-xl">
      <div className="flex h-full flex-col overflow-y-auto bg-gradient-to-b from-sky-100 via-sky-50 to-white px-6 pt-10 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {/* 타이틀 */}
        <div className="text-center">
          <div className="text-4xl">🎮</div>
          <h1 className="mt-1 text-2xl font-extrabold text-slate-800">
            미니게임 놀이터
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            하고 싶은 게임을 골라 보세요
          </p>
        </div>

        {/* 게임 목록 */}
        <div className="mt-8 flex flex-col gap-3">
          {games.map((g) => (
            <button
              key={g.id}
              onClick={() => onSelect(g.id)}
              className="flex items-center gap-4 rounded-2xl border-2 border-slate-200 bg-white px-4 py-4 text-left shadow-sm transition-transform active:scale-95"
            >
              <span className="text-3xl">{g.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-slate-800">
                  {g.name}
                </span>
                <span className="mt-0.5 block text-xs text-slate-400">
                  {g.desc}
                </span>
              </span>
              <span className="text-xl text-slate-300">›</span>
            </button>
          ))}
        </div>

        <p className="mt-auto pt-6 text-center text-xs text-slate-300">
          새로운 게임이 계속 추가될 예정이에요
        </p>
      </div>
    </div>
  );
}
