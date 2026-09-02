import { Suspense, useState } from 'react';
import HomeScreen from './components/HomeScreen';
import { GAMES } from './games';

/**
 * 앱 루트 — 메인 화면(게임 목록)과 선택한 게임 사이를 전환한다.
 * 게임에서 onExit을 호출하면 언마운트되어 다음 진입 시 초기 상태로 시작한다.
 * Suspense는 lazy 로딩(코드 분할)되는 게임의 첫 진입 로딩 화면.
 */
export default function App() {
  const [gameId, setGameId] = useState<string | null>(null);
  const game = GAMES.find((g) => g.id === gameId);

  if (!game) return <HomeScreen games={GAMES} onSelect={setGameId} />;
  return (
    <Suspense
      fallback={
        <div className="mx-auto grid h-dvh max-w-md place-items-center bg-white shadow-xl">
          <p className="text-sm font-bold text-slate-400">게임 불러오는 중…</p>
        </div>
      }
    >
      <game.Component onExit={() => setGameId(null)} />
    </Suspense>
  );
}
