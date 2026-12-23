import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import katex from 'katex';
import { Check, Code2, Columns2, Copy, Eye, Trash2 } from 'lucide-react';
import { CodeSourceEditor } from '../components/common/CodeSourceEditor';
import type { LanguageCode } from '../types/typora';
import { getMessages } from '../utils/i18n';

function getLanguageFromEditor(
  editor: ReactNodeViewProps['editor'],
  fallback: LanguageCode
): LanguageCode {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as { language?: LanguageCode } | undefined;
  return stored?.language ?? fallback;
}

type MathViewMode = 'preview' | 'split' | 'code';

const MathBlockNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  getPos,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const fallbackLang = (extension.options as { languageCode: LanguageCode })
    .languageCode;
  const latex = String(node.attrs.latex ?? '');

  const [language, setLanguage] = useState<LanguageCode>(() =>
    getLanguageFromEditor(editor, fallbackLang)
  );
  const [viewMode, setViewMode] = useState<MathViewMode>(() =>
    latex.trim() ? 'preview' : 'split'
  );
  const [draft, setDraft] = useState<string>(latex);
  const [focusTrigger, setFocusTrigger] = useState<number>(() =>
    latex.trim() ? 0 : 1
  );
  const [copied, setCopied] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [editorFocused, setEditorFocused] = useState<boolean>(() => editor.isFocused);
  const blockRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastCommittedLatexRef = useRef<string>(latex);

  const t = useMemo(() => getMessages(language), [language]);
  const isEditing = viewMode !== 'preview';
  const hasFocusHighlight = isActive || (selected && editorFocused);
  const toolbarVisible = hasFocusHighlight || isEditing;
  const toolbarTabIndex = toolbarVisible ? 0 : -1;

  useEffect(() => {
    if (latex === lastCommittedLatexRef.current) return;
    lastCommittedLatexRef.current = latex;
    setDraft(latex);
  }, [latex]);

  useEffect(() => {
    const sync = () => {
      const next = getLanguageFromEditor(editor, fallbackLang);
      setLanguage((prev) => (prev === next ? prev : next));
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
  }, [editor, fallbackLang]);

  useEffect(() => {
    const syncFocus = () => {
      setEditorFocused(editor.isFocused);
    };
    syncFocus();
    editor.on('focus', syncFocus);
    editor.on('blur', syncFocus);
    editor.on('selectionUpdate', syncFocus);
    return () => {
      editor.off('focus', syncFocus);
      editor.off('blur', syncFocus);
      editor.off('selectionUpdate', syncFocus);
    };
  }, [editor]);

  useEffect(() => {
    if (!isActive) return;

    const handleOutsideInteract = (e: Event) => {
      const target = e.target as globalThis.Node | null;
      if (!target || !target.isConnected) return;
      if (blockRef.current && !blockRef.current.contains(target)) {
        setIsActive(false);
      }
    };

    document.addEventListener('pointerdown', handleOutsideInteract, true);
    document.addEventListener('mousedown', handleOutsideInteract, true);
    document.addEventListener('click', handleOutsideInteract, true);
    document.addEventListener('focusin', handleOutsideInteract, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteract, true);
      document.removeEventListener('mousedown', handleOutsideInteract, true);
      document.removeEventListener('click', handleOutsideInteract, true);
      document.removeEventListener('focusin', handleOutsideInteract, true);
    };
  }, [isActive]);

  const switchMode = useCallback((nextMode: MathViewMode) => {
    setIsActive(true);
    setViewMode(nextMode);
    if (nextMode !== 'preview') {
      setFocusTrigger((n) => n + 1);
    }
  }, []);

  const rendered = useMemo(() => {
    const source = isEditing ? draft : latex;
    if (!source.trim()) {
      return {
        html: '',
        error: null,
        isEmpty: true,
      };
    }
    try {
      const html = katex.renderToString(source, {
        displayMode: true,
        throwOnError: true,
        strict: 'ignore',
      });
      return { html, error: null, isEmpty: false };
    } catch (err) {
      return {
        html: '',
        error: err instanceof Error ? err.message : 'Invalid LaTeX',
        isEmpty: false,
      };
    }
  }, [draft, isEditing, latex]);

  const commitAndClose = useCallback(
    (moveCursorBelow = false) => {
      lastCommittedLatexRef.current = draft;
      updateAttributes({ latex: draft });
      if (!draft.trim()) {
        deleteNode();
        editor.commands.focus();
        return;
      }
      setIsActive(false);
      setViewMode('preview');
      if (moveCursorBelow) {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos === 'number') {
          const after = pos + node.nodeSize;
          editor
            .chain()
            .command(({ tr }) => {
              if (!tr.doc.nodeAt(after) && editor.schema.nodes.paragraph) {
                tr.insert(after, editor.schema.nodes.paragraph.create());
              }
              const targetPos = Math.min(after + 1, tr.doc.content.size);
              tr.setSelection(Selection.near(tr.doc.resolve(targetPos))).scrollIntoView();
              return true;
            })
            .focus()
            .run();
          return;
        }
        editor.commands.focus();
      }
    },
    [deleteNode, draft, editor, getPos, node.nodeSize, updateAttributes]
  );

  const handleCopyLatex = useCallback(async () => {
    try {
      await navigator.clipboard?.writeText(draft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission errors in headless tests
    }
  }, [draft]);

  const isZh = language === 'zh-CN';

  return (
    <NodeViewWrapper
      ref={blockRef}
      className={`math-block${isEditing ? ' editing' : ''}${
        hasFocusHighlight ? ' is-active' : ''
      }${selected ? ' ProseMirror-selectednode' : ''}`}
      data-mode={viewMode}
      data-editing={isEditing ? 'true' : 'false'}
      data-toolbar-visible={toolbarVisible ? 'true' : 'false'}
      contentEditable={false}
      onPointerDownCapture={() => setIsActive(true)}
      onMouseDownCapture={() => setIsActive(true)}
      onClickCapture={() => setIsActive(true)}
      onFocusCapture={() => setIsActive(true)}
      onDoubleClick={() => {
        if (viewMode === 'preview') {
          switchMode('split');
        }
      }}
    >
      <div
        className="diagram-toolbar math-toolbar"
        aria-hidden={!toolbarVisible}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="diagram-toolbar-group">
          <span className="diagram-badge">$$ LaTeX</span>
        </div>

        <div className="diagram-toolbar-group">
          <div className="diagram-mode-tabs" role="tablist" aria-label={t.diagram.previewLabel}>
            <button
              type="button"
              className={`diagram-mode-btn${viewMode === 'preview' ? ' active' : ''}`}
              tabIndex={toolbarTabIndex}
              title={t.diagram.previewMode}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => switchMode('preview')}
            >
              <Eye size={13} />
              <span>{t.diagram.previewMode}</span>
            </button>
            <button
              type="button"
              className={`diagram-mode-btn${viewMode === 'split' ? ' active' : ''}`}
              tabIndex={toolbarTabIndex}
              title={t.diagram.splitMode}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => switchMode('split')}
            >
              <Columns2 size={13} />
              <span>{t.diagram.splitMode}</span>
            </button>
            <button
              type="button"
              className={`diagram-mode-btn${viewMode === 'code' ? ' active' : ''}`}
              tabIndex={toolbarTabIndex}
              title={t.diagram.editMode}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => switchMode('code')}
            >
              <Code2 size={13} />
              <span>{t.diagram.editMode}</span>
            </button>
          </div>

          <button
            type="button"
            className="diagram-mode-btn"
            tabIndex={toolbarTabIndex}
            title={isZh ? '复制源码' : 'Copy LaTeX'}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => void handleCopyLatex()}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>
              {copied
                ? isZh
                  ? '已复制'
                  : 'Copied'
                : isZh
                  ? '复制'
                  : 'Copy'}
            </span>
          </button>

          <button
            type="button"
            className="diagram-mode-btn"
            tabIndex={toolbarTabIndex}
            title={isZh ? '删除公式块' : 'Delete Math Block'}
            style={{ color: 'var(--danger-color)' }}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => deleteNode()}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <div
        className="math-block-render"
        onMouseDown={(e) => {
          if (isEditing) {
            e.preventDefault();
          }
        }}
        onClick={() => {
          if (viewMode === 'split') {
            textareaRef.current?.focus({ preventScroll: true });
          }
        }}
      >
        {rendered.isEmpty ? (
          <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            {isZh
              ? '点击输入 LaTeX 数学公式...'
              : 'Click to edit LaTeX math block...'}
          </span>
        ) : rendered.error ? (
          <div className="math-error">{rendered.error}</div>
        ) : (
          <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
        )}
      </div>

      {isEditing ? (
        <div
          className="math-edit-drawer"
          onClick={(e) => e.stopPropagation()}
        >
          <CodeSourceEditor
            ref={textareaRef}
            value={draft}
            languageCode={language}
            textareaClassName="math-edit-textarea"
            ariaLabel={isZh ? 'LaTeX 公式源码' : 'LaTeX Math Source'}
            placeholder="\sum_{i=1}^{n} x_i^2"
            minHeight={viewMode === 'code' ? 160 : 88}
            maxHeight={320}
            autoFocus
            focusTrigger={focusTrigger}
            onChange={(next) => {
              lastCommittedLatexRef.current = next;
              setDraft(next);
              updateAttributes({ latex: next });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                commitAndClose(true);
              }
            }}
            footerHint={
              isZh
                ? 'Ctrl+Enter 或 Esc 完成编辑'
                : 'Ctrl+Enter or Esc to finish'
            }
          />
        </div>
      ) : null}
    </NodeViewWrapper>
  );
};

