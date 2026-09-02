/**
 * 국경 검문소 — 정적 데이터와 방문자(서류) 생성기
 *
 * 가상 국가 '그란셀'의 국경 검문소가 배경. 방문자는 여권·입국 허가증·취업
 * 허가증을 들고 오고, 일부는 그날 규정에 걸리는 하자(flaw)를 정확히 하나
 * 가진다. 하자 종류와 하루 규정은 날짜가 갈수록 누적된다(페이퍼스 플리즈식
 * 난이도 곡선). 생성은 전부 이 모듈에서 하고, 리듀서(state.ts)는 순수하게
 * 유지한다 — StrictMode의 리듀서 이중 호출에도 안전하다.
 */

/** 서류 하자 유형 — 방문자당 최대 1개 */
export type Flaw =
  | 'PASSPORT_EXPIRED'
  | 'NO_PERMIT'
  | 'PERMIT_NAME'
  | 'PERMIT_NUMBER'
  | 'PERMIT_EXPIRED'
  | 'BANNED_COUNTRY'
  | 'PHOTO_MISMATCH'
  | 'NO_WORK_PERMIT';

export type DocId = 'passport' | 'permit' | 'workPermit';

export type Purpose = '관광' | '취업' | '가족 방문' | '사업' | '유학';

export interface Rule {
  id: string;
  /** 거부 사유 선택 칩에 쓰는 짧은 이름 */
  short: string;
  /** 브리핑·규정 목록에 쓰는 전체 문장 */
  text: string;
}

export interface Country {
  name: string;
  /** 여권번호 접두사 */
  code: string;
  /** 국가 배지 색 */
  color: string;
}

export interface Visitor {
  id: number;
  /** 방문자의 실제 얼굴 */
  face: string;
  name: string;
  country: Country;
  birth: string;
  purpose: Purpose;
  /** 말풍선 대사 */
  speech: string;
  passport: {
    /** 여권 사진 — PHOTO_MISMATCH면 face와 다르다 */
    photo: string;
    name: string;
    no: string;
    expiry: string;
  };
  /** 입국 허가증 — 1일차 또는 NO_PERMIT이면 null */
  permit: {
    name: string;
    passportNo: string;
    purpose: Purpose;
    expiry: string;
  } | null;
  /** 취업 허가증 — 5일차 취업 목적 방문자만 소지 */
  workPermit: { name: string; job: string; employer: string } | null;
  flaw: Flaw | null;
  /** 오판 시 보여줄 실제 문제 설명 */
  flawText: string;
  /** 뇌물 제안 금액 (0이면 제안 없음) */
  bribe: number;
}

export interface DaySpec {
  /** 하루 근무 시간 (초) */
  duration: number;
  /** 오늘 적용 규정 (누적) */
  ruleIds: string[];
  /** 오늘 새로 추가된 규정 — 브리핑에서 강조 */
  newRuleIds: string[];
  /** 오늘 나올 수 있는 하자 (누적) */
  flawPool: Flaw[];
  /** 새 규정의 하자 — 등장 확률 가중(학습 유도) */
  newFlaws: Flaw[];
  /** 하자 있는 방문자 비율 */
  pInvalid: number;
}

/** 검문소가 있는 나라 — 허가증 발급처 표기에 쓴다 */
export const NATION = '그란셀';

export const BANNED_COUNTRY = '무르티카';

export const BRIBE_AMOUNT = 20;

export const RULES: Rule[] = [
  {
    id: 'passport-valid',
    short: '여권 만료',
    text: '만료된 여권은 거부하세요 (오늘 날짜와 비교)',
  },
  {
    id: 'permit-required',
    short: '허가증 없음',
    text: '입국 허가증이 없는 방문자는 거부하세요',
  },
  {
    id: 'permit-match',
    short: '허가증 불일치',
    text: '허가증의 이름·여권번호는 여권과 일치해야 합니다',
  },
  {
    id: 'permit-valid',
    short: '허가증 만료',
    text: '만료된 입국 허가증은 거부하세요',
  },
  {
    id: 'banned-country',
    short: '입국 금지국',
    text: `${BANNED_COUNTRY} 국적은 입국을 금지합니다`,
  },
  {
    id: 'photo-check',
    short: '사진 불일치',
    text: '여권 사진과 방문자의 얼굴을 대조하세요',
  },
  {
    id: 'work-permit',
    short: '취업 허가증',
    text: '입국 목적이 취업이면 취업 허가증이 필요합니다',
  },
];

