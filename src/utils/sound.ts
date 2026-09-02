/** 효과음(WebAudio 합성)·햅틱 + 배경음악(mp3) 재생 */

import bgmUrl from '../../datas/subwayK.mp3';
import trainBgmUrl from '../../datas/subwayK2.mp3';

let ctx: AudioContext | null = null;

/** 반복 재생 배경음악 — 곡별 싱글턴 (같은 곡의 중복 재생을 막는다) */
const loops = new Map<string, HTMLAudioElement>();

/**
 * 배경음악 재생. 곡이 끝나면 자동 반복(loop).
 * 자동재생 정책을 피하려면 반드시 사용자 제스처(클릭) 핸들러 안에서 호출할 것.
 * 이미 재생 중이면 아무것도 하지 않는다.
 */
function playLoop(url: string): void {
  try {
    let audio = loops.get(url);
    if (!audio) {
      audio = new Audio(url);
      audio.loop = true;
      loops.set(url, audio);
    }
    if (!audio.paused) return;
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 배경음악 정지 후 처음으로 되감기 (다음 게임에서 처음부터 재생) */
function stopLoop(url: string): void {
  const audio = loops.get(url);
  if (!audio) return;
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 지하철 타자 게임 배경음악 (subwayK.mp3) */
export function playBgm(): void {
  playLoop(bgmUrl);
}

export function stopBgm(): void {
  stopLoop(bgmUrl);
}

/** 기차 정지 타이밍 게임 배경음악 (subwayK2.mp3) */
export function playTrainBgm(): void {
  playLoop(trainBgmUrl);
}

export function stopTrainBgm(): void {
  stopLoop(trainBgmUrl);
}

/**
 * 역 도착(역 이름 완성) 시 '띵동' 차임 (도어벨 2음: 미→도).
 * 사인파 + 짧은 어택, 지수 감쇠. BGM 위에 얹혀도 묻히지 않을 만큼만 울린다.
 * 음량·음정·길이는 이 함수의 상수로 조절한다.
 */
export function playArrive(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 659.25, at: 0, dur: 0.35 }, // E5 (띵)
      { freq: 523.25, at: 0.13, dur: 0.5 }, // C5 (동)
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/**
 * 기차 정지음 — 제동 스키드(끼익) 약 1.1초 + 정지 직후 공기 브레이크
 * 배기(치익) 마무리. playBrake(짧은 오타 효과음)와 달리 실제 제동이
 * 이어지는 동안 깔리는 긴 버전. 음량·길이는 이 함수의 상수로 조절한다.
 */
export function playTrainStop(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;

    // ① 스키드: 노이즈 버스트 + 하강 밴드패스 필터
    const skidDur = 1.1;
    const skid = ac.createBuffer(
      1,
      Math.ceil(ac.sampleRate * skidDur),
      ac.sampleRate,
    );
    const sd = skid.getChannelData(0);
    for (let i = 0; i < sd.length; i++) sd[i] = Math.random() * 2 - 1;
    const skidSrc = ac.createBufferSource();
    skidSrc.buffer = skid;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, t0);
    bp.frequency.exponentialRampToValueAtTime(400, t0 + skidDur);
    bp.Q.value = 9;
    const skidGain = ac.createGain();
    skidGain.gain.setValueAtTime(0.14, t0);
    skidGain.gain.exponentialRampToValueAtTime(0.001, t0 + skidDur);
    skidSrc.connect(bp);
    bp.connect(skidGain);
    skidGain.connect(ac.destination);
    skidSrc.start(t0);
    skidSrc.stop(t0 + skidDur);

    // ② 공기 브레이크 배기: 스키드가 잦아들 무렵 로우패스 노이즈
    const hissDur = 0.5;
    const hissAt = t0 + skidDur - 0.05;
    const hiss = ac.createBuffer(
      1,
      Math.ceil(ac.sampleRate * hissDur),
      ac.sampleRate,
    );
    const hd = hiss.getChannelData(0);
    for (let i = 0; i < hd.length; i++) hd[i] = Math.random() * 2 - 1;
    const hissSrc = ac.createBufferSource();
    hissSrc.buffer = hiss;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const hissGain = ac.createGain();
    hissGain.gain.setValueAtTime(0.0001, hissAt);
    hissGain.gain.exponentialRampToValueAtTime(0.08, hissAt + 0.04);
    hissGain.gain.exponentialRampToValueAtTime(0.001, hissAt + hissDur);
    hissSrc.connect(lp);
    lp.connect(hissGain);
    hissGain.connect(ac.destination);
    hissSrc.start(hissAt);
    hissSrc.stop(hissAt + hissDur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/**
 * 차량 출발음 — 시동 부릉(저음 사우투스 상승) + 배기 노이즈.
 * 운전 게임에서 정지 상태에서 출발할 때 재생한다.
 */
export function playCarStart(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const dur = 0.7;
    // 엔진 회전 상승: 사우투스 2개(디튠)로 부릉 질감
    for (const detune of [0, 7]) {
      const osc = ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(48, t0);
      osc.frequency.exponentialRampToValueAtTime(115, t0 + dur);
      osc.detune.value = detune;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.07, t0 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur);
    }
    // 배기 노이즈 살짝
    const nDur = 0.35;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * nDur), ac.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.05, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + nDur);
    src.connect(lp);
    lp.connect(g);
    g.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + nDur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 차량 브레이크음 — 중간 길이(0.35초) 스키드. 브레이크 페달을 밟는 순간 재생 */
export function playCarBrake(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const dur = 0.35;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, t0);
    bp.frequency.exponentialRampToValueAtTime(800, t0 + dur);
    bp.Q.value = 8;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.1, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + dur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 차량 정지음 — 완전히 멈추는 순간의 낮은 덜컹 + 짧은 마찰 휘익 */
export function playCarStop(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    // 저음 덜컹
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, t0);
    osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.16);
    const og = ac.createGain();
    og.gain.setValueAtTime(0.12, t0);
    og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
    osc.connect(og);
    og.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.2);
    // 짧은 마찰 노이즈
    const dur = 0.22;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.06, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(lp);
    lp.connect(g);
    g.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + dur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 도착 햅틱 (짧은 진동 1회). 미지원 브라우저(iOS 사파리 등)에서는 무시된다 */
export function vibrateShort(): void {
  try {
    navigator.vibrate?.(30);
  } catch {
    // 햅틱 실패는 게임에 영향 없음
  }
}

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
