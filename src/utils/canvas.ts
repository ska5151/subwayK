/** 결과 이미지(캔버스 PNG) 렌더러들이 함께 쓰는 헬퍼 */

/** 글자가 폭을 넘으면 폰트 크기를 줄여 맞춘다 */
export function fitText(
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

export function setFont(
  ctx: CanvasRenderingContext2D,
  size: number,
  weight = 'normal',
): void {
  ctx.font = `${weight} ${size}px 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
}

/** 결정적 의사난수 (같은 기록이면 같은 바코드) */
export function makeRng(seed: string): () => number {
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