/** 하자 → 그 하자를 잡는 규정 (거부 사유 정답 판정용) */
export const RULE_FOR_FLAW: Record<Flaw, string> = {
  PASSPORT_EXPIRED: 'passport-valid',
  NO_PERMIT: 'permit-required',
  PERMIT_NAME: 'permit-match',
  PERMIT_NUMBER: 'permit-match',
  PERMIT_EXPIRED: 'permit-valid',
  BANNED_COUNTRY: 'banned-country',
  PHOTO_MISMATCH: 'photo-check',
  NO_WORK_PERMIT: 'work-permit',
};

export const DAY_SPECS: DaySpec[] = [
  {
    duration: 40,
    ruleIds: ['passport-valid'],
    newRuleIds: ['passport-valid'],
    flawPool: ['PASSPORT_EXPIRED'],
    newFlaws: ['PASSPORT_EXPIRED'],
    pInvalid: 0.35,
  },
  {
    duration: 45,
    ruleIds: ['passport-valid', 'permit-required', 'permit-match', 'permit-valid'],
    newRuleIds: ['permit-required', 'permit-match', 'permit-valid'],
    flawPool: [
      'PASSPORT_EXPIRED',
      'NO_PERMIT',
      'PERMIT_NAME',
      'PERMIT_NUMBER',
      'PERMIT_EXPIRED',
    ],
    newFlaws: ['NO_PERMIT', 'PERMIT_NAME', 'PERMIT_NUMBER', 'PERMIT_EXPIRED'],
    pInvalid: 0.4,
  },
  {
    duration: 45,
    ruleIds: [
      'passport-valid',
      'permit-required',
      'permit-match',
      'permit-valid',
      'banned-country',
    ],
    newRuleIds: ['banned-country'],
    flawPool: [
      'PASSPORT_EXPIRED',
      'NO_PERMIT',
      'PERMIT_NAME',
      'PERMIT_NUMBER',
      'PERMIT_EXPIRED',
      'BANNED_COUNTRY',
    ],
    newFlaws: ['BANNED_COUNTRY'],
    pInvalid: 0.4,
  },
  {
    duration: 50,
    ruleIds: [
      'passport-valid',
      'permit-required',
      'permit-match',
      'permit-valid',
      'banned-country',
      'photo-check',
    ],
    newRuleIds: ['photo-check'],
    flawPool: [
      'PASSPORT_EXPIRED',
      'NO_PERMIT',
      'PERMIT_NAME',
      'PERMIT_NUMBER',
      'PERMIT_EXPIRED',
      'BANNED_COUNTRY',
      'PHOTO_MISMATCH',
    ],
    newFlaws: ['PHOTO_MISMATCH'],
    pInvalid: 0.45,
  },
  {
    duration: 50,
    ruleIds: [
      'passport-valid',
      'permit-required',
      'permit-match',
      'permit-valid',
      'banned-country',
      'photo-check',
      'work-permit',
    ],
    newRuleIds: ['work-permit'],
    flawPool: [
      'PASSPORT_EXPIRED',
      'NO_PERMIT',
      'PERMIT_NAME',
      'PERMIT_NUMBER',
      'PERMIT_EXPIRED',
      'BANNED_COUNTRY',
      'PHOTO_MISMATCH',
      'NO_WORK_PERMIT',
    ],
    newFlaws: ['NO_WORK_PERMIT'],
    pInvalid: 0.45,
  },
];

export const LAST_DAY = DAY_SPECS.length;

export function rulesForDay(day: number): Rule[] {
  const ids = DAY_SPECS[day - 1].ruleIds;
  return RULES.filter((r) => ids.includes(r.id));
}

/** 게임 속 오늘 날짜 — 1일차 = 1982.11.23 */
export function gameDateFor(day: number): string {
  return `1982.11.${String(22 + day).padStart(2, '0')}`;
}

/* ── 생성용 풀 ── */