export interface MathBlockOptions {
  languageCode: LanguageCode;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mathBlock: {
      insertMathBlock: (latex?: string) => ReturnType;
    };
  }
}

export const MathBlockNode = Node.create<MathBlockOptions>({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return {
      languageCode: 'zh-CN',
    };
  },

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (element) =>
          element.getAttribute('data-latex') || element.textContent || '',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-block',
        'data-latex': node.attrs.latex,
      }),
    ];
  },

  addCommands() {
    return {
      insertMathBlock:
        (latex = '') =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { latex },
          });
        },
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$(.+)\$\$\s$/,
        handler: ({ state, range, match }) => {
          const $start = state.doc.resolve(range.from);
          const blockStart = $start.before($start.depth);
          const blockEnd = $start.after($start.depth);
          const node = this.type.create({ latex: match[1].trim() });
          state.tr.replaceWith(blockStart, blockEnd, node).scrollIntoView();
        },
      }),
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ state, range }) => {
          const $start = state.doc.resolve(range.from);
          const blockStart = $start.before($start.depth);
          const blockEnd = $start.after($start.depth);
          const node = this.type.create({ latex: '' });
          state.tr.replaceWith(blockStart, blockEnd, node).scrollIntoView();
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    const moveBelowMath = (editor: ReactNodeViewProps['editor']) => {
      const { selection, doc, schema } = editor.state;
      if (!(selection instanceof NodeSelection) || selection.node.type !== this.type) {
        return false;
      }
      const after = selection.to;
      return editor.commands.command(({ tr }) => {
        if (!doc.nodeAt(after)) {
          const para = schema.nodes.paragraph?.create();
          if (!para) return false;
          tr.insert(after, para);
        }
        tr.setSelection(Selection.near(tr.doc.resolve(after + 1))).scrollIntoView();
        return true;
      });
    };

    return {
      ArrowDown: ({ editor }) => moveBelowMath(editor),
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const { $from, empty } = selection;
        if (!empty || $from.parent.type.name !== 'paragraph') {
          return moveBelowMath(editor);
        }
        const text = $from.parent.textContent.trim();
        let latex: string | null = null;
        if (text === '$$') {
          latex = '';
        } else if (text.startsWith('$$') && text.endsWith('$$') && text.length > 4) {
          latex = text.slice(2, -2).trim();
        }
        if (latex === null) return false;

        const blockStart = $from.before($from.depth);
        const blockEnd = $from.after($from.depth);
        return editor.commands.command(({ tr }) => {
          const node = this.type.create({ latex });
          tr.replaceWith(blockStart, blockEnd, node).scrollIntoView();
          return true;
        });
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        if (!target) return false;
        if (
          target.closest(
            'textarea, input, select, button, .math-toolbar, .math-edit-drawer, .code-source-editor'
          )
        ) {
          return true;
        }
        const mathBlock = target.closest('.math-block');
        return mathBlock?.getAttribute('data-editing') === 'true';
      },
      ignoreMutation: () => true,
    });
  },
});

export default MathBlockNode;
