/** 기차 정지 타이밍 결과를 '정차 기록증' 이미지(PNG)로 그리는 캔버스 렌더러 */

import { fitText, makeRng, setFont } from '../../utils/canvas';

export interface StopCardData {
  level: number;
  /** 큰 결과 라벨 (예: 'PERFECT!', '레벨 업 성공!', '게임 오버') */
  resultLabel: string;
  /** 정지 위치 요약 (예: '100.0m 정차', '정지선 지나침') */
  finalText: string;
  /** 예: '☀️ 맑음 · 제동 거리 10m' */
  weatherText: string;
  /** 연속 퍼펙트 콤보 */
  combo: number;
  /** 승객 만족도 0~100 */
  satisfaction: number;
  bestLevel: number;
  isPerfect: boolean;
  isFail: boolean;
  /** 카드 밴드 색 (레벨 열차 색) */
  color: string;
  /** 예: '2026.09.01 14:02' */
  dateText: string;
}

const W = 680;
const H = 900;

export async function renderStopCardPng(d: StopCardData): Promise<Blob | null> {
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
    ctx.fillText('🚄 기차 정지 타이밍', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('T R A I N   S T O P   R E C O R D', W / 2, 96);
    ctx.globalAlpha = 1;

    // 레벨
    ctx.fillStyle = d.color;
    setFont(ctx, 28, 'bold');
    ctx.fillText(`레벨 ${d.level}`, W / 2, 198);

    // 결과 라벨
    ctx.fillStyle = d.isPerfect ? '#f59e0b' : d.isFail ? '#ef4444' : '#0f172a';
    fitText(ctx, d.resultLabel, W - 80, 46);
    ctx.fillText(d.resultLabel, W / 2, 266);

    // 정지 위치 · 날씨
    ctx.fillStyle = '#0f172a';
    setFont(ctx, 26, 'bold');
    ctx.fillText(d.finalText, W / 2, 310);
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText(d.weatherText, W / 2, 346);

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
      ['정지 위치', d.finalText.replace(' 정차', '')],
      ['퍼펙트 콤보', `${d.combo}회`],
      ['승객 만족도', `${d.satisfaction}점`],
      ['최고 기록', `Lv.${d.bestLevel}`],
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

    // 퍼펙트 축하 줄
    if (d.isPerfect) {
      ctx.fillStyle = '#f59e0b';
      setFont(ctx, 26, 'bold');
      ctx.fillText('🎆 정확히 100.0m — 퍼펙트 정차!', W / 2, 668);
    }

    // 바코드 (기록 기반 결정적 패턴)
    const rng = makeRng(`${d.level}${d.finalText}${d.combo}${d.dateText}`);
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
export function stopCardShareText(d: StopCardData): string {
  if (d.isFail) {
    return `🚄 기차 정지 타이밍 — Lv.${d.level} 게임 오버 (최고 Lv.${d.bestLevel})`;
  }
  const comboText = d.combo > 1 ? ` 🔥콤보 x${d.combo}` : '';
  return d.isPerfect
    ? `🚄 기차 정지 타이밍 Lv.${d.level} — 정확히 100.0m 퍼펙트 정차!${comboText} (최고 Lv.${d.bestLevel})`
    : `🚄 기차 정지 타이밍 Lv.${d.level} 클리어 — ${d.finalText} (최고 Lv.${d.bestLevel})`;
}
