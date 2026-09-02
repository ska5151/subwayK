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
 * 오디오 컨텍스트 미리 깨우기. 효과음이 rAF 루프 등 사용자 제스처 밖에서
 * 처음 울리는 게임은 시작 버튼(제스처) 핸들러에서 이걸 호출해 둬야
 * 자동재생 정책에 막혀 소리가 무음으로 새는 일이 없다.
 */
export function unlockAudio(): void {
  ensureCtx();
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

/* ── 팬더 계단 오르기 효과음 ── */

/** 팬더 점프음 — 위로 튀는 짧은 블립. 아주 자주 울리므로 가볍고 작게 유지 */
export function playPandaJump(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(420, t0);
    osc.frequency.exponentialRampToValueAtTime(760, t0 + 0.09);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.05, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 황금 대나무 획득음 — 상승 2음 스파클 (C6 → E6) */
export function playPandaItem(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 1046.5, at: 0, dur: 0.18 },
      { freq: 1318.5, at: 0.09, dur: 0.24 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.012);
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

/** 부스터 발동음 — 사우투스 상승 스윕 + 높은 사인 글리산도 */
export function playPandaBoost(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const sweep = ac.createOscillator();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(220, t0);
    sweep.frequency.exponentialRampToValueAtTime(880, t0 + 0.42);
    const sg = ac.createGain();
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.exponentialRampToValueAtTime(0.06, t0 + 0.05);
    sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.48);
    sweep.connect(sg);
    sg.connect(ac.destination);
    sweep.start(t0);
    sweep.stop(t0 + 0.5);

    const gliss = ac.createOscillator();
    gliss.type = 'sine';
    gliss.frequency.setValueAtTime(660, t0 + 0.08);
    gliss.frequency.exponentialRampToValueAtTime(1320, t0 + 0.4);
    const gg = ac.createGain();
    gg.gain.setValueAtTime(0.0001, t0 + 0.08);
    gg.gain.exponentialRampToValueAtTime(0.05, t0 + 0.13);
    gg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
    gliss.connect(gg);
    gg.connect(ac.destination);
    gliss.start(t0 + 0.08);
    gliss.stop(t0 + 0.5);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 돌 충돌음 — 저음 쿵(사인 하강) + 로우패스 노이즈 퍽 */
export function playPandaCrash(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const thud = ac.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(140, t0);
    thud.frequency.exponentialRampToValueAtTime(50, t0 + 0.2);
    const tg = ac.createGain();
    tg.gain.setValueAtTime(0.14, t0);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    thud.connect(tg);
    tg.connect(ac.destination);
    thud.start(t0);
    thud.stop(t0 + 0.25);

    const nDur = 0.18;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * nDur), ac.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.09, t0);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + nDur);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + nDur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/* ── 국경 검문소 효과음 ── */

/**
 * 도장 찍는 소리 — 저음 쿵(사인 하강 + 노이즈 퍽) 뒤에 판정음.
 * 승인이면 밝은 띵(A5), 거부면 낮고 둔탁한 음(D4).
 */
export function playBorderStamp(approve: boolean): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;

    // 도장 쿵
    const thud = ac.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(150, t0);
    thud.frequency.exponentialRampToValueAtTime(60, t0 + 0.12);
    const tg = ac.createGain();
    tg.gain.setValueAtTime(0.14, t0);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
    thud.connect(tg);
    tg.connect(ac.destination);
    thud.start(t0);
    thud.stop(t0 + 0.16);

    const nDur = 0.08;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * nDur), ac.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.07, t0);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + nDur);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + nDur);

    // 판정음
    const tone = ac.createOscillator();
    tone.type = 'triangle';
    tone.frequency.value = approve ? 880 : 293.66;
    const toneDur = approve ? 0.3 : 0.22;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0 + 0.1);
    g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1 + toneDur);
    tone.connect(g);
    g.connect(ac.destination);
    tone.start(t0 + 0.1);
    tone.stop(t0 + 0.15 + toneDur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 오판(경고장) 버저 — 낮은 사각파 2연타 */
export function playBorderBuzz(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    for (const at of [0, 0.18]) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'square';
      osc.frequency.value = 130;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.07, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    }
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 동전(뇌물) 소리 — 높은 2음 클링 (E6 → A6) */
export function playBorderCoin(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 1318.5, at: 0, dur: 0.12 },
      { freq: 1760, at: 0.07, dur: 0.2 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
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

/** 하루 마감 차임 — 상승 3음 (C5 → E5 → G5) */
export function playBorderDayEnd(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 523.25, at: 0, dur: 0.3 },
      { freq: 659.25, at: 0.15, dur: 0.3 },
      { freq: 783.99, at: 0.3, dur: 0.5 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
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

/* ── 스피드 N-Back 효과음 ── */

/** 자극 등장 틱 — 매 트라이얼마다 울리므로 아주 짧고 작게 */
export function playNbackTick(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 660;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.02, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.06);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 정답 타격음 — D5에서 A5로 솟는 밝은 블립 */
export function playNbackHit(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, t0);
    osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.1);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.12, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.14);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 오답음 — 낮게 갈리는 사우투스 하강 (오경보·놓침 공용) */
export function playNbackMiss(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, t0);
    osc.frequency.linearRampToValueAtTime(90, t0 + 0.15);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.1, t0);
    gain.gain.linearRampToValueAtTime(0.001, t0 + 0.15);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.17);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 피버 발동음 — 빠른 상승 아르페지오 (C5 → E5 → G5 → C6) */
