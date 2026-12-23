import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { textblockTypeInputRule } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { common, createLowlight } from 'lowlight';
import {
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  IndentDecrease,
  IndentIncrease,
  ListOrdered,
  Scissors,
  Search,
  Trash2,
} from 'lucide-react';
import type { LanguageCode } from '../types/typora';
import { docToMarkdown } from '../utils/markdownCodec';
import { writeClipboardText } from '../utils/clipboardUtils';

export const lowlightInstance = createLowlight(common);

lowlightInstance.registerAlias({
  typescript: ['ts', 'tsx', 'mts', 'cts'],
  javascript: ['js', 'jsx', 'mjs', 'cjs'],
  python: ['py'],
  yaml: ['yml'],
  bash: ['sh', 'zsh'],
  markdown: ['md', 'mdx'],
  xml: ['html', 'htm', 'svg', 'vue'],
  plaintext: ['txt', 'text'],
  ini: ['toml', 'conf', 'env'],
  rust: ['rs'],
  ruby: ['rb'],
  csharp: ['cs'],
  kotlin: ['kt', 'kts'],
  objectivec: ['objc', 'm'],
  perl: ['pl'],
});

const DIAGRAM_LANGS = new Set(['mermaid', 'draw', 'flow', 'sequence']);

const COMMON_LANGUAGE_OPTIONS: string[] = [
  'plaintext',
  'typescript',
  'javascript',
  'python',
  'json',
  'bash',
  'html',
  'css',
  'scss',
  'less',
  'markdown',
  'yaml',
  'sql',
  'rust',
  'go',
  'java',
  'kotlin',
  'c',
  'cpp',
  'csharp',
  'swift',
  'php',
  'ruby',
  'lua',
  'r',
  'perl',
  'graphql',
  'diff',
  'makefile',
  'ini',
  'xml',
  'wasm',
  'mermaid',
  'draw',
  'flow',
  'sequence',
];

type NotifyHandler = (
  type: 'success' | 'info' | 'warning' | 'error',
  message: string
) => void;

function getCodePrefs(
  editor: ReactNodeViewProps['editor'],
  fallbackShowLineNumbers: boolean,
  fallbackLang: LanguageCode
): { showLineNumbers: boolean; language: LanguageCode; onNotify?: NotifyHandler } {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as
    | { showLineNumbers?: boolean; language?: LanguageCode; onNotify?: NotifyHandler }
    | undefined;
  return {
    showLineNumbers: stored?.showLineNumbers ?? fallbackShowLineNumbers,
    language: stored?.language ?? fallbackLang,
    onNotify: stored?.onNotify,
  };
}

function getPosAtLineStart(blockPos: number, text: string, lineIndex: number): number {
  const lines = text.split('\n');
  const clamped = Math.max(0, Math.min(lineIndex, lines.length - 1));
  let offset = 0;
  for (let i = 0; i < clamped; i += 1) {
    offset += lines[i].length + 1;
  }
  return blockPos + 1 + offset;
}

