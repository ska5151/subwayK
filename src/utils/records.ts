/** 브라우저 localStorage 기반 개인 최고 기록 (DB 없음) */

import type { GameMode } from '../types';

export interface BestRecord {
  /** 최단 클리어 시간 (ms) */
  timeMs: number;
  /** 최고 평균 타속 (타/분) */
  cpm: number;
}

export interface RecordResult {
  newTime: boolean;
  newCpm: boolean;
  best: BestRecord;
}

// v2: 출발 역도 입력 대상이 되면서 단어 수가 1개 늘어 v1 기록과 비교 불가
const KEY = 'subwayk-records:v2';

/**
 * 기록 저장 키. 퍼즐 모드는 타자 기록과 비교할 수 없어 별도 키(:puzzle)를
 * 쓰고, 타자 모드는 기존 키 형식을 유지해 이전 기록을 보존한다.
 */
export function routeKey(
  lineId: string,
  directionLabel: string,
  mode: GameMode,
): string {
  return `${lineId}:${directionLabel}${mode === 'puzzle' ? ':puzzle' : ''}`;
}

function loadAll(): Record<string, BestRecord> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Record<string, BestRecord>) : {};
  } catch {
    // 시크릿 모드 등 접근 불가 환경
    return {};
  }
}

/** 경로(노선 id + 방면)의 저장된 최고 기록. 없으면 null */
export function getRecord(routeKey: string): BestRecord | null {
  return loadAll()[routeKey] ?? null;
}

/** 완주 기록을 저장하고, 어떤 항목이 갱신됐는지 반환 */
export function saveRecord(
  routeKey: string,
  timeMs: number,
  cpm: number,
): RecordResult {
  const all = loadAll();
  const prev = all[routeKey];
  const newTime = !prev || timeMs < prev.timeMs;
  const newCpm = !prev || cpm > prev.cpm;
  const best: BestRecord = {
    timeMs: newTime || !prev ? timeMs : prev.timeMs,
    cpm: newCpm || !prev ? cpm : prev.cpm,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [routeKey]: best }));
  } catch {
    // 저장 실패는 무시 (기록 표시는 계속 동작)
  }
  return { newTime, newCpm, best };
}
