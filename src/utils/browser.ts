/** 브라우저 환경 보조 유틸 — 인앱 브라우저 감지·탈출, 클립보드 폴백 */

/** 카카오톡 인앱 브라우저(WebView) 여부 */
export function isKakaoTalkInApp(): boolean {
  return /KAKAOTALK/i.test(navigator.userAgent);
}

/** 카카오톡 인앱 브라우저에서 현재 페이지를 기기 기본 브라우저로 연다 */
export function openInExternalBrowser(): void {
  location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`;
}

/**
 * 클립보드에 텍스트 복사. 최신 Clipboard API가 막힌 환경(인앱 브라우저 등)은
 * execCommand('copy') 폴백으로 재시도한다.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 폴백으로 계속
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  try {
    ta.select();
    ta.setSelectionRange(0, text.length); // iOS 사파리는 select()만으로 선택되지 않는다
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}
