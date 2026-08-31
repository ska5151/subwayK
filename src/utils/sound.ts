/** 외부 에셋 없이 WebAudio로 합성하는 효과음 */

let ctx: AudioContext | null = null;

function ensureCtx(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/**
 * 오타 시 짧은 브레이크(끼익) 효과음.
 * 노이즈 버스트 + 하강 밴드패스 필터. 0.18초, 낮은 음량.
 * 음량·길이는 이 함수의 상수로 조절한다.
 */
export function playBrake(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const dur = 0.18;
    const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const src = ac.createBufferSource();
    src.buffer = buffer;

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, ac.currentTime);
    bp.frequency.exponentialRampToValueAtTime(700, ac.currentTime + dur);
    bp.Q.value = 8;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.12, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ac.destination);
    src.start();
    src.stop(ac.currentTime + dur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}
