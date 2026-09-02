/** 스피드 N-Back 결과를 '두뇌 트레이닝 리포트' 이미지(PNG)로 그리는 캔버스 렌더러 */

import { fitText, makeRng, setFont } from '../../utils/canvas';
import type { Verdict } from './logic';

export interface NbackCardData {
  tierEmoji: string;
  tierName: string;
  /** 예: '2-Back · 위치+색상 듀얼' */
  modeText: string;
  score: number;
  accuracy: number;
  avgRt: number | null;
  maxCombo: number;
  feverCount: number;
  /** 채널별 판정 행 (워들 그리드) */
  posRow: Verdict[];
  colorRow: Verdict[] | null;
  bestScore: number;
  isNewBest: boolean;
  /** 카드 밴드 색 (게임 테마색) */
  color: string;
  /** 예: '2026.09.02 14:02' */
  dateText: string;
}

const W = 680;
const H = 900;

const VERDICT_FILL: Record<Verdict, string> = {
  HIT: '#22c55e',
  CORRECT_REJECTION: '#334155',
  FALSE_ALARM: '#ef4444',
  MISS: '#f97316',
};

/** 판정 행을 정사각 칸 그리드 한 줄로 그린다 */
function drawRow(
  ctx: CanvasRenderingContext2D,
  row: Verdict[],
  y: number,
  cell: number,
  gap: number,
): void {
  const width = row.length * (cell + gap) - gap;
  let x = (W - width) / 2;
  for (const v of row) {
    ctx.fillStyle = VERDICT_FILL[v];
    ctx.fillRect(x, y, cell, cell);
    x += cell + gap;
  }
}

export async function renderNbackCardPng(d: NbackCardData): Promise<Blob | null> {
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
    ctx.fillText('🧠 스피드 N-Back', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('N E U R O   T R A I N I N G   R E P O R T', W / 2, 96);
    ctx.globalAlpha = 1;

    // 티어
    ctx.fillStyle = '#0f172a';
    setFont(ctx, 34, 'bold');
    ctx.fillText(`${d.tierEmoji} ${d.tierName}`, W / 2, 196);
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText(d.modeText, W / 2, 234);

    // 종합 인지 지수
    ctx.fillStyle = d.color;
    setFont(ctx, 24, 'bold');
    ctx.fillText('SCORE', W / 2, 292);
    ctx.fillStyle = '#0f172a';
    const scoreText = `${d.score.toLocaleString()}점`;
    fitText(ctx, scoreText, W - 80, 58);
    ctx.fillText(scoreText, W / 2, 362);

    // 신기록 축하 줄
    if (d.isNewBest) {
      ctx.fillStyle = '#f59e0b';
      setFont(ctx, 24, 'bold');
      ctx.fillText('🏆 새로운 최고 기록!', W / 2, 402);
    }

    // 절취선
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, 426);
    ctx.lineTo(W - 40, 426);
    ctx.stroke();
    ctx.setLineDash([]);

    // 기록 그리드 (2x2)
    const stats: Array<[string, string]> = [
      ['정확도', `${d.accuracy}%`],
      ['평균 반응', d.avgRt !== null ? `${d.avgRt}ms` : '—'],
      ['최대 콤보', d.maxCombo > 0 ? `x${d.maxCombo}` : '—'],
      ['피버', d.feverCount > 0 ? `${d.feverCount}회` : '—'],
    ];
    stats.forEach(([label, value], i) => {
      const cx = i % 2 === 0 ? W * 0.28 : W * 0.72;
      const cy = 476 + Math.floor(i / 2) * 96;
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 19);
      ctx.fillText(label, cx, cy);
      ctx.fillStyle = '#0f172a';
      setFont(ctx, 32, 'bold');
      ctx.fillText(value, cx, cy + 42);
    });

    // 워들 스타일 판정 그리드 — 듀얼이면 위치/색상 두 줄
    if (d.colorRow) {
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 16);
      ctx.fillText('위치', W / 2, 660);
      drawRow(ctx, d.posRow, 668, 26, 4);
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 16);
      ctx.fillText('색상', W / 2, 730);
      drawRow(ctx, d.colorRow, 738, 26, 4);
    } else {
      drawRow(ctx, d.posRow, 682, 26, 4);
    }

    // 바코드 (기록 기반 결정적 패턴)
    const rng = makeRng(`${d.score}${d.accuracy}${d.maxCombo}${d.dateText}`);
    let bx = 90;
    ctx.fillStyle = '#0f172a';
    while (bx < W - 90) {
      const bw = 2 + Math.floor(rng() * 6);
      if (rng() > 0.35) ctx.fillRect(bx, 790, bw, 48);
      bx += bw + 3;
    }

    // 발행 정보
    ctx.fillStyle = '#94a3b8';
    setFont(ctx, 20);
    ctx.fillText(`발행 ${d.dateText} · subwayK`, W / 2, 866);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
  } catch {
    return null;
  }
}
