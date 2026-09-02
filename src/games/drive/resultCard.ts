/** 운전 연습 결과를 '운전 연습 카드' 이미지(PNG)로 그리는 캔버스 렌더러 */

import { fitText, makeRng, setFont } from '../../utils/canvas';

export interface DriveCardData {
  vehicleName: string;
  vehicleEmoji: string;
  levelName: string;
  badge: '초급' | '고급';
  cleared: boolean;
  /** 실격 사유 (실패 시) */
  reason?: string;
  /** 예: '12.3초' */
  timeText: string;
  /** 물컵 미션 코스면 남은 물 % (아니면 null) */
  cupLeft: number | null;
  rain: boolean;
  /** 이 코스·차량의 최고 기록 텍스트 (없으면 '—') */
  bestText: string;
  isNewBest: boolean;
  /** 카드 밴드 색 (차량 색) */
  color: string;
  /** 예: '2026.09.02 14:02' */
  dateText: string;
}

const W = 680;
const H = 900;

export async function renderDriveCardPng(
  d: DriveCardData,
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
    ctx.fillText('🚗 3D 운전 연습', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('D R I V I N G   P R A C T I C E   C A R D', W / 2, 96);
    ctx.globalAlpha = 1;

    // 차량 · 코스
    ctx.fillStyle = d.color;
    setFont(ctx, 28, 'bold');
    ctx.fillText(`${d.vehicleEmoji} ${d.vehicleName}`, W / 2, 194);
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText(`${d.levelName} · ${d.badge} 코스`, W / 2, 232);

    // 결과 라벨
    ctx.fillStyle = d.cleared ? '#0f172a' : '#ef4444';
    const label = d.cleared ? '코스 클리어!' : '실격';
    fitText(ctx, label, W - 80, 46);
    ctx.fillText(label, W / 2, 296);
    if (!d.cleared && d.reason) {
      ctx.fillStyle = '#94a3b8';
      fitText(ctx, d.reason, W - 100, 24, 'normal');
      ctx.fillText(d.reason, W / 2, 338);
    }

    // 절취선
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, 376);
    ctx.lineTo(W - 40, 376);
    ctx.stroke();
    ctx.setLineDash([]);

    // 기록 그리드 (2x2)
    const stats: Array<[string, string]> = [
      ['기록', d.cleared ? d.timeText : '—'],
      ['날씨', d.rain ? '🌧️ 비' : '☀️ 맑음'],
      ['물컵', d.cupLeft === null ? '—' : `${d.cupLeft}%`],
      ['최고 기록', d.bestText],
    ];
    stats.forEach(([label2, value], i) => {
      const cx = i % 2 === 0 ? W * 0.28 : W * 0.72;
      const cy = i < 2 ? 440 : 560;
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 20);
      ctx.fillText(label2, cx, cy);
      ctx.fillStyle = '#0f172a';
      setFont(ctx, 36, 'bold');
      ctx.fillText(value, cx, cy + 46);
    });

    // 신기록 배너
    if (d.isNewBest) {
      ctx.fillStyle = d.color;
      setFont(ctx, 26, 'bold');
      ctx.fillText('🏆 최고 기록 경신!', W / 2, 660);
    }

    // 바코드 (기록 기반 결정적 패턴)
    const rng = makeRng(
      `${d.vehicleName}${d.levelName}${d.timeText}${d.dateText}`,
    );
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
export function driveCardShareText(d: DriveCardData): string {
  if (!d.cleared) {
    return `🚗 3D 운전 연습 — ${d.vehicleEmoji}${d.vehicleName}로 ${d.levelName} 도전 중 실격 😅 (${d.reason ?? '실격'})`;
  }
  const extra = d.cupLeft !== null ? ` 🥤물컵 ${d.cupLeft}%` : '';
  return `🚗 3D 운전 연습 — ${d.vehicleEmoji}${d.vehicleName}로 ${d.levelName}(${d.badge}) 클리어! ⏱${d.timeText}${extra}`;
}
