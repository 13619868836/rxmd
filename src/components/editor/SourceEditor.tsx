import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AppPreferences,
  DocumentStats,
  EditorCursorSnapshot,
  FindState,
  MenuAction,
  OutlineItem,
  RestoreCursorRequest,
} from '../../types/typora';
import {
  computeDocumentStats,
  extractOutlineFromMarkdown,
} from '../../utils/documentStats';
import { normalizeAlertType, offsetToLineColumn } from '../../utils/markdownCodec';
import { writeClipboardText } from '../../utils/clipboardUtils';
import {
  buildSearchRegex,
  expandRegexReplacement,
} from '../../utils/searchUtils';

export interface SourceEditorRef {
  focus: () => void;
  getCursorSnapshot: () => EditorCursorSnapshot | null;
  scrollToHeading: (slugOrId: string, line?: number) => void;
  insertMarkdownBlock: (markdownSnippet: string) => void;
  applyMenuAction?: (action: MenuAction, payload?: unknown) => void;
  findNext: () => void;
  findPrevious: () => void;
  replaceCurrent: () => void;
  replaceAll: () => void;
}

export interface SourceEditorProps {
  markdown: string;
  docKey: string;
  preferences: AppPreferences;
  restoreCursorRequest?: RestoreCursorRequest | null;
  onChange: (markdown: string) => void;
  onStatsChange?: (stats: DocumentStats) => void;
  onOutlineChange?: (outline: OutlineItem[]) => void;
  onCursorChange?: (line: number, column: number) => void;
  findState?: FindState;
  onFindMatchesChange?: (total: number, current: number) => void;
}

interface TextMatchRange {
  start: number;
  end: number;
  execResult: RegExpExecArray;
}

function computeMatches(text: string, findState?: FindState): TextMatchRange[] {
  const re = buildSearchRegex(findState);
  if (!re) return [];
  const matches: TextMatchRange[] = [];
  let match: RegExpExecArray | null;
  let guard = 0;
  while ((match = re.exec(text)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1;
    } else {
      matches.push({
        start: match.index,
        end: match.index + match[0].length,
        execResult: match,
      });
    }
    guard += 1;
    if (guard > 10000) break;
  }
  return matches;
}

