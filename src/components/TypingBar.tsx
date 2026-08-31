import type { RefObject } from 'react';
import type { GamePhase } from '../types';

interface TypingBarProps {
  phase: GamePhase;
  hasError: boolean;
  /** 현재 단어 몫으로 입력된 부분만 조립한 표시용 텍스트 */
  displayText: string;
  /** 노선 색 */
  color: string;
  onChange: (raw: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}

/**
 * 제시어 카드 바로 아래에 붙는 입력란.
 * 실제 <input>은 투명 오버레이로 두고(값을 절대 프로그램으로 건드리지 않아
 * 모바일 IME 조합 상태를 보존), 그 아래 가짜 입력창이 현재 단어 몫의
 * 입력만 조립해 보여준다.
 */
export default function TypingBar({
  phase,
  hasError,
  displayText,
  color,
  onChange,
  inputRef,
}: TypingBarProps) {
  return (
    <div className="flex-none bg-white px-5 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
      <div
        className={`relative w-full rounded-2xl border-2 transition-colors ${
          hasError
            ? 'border-red-400 bg-red-50'
            : 'border-slate-200 bg-slate-50 focus-within:border-[var(--line-color)] focus-within:bg-white'
        }`}
      >
        {/* 표시용 가짜 입력창 */}
        <div className="flex h-11 items-center justify-center px-5 text-lg font-semibold">
          {displayText ? (
            <span className={hasError ? 'text-red-500' : 'text-slate-800'}>
              {displayText}
            </span>
          ) : (
            <span className="text-slate-300">역 이름을 입력하세요</span>
          )}
          {phase !== 'finished' && (
            <span
              className="ml-1 h-5 w-0.5 animate-pulse rounded"
              style={{ backgroundColor: color }}
            />
          )}
        </div>
        {/* 실제 입력을 받는 투명 input — 게임 중 절대 비우지 않는다 */}
        <input
          ref={inputRef}
          type="text"
          onChange={(e) => onChange(e.target.value)}
          disabled={phase === 'finished'}
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          lang="ko"
          aria-label="역 이름 입력"
          className="absolute inset-0 h-full w-full bg-transparent px-5 text-lg text-transparent outline-none [caret-color:transparent] selection:bg-transparent"
        />
      </div>

      {/* 상태 힌트 */}
      <p
        className={`mt-0.5 h-4 text-center text-[11px] ${hasError ? 'font-semibold text-red-500' : 'text-slate-400'}`}
      >
        {phase === 'ready'
          ? '첫 글자를 입력하면 열차가 출발하고 타이머가 시작됩니다'
          : hasError
            ? '오타예요! 지우고 다시 입력하세요'
            : phase === 'playing'
              ? '역 이름을 완성하면 다음 역으로 이동합니다'
              : ''}
      </p>
    </div>
  );
}
