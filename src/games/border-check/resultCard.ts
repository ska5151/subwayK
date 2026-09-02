/** 국경 검문소 결과를 '근무 평가서' 이미지(PNG)로 그리는 캔버스 렌더러 */

import { fitText, makeRng, setFont } from '../../utils/canvas';

export interface BorderCardData {
  endingEmoji: string;
  endingTitle: string;
  /** 예: '5일 근무 완수' / '3일차 해고 (경고 3장)' */
  reasonText: string;
  /** 정식 급여 (뇌물 제외) — 카드의 대표 점수 */
  salary: number;
  days: number;
  processed: number;
  accuracy: number;
  maxCombo: number;
  warnings: number;
  bribeMoney: number;
  bestScore: number;
  isNewBest: boolean;
  fired: boolean;
  /** 카드 밴드 색 (게임 테마색) */
  color: string;
  /** 예: '2026.09.02 14:02' */
  dateText: string;
}

const W = 680;
const H = 900;

export async function renderBorderCardPng(d: BorderCardData): Promise<Blob | null> {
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
    ctx.fillText('🛂 국경 검문소', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('B O R D E R   I N S P E C T I O N   R E P O R T', W / 2, 96);
    ctx.globalAlpha = 1;

    // 엔딩 칭호
    ctx.fillStyle = '#0f172a';
    setFont(ctx, 34, 'bold');
    ctx.fillText(`${d.endingEmoji} ${d.endingTitle}`, W / 2, 196);
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText(d.reasonText, W / 2, 234);

    // 급여 (대표 점수)
    ctx.fillStyle = d.color;
    setFont(ctx, 24, 'bold');
    ctx.fillText('SALARY', W / 2, 292);
    ctx.fillStyle = '#0f172a';
    const salaryText = `₩${d.salary.toLocaleString()}`;
    fitText(ctx, salaryText, W - 80, 58);
    ctx.fillText(salaryText, W / 2, 362);

    // 신기록 축하 줄
    if (d.isNewBest) {
      ctx.fillStyle = '#f59e0b';
      setFont(ctx, 24, 'bold');
      ctx.fillText('🏆 새로운 최고 급여!', W / 2, 402);
    }

    // 절취선
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, 426);
    ctx.lineTo(W - 40, 426);
    ctx.stroke();
    ctx.setLineDash([]);

    // 기록 그리드 (2x3)
    const stats: Array<[string, string]> = [
      ['근무', `${d.days}일차`],
      ['처리 인원', `${d.processed}명`],
      ['정확도', `${d.accuracy}%`],
      ['최고 콤보', d.maxCombo > 0 ? `x${d.maxCombo}` : '—'],
      ['경고장', `${d.warnings}장`],
      ['뇌물', d.bribeMoney > 0 ? `₩${d.bribeMoney} 🤫` : '없음'],
    ];
    stats.forEach(([label, value], i) => {
      const cx = i % 2 === 0 ? W * 0.28 : W * 0.72;
      const cy = 478 + Math.floor(i / 2) * 96;
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 19);
      ctx.fillText(label, cx, cy);
      ctx.fillStyle = '#0f172a';
      setFont(ctx, 32, 'bold');
      ctx.fillText(value, cx, cy + 42);
    });

    // 바코드 (기록 기반 결정적 패턴)
    const rng = makeRng(`${d.salary}${d.processed}${d.accuracy}${d.dateText}`);
    let bx = 90;
    ctx.fillStyle = '#0f172a';
    while (bx < W - 90) {
      const bw = 2 + Math.floor(rng() * 6);
      if (rng() > 0.35) ctx.fillRect(bx, 740, bw, 64);
      bx += bw + 3;
    }

    // 발행 정보
    ctx.fillStyle = '#94a3b8';
    setFont(ctx, 20);
    ctx.fillText(`발행 ${d.dateText} · 그란셀 국경관리청 · subwayK`, W / 2, 852);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
  } catch {
    return null;
  }
}

/** SNS 공유용 텍스트 요약 */
export function borderCardShareText(d: BorderCardData): string {
  const bribe = d.bribeMoney > 0 ? ` · 뇌물 ₩${d.bribeMoney} 🤫` : '';
  const best = d.isNewBest ? ' 🏆신기록!' : '';
  const head = d.fired
    ? `🛂 국경 검문소 — ${d.days}일차에 해고당했어요…`
    : `🛂 국경 검문소 — ${d.endingEmoji} ${d.endingTitle}, 5일 완주!`;
  return `${head} 급여 ₩${d.salary.toLocaleString()} · ${d.processed}명 처리 · 정확도 ${d.accuracy}%${bribe}${best}`;
}
