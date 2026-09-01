/** 효과음(WebAudio 합성)·햅틱 + 배경음악(mp3) 재생 */

import bgmUrl from '../../datas/subwayK.mp3';

let ctx: AudioContext | null = null;

/** 배경음악 싱글턴 — 중복 재생을 막기 위해 인스턴스를 하나만 유지한다 */
let bgm: HTMLAudioElement | null = null;

/**
 * 게임 시작 시 배경음악 재생. 곡이 끝나면 자동 반복(loop).
 * 자동재생 정책을 피하려면 반드시 사용자 제스처(클릭) 핸들러 안에서 호출할 것.
 * 이미 재생 중이면 아무것도 하지 않는다.
 */
export function playBgm(): void {
  try {
    if (!bgm) {
      bgm = new Audio(bgmUrl);
      bgm.loop = true;
    }
    if (!bgm.paused) return;
    bgm.currentTime = 0;
    void bgm.play().catch(() => {});
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
}

/** 배경음악 정지 후 처음으로 되감기 (다음 게임에서 처음부터 재생) */
export function stopBgm(): void {
  if (!bgm) return;
  try {
    bgm.pause();
    bgm.currentTime = 0;
  } catch {
    // 사운드 실패는 게임에 영향 없음
  }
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
