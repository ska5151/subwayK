/** 게임 결과를 '지하철 승차권' 이미지(PNG)로 그리는 캔버스 렌더러 */

export interface TicketData {
  regionName: string;
  lineName: string;
  badge: string;
  color: string;
  directionLabel: string;
  from: string;
  to: string;
  stationCount: number;
  /** 예: '1분 23초' */
  timeText: string;
  cpm: number;
  accuracy: number;
  typoCount: number;
  isNewTime: boolean;
  isNewCpm: boolean;
  /** 예: '2026.08.31 14:02' */
  dateText: string;
}

const W = 680;
const H = 900;

/** 글자가 폭을 넘으면 폰트 크기를 줄여 맞춘다 */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  baseSize: number,
  weight = 'bold',
): void {
  let size = baseSize;
  do {
    ctx.font = `${weight} ${size}px 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) return;
    size -= 2;
  } while (size > 16);
}

function setFont(
  ctx: CanvasRenderingContext2D,
  size: number,
  weight = 'normal',
): void {
  ctx.font = `${weight} ${size}px 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
}

/** 결정적 의사난수 (같은 기록이면 같은 바코드) */
function makeRng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export async function renderTicketPng(d: TicketData): Promise<Blob | null> {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 배경
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // 상단 노선색 밴드
    ctx.fillStyle = d.color;
    ctx.fillRect(0, 0, W, 128);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    setFont(ctx, 36, 'bold');
    ctx.fillText('🚇 지하철 타자 게임', W / 2, 58);
    ctx.globalAlpha = 0.85;
    setFont(ctx, 20);
    ctx.fillText('S U B W A Y   T Y P I N G   P A S S', W / 2, 96);
    ctx.globalAlpha = 1;

    // 노선 정보
    const lineText = `${d.regionName} ${d.lineName}`;
    setFont(ctx, 28, 'bold');
    const lineW = ctx.measureText(lineText).width;
    const badgeR = 22;
    const startX = W / 2 - (lineW + badgeR * 2 + 14) / 2;
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(startX + badgeR, 188, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    setFont(ctx, 24, 'bold');
    ctx.fillText(d.badge, startX + badgeR, 197);
    ctx.fillStyle = '#1e293b';
    setFont(ctx, 28, 'bold');
    ctx.textAlign = 'left';
    ctx.fillText(lineText, startX + badgeR * 2 + 14, 198);
    ctx.textAlign = 'center';

    // 구간
    const routeText = `${d.from}  →  ${d.to}`;
    ctx.fillStyle = '#0f172a';
    fitText(ctx, routeText, W - 80, 42);
    ctx.fillText(routeText, W / 2, 268);
    ctx.fillStyle = '#64748b';
    setFont(ctx, 22);
    ctx.fillText(`${d.directionLabel} · ${d.stationCount}개 역`, W / 2, 308);

    // 절취선
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(40, 352);
    ctx.lineTo(W - 40, 352);
    ctx.stroke();
    ctx.setLineDash([]);

    // 기록 그리드 (2x2)
    const stats: Array<[string, string, boolean]> = [
      ['소요 시간', d.timeText, d.isNewTime],
      ['평균 타속', `${d.cpm}타/분`, d.isNewCpm],
      ['정확도', `${d.accuracy}%`, false],
      ['오타', `${d.typoCount}회`, false],
    ];
    stats.forEach(([label, value, isNew], i) => {
      const cx = i % 2 === 0 ? W * 0.28 : W * 0.72;
      const cy = i < 2 ? 420 : 540;
      ctx.fillStyle = '#94a3b8';
      setFont(ctx, 20);
      ctx.fillText(label, cx, cy);
      ctx.fillStyle = '#0f172a';
      setFont(ctx, 36, 'bold');
      ctx.fillText(value, cx, cy + 46);
      if (isNew) {
        ctx.fillStyle = '#ef4444';
        setFont(ctx, 18, 'bold');
        ctx.fillText('신기록!', cx, cy + 76);
      }
    });

    // 신기록 배너
    if (d.isNewTime || d.isNewCpm) {
      ctx.fillStyle = d.color;
      setFont(ctx, 26, 'bold');
      ctx.fillText('🏆 개인 최고 기록 경신!', W / 2, 660);
    }

    // 바코드 (기록 기반 결정적 패턴)
    const rng = makeRng(`${d.from}${d.to}${d.timeText}${d.cpm}`);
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
export function ticketShareText(d: TicketData): string {
  return `🚇 ${d.regionName} ${d.lineName} ${d.directionLabel} 완주! ${d.from}→${d.to} ⏱${d.timeText} ⚡${d.cpm}타/분 🎯${d.accuracy}% — 지하철 타자 게임`;
}