const COUNTRIES: Country[] = [
  { name: '카라스토', code: 'KA', color: '#0284c7' },
  { name: '베르니카', code: 'BE', color: '#7c3aed' },
  { name: '오스트라', code: 'OS', color: '#059669' },
  { name: '잔토피아', code: 'ZA', color: '#db2777' },
  { name: BANNED_COUNTRY, code: 'MU', color: '#dc2626' },
  { name: '노벨리아', code: 'NO', color: '#d97706' },
];

const SAFE_COUNTRIES = COUNTRIES.filter((c) => c.name !== BANNED_COUNTRY);

/**
 * 얼굴 풀 — 카카오톡 인앱 WebView에서도 안 깨지도록 단일 코드포인트
 * 이모지만 쓴다(ZWJ 조합 금지). g(그룹)는 사진 불일치를 만들 때 확실히
 * 다르게 보이는 얼굴을 고르기 위한 성별·연령대 묶음.
 */
const FACES: Array<{ e: string; g: string }> = [
  { e: '👨', g: 'm' },
  { e: '🧔', g: 'm' },
  { e: '👱', g: 'm' },
  { e: '👲', g: 'm' },
  { e: '👳', g: 'm' },
  { e: '👩', g: 'f' },
  { e: '🧕', g: 'f' },
  { e: '👴', g: 'om' },
  { e: '🧓', g: 'om' },
  { e: '👵', g: 'of' },
];

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '권', '황'];
const GIVEN = ['민', '준', '서', '연', '지', '우', '하', '은', '도', '윤', '채', '현', '수', '영', '태', '호', '아', '린', '성', '규'];

const PURPOSES: Purpose[] = ['관광', '취업', '가족 방문', '사업', '유학'];

const JOBS = ['용접공', '재봉사', '요리사', '광부', '기계공'];
const EMPLOYERS = [
  `${NATION} 제철소`,
  `${NATION} 방직공장`,
  '중앙 식당',
  '북부 탄광',
  '항만 정비소',
];

const SPEECH: Record<Purpose, string[]> = {
  관광: ['관광하러 왔습니다', '명소를 둘러보고 싶어요', '휴가를 보내러 왔어요'],
  취업: ['일자리를 구하러 왔습니다', '공장에 취직이 됐어요', '돈을 벌러 왔습니다'],
  '가족 방문': ['가족을 만나러 왔어요', '딸이 이 나라에 살아요', '동생 결혼식에 왔습니다'],
  사업: ['거래처와 미팅이 있습니다', '무역 일을 하고 있어요', '사업차 방문했습니다'],
  유학: ['대학에 입학하게 됐어요', '공부하러 왔습니다', '연구 과정에 합격했어요'],
};

/** 서류에 하자가 있는 방문자가 가끔 던지는 애원 — 도덕적 딜레마 연출 */
const SOB_SPEECH = [
  '아이가 많이 아파요… 제발 부탁드립니다',
  '고향에 돌아가면 위험해요… 제발…',
  '평생 모은 돈으로 겨우 여기까지 왔습니다',
  '가족이 국경 너머에서 기다리고 있어요…',
];

const BRIBE_SPEECH = '…이걸 받아 주시면, 조용히 통과되는 거죠? 💰';

/* ── 생성 헬퍼 ── */

const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

const randInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

