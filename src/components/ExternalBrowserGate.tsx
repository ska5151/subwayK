import { useState, type ReactNode } from 'react';
import { isKakaoTalkInApp, openInExternalBrowser } from '../utils/browser';

// 카카오톡 인앱 브라우저면 첫 페인트 전에 즉시 외부 브라우저로 내보낸다.
// 모듈은 정확히 한 번만 평가되므로 StrictMode의 이펙트 중복 실행과 무관하다.
const inKakao = isKakaoTalkInApp();
if (inKakao) openInExternalBrowser();

/**
 * 카카오톡 인앱 브라우저 자동 탈출 게이트.
 * 인앱에서는 승차권 공유(공유 시트·다운로드)가 막히므로 게임 대신 이동 안내
 * 화면을 보여준다. 스킴이 동작하지 않는 경우를 위한 수동 버튼과, 그래도
 * 인앱에서 하고 싶은 사용자를 위한 계속하기 링크를 함께 둔다.
 */
export default function ExternalBrowserGate({
  children,
}: {
  children: ReactNode;
}) {
  const [stay, setStay] = useState(false);

  if (!inKakao || stay) return <>{children}</>;

  return (
    <div className="mx-auto flex h-dvh max-w-md flex-col items-center justify-center bg-gradient-to-b from-sky-100 via-sky-50 to-white px-8 text-center">
      <div className="text-4xl">🚇</div>
      <h1 className="mt-2 text-xl font-extrabold text-slate-800">
        외부 브라우저로 이동 중이에요
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-500">
        카카오톡 안 브라우저에서는 완주 승차권 공유가 제한돼서
        <br />
        기본 브라우저로 열어 드릴게요
      </p>
      <button
        type="button"
        onClick={openInExternalBrowser}
        className="mt-6 w-full max-w-xs rounded-2xl bg-sky-500 py-3.5 text-base font-bold text-white shadow-lg transition-transform active:scale-95"
      >
        🌐 자동으로 안 열리면 눌러 주세요
      </button>
      <button
        type="button"
        onClick={() => setStay(true)}
        className="mt-3 text-xs font-semibold text-slate-400 underline"
      >
        카카오톡에서 그냥 계속하기
      </button>
    </div>
  );
}