function adjustCodeBlockIndentation(
  editor: ReactNodeViewProps['editor'],
  blockPos: number,
  direction: 'indent' | 'outdent',
  tabSize = 2
): void {
  const { state } = editor;
  const codeNode = state.doc.nodeAt(blockPos);
  if (!codeNode || codeNode.type.name !== 'codeBlock') return;

  const fullText = codeNode.textContent || '';
  const codeStart = blockPos + 1;
  const { selection } = state;
  const rawFrom = selection.from;
  const rawTo = selection.to;
  const inBlock =
    rawFrom >= codeStart &&
    rawFrom <= codeStart + fullText.length &&
    rawTo >= codeStart &&
    rawTo <= codeStart + fullText.length;

  const relFrom = inBlock ? rawFrom - codeStart : 0;
  const relTo = inBlock ? rawTo - codeStart : fullText.length;

  const lines = fullText.split('\n');
  const lineRanges: Array<{ start: number; end: number; text: string }> = [];
  let cursor = 0;
  for (const line of lines) {
    lineRanges.push({ start: cursor, end: cursor + line.length, text: line });
    cursor += line.length + 1;
  }

  const affectedIndices: number[] = [];
  for (let i = 0; i < lineRanges.length; i += 1) {
    const r = lineRanges[i];
    if (relFrom === relTo) {
      if (relFrom >= r.start && relFrom <= r.end) {
        affectedIndices.push(i);
        break;
      }
    } else if (r.end >= relFrom && r.start < relTo) {
      affectedIndices.push(i);
    }
  }
  if (affectedIndices.length === 0) {
    affectedIndices.push(0);
  }

  const affectedSet = new Set(affectedIndices);
  const indentStr = ' '.repeat(tabSize);
  const hasNonEmptyAffected = affectedIndices.some(
    (idx) => lineRanges[idx].text.length > 0
  );

  let deltaBeforeFrom = 0;
  let deltaBeforeTo = 0;
  const nextLines = lineRanges.map((r, idx) => {
    if (!affectedSet.has(idx)) return r.text;

    let nextLine = r.text;
    let delta = 0;
    if (direction === 'indent') {
      if (affectedIndices.length === 1 || !hasNonEmptyAffected || r.text.length > 0) {
        nextLine = indentStr + r.text;
        delta = indentStr.length;
      }
    } else if (r.text.startsWith('\t')) {
      nextLine = r.text.slice(1);
      delta = -1;
    } else {
      const leadingSpaces = r.text.match(/^ */)?.[0].length ?? 0;
      const removeCount = Math.min(leadingSpaces, tabSize);
      if (removeCount > 0) {
        nextLine = r.text.slice(removeCount);
        delta = -removeCount;
      }
    }

    if (delta !== 0) {
      if (relFrom > r.start || (relFrom === r.start && direction === 'indent')) {
        if (delta > 0) {
          deltaBeforeFrom += delta;
        } else {
          const removedEnd = r.start - delta;
          deltaBeforeFrom -= Math.max(0, Math.min(relFrom, removedEnd) - r.start);
        }
      }
      if (
        relTo > r.start ||
        (relTo === r.start && relFrom === relTo && direction === 'indent')
      ) {
        if (delta > 0) {
          deltaBeforeTo += delta;
        } else {
          const removedEnd = r.start - delta;
          deltaBeforeTo -= Math.max(0, Math.min(relTo, removedEnd) - r.start);
        }
      }
    }

    return nextLine;
  });

  const nextText = nextLines.join('\n');
  if (nextText === fullText) {
    editor.view.focus();
    return;
  }

  const newFrom = Math.max(
    codeStart,
    Math.min(codeStart + nextText.length, codeStart + relFrom + deltaBeforeFrom)
  );
  const newTo = Math.max(
    newFrom,
    Math.min(codeStart + nextText.length, codeStart + relTo + deltaBeforeTo)
  );

  editor
    .chain()
    .command(({ tr }) => {
      if (fullText.length > 0) {
        if (nextText) {
          tr.replaceWith(codeStart, codeStart + fullText.length, state.schema.text(nextText));
        } else {
          tr.delete(codeStart, codeStart + fullText.length);
        }
      } else if (nextText) {
        tr.insertText(nextText, codeStart);
      }
      tr.setSelection(TextSelection.create(tr.doc, newFrom, newTo));
      return true;
    })
    .run();
  editor.view.focus();
}

const CodeBlockNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  getPos,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const options = extension.options as {
    showLineNumbers?: boolean;
    languageCode?: LanguageCode;
    tabSize?: number;
  };
  const [globalPrefs, setGlobalPrefs] = useState(() =>
    getCodePrefs(
      editor,
      options.showLineNumbers ?? true,
      options.languageCode ?? 'zh-CN'
    )
  );
  const [localLineNumbers, setLocalLineNumbers] = useState<boolean | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDirection, setPickerDirection] = useState<'down' | 'up'>('down');
  const [pickerMaxHeight, setPickerMaxHeight] = useState<number>(200);
  const [langQuery, setLangQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const isSelectionInsideBlock = useCallback(() => {
    if (typeof getPos !== 'function') return false;
    const pos = getPos();
    if (typeof pos !== 'number') return false;
    const { selection } = editor.state;
    const blockEnd = pos + node.nodeSize;
    return (
      selection.$from.pos > pos &&
      selection.$from.pos < blockEnd &&
      selection.$to.pos > pos &&
      selection.$to.pos < blockEnd
    );
  }, [editor, getPos, node.nodeSize]);

  const computeIsActive = useCallback(() => {
    if (selected || pickerOpen) return true;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const focusInWrapper = Boolean(activeEl && wrapperRef.current?.contains(activeEl));
    if (!editor.isFocused && !focusInWrapper) {
      return false;
    }
    return isSelectionInsideBlock();
  }, [editor, isSelectionInsideBlock, pickerOpen, selected]);

  useEffect(() => {
    const sync = () => {
      const next = getCodePrefs(
        editor,
        options.showLineNumbers ?? true,
        options.languageCode ?? 'zh-CN'
      );
      setGlobalPrefs((prev) => {
        if (prev.showLineNumbers !== next.showLineNumbers) {
          setLocalLineNumbers(null);
        }
        if (
          prev.showLineNumbers === next.showLineNumbers &&
          prev.language === next.language &&
          prev.onNotify === next.onNotify
        ) {
          return prev;
        }
        return next;
      });
    };
    const onTransaction = ({ transaction }: { transaction: { getMeta: (k: string) => unknown } }) => {
      if (transaction.getMeta('typoraPrefsUpdated')) {
        sync();
      }
    };
    sync();
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
    };
  }, [editor, options.languageCode, options.showLineNumbers]);

  useEffect(() => {
    const syncActive = () => {
      const nextActive = computeIsActive();
      setIsActive((prev) => (prev === nextActive ? prev : nextActive));
    };
    syncActive();
    editor.on('selectionUpdate', syncActive);
    editor.on('focus', syncActive);
    editor.on('blur', syncActive);
    editor.on('transaction', syncActive);
    return () => {
      editor.off('selectionUpdate', syncActive);
      editor.off('focus', syncActive);
      editor.off('blur', syncActive);
      editor.off('transaction', syncActive);
    };
  }, [computeIsActive, editor]);

  useEffect(() => {
    if (!pickerOpen) return;
    requestAnimationFrame(() => searchInputRef.current?.focus());
    const handleClickOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as globalThis.Node)) {
        setPickerOpen(false);
        setLangQuery('');
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickerOpen(false);
        setLangQuery('');
        editor.view.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [editor, pickerOpen]);

  useEffect(() => {
    if (!contextMenu) return;
    const handleOutsideMouseDown = (e: MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(e.target as globalThis.Node)
      ) {
        setContextMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setContextMenu(null);
        editor.view.focus();
      }
    };
    const handleClose = () => {
      setContextMenu(null);
    };
    document.addEventListener('mousedown', handleOutsideMouseDown, true);
    window.addEventListener('keydown', handleEscape, true);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    window.addEventListener('blur', handleClose);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown, true);
      window.removeEventListener('keydown', handleEscape, true);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('blur', handleClose);
    };
  }, [contextMenu, editor]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current) return;
    const el = contextMenuRef.current;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const nextLeft =
      rect.width > 0
        ? Math.max(margin, Math.min(contextMenu.x, window.innerWidth - rect.width - margin))
        : contextMenu.x;
    const nextTop =
      rect.height > 0
        ? Math.max(margin, Math.min(contextMenu.y, window.innerHeight - rect.height - margin))
        : contextMenu.y;
    el.style.left = `${nextLeft}px`;
    el.style.top = `${nextTop}px`;
  }, [contextMenu]);

  const currentLang = String(node.attrs.language || 'plaintext');
  const showNumbers =
    localLineNumbers !== null ? localLineNumbers : globalPrefs.showLineNumbers;

  const lineCount = useMemo(() => {
    const text = node.textContent || '';
    return Math.max(1, text.split('\n').length);
  }, [node.textContent]);

  const filteredLanguages = useMemo(() => {
    const q = langQuery.trim().toLowerCase();
    const allRegistered = Array.from(
      new Set([...COMMON_LANGUAGE_OPTIONS, ...lowlightInstance.listLanguages()])
    );
    if (!q) return allRegistered;
    return allRegistered.filter((l) => l.toLowerCase().includes(q));
  }, [langQuery]);

  const isZh = globalPrefs.language === 'zh-CN';
  const hasSelectionInBlock = isSelectionInsideBlock() && !editor.state.selection.empty;

  const notifyCopied = () => {
    globalPrefs.onNotify?.('success', isZh ? '已复制到剪贴板' : 'Copied to clipboard');
  };

  const copyCodeContent = async (): Promise<boolean> => {
    const ok = await writeClipboardText(node.textContent || '');
    if (!ok) return false;
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1600);
    notifyCopied();
    return true;
  };

  const handleCopyCodeContent = async () => {
    setContextMenu(null);
    await copyCodeContent();
  };

  const handleCopyActionClick = async () => {
    await copyCodeContent();
    editor.view.focus();
  };

  const handleCopyAsMarkdown = async () => {
    setContextMenu(null);
    const md = docToMarkdown({ type: 'doc', content: [node.toJSON()] });
    const ok = await writeClipboardText(md);
    if (ok) notifyCopied();
  };

  const handleCopySelection = async () => {
    setContextMenu(null);
    if (!hasSelectionInBlock) return;
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, '\n', '\n');
    const ok = await writeClipboardText(selectedText);
    if (ok) notifyCopied();
  };

  const handleCutSelection = () => {
    setContextMenu(null);
    if (!hasSelectionInBlock) return;
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, '\n', '\n');
    void writeClipboardText(selectedText);
    editor.chain().deleteSelection().run();
    editor.view.focus();
  };

  const handlePasteIntoBlock = async () => {
    setContextMenu(null);
    const text = await navigator.clipboard?.readText?.().catch(() => '');
    if (!text) {
      editor.view.focus();
      return;
    }
    const normalized = text.replace(/\r\n?/g, '\n');
    editor
      .chain()
      .command(({ tr, state }) => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos === 'number' && !isSelectionInsideBlock()) {
          const insertPos = pos + 1;
          tr.insertText(normalized, insertPos, insertPos);
          return true;
        }
        tr.insertText(normalized, state.selection.from, state.selection.to);
        return true;
      })
      .run();
    editor.view.focus();
  };

  const handleDeleteSelection = () => {
    setContextMenu(null);
    if (!hasSelectionInBlock) return;
    editor.chain().deleteSelection().run();
    editor.view.focus();
  };

  const handleIndent = (direction: 'indent' | 'outdent') => {
    setContextMenu(null);
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos !== 'number') return;
    adjustCodeBlockIndentation(editor, pos, direction, options.tabSize ?? 2);
  };

  const handleToggleLineNumbers = () => {
    setContextMenu(null);
    setLocalLineNumbers((prev) => !(prev ?? globalPrefs.showLineNumbers));
    editor.view.focus();
  };

  const handleDeleteCodeBlock = () => {
    setContextMenu(null);
    deleteNode();
    editor.view.focus();
  };

  const handleSelectLanguage = (nextLang: string) => {
    const normalized = nextLang.trim().toLowerCase();
    setPickerOpen(false);
    setLangQuery('');

    if (DIAGRAM_LANGS.has(normalized)) {
      const pos = typeof getPos === 'function' ? getPos() : undefined;
      if (typeof pos === 'number' && editor.schema.nodes.diagramBlock) {
        const code = node.textContent || '';
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            const diagramNode = editor.schema.nodes.diagramBlock.create({
              language: normalized,
              code,
            });
            tr.replaceWith(pos, pos + node.nodeSize, diagramNode);
            return true;
          })
          .run();
        return;
      }
    }

    updateAttributes({ language: normalized === 'plaintext' ? null : normalized });
    editor.view.focus();
  };

  const openLanguagePicker = () => {
    if (pickerRef.current) {
      const pillRect = pickerRef.current.getBoundingClientRect();
      const scrollEl = pickerRef.current.closest('.typora-editor-scroll');
      const scrollRect = scrollEl?.getBoundingClientRect();
      const hasScrollBounds = Boolean(scrollRect && scrollRect.height > 0);
      const containerTop = hasScrollBounds ? scrollRect!.top : 0;
      const containerBottom = hasScrollBounds ? scrollRect!.bottom : window.innerHeight;
      const spaceAbove = Math.max(0, pillRect.top - containerTop);
      const spaceBelow = Math.max(0, containerBottom - pillRect.bottom);
      const desiredHeight = 250;
      const openUp = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
      const availableSpace = openUp ? spaceAbove : spaceBelow;
      const maxListHeight =
        availableSpace > 0
          ? Math.min(200, Math.max(100, Math.floor(availableSpace - 56)))
          : 200;
      setPickerDirection(openUp ? 'up' : 'down');
      setPickerMaxHeight(maxListHeight);
    }
    setPickerOpen(true);
  };

  const handleTogglePicker = () => {
    if (pickerOpen) {
      setPickerOpen(false);
      setLangQuery('');
      editor.view.focus();
      return;
    }
    openLanguagePicker();
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos !== 'number') return;

    const lineEl = target.closest('[data-line-index]') as HTMLElement | null;
    if (lineEl) {
      const lineIdx = Number(lineEl.dataset.lineIndex ?? 0);
      const targetPos = getPosAtLineStart(pos, node.textContent || '', lineIdx);
      editor.chain().setTextSelection(targetPos).run();
      editor.view.focus();
      return;
    }

    if (!isSelectionInsideBlock()) {
      editor.chain().setTextSelection(pos + 1).run();
      editor.view.focus();
      return;
    }

    if (!editor.isFocused || !editor.view.hasFocus()) {
      editor.view.focus();
    }
  };

  const handleSurfaceContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(false);
    setLangQuery('');

    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos === 'number' && !isSelectionInsideBlock()) {
      let targetPos = pos + 1;
      try {
        const coords = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
        const blockEnd = pos + node.nodeSize - 1;
        if (coords && coords.pos >= pos + 1 && coords.pos <= blockEnd) {
          targetPos = coords.pos;
        }
      } catch {
        // Ignore coordinate lookup errors in headless environments
      }
      editor.chain().setTextSelection(targetPos).run();
      editor.view.focus();
    } else if (!editor.isFocused || !editor.view.hasFocus()) {
      editor.view.focus();
    }

    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const pillVisible = isActive || pickerOpen || selected;

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className={`code-block-wrapper${showNumbers ? ' show-line-numbers' : ''}${
        isActive ? ' is-active' : ''
      }${pickerOpen ? ' is-picker-open' : ''}${
        selected ? ' ProseMirror-selectednode' : ''
      }`}
      data-line-numbers={showNumbers ? 'true' : 'false'}
    >
      <div
        className="code-actions"
        contentEditable={false}
        aria-hidden={!pillVisible}
      >
        <button
          type="button"
          className={`code-action-btn code-line-toggle-btn${showNumbers ? ' active' : ''}`}
          tabIndex={pillVisible ? 0 : -1}
          aria-pressed={showNumbers}
          aria-label={
            isZh
              ? showNumbers
                ? '隐藏行号'
                : '显示行号'
              : showNumbers
                ? 'Hide Line Numbers'
                : 'Show Line Numbers'
          }
          title={
            isZh
              ? showNumbers
                ? '隐藏行号'
                : '显示行号'
              : showNumbers
                ? 'Hide Line Numbers'
                : 'Show Line Numbers'
          }
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleToggleLineNumbers}
        >
          <ListOrdered size={12} />
          <span>{isZh ? '行号' : 'Lines'}</span>
        </button>

        <button
          type="button"
          className={`code-action-btn code-copy-btn${copied ? ' copied' : ''}`}
          tabIndex={pillVisible ? 0 : -1}
          aria-label={isZh ? '复制代码块内容' : 'Copy Code Content'}
          title={isZh ? '复制代码块内容' : 'Copy Code Content'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void handleCopyActionClick()}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}</span>
        </button>
      </div>

      <div
        className="code-block-surface"
        onClick={handleSurfaceClick}
        onContextMenu={handleSurfaceContextMenu}
      >
        {showNumbers ? (
          <div className="code-line-numbers" contentEditable={false} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx + 1} data-line-index={idx}>
                {idx + 1}
              </div>
            ))}
          </div>
        ) : null}

        <pre>
          <NodeViewContent<'code'>
            as="code"
            className={currentLang ? `language-${currentLang}` : undefined}
          />
        </pre>
      </div>

      <div ref={pickerRef} className="code-lang-pill" contentEditable={false}>
        <button
          type="button"
          className="code-lang-select"
          tabIndex={pillVisible ? 0 : -1}
          aria-haspopup="listbox"
          aria-expanded={pickerOpen}
          aria-label={isZh ? '切换代码语言' : 'Select Code Language'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleTogglePicker}
        >
          {currentLang}
        </button>

        {pickerOpen ? (
          <div
            className="menu-dropdown menu-dropdown--right"
            data-placement={pickerDirection}
            style={{
              top: pickerDirection === 'down' ? 'calc(100% + 4px)' : 'auto',
              bottom: pickerDirection === 'up' ? 'calc(100% + 4px)' : 'auto',
              minWidth: 190,
              maxWidth: 220,
              padding: 6,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '2px 6px',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: 'var(--bg-surface)',
                marginBottom: 4,
              }}
            >
              <Search size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <input
                ref={searchInputRef}
                type="text"
                value={langQuery}
                placeholder={isZh ? '搜索语言...' : 'Search language...'}
                style={{
                  width: '100%',
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: 12,
                }}
                onChange={(e) => setLangQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setPickerOpen(false);
                    setLangQuery('');
                    editor.view.focus();
                  } else if (e.key === 'Enter' && filteredLanguages.length > 0) {
                    e.preventDefault();
                    handleSelectLanguage(filteredLanguages[0]);
                  }
                }}
              />
            </div>
            <div style={{ maxHeight: pickerMaxHeight, overflowY: 'auto' }}>
              {filteredLanguages.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className="menu-dropdown-item"
                  style={{
                    padding: '4px 8px',
                    fontSize: 12,
                    fontFamily: 'var(--doc-mono-font)',
                    color: lang === currentLang ? 'var(--accent-color)' : undefined,
                  }}
                  onClick={() => handleSelectLanguage(lang)}
                >
                  <span>{lang}</span>
                  {DIAGRAM_LANGS.has(lang) ? (
                    <span className="menu-dropdown-shortcut">Diagram</span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {contextMenu && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={contextMenuRef}
              className="context-menu code-context-menu"
              role="menu"
              aria-label={isZh ? '代码块操作菜单' : 'Code Block Context Menu'}
              style={{ left: contextMenu.x, top: contextMenu.y, minWidth: 224 }}
              onMouseDown={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="context-menu-quick-row">
                <button
                  type="button"
                  className="context-menu-quick-btn"
                  title={isZh ? '剪切' : 'Cut'}
                  aria-label={isZh ? '剪切' : 'Cut'}
                  disabled={!hasSelectionInBlock}
                  onClick={handleCutSelection}
                >
                  <Scissors size={14} />
                </button>
                <button
                  type="button"
                  className="context-menu-quick-btn"
                  title={isZh ? '复制选中内容' : 'Copy Selection'}
                  aria-label={isZh ? '复制选中内容' : 'Copy Selection'}
                  disabled={!hasSelectionInBlock}
                  onClick={() => void handleCopySelection()}
                >
                  <Copy size={14} />
                </button>
                <button
                  type="button"
                  className="context-menu-quick-btn"
                  title={isZh ? '粘贴' : 'Paste'}
                  aria-label={isZh ? '粘贴' : 'Paste'}
                  onClick={() => void handlePasteIntoBlock()}
                >
                  <ClipboardPaste size={14} />
                </button>
                <button
                  type="button"
                  className="context-menu-quick-btn"
                  title={isZh ? '删除选中内容' : 'Delete Selection'}
                  aria-label={isZh ? '删除选中内容' : 'Delete Selection'}
                  disabled={!hasSelectionInBlock}
                  onClick={handleDeleteSelection}
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="menu-dropdown-divider" role="separator" />

              <button
                type="button"
                role="menuitem"
                className="menu-dropdown-item"
                onClick={() => void handleCopyCodeContent()}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check">
                    <Copy size={13} />
                  </span>
                  <span>{isZh ? '复制代码块内容' : 'Copy Code Content'}</span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="menu-dropdown-item"
                onClick={() => void handleCopyAsMarkdown()}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check">
                    <Code2 size={13} />
                  </span>
                  <span>{isZh ? '复制为 Markdown' : 'Copy as Markdown'}</span>
                </span>
              </button>

              <div className="menu-dropdown-divider" role="separator" />

              <button
                type="button"
                role="menuitem"
                className="menu-dropdown-item"
                onClick={() => handleIndent('indent')}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check">
                    <IndentIncrease size={13} />
                  </span>
                  <span>{isZh ? '增加缩进' : 'Indent'}</span>
                </span>
                <span className="menu-dropdown-shortcut">Tab</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="menu-dropdown-item"
                onClick={() => handleIndent('outdent')}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check">
                    <IndentDecrease size={13} />
                  </span>
                  <span>{isZh ? '减少缩进' : 'Outdent'}</span>
                </span>
                <span className="menu-dropdown-shortcut">Shift+Tab</span>
              </button>

              <div className="menu-dropdown-divider" role="separator" />

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={showNumbers}
                className="menu-dropdown-item"
                onClick={handleToggleLineNumbers}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check">
                    {showNumbers ? <Check size={13} /> : null}
                  </span>
                  <span>{isZh ? '显示行号' : 'Show Line Numbers'}</span>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="menu-dropdown-item"
                onClick={() => {
                  setContextMenu(null);
                  openLanguagePicker();
                }}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check" />
                  <span>{isZh ? '切换代码语言...' : 'Select Language...'}</span>
                </span>
                <span className="menu-dropdown-shortcut">{currentLang}</span>
              </button>

              <div className="menu-dropdown-divider" role="separator" />

              <button
                type="button"
                role="menuitem"
                className="menu-dropdown-item danger"
                onClick={handleDeleteCodeBlock}
              >
                <span className="menu-dropdown-item-left">
                  <span className="menu-dropdown-check">
                    <Trash2 size={13} />
                  </span>
                  <span>{isZh ? '删除代码块' : 'Delete Code Block'}</span>
                </span>
              </button>
            </div>,
            document.body
          )
        : null}
    </NodeViewWrapper>
  );
};

export interface CodeBlockEnhancedOptions {
  lowlight: typeof lowlightInstance;
  languageClassPrefix: string | null | undefined;
  exitOnTripleEnter: boolean | null | undefined;
  exitOnArrowDown: boolean | null | undefined;
  exitOnArrowUp: boolean | null | undefined;
  defaultLanguage: string | null | undefined;
  enableTabIndentation: boolean | null | undefined;
  tabSize: number | null | undefined;
  HTMLAttributes: Record<string, any>;
  showLineNumbers?: boolean;
  languageCode?: LanguageCode;
}

const BACKTICK_CODE_RE = /^```([a-zA-Z0-9_+#.-]+)?[\s\n]$/;
const TILDE_CODE_RE = /^~~~([a-zA-Z0-9_+#.-]+)?[\s\n]$/;
const ENTER_CODE_RE = /^(?:```|~~~)([a-zA-Z0-9_+#.-]*)\s*$/;

export const CodeBlockEnhanced = CodeBlockLowlight.extend<CodeBlockEnhancedOptions>({
  addOptions() {
    const parentOpts = this.parent?.();
    return {
      languageClassPrefix: parentOpts?.languageClassPrefix ?? 'language-',
      exitOnTripleEnter: parentOpts?.exitOnTripleEnter ?? true,
      exitOnArrowDown: parentOpts?.exitOnArrowDown ?? true,
      exitOnArrowUp: parentOpts?.exitOnArrowUp ?? true,
      HTMLAttributes: parentOpts?.HTMLAttributes ?? {},
      lowlight: lowlightInstance,
      defaultLanguage: null,
      enableTabIndentation: true,
      tabSize: 2,
      showLineNumbers: true,
      languageCode: 'zh-CN' as LanguageCode,
    };
  },

  addAttributes() {
    const parentAttrs = this.parent?.() ?? {};
    return {
      ...parentAttrs,
      language: {
        default: this.options.defaultLanguage ?? null,
        parseHTML: (element: HTMLElement) => {
          const prefix = this.options.languageClassPrefix || 'language-';
          const codeEl = element.querySelector('code');
          const candidates = [
            ...(codeEl ? Array.from(codeEl.classList) : []),
            ...Array.from(element.classList),
          ];
          for (const cls of candidates) {
            if (cls.startsWith(prefix) && cls.length > prefix.length) {
              return cls.slice(prefix.length);
            }
            if (cls.startsWith('lang-') && cls.length > 'lang-'.length) {
              return cls.slice('lang-'.length);
            }
          }
          const attr =
            element.getAttribute('lang') ||
            element.getAttribute('data-lang') ||
            element.getAttribute('data-language') ||
            codeEl?.getAttribute('data-language');
          return attr?.trim() || null;
        },
        rendered: false,
      },
    };
  },

  addInputRules() {
    return [
      textblockTypeInputRule({
        find: (text) => {
          const m = text.match(BACKTICK_CODE_RE);
          if (!m) return null;
          if (m[1] && DIAGRAM_LANGS.has(m[1].toLowerCase())) return null;
          return {
            index: m.index ?? 0,
            text: m[0],
            data: { language: m[1] || null },
          };
        },
        type: this.type,
        getAttributes: (match) => ({
          language:
            (match as RegExpMatchArray & { data?: { language?: string | null } })
              .data?.language ?? null,
        }),
      }),
      textblockTypeInputRule({
        find: (text) => {
          const m = text.match(TILDE_CODE_RE);
          if (!m) return null;
          if (m[1] && DIAGRAM_LANGS.has(m[1].toLowerCase())) return null;
          return {
            index: m.index ?? 0,
            text: m[0],
            data: { language: m[1] || null },
          };
        },
        type: this.type,
        getAttributes: (match) => ({
          language:
            (match as RegExpMatchArray & { data?: { language?: string | null } })
              .data?.language ?? null,
        }),
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const { $from, empty } = selection;
        if (empty && $from.parent.type.name === 'paragraph') {
          const m = $from.parent.textContent.match(ENTER_CODE_RE);
          if (m) {
            const lang = (m[1] || '').trim().toLowerCase();
            if (!DIAGRAM_LANGS.has(lang)) {
              const blockStart = $from.before($from.depth);
              const blockEnd = $from.after($from.depth);
              return editor.commands.command(({ tr }) => {
                const node = this.type.create({ language: lang || null });
                tr.replaceWith(blockStart, blockEnd, node);
                tr.setSelection(TextSelection.create(tr.doc, blockStart + 1)).scrollIntoView();
                return true;
              });
            }
          }
        }
        return this.parent?.().Enter?.({ editor }) ?? false;
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView, {
      contentDOMElementTag: 'code',
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        if (!target) return false;
        return Boolean(
          target.closest(
            '.code-actions, .code-action-btn, .code-copy-btn, .code-lang-pill, .code-lang-select, .menu-dropdown, .code-context-menu'
          )
        );
      },
    });
  },
}).configure({
  lowlight: lowlightInstance,
});

export default CodeBlockEnhanced;
