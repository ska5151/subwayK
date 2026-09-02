import { lazy, type ComponentType } from 'react';
import SubwayGame from './subway/SubwayGame';
import TrainStopGame from './train-stop/TrainStopGame';
import PandaStairsGame from './panda-stairs/PandaStairsGame';
import BorderCheckGame from './border-check/BorderCheckGame';
import NBackGame from './nback/NBackGame';
import BackpackGame from './backpack/BackpackGame';
import KitchenRushGame from './kitchen/KitchenRushGame';

// three.js(무거움)를 쓰는 게임은 진입할 때만 내려받도록 코드 분할
const DriveGame = lazy(() => import('./drive/DriveGame'));

/**
 * 게임 레지스트리 — 메인 화면의 게임 목록은 이 배열로 그려진다.
 * 새 게임 추가 = src/games/<게임>/ 폴더에 루트 컴포넌트 작성 + GAMES에 한 항목.
 */
export interface GameDef {
  id: string;
  /** 목록 카드에 보여줄 이모지 아이콘 */
  icon: string;
  name: string;
  /** 목록 카드에 보여줄 한 줄 설명 */
  desc: string;
  /** 게임 루트 컴포넌트. onExit 호출 시 메인 화면으로 복귀한다 */
  Component: ComponentType<{ onExit: () => void }>;
}

export const GAMES: GameDef[] = [
  {
    id: 'subway',
    icon: '🚇',
    name: '지하철 타자 게임',
    desc: '역 이름을 입력해 종점까지 완주해 보세요',
    Component: SubwayGame,
  },
  {
    id: 'train-stop',
    icon: '🚄',
    name: '기차 정지 타이밍',
    desc: '100m 정지선에 딱 맞춰 브레이크를 밟으세요',
    Component: TrainStopGame,
  },
  {
    id: 'drive',
    icon: '🚙',
    name: '3D 운전 연습',
    desc: '핸들과 페달로 면허 시험 코스에 도전하세요',
    Component: DriveGame,
  },
  {
    id: 'panda-stairs',
    icon: '🐼',
    name: '팬더 계단 오르기',
    desc: '좌우 방향을 맞춰 점프! 끝없는 계단을 올라 보세요',
    Component: PandaStairsGame,
  },
  {
    id: 'border-check',
    icon: '🛂',
    name: '국경 검문소',
    desc: '규정에 맞춰 서류를 검사하고 승인·거부 도장을 찍으세요',
    Component: BorderCheckGame,
  },
  {
    id: 'nback',
    icon: '🧠',
    name: '스피드 N-Back',
    desc: 'N번 전 위치를 기억해 같으면 탭! 두뇌 트레이닝',
    Component: NBackGame,
  },
  {
    id: 'backpack',
    icon: '🎒',
    name: '백팩 던전',
    desc: '테트리스처럼 가방을 채워 자동 전투! 인벤토리 로그라이크',
    Component: BackpackGame,
  },
  {
    id: 'kitchen',
    icon: '🍳',
    name: '키친 러시',
    desc: '주문 폭탄! 레시피 순서대로 재료를 연타하는 초스피드 요리',
    Component: KitchenRushGame,
  },
];
