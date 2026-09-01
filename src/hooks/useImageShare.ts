import { useEffect, useState } from 'react';
import { copyText } from '../utils/browser';

/**
 * 결과 이미지(PNG) 공유 플로우 — 지하철 승차권 공유에서 검증된 순서를
 * 공용화한 훅. 어느 게임이든 렌더러와 문구만 넘기면 같은 UX로 공유된다.
 *
 * 공유 우선순위: ① OS 공유 시트(이미지 파일) → ② '길게 눌러 저장' 폴백
 * 오버레이 → ③ 텍스트 복사. 클립보드 이미지 복사·blob 다운로드 경로는
 * 두지 않는다 — 카카오톡 등 인앱 브라우저에서 소리 없이 실패하면서 성공
 * 메시지만 띄우는 원인이었다.
 */
export default function useImageShare({
  active,
  render,
  text,
  fileName,
}: {
  /** 결과 화면 표시 여부 — 켜질 때 PNG를 미리 렌더링하고, 꺼지면 전부 리셋 */
  active: boolean;
  /**
   * PNG 렌더러. useCallback으로 고정할 것 — 참조가 바뀌면 다시 렌더링한다.
   */
  render: () => Promise<Blob | null>;
  /** 공유 시트에 함께 실리고 텍스트 복사 폴백에도 쓰는 요약 문구 */
  text: string;
  fileName: string;
}) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [shareMsg, setShareMsg] = useState('');
  /** PNG의 데이터 URL — '길게 눌러 저장' 폴백 오버레이용 */
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  /** 공유 시트를 못 쓰는 환경(인앱 브라우저 등)의 폴백 오버레이 표시 여부 */
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [copyMsg, setCopyMsg] = useState('');

  // 공유 버튼의 사용자 제스처가 만료되지 않도록, 결과가 열릴 때 미리 PNG를 렌더링해 둔다
  useEffect(() => {
    if (!active) {
      setBlob(null);
      setImageUrl(null);
      setFallbackOpen(false);
      setShareMsg('');
      setCopyMsg('');
      return;
    }
    let alive = true;
    void render().then((b) => {
      if (!alive) return;
      setBlob(b);
      if (!b) return;
      // 폴백 오버레이용 데이터 URL — blob URL은 일부 WebView에서
      // '이미지 길게 눌러 저장' 메뉴가 뜨지 않는다
      const reader = new FileReader();
      reader.onload = () => {
        if (alive && typeof reader.result === 'string') {
          setImageUrl(reader.result);
        }
      };
      reader.readAsDataURL(b);
    });
    return () => {
      alive = false;
    };
  }, [active, render]);

  const share = async () => {
    if (blob) {
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text });
          setShareMsg('공유했어요! 🎉');
          return;
        } catch (e) {
          // 사용자가 공유 시트를 닫은 경우는 조용히 무시
          if ((e as DOMException)?.name === 'AbortError') return;
          // 그 외 실패(인앱 브라우저 등)는 폴백 오버레이로 진행
        }
      }
      if (imageUrl) {
        setCopyMsg('');
        setFallbackOpen(true);
        setShareMsg('');
        return;
      }
    }

    // 이미지가 아직/전혀 준비되지 않았으면 텍스트 복사로라도
    setShareMsg(
      (await copyText(text)) ? '결과를 텍스트로 복사했어요' : '공유에 실패했어요',
    );
  };

  /** 폴백 오버레이의 텍스트 복사 버튼 */
  const copyShareText = async () => {
    setCopyMsg(
      (await copyText(text)) ? '결과를 텍스트로 복사했어요' : '복사에 실패했어요',
    );
  };

  const closeFallback = () => setFallbackOpen(false);

  return { shareMsg, copyMsg, fallbackOpen, imageUrl, share, copyShareText, closeFallback };
}