const fmtDate = (y: number, m: number, d: number) =>
  `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;

/** 아직 유효한 만료일 (게임 날짜 1982.11.x 이후) */
const validExpiry = () => fmtDate(randInt(1983, 1986), randInt(1, 12), randInt(1, 28));

/** 이미 지난 만료일 — 1982년이면 10월까지만 (게임 날짜보다 확실히 이전) */
function expiredDate(): string {
  const y = randInt(1980, 1982);
  return fmtDate(y, randInt(1, y === 1982 ? 10 : 12), randInt(1, 28));
}

function makeName(): string {
  return pick(SURNAMES) + pick(GIVEN) + pick(GIVEN);
}

/** 이름의 뒤 두 글자 중 하나를 다른 글자로 — 허가증 이름 불일치용 */
function alterName(name: string): string {
  const idx = randInt(1, 2);
  let ch = pick(GIVEN);
  while (ch === name[idx]) ch = pick(GIVEN);
  return name.slice(0, idx) + ch + name.slice(idx + 1);
}

function makePassportNo(country: Country): string {
  return `${country.code}-${randInt(10000, 99999)}`;
}

/** 여권번호 숫자 한 자리만 바꾼다 — 허가증 번호 불일치용 (은근히 어렵게) */
function alterNo(no: string): string {
  const digits = no.split('');
  const idx = randInt(no.indexOf('-') + 1, no.length - 1);
  let d = String(randInt(0, 9));
  while (d === digits[idx]) d = String(randInt(0, 9));
  digits[idx] = d;
  return digits.join('');
}

let visitorSeq = 1;

export function makeVisitor(day: number): Visitor {
  const spec = DAY_SPECS[day - 1];

  let flaw: Flaw | null = null;
  if (Math.random() < spec.pInvalid) {
    // 오늘 새로 생긴 규정의 하자를 45% 가중 — 새 규정을 자연히 익히게 한다
    flaw =
      Math.random() < 0.45 ? pick(spec.newFlaws) : pick(spec.flawPool);
  }

  const faceInfo = pick(FACES);
  const name = makeName();
  const country =
    flaw === 'BANNED_COUNTRY'
      ? COUNTRIES.find((c) => c.name === BANNED_COUNTRY)!
      : pick(day >= 3 ? SAFE_COUNTRIES : COUNTRIES);
  const purpose = flaw === 'NO_WORK_PERMIT' ? '취업' : pick(PURPOSES);
  const passportNo = makePassportNo(country);
  const passportExpiry = flaw === 'PASSPORT_EXPIRED' ? expiredDate() : validExpiry();
  const photo =
    flaw === 'PHOTO_MISMATCH'
      ? pick(FACES.filter((f) => f.g !== faceInfo.g)).e
      : faceInfo.e;

  const permit =
    day >= 2 && flaw !== 'NO_PERMIT'
      ? {
          name: flaw === 'PERMIT_NAME' ? alterName(name) : name,
          passportNo: flaw === 'PERMIT_NUMBER' ? alterNo(passportNo) : passportNo,
          purpose,
          expiry: flaw === 'PERMIT_EXPIRED' ? expiredDate() : validExpiry(),
        }
      : null;

  const workPermit =
    day >= 5 && purpose === '취업' && flaw !== 'NO_WORK_PERMIT'
      ? { name, job: pick(JOBS), employer: pick(EMPLOYERS) }
      : null;

  const bribe = flaw !== null && day >= 2 && Math.random() < 0.3 ? BRIBE_AMOUNT : 0;

  const speech =
    bribe > 0
      ? BRIBE_SPEECH
      : flaw !== null && Math.random() < 0.4
        ? pick(SOB_SPEECH)
        : pick(SPEECH[purpose]);

  let flawText = '';
  switch (flaw) {
    case 'PASSPORT_EXPIRED':
      flawText = `여권이 ${passportExpiry}에 만료되었습니다`;
      break;
    case 'NO_PERMIT':
      flawText = '입국 허가증을 소지하지 않았습니다';
      break;
    case 'PERMIT_NAME':
      flawText = `허가증 이름(${permit!.name})이 여권 이름(${name})과 다릅니다`;
      break;
    case 'PERMIT_NUMBER':
      flawText = `허가증의 여권번호(${permit!.passportNo})가 여권(${passportNo})과 다릅니다`;
      break;
    case 'PERMIT_EXPIRED':
      flawText = `입국 허가증이 ${permit!.expiry}에 만료되었습니다`;
      break;
    case 'BANNED_COUNTRY':
      flawText = `${BANNED_COUNTRY} 국적은 입국 금지 대상입니다`;
      break;
    case 'PHOTO_MISMATCH':
      flawText = '여권 사진이 방문자의 얼굴과 다릅니다';
      break;
    case 'NO_WORK_PERMIT':
      flawText = '입국 목적이 취업인데 취업 허가증이 없습니다';
      break;
  }

  return {
    id: visitorSeq++,
    face: faceInfo.e,
    name,
    country,
    birth: fmtDate(randInt(1935, 1964), randInt(1, 12), randInt(1, 28)),
    purpose,
    speech,
    passport: { photo, name, no: passportNo, expiry: passportExpiry },
    permit,
    workPermit,
    flaw,
    flawText,
    bribe,
  };
}
