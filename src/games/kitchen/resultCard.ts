/** 키친 러시 결과를 '영업 성적표' 이미지(PNG)로 그리는 캔버스 렌더러 */

import { fitText, makeRng, setFont } from '../../utils/canvas';

export interface KitchenCardData {
  score: number;
  /** 서빙한 접시 수 */
  served: number;
  maxCombo: number;
  /** 서빙한 VIP 손님 수 */
  vipServed: number;
  /** 놓친 주문 수 */
  failed: number;
  bestScore: number;
  isNewBest: boolean;
  /** 카드 밴드 색 (게임 테마색) */
  color: string;
  /** 예: '2026.09.02 14:02' */
  dateText: string;
}

const W = 680;
const H = 900;

export async function renderKitchenCardPng(d: KitchenCardData): Promise<Blob | null> {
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
    ctx.fillText('🍳 키친 러시', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('K I T C H E N   R U S H   R E P O R T', W / 2, 96);
    ctx.globalAlpha = 1;

    // 점수
    ctx.fillStyle = d.color;
    setFont(ctx, 26, 'bold');
    ctx.fillText('SCORE', W / 2, 192);
    ctx.fillStyle = '#0f172a';
    const scoreText = `${d.score.toLocaleString()}점`;
    fitText(ctx, scoreText, W - 80, 60);
    ctx.fillText(scoreText, W / 2, 268);

    // 마감 사유
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText(`오늘의 영업 종료 — 놓친 주문 ${d.failed}개`, W / 2, 312);

    // 신기록 축하 줄
    if (d.isNewBest) {
      ctx.fillStyle = '#f59e0b';
      setFont(ctx, 24, 'bold');
      ctx.fillText('🏆 새로운 최고 기록!', W / 2, 352);
    }

    // 절취선
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, 384);
    ctx.lineTo(W - 40, 384);
    ctx.stroke();
    ctx.setLineDash([]);

    // 기록 그리드 (2x2)
    const stats: Array<[string, string]> = [
      ['서빙한 요리', `${d.served}접시`],
      ['최고 콤보', d.maxCombo > 0 ? `x${d.maxCombo}` : '—'],
      ['VIP 손님', `${d.vipServed}명`],
      ['최고 점수', `${d.bestScore.toLocaleString()}점`],
    ];
    stats.forEach(([label, value], i) => {
      const cx = i % 2 === 0 ? W * 0.28 : W * 0.72;
      const cy = i < 2 ? 448 : 568;
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 20);
      ctx.fillText(label, cx, cy);
      ctx.fillStyle = '#0f172a';
      setFont(ctx, 36, 'bold');
      ctx.fillText(value, cx, cy + 46);
    });

    // 응원 줄
    ctx.fillStyle = '#94a3b8';
    setFont(ctx, 22);
    ctx.fillText('🔥 내일도 주방은 열린다 — 다시 도전!', W / 2, 668);

    // 바코드 (기록 기반 결정적 패턴)
    const rng = makeRng(`${d.score}${d.served}${d.maxCombo}${d.dateText}`);
    let bx = 90;
    ctx.fillStyle = '#0f172a';
    while (bx < W - 90) {
      const bw = 2 + Math.floor(rng() * 6);
      if (rng() > 0.35) ctx.fillRect(bx, 700, bw, 80);
      bx += bw + 3;
    }

    // 발행 정보
    ctx.fillStyle = '#94a3b8';
    setFont(ctx, 20);
    ctx.fillText(`발행 ${d.dateText} · subwayK`, W / 2, 840);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
  } catch {
    return null;
  }
}

/** SNS 공유용 텍스트 요약 */
export function kitchenCardShareText(d: KitchenCardData): string {
  const comboText = d.maxCombo > 1 ? ` 🔥콤보 x${d.maxCombo}` : '';
  return d.isNewBest
    ? `🍳 키친 러시 — ${d.score.toLocaleString()}점 신기록! 🍽️ ${d.served}접시 서빙${comboText}`
    : `🍳 키친 러시 — ${d.score.toLocaleString()}점 · 🍽️ ${d.served}접시 서빙${comboText} (최고 ${d.bestScore.toLocaleString()}점)`;
}
