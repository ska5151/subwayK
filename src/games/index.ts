import type { ComponentType } from 'react';
import SubwayGame from './subway/SubwayGame';
import TrainStopGame from './train-stop/TrainStopGame';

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
];
