import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  INGREDIENT_MAP,
  RECIPE_MAP,
  TICK_MS,
  type CustomerType,
  type Order,
} from './constants';

interface OrderCardProps {
  order: Order;
  /** 게임 진행 중 여부 — 게임 오버 시 남은 카드들의 인터벌도 정리한다 */
  running: boolean;
  /** 지금 조리 대상(큐 맨 앞) 여부 — 강조 링과 조립 진행 표시 */
  isFront: boolean;
  /** 접시에 올라간 재료 수 — isFront일 때만 의미 있다 */
  progress: number;
  /** 카드가 100ms마다 호출하는 타이머 틱 (감소량·실패 판정은 엔진이) */
  onTick: (orderId: string) => void;
}

const CUSTOMER_INFO: Record<CustomerType, { emoji: string; label: string | null }> = {
  NORMAL: { emoji: '🙂', label: null },
  VIP: { emoji: '🤵', label: '👑 VIP x2' },
  GROUP: { emoji: '👨‍👩‍👧', label: '단체' },
};

/**
 * 주문 카드 — 카운트다운 타이머의 생명주기를 스스로 소유한다.
 * 마운트(주문 접수) 시 setInterval을 걸고, 완료/실패로 바뀌거나
 * 언마운트(서빙 완료 후 제거)될 때 cleanup에서 반드시 해제한다.
 * onTick은 ref로 감싸 인터벌 클로저가 낡은 핸들러를 잡는 일을 막는다.
 */
export default function OrderCard({
  order,
  running,
  isFront,
  progress,
  onTick,
}: OrderCardProps) {
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  const active = running && (order.status === 'WAITING' || order.status === 'COOKING');

  useEffect(() => {
    if (!active) return;
    const iv = setInterval(() => onTickRef.current(order.id), TICK_MS);
    return () => clearInterval(iv);
  }, [order.id, active]);

  const recipe = RECIPE_MAP[order.recipeId];
  const customer = CUSTOMER_INFO[order.customerType];
  const ratio = Math.max(0, Math.min(1, order.timeLeft / order.maxTime));
  /** 초록 → 노랑 → 빨강 */
  const barColor =
    ratio > 0.5 ? 'bg-emerald-400' : ratio > 0.25 ? 'bg-amber-400' : 'bg-red-500';
  const borderColor =
    order.status === 'DONE'
      ? 'border-emerald-400'
      : order.status === 'FAILED'
        ? 'border-red-400'
        : ratio > 0.5
          ? 'border-emerald-300'
          : ratio > 0.25
            ? 'border-amber-300'
            : 'border-red-400';
  const urgent = active && order.timeLeft < 3000;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -14, scale: 0.9 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className={`relative w-[76px] flex-none overflow-hidden rounded-xl border-2 bg-white shadow-sm ${borderColor} ${
        urgent ? 'animate-pulse' : ''
      } ${isFront && active ? 'ring-2 ring-orange-400 ring-offset-1' : ''} ${
        order.customerType === 'VIP' && active ? 'bg-amber-50' : ''
      }`}
    >
      {/* 손님 + VIP/단체 배지 */}
      <div className="flex items-center justify-center gap-0.5 pt-1 text-[13px] leading-none">
        <span>{customer.emoji}</span>
        {customer.label && (
          <span
            className={`rounded px-0.5 text-[8px] font-extrabold ${
              order.customerType === 'VIP'
                ? 'bg-amber-400 text-white'
                : 'bg-sky-200 text-sky-700'
            }`}
          >
            {customer.label}
          </span>
        )}
      </div>

      {/* 요리 */}
      <p className="text-center text-xl leading-6">{recipe.icon}</p>
      <p className="truncate px-1 text-center text-[9px] font-bold text-slate-600">
        {recipe.name}
      </p>

      {/* 레시피 재료 순서 — 맨 앞 카드는 조립 진행도까지 표시 */}
      <div className="flex justify-center gap-px pb-0.5 text-[10px] leading-4">
        {recipe.sequence.map((ingId, i) => (
          <span
            key={i}
            className={
              isFront && i < progress
                ? ''
                : isFront && i === progress
                  ? 'rounded bg-orange-100'
                  : 'opacity-35'
            }
          >
            {INGREDIENT_MAP[ingId].icon}
          </span>
        ))}
      </div>

      {/* 남은 시간 게이지 — 폭은 CSS transition으로 부드럽게 */}
      <div className="h-1.5 w-full bg-slate-100">
        <div
          className={`h-full ${barColor} transition-[width] duration-100 ease-linear`}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>

      {/* 완료/실패 오버레이 */}
      {order.status === 'DONE' && (
        <motion.div
          className="absolute inset-0 grid place-items-center rounded-xl bg-emerald-400/85 text-2xl"
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          ✅
        </motion.div>
      )}
      {order.status === 'FAILED' && (
        <motion.div
          className="absolute inset-0 grid place-items-center rounded-xl bg-red-400/85 text-2xl"
          initial={{ opacity: 0, scale: 1.4 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          😡
        </motion.div>
      )}
    </motion.div>
  );
}