export const SourceEditor = forwardRef<SourceEditorRef, SourceEditorProps>(
  (
    {
      markdown,
      docKey,
      preferences,
      restoreCursorRequest,
      onChange,
      onStatsChange,
      onOutlineChange,
      onCursorChange,
      findState,
      onFindMatchesChange,
    },
    ref
  ) => {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const lastSelectionRef = useRef<{ start: number; end: number }>({
      start: 0,
      end: 0,
    });
    const handledCursorRestoreSeqRef = useRef<number>(-1);
    const [activeMatchIndex, setActiveMatchIndex] = useState<number>(0);
    const lastReportedFindRef = useRef<{ total: number; current: number }>({
      total: 0,
      current: 0,
    });

    const onStatsRef = useRef(onStatsChange);
    onStatsRef.current = onStatsChange;
    const onOutlineRef = useRef(onOutlineChange);
    onOutlineRef.current = onOutlineChange;
    const onFindMatchesChangeRef = useRef(onFindMatchesChange);
    onFindMatchesChangeRef.current = onFindMatchesChange;

    const fontSizePx = useMemo(
      () => Math.round(preferences.fontSize * 0.92),
      [preferences.fontSize]
    );
    const lineHeightPx = useMemo(
      () => Math.max(16, Math.round(fontSizePx * preferences.lineHeight)),
      [fontSizePx, preferences.lineHeight]
    );

    const lineCount = useMemo(() => {
      if (!markdown) return 1;
      return markdown.replace(/\r\n?/g, '\n').split('\n').length;
    }, [markdown]);

    const matches = useMemo(
      () => computeMatches(markdown, findState),
      [
        markdown,
        findState?.isOpen,
        findState?.query,
        findState?.caseSensitive,
        findState?.wholeWord,
        findState?.useRegex,
      ]
    );

    useEffect(() => {
      onStatsRef.current?.(computeDocumentStats(markdown));
      onOutlineRef.current?.(extractOutlineFromMarkdown(markdown));
    }, [markdown]);

    // Auto-resize textarea height to keep line numbers aligned 1:1
    useEffect(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.style.height = 'auto';
      const contentHeight = lineCount * lineHeightPx + 24;
      ta.style.height = `${Math.max(ta.scrollHeight, contentHeight, 480)}px`;
    }, [markdown, docKey, lineCount, lineHeightPx]);

    // Sync match index and notify parent only when numbers change
    useEffect(() => {
      const total = matches.length;
      const nextIndex =
        total === 0 ? 0 : Math.min(activeMatchIndex, total - 1);
      if (nextIndex !== activeMatchIndex) {
        setActiveMatchIndex(nextIndex);
      }
      const current = total === 0 ? 0 : nextIndex + 1;
      if (
        lastReportedFindRef.current.total !== total ||
        lastReportedFindRef.current.current !== current
      ) {
        lastReportedFindRef.current = { total, current };
        onFindMatchesChangeRef.current?.(total, current);
      }
    }, [matches.length, activeMatchIndex]);

    const reportCursor = useCallback(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      const pos = ta.selectionStart ?? 0;
      lastSelectionRef.current = {
        start: pos,
        end: ta.selectionEnd ?? pos,
      };
      if (!onCursorChange) return;
      const { line, column } = offsetToLineColumn(ta.value, pos);
      onCursorChange(line, column);
    }, [onCursorChange]);

    // Restore cursor position and scroll offset when switching from WYSIWYG mode
    useEffect(() => {
      const ta = textareaRef.current;
      if (
        !ta ||
        !restoreCursorRequest ||
        restoreCursorRequest.docKey !== docKey ||
        restoreCursorRequest.seq === handledCursorRestoreSeqRef.current
      ) {
        return;
      }
      handledCursorRestoreSeqRef.current = restoreCursorRequest.seq;
      const { snapshot } = restoreCursorRequest;
      const clampedOffset = Math.max(
        0,
        Math.min(ta.value.length, snapshot.offset)
      );

      // Ensure textarea height is up to date before setting scrollTop
      ta.style.height = 'auto';
      const contentHeight = lineCount * lineHeightPx + 24;
      ta.style.height = `${Math.max(ta.scrollHeight, contentHeight, 480)}px`;

      ta.setSelectionRange(clampedOffset, clampedOffset);
      lastSelectionRef.current = { start: clampedOffset, end: clampedOffset };
      try {
        ta.focus({ preventScroll: true });
      } catch {
        ta.focus();
      }
      ta.setSelectionRange(clampedOffset, clampedOffset);

      const container = scrollRef.current;
      if (container) {
        const { line } = offsetToLineColumn(ta.value, clampedOffset);
        const targetLineTop = (line - 1) * lineHeightPx + 4;
        const maxClientHeight = container.clientHeight || 0;
        const desiredOffset =
          typeof snapshot.viewportOffsetPx === 'number' && maxClientHeight > 0
            ? Math.max(
                24,
                Math.min(
                  Math.max(24, maxClientHeight - lineHeightPx - 24),
                  snapshot.viewportOffsetPx
                )
              )
            : Math.max(0, maxClientHeight * 0.4);
        container.scrollTop = Math.max(0, targetLineTop - desiredOffset);
      }

      reportCursor();
    }, [docKey, lineCount, lineHeightPx, reportCursor, restoreCursorRequest]);

    const scrollToLine = useCallback(
      (lineNumber: number) => {
        const container = scrollRef.current;
        const ta = textareaRef.current;
        if (!container || !ta) return;
        const targetTop = Math.max(0, (lineNumber - 1) * lineHeightPx - 24);
        container.scrollTo({ top: targetTop, behavior: 'smooth' });
      },
      [lineHeightPx]
    );

    const selectMatch = useCallback(
      (index: number) => {
        const ta = textareaRef.current;
        if (!ta || matches.length === 0) return;
        const safeIdx = ((index % matches.length) + matches.length) % matches.length;
        const range = matches[safeIdx];
        setActiveMatchIndex(safeIdx);
        ta.focus();
        ta.setSelectionRange(range.start, range.end);
        const lineNum = markdown.slice(0, range.start).split('\n').length;
        scrollToLine(lineNum);
      },
      [markdown, matches, scrollToLine]
    );

    const insertSnippet = useCallback(
      (snippet: string) => {
        const ta = textareaRef.current;
        if (!ta) {
          onChange(markdown ? `${markdown}\n\n${snippet}` : snippet);
          return;
        }
        const start = ta.selectionStart ?? markdown.length;
        const end = ta.selectionEnd ?? markdown.length;
        const prefix =
          start > 0 && markdown[start - 1] !== '\n' ? '\n\n' : '';
        const suffix =
          end < markdown.length && markdown[end] !== '\n' ? '\n\n' : '';
        const inserted = `${prefix}${snippet}${suffix}`;
        const next =
          markdown.slice(0, start) + inserted + markdown.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          ta.focus();
          const cursorPos = start + inserted.length;
          ta.setSelectionRange(cursorPos, cursorPos);
          reportCursor();
        });
      },
      [markdown, onChange, reportCursor]
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          textareaRef.current?.focus();
        },
        getCursorSnapshot: (): EditorCursorSnapshot | null => {
          const ta = textareaRef.current;
          const text = ta?.value ?? markdown;
          const rawStart = ta?.selectionStart ?? lastSelectionRef.current.start;
          const offset = Math.max(0, Math.min(text.length, rawStart));
          const { line, column } = offsetToLineColumn(text, offset);
          const container = scrollRef.current;
          let viewportOffsetPx: number | undefined;
          if (container && container.clientHeight > 0) {
            const targetLineTop = (line - 1) * lineHeightPx + 4;
            viewportOffsetPx = Math.max(0, targetLineTop - container.scrollTop);
          }
          return { offset, line, column, viewportOffsetPx };
        },
        scrollToHeading: (slugOrId: string, line?: number) => {
          let targetLine = line;
          if (!targetLine) {
            const outline = extractOutlineFromMarkdown(markdown);
            const found = outline.find(
              (item) =>
                item.id === slugOrId ||
                item.slug === slugOrId ||
                item.text === slugOrId
            );
            targetLine = found?.line;
          }
          if (targetLine) {
            scrollToLine(targetLine);
          }
        },
        insertMarkdownBlock: (snippet: string) => {
          insertSnippet(snippet);
        },
        applyMenuAction: (action: MenuAction, payload?: unknown) => {
          const ta = textareaRef.current;
          if (!ta) return;
          if (action === 'undo') {
            document.execCommand('undo');
          } else if (action === 'redo') {
            document.execCommand('redo');
          } else if (action === 'copy-as-markdown') {
            const selected =
              ta.selectionEnd > ta.selectionStart
                ? markdown.slice(ta.selectionStart, ta.selectionEnd)
                : markdown;
            void writeClipboardText(selected);
          } else if (action === 'paste-as-plain-text') {
            navigator.clipboard
              ?.readText()
              .then((text) => {
                if (!text) return;
                const start = ta.selectionStart ?? markdown.length;
                const end = ta.selectionEnd ?? markdown.length;
                const next =
                  markdown.slice(0, start) + text + markdown.slice(end);
                onChange(next);
                requestAnimationFrame(() => {
                  ta.focus();
                  const cursorPos = start + text.length;
                  ta.setSelectionRange(cursorPos, cursorPos);
                  reportCursor();
                });
              })
              .catch(() => undefined);
          } else if (action === 'insert-toc') {
            insertSnippet('[TOC]');
          } else if (action === 'insert-alert') {
            const alertType = normalizeAlertType(payload) ?? 'note';
            insertSnippet(`> [!${alertType.toUpperCase()}]\n> `);
          } else if (action === 'horizontal-rule') {
            insertSnippet('---');
          } else if (action === 'insert-math-block') {
            insertSnippet('$$\n\n$$');
          } else if (action === 'insert-code-block') {
            insertSnippet('```typescript\n\n```');
          } else if (action === 'insert-frontmatter') {
            if (!/^---\r?\n/.test(markdown)) {
              const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
              onChange(`---${eol}title: Untitled${eol}---${eol}${eol}${markdown}`);
            }
          }
        },
        findNext: () => {
          if (matches.length === 0) return;
          selectMatch(activeMatchIndex + 1);
        },
        findPrevious: () => {
          if (matches.length === 0) return;
          selectMatch(activeMatchIndex - 1);
        },
        replaceCurrent: () => {
          if (matches.length === 0) return;
          const safeIdx = Math.min(activeMatchIndex, matches.length - 1);
          const range = matches[safeIdx];
          const replacement = findState?.replaceText ?? '';
          const resolved = findState?.useRegex
            ? expandRegexReplacement(replacement, range.execResult)
            : replacement;
          const next =
            markdown.slice(0, range.start) +
            resolved +
            markdown.slice(range.end);
          onChange(next);
          requestAnimationFrame(() => {
            const ta = textareaRef.current;
            if (ta) {
              ta.focus();
              const pos = range.start + resolved.length;
              ta.setSelectionRange(pos, pos);
              reportCursor();
            }
          });
        },
        replaceAll: () => {
          if (matches.length === 0) return;
          const replacement = findState?.replaceText ?? '';
          const useRegex = Boolean(findState?.useRegex);
          let next = '';
          let cursor = 0;
          for (const m of matches) {
            const resolved = useRegex
              ? expandRegexReplacement(replacement, m.execResult)
              : replacement;
            next += markdown.slice(cursor, m.start) + resolved;
            cursor = m.end;
          }
          next += markdown.slice(cursor);
          onChange(next);
          requestAnimationFrame(() => {
            reportCursor();
          });
        },
      }),
      [
        activeMatchIndex,
        findState,
        insertSnippet,
        lineHeightPx,
        markdown,
        matches,
        onChange,
        reportCursor,
        scrollToLine,
        selectMatch,
      ]
    );

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const ta = e.currentTarget;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;

        if (!e.shiftKey && start === end) {
          const next =
            markdown.slice(0, start) + '  ' + markdown.slice(end);
          onChange(next);
          requestAnimationFrame(() => {
            ta.setSelectionRange(start + 2, start + 2);
            reportCursor();
          });
          return;
        }

        // Multi-line indent / dedent
        const lineStart = markdown.lastIndexOf('\n', start - 1) + 1;
        const lineEndRaw = markdown.indexOf('\n', end);
        const lineEnd = lineEndRaw === -1 ? markdown.length : lineEndRaw;
        const block = markdown.slice(lineStart, lineEnd);
        const lines = block.split('\n');
        const updatedLines = lines.map((l) => {
          if (e.shiftKey) {
            if (l.startsWith('  ')) return l.slice(2);
            if (l.startsWith('\t') || l.startsWith(' ')) return l.slice(1);
            return l;
          }
          return '  ' + l;
        });
        const replaced = updatedLines.join('\n');
        const next =
          markdown.slice(0, lineStart) + replaced + markdown.slice(lineEnd);
        onChange(next);
        requestAnimationFrame(() => {
          ta.setSelectionRange(lineStart, lineStart + replaced.length);
          reportCursor();
        });
      }
    };

    return (
      <div className="source-editor-container" data-testid="source-editor">
        <div
          ref={scrollRef}
          className="source-editor-scroll"
          style={{ alignItems: 'flex-start' }}
        >
          <div
            className="source-editor-inner"
            style={{
              maxWidth: `${preferences.contentWidth}px`,
              alignItems: 'flex-start',
            }}
          >
            {preferences.showLineNumbers ? (
              <div
                className="source-line-numbers"
                aria-hidden="true"
                style={{
                  fontSize: `${fontSizePx}px`,
                  lineHeight: `${lineHeightPx}px`,
                  paddingTop: '4px',
                  paddingBottom: '20px',
                }}
              >
                {Array.from({ length: lineCount }, (_, idx) => (
                  <div
                    key={idx + 1}
                    style={{
                      height: `${lineHeightPx}px`,
                      lineHeight: `${lineHeightPx}px`,
                    }}
                  >
                    {idx + 1}
                  </div>
                ))}
              </div>
            ) : null}

            <textarea
              ref={textareaRef}
              className="source-editor-textarea"
              value={markdown}
              spellCheck={preferences.spellcheck}
              wrap="off"
              style={{
                whiteSpace: 'pre',
                overflowX: 'auto',
                overflowY: 'hidden',
                fontSize: `${fontSizePx}px`,
                lineHeight: `${lineHeightPx}px`,
                paddingTop: '4px',
                paddingBottom: '20px',
              }}
              onChange={(e) => {
                onChange(e.target.value);
                reportCursor();
              }}
              onKeyDown={handleKeyDown}
              onKeyUp={reportCursor}
              onClick={reportCursor}
              onSelect={reportCursor}
              onFocus={reportCursor}
            />
          </div>
        </div>
      </div>
    );
  }
);

SourceEditor.displayName = 'SourceEditor';

export default SourceEditor;
