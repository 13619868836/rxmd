import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { LanguageCode } from '../../types/typora';

export interface CodeSourceEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  languageCode: LanguageCode;
  textareaClassName?: string;
  ariaLabel?: string;
  placeholder?: string;
  spellCheck?: boolean;
  minHeight?: number;
  maxHeight?: number;
  autoFocus?: boolean;
  focusTrigger?: number;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  footerHint?: React.ReactNode;
  footerRight?: React.ReactNode;
}

interface CursorPos {
  line: number;
  col: number;
}

function computeLineCol(text: string, offset: number): CursorPos {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const before = text.slice(0, clamped);
  const lines = before.split('\n');
  return {
    line: lines.length,
    col: lines[lines.length - 1].length + 1,
  };
}

export const CodeSourceEditor = React.forwardRef<
  HTMLTextAreaElement,
  CodeSourceEditorProps
>(
  (
    {
      value,
      onChange,
      languageCode,
      textareaClassName = 'diagram-code-textarea',
      ariaLabel,
      placeholder,
      spellCheck = false,
      minHeight = 140,
      maxHeight = 360,
      autoFocus = false,
      focusTrigger = 0,
      onKeyDown,
      footerHint,
      footerRight,
    },
    forwardedRef
  ) => {
    const innerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const scrollerRef = useRef<HTMLDivElement | null>(null);
    const activeLineRef = useRef<HTMLDivElement | null>(null);
    const [isFocused, setIsFocused] = useState(false);
    const [cursor, setCursor] = useState<CursorPos>({ line: 1, col: 1 });

    useImperativeHandle(
      forwardedRef,
      () => innerTextareaRef.current as HTMLTextAreaElement,
      []
    );

    const lines = useMemo(() => value.split('\n'), [value]);
    const isZh = languageCode === 'zh-CN';

    const syncCursor = useCallback(
      (scrollIntoView = false) => {
        const ta = innerTextareaRef.current;
        if (!ta) return;
        const offset =
          typeof ta.selectionStart === 'number' ? ta.selectionStart : value.length;
        setCursor(computeLineCol(ta.value, offset));

        if (scrollIntoView) {
          requestAnimationFrame(() => {
            const scroller = scrollerRef.current;
            const activeEl = activeLineRef.current;
            if (!scroller || !activeEl) return;
            if (scroller.scrollHeight <= scroller.clientHeight) return;
            const lineTop = activeEl.offsetTop;
            const lineBottom = lineTop + activeEl.offsetHeight;
            if (lineTop < scroller.scrollTop + 8) {
              scroller.scrollTop = Math.max(0, lineTop - 8);
            } else if (lineBottom > scroller.scrollTop + scroller.clientHeight - 8) {
              scroller.scrollTop = lineBottom - scroller.clientHeight + 8;
            }
          });
        }
      },
      [value.length]
    );

    const syncCursorRef = useRef(syncCursor);
    syncCursorRef.current = syncCursor;

    useEffect(() => {
      if (!autoFocus && focusTrigger === 0) return;
      const focusTextarea = () => {
        const ta = innerTextareaRef.current;
        if (!ta) return;
        if (document.activeElement !== ta) {
          ta.focus({ preventScroll: true });
        }
        syncCursorRef.current(false);
      };

      focusTextarea();

      const frame = requestAnimationFrame(() => {
        const active = document.activeElement as HTMLElement | null;
        if (
          !active ||
          active === document.body ||
          active.classList.contains('ProseMirror')
        ) {
          focusTextarea();
        }
      });
      return () => cancelAnimationFrame(frame);
    }, [autoFocus, focusTrigger]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.key === 'Enter' || e.key.toLowerCase() === 'a') {
        e.stopPropagation();
      }
      onKeyDown?.(e);
      if (e.defaultPrevented) {
        requestAnimationFrame(() => syncCursor(true));
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const ta = e.currentTarget;
        const start = ta.selectionStart ?? 0;
        const end = ta.selectionEnd ?? 0;
        const current = ta.value;

        if (!e.shiftKey && start === end) {
          const next = `${current.slice(0, start)}  ${current.slice(end)}`;
          onChange(next);
          requestAnimationFrame(() => {
            if (!innerTextareaRef.current) return;
            innerTextareaRef.current.selectionStart = start + 2;
            innerTextareaRef.current.selectionEnd = start + 2;
            syncCursor(true);
          });
          return;
        }

        const lineStart = current.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const lineEndRaw = current.indexOf('\n', end);
        const lineEnd = lineEndRaw === -1 ? current.length : lineEndRaw;
        const block = current.slice(lineStart, lineEnd);
        const replaced = block
          .split('\n')
          .map((line) => {
            if (e.shiftKey) {
              if (line.startsWith('  ')) return line.slice(2);
              if (line.startsWith('\t') || line.startsWith(' ')) return line.slice(1);
              return line;
            }
            return `  ${line}`;
          })
          .join('\n');

        if (replaced !== block) {
          const next = `${current.slice(0, lineStart)}${replaced}${current.slice(lineEnd)}`;
          onChange(next);
          requestAnimationFrame(() => {
            if (!innerTextareaRef.current) return;
            innerTextareaRef.current.setSelectionRange(
              lineStart,
              lineStart + replaced.length
            );
            syncCursor(true);
          });
        }
        return;
      }

      requestAnimationFrame(() => syncCursor(true));
    };

    const activeLineIndex = Math.min(lines.length - 1, Math.max(0, cursor.line - 1));

    return (
      <div
        className={`code-source-editor${isFocused ? ' is-focused' : ''}`}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            target &&
            e.target !== innerTextareaRef.current &&
            !target.closest('button, input, select, a')
          ) {
            innerTextareaRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        <div
          ref={scrollerRef}
          className="code-source-scroller"
          style={{
            minHeight: `${minHeight}px`,
            maxHeight: `${maxHeight}px`,
          }}
        >
          <div className="code-source-stack" style={{ minHeight: `${minHeight}px` }}>
            <div className="code-source-gutter-bg" aria-hidden="true" />
            <div className="code-source-mirror" aria-hidden="true">
              {lines.map((lineText, idx) => {
                const isActiveLine = isFocused && idx === activeLineIndex;
                return (
                  <div
                    key={idx}
                    ref={isActiveLine ? activeLineRef : undefined}
                    className={`code-source-mirror-line${isActiveLine ? ' active' : ''}`}
                    data-line-num={idx + 1}
                  >
                    {isActiveLine ? <span className="code-source-line-bg" /> : null}
                    <span className="code-source-mirror-text">
                      {lineText.length > 0 ? `${lineText}\u200b` : '\u200b'}
                    </span>
                  </div>
                );
              })}
            </div>
            <textarea
              ref={innerTextareaRef}
              className={`code-source-textarea ${textareaClassName}`}
              value={value}
              spellCheck={spellCheck}
              aria-label={ariaLabel}
              placeholder={placeholder}
              onFocus={() => {
                setIsFocused(true);
                syncCursor(false);
              }}
              onBlur={() => setIsFocused(false)}
              onChange={(e) => {
                onChange(e.target.value);
                syncCursor(true);
              }}
              onKeyDown={handleKeyDown}
              onKeyUp={() => syncCursor(true)}
              onClick={() => syncCursor(false)}
              onMouseUp={() => syncCursor(false)}
              onSelect={() => syncCursor(false)}
            />
          </div>
        </div>

        <div
          className="code-source-footer"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="code-source-footer-left">
            <span
              className={`code-source-status-dot${isFocused ? ' active' : ''}`}
              aria-hidden="true"
            />
            <span className="code-source-cursor-readout">
              {isFocused
                ? isZh
                  ? `第 ${cursor.line} 行 · 第 ${cursor.col} 列`
                  : `Ln ${cursor.line}, Col ${cursor.col}`
                : isZh
                  ? '点击源码区定位光标'
                  : 'Click code area to focus'}
            </span>
            {footerHint ? (
              <span className="code-source-hint">{footerHint}</span>
            ) : null}
          </div>
          {footerRight ? (
            <div className="code-source-footer-right">{footerRight}</div>
          ) : null}
        </div>
      </div>
    );
  }
);

CodeSourceEditor.displayName = 'CodeSourceEditor';
export default CodeSourceEditor;
