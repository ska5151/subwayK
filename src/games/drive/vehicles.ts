/** 차량 스펙 — 물리 특성(속도·제동·조향·접지력)과 외형 치수 */

export interface VehicleSpec {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  color: string;
  /** 최고 속도 (m/s) */
  maxSpeed: number;
  /** 후진 최고 속도 (m/s) */
  reverseMax: number;
  /** 가속도 (m/s²) */
  accel: number;
  /** 제동 감속도 (m/s²) — 기차·지하철은 작아서 제동 거리가 매우 길다 */
  brakeDecel: number;
  /** 최대 조향각 (rad). 최소 회전 반경 = wheelBase / tan(steerMax) */
  steerMax: number;
  /**
   * 속도 감응 조향 감쇠 (1/(m/s)). 주차 속도(3m/s) 이상에서 속도가 붙을수록
   * 유효 조향각을 줄여 고속 커브가 과해지는 것을 막는다. 값이 클수록 고속에서
   * 조향이 둔해진다. 기차·지하철은 회전 반경이 빠듯해 거의 감쇠하지 않는다
   * (S자 코스 R=14를 통과하려면 주행 속도에서도 큰 조향각이 필요).
   */
  steerFade: number;
  /** 조향 반응 속도 (rad/s) — 무거운 차일수록 핸들이 천천히 돈다 */
  steerSpeed: number;
  /** 축거 (m) */
  wheelBase: number;
  /** 접지력 0~1 — 낮을수록 코너에서 미끄러진다 (비 오면 추가로 감소) */
  grip: number;
  length: number;
  width: number;
  height: number;
  /** 추적 카메라 거리·높이 */
  camDist: number;
  camHeight: number;
  /** 히든 차량 여부 (고급 코스 클리어로 해금) */
  hidden?: boolean;
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'sedan',
    name: '승용차',
    emoji: '🚗',
    desc: '균형 잡힌 기본기 — 면허 연습의 정석',
    color: '#3b82f6',
    maxSpeed: 14,
    reverseMax: 4,
    accel: 7,
    brakeDecel: 12,
    steerMax: 0.55,
    steerFade: 0.1,
    steerSpeed: 2.5,
    wheelBase: 2.7,
    grip: 0.9,
    length: 4.4,
    width: 1.8,
    height: 1.4,
    camDist: 9,
    camHeight: 4.5,
  },
  {
    id: 'sports',
    name: '스포츠카',
    emoji: '🏎️',
    desc: '빠르지만 핸들이 아주 예민해요',
    color: '#ef4444',
    maxSpeed: 22,
    reverseMax: 5,
    accel: 13,
    brakeDecel: 14,
    steerMax: 0.6,
    steerFade: 0.1,
    steerSpeed: 4.5,
    wheelBase: 2.5,
    grip: 0.8,
    length: 4.4,
    width: 1.9,
    height: 1.1,
    camDist: 9.5,
    camHeight: 4.2,
  },
  {
    id: 'train',
    name: '기차',
    emoji: '🚂',
    desc: '무겁고 관성이 커서 멈추기 힘들어요',
    color: '#f59e0b',
    maxSpeed: 11,
    reverseMax: 3,
    accel: 2.2,
    brakeDecel: 3,
    steerMax: 0.55,
    steerFade: 0.02,
    steerSpeed: 0.8,
    wheelBase: 7,
    grip: 1,
    length: 11,
    width: 2.6,
    height: 3.2,
    camDist: 17,
    camHeight: 8,
  },
  {
    id: 'subway',
    name: '지하철',
    emoji: '🚇',
    desc: '기차보다 조금 민첩한 도시의 강자',
    color: '#10b981',
    maxSpeed: 13,
    reverseMax: 3.5,
    accel: 2.8,
    brakeDecel: 3.6,
    steerMax: 0.55,
    steerFade: 0.02,
    steerSpeed: 1,
    wheelBase: 6.5,
    grip: 1,
    length: 10,
    width: 2.8,
    height: 3,
    camDist: 16,
    camHeight: 7.5,
  },
  {
    id: 'cart',
    name: '쇼핑카트',
    emoji: '🛒',
    desc: '히든 차량! 과장된 물리로 정신없이 미끄러져요',
    color: '#94a3b8',
    maxSpeed: 16,
    reverseMax: 6,
    accel: 15,
    brakeDecel: 7,
    steerMax: 1,
    steerFade: 0.06,
    steerSpeed: 8,
    wheelBase: 0.9,
    grip: 0.45,
    length: 1.1,
    width: 0.65,
    height: 1,
    camDist: 6,
    camHeight: 3,
    hidden: true,
  },
];

/** 최소 회전 반경 (m) — 코스 치수 계산에 쓴다 */
export function minTurnRadius(spec: VehicleSpec): number {
  return spec.wheelBase / Math.tan(spec.steerMax);
}
