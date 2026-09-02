/** 백팩 던전 결과를 '모험 리포트' 이미지(PNG)로 그리는 캔버스 렌더러 — 최종 가방 배치를 그대로 담는다 */

import { fitText, setFont } from '../../utils/canvas';
import { cellsOf, COLS, ROWS, shapeAt } from './logic';
import type { PlacedItem } from './types';

export interface BackpackCardData {
  tierEmoji: string;
  tierName: string;
  wavesCleared: number;
  totalDmg: number;
  atk: number;
  def: number;
  heal: number;
  itemCount: number;
  placed: PlacedItem[];
  unlocked: boolean[];
  isNewBest: boolean;
  /** 카드 밴드 색 (게임 테마색) */
  color: string;
  /** 예: '2026.09.02 14:02' */
  dateText: string;
}

const W = 680;
const H = 1040;

/** 둥근 사각형 채우기 — roundRect 미지원 브라우저는 일반 사각형 폴백 */
function fillRound(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

/** 최종 가방 배치 그리기 — 해금/잠금 칸 위에 아이템 색 블록과 이모지 */
function drawBag(
  ctx: CanvasRenderingContext2D,
  d: BackpackCardData,
  top: number,
): void {
  const cell = 52;
  const gap = 6;
  const bw = COLS * cell + (COLS - 1) * gap;
  const bx = (W - bw) / 2;

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const px = bx + x * (cell + gap);
      const py = top + y * (cell + gap);
      if (d.unlocked[y * COLS + x]) {
        ctx.fillStyle = '#e2e8f0';
        fillRound(ctx, px, py, cell, cell, 8);
      } else {
        ctx.fillStyle = '#f8fafc';
        fillRound(ctx, px, py, cell, cell, 8);
        ctx.strokeStyle = '#e2e8f0';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
        ctx.setLineDash([]);
      }
    }
  }

  for (const p of d.placed) {
    const cells = cellsOf(shapeAt(p.def.shape, p.rotation), p.origin);
    ctx.fillStyle = p.def.color;
    for (const c of cells) {
      fillRound(
        ctx,
        bx + c.x * (cell + gap),
        top + c.y * (cell + gap),
        cell,
        cell,
        8,
      );
    }
    // 이모지는 모양의 첫 번째 칸에만
    const a = cells[0];
    setFont(ctx, 28);
    ctx.textAlign = 'center';
    ctx.fillText(
      p.def.emoji,
      bx + a.x * (cell + gap) + cell / 2,
      top + a.y * (cell + gap) + cell / 2 + 10,
    );
  }
}

export async function renderBackpackCardPng(
  d: BackpackCardData,
): Promise<Blob | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 배경
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // 상단 밴드
    ctx.fillStyle = d.color;
    ctx.fillRect(0, 0, W, 128);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    setFont(ctx, 36, 'bold');
    ctx.fillText('🎒 백팩 던전', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('A D V E N T U R E   R E P O R T', W / 2, 96);
    ctx.globalAlpha = 1;

    // 티어
    ctx.fillStyle = '#0f172a';
    setFont(ctx, 34, 'bold');
    ctx.fillText(`${d.tierEmoji} ${d.tierName}`, W / 2, 196);
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText('인벤토리 로그라이크 생존 기록', W / 2, 234);

    // 클리어 웨이브
    ctx.fillStyle = d.color;
    setFont(ctx, 24, 'bold');
    ctx.fillText('WAVE', W / 2, 292);
    ctx.fillStyle = '#0f172a';
    const waveText = `웨이브 ${d.wavesCleared} 클리어`;
    fitText(ctx, waveText, W - 80, 54);
    ctx.fillText(waveText, W / 2, 358);

    if (d.isNewBest) {
      ctx.fillStyle = '#f59e0b';
      setFont(ctx, 24, 'bold');
      ctx.fillText('🏆 새로운 최고 기록!', W / 2, 400);
    }

    // 절취선
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, 424);
    ctx.lineTo(W - 40, 424);
    ctx.stroke();
    ctx.setLineDash([]);

    // 기록 그리드 (2x2)
    const stats: Array<[string, string]> = [
      ['누적 피해', d.totalDmg.toLocaleString()],
      ['공격력', `${d.atk}`],
      ['방어력', `${d.def}`],
      ['턴당 회복', `${d.heal}`],
    ];
    stats.forEach(([label, value], i) => {
      const cx = i % 2 === 0 ? W * 0.28 : W * 0.72;
      const cy = 474 + Math.floor(i / 2) * 96;
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 19);
      ctx.fillText(label, cx, cy);
      ctx.fillStyle = '#0f172a';
      setFont(ctx, 32, 'bold');
      ctx.fillText(value, cx, cy + 42);
    });

    // 최종 가방 배치
    ctx.fillStyle = '#94a3b8';
    setFont(ctx, 19);
    ctx.fillText('마지막 가방', W / 2, 668);
    drawBag(ctx, d, 686);

    const bagCells = d.unlocked.filter(Boolean).length;
    ctx.fillStyle = '#64748b';
    setFont(ctx, 20);
    ctx.fillText(`🧰 아이템 ${d.itemCount}개 · 가방 ${bagCells}칸`, W / 2, 1000 - 22);

    // 발행 정보
    ctx.fillStyle = '#94a3b8';
    setFont(ctx, 20);
    ctx.fillText(`발행 ${d.dateText} · subwayK`, W / 2, H - 24);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
  } catch {
    return null;
  }
}