export function playNbackFever(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = ac.currentTime + i * 0.07;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/* ── 백팩 던전 효과음 ── */

/** 아이템 배치음 — 가방에 툭 넣는 낮은 우드톡 */
export function playBpkPlace(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t0);
    osc.frequency.exponentialRampToValueAtTime(150, t0 + 0.09);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.11, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.13);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 회전·버리기 틱 — 자주 울리므로 아주 짧고 작게 */
export function playBpkRotate(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 900;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.04, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.06);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 배치·회전 불가 버저 — 낮은 사각파 한 번 */
export function playBpkDeny(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 120;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.06, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 내 공격 타격음 — 노이즈 퍽 + 하강 사우투스 */
export function playBpkAttack(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const nDur = 0.1;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * nDur), ac.sampleRate);
    const nd = buf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1600;
    bp.Q.value = 2;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.08, t0);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + nDur);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + nDur);

    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, t0);
    osc.frequency.exponentialRampToValueAtTime(140, t0 + 0.12);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.06, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 피격음 — 저음 쿵 */
export function playBpkHurt(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, t0);
    osc.frequency.exponentialRampToValueAtTime(50, t0 + 0.18);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.12, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.22);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 승리 팡파르 — 상승 아르페지오 (C5 → E5 → G5 → C6) */
export function playBpkWin(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = ac.currentTime + i * 0.09;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.08, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 패배음 — 하강 3음 (G4 → E4 → C4) */
export function playBpkLose(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 392, at: 0, dur: 0.24 },
      { freq: 329.63, at: 0.2, dur: 0.24 },
      { freq: 261.63, at: 0.4, dur: 0.55 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 보상 획득 클링 — 높은 2음 (E6 → A6) */
export function playBpkPick(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 1318.5, at: 0, dur: 0.12 },
      { freq: 1760, at: 0.07, dur: 0.22 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 가방 확장음 — 지퍼 열리듯 상승 스윕 */
export function playBpkExpand(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(200, t0);
    osc.frequency.exponentialRampToValueAtTime(640, t0 + 0.28);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + 0.35);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 게임 오버(게이지 소진·추락)음 — 하강 3음 (G4 → E4 → C4) 낙담 멜로디 */
export function playPandaFail(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 392, at: 0, dur: 0.22 },
      { freq: 329.63, at: 0.18, dur: 0.22 },
      { freq: 261.63, at: 0.36, dur: 0.5 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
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

/* ── 키친 러시 효과음 ── */

/** 재료 올리기 — 도마 위 '탁' 블립. 연타 시 계속 울리므로 가볍고 짧게 */
export function playKitchenTap(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(720, t + 0.06);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.09, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.12);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 요리 완성·서빙 — 주방 벨 '띵동' 상승 2음 (G5 → C6) */
export function playKitchenDone(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 783.99, at: 0, dur: 0.16 },
      { freq: 1046.5, at: 0.09, dur: 0.4 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.11, t + 0.012);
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

/** 오타 버저 — 낮은 톱니파 '삑'. 접시가 꼬였음을 알린다 */
export function playKitchenWrong(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const t = ac.currentTime;
    const dur = 0.22;
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + dur);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.1, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 쓰레기통 — 노이즈 '푹' 버리는 소리 (하강 로우패스) */
export function playKitchenTrash(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const dur = 0.18;
    const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, ac.currentTime);
    lp.frequency.exponentialRampToValueAtTime(220, ac.currentTime + dur);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.14, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(ac.destination);
    src.start();
    src.stop(ac.currentTime + dur);
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 러시 아워 발동 — 상승 아르페지오 팡파르 (C5 E5 G5 C6) */
export function playKitchenFever(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((freq, i) => {
      const t = ac.currentTime + i * 0.08;
      const osc = ac.createOscillator();
      osc.type = 'square';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.06, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 주문 놓침 — 하강 2음 (E4 → C4) + 손님 떠나는 낙담 */
export function playKitchenFail(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 329.63, at: 0, dur: 0.2 },
      { freq: 261.63, at: 0.16, dur: 0.42 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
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

/** 주방 마감(게임 오버) — 하강 4음 마무리 멜로디 */
export function playKitchenOver(): void {
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const notes = [
      { freq: 523.25, at: 0, dur: 0.2 },
      { freq: 392, at: 0.16, dur: 0.2 },
      { freq: 329.63, at: 0.32, dur: 0.2 },
      { freq: 261.63, at: 0.48, dur: 0.55 },
    ];
    for (const { freq, at, dur } of notes) {
      const t = ac.currentTime + at;
      const osc = ac.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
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
