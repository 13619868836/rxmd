import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import katex from 'katex';
import { Check, Trash2 } from 'lucide-react';
import type { LanguageCode } from '../types/typora';

function getLanguageFromEditor(
  editor: ReactNodeViewProps['editor'],
  fallback: LanguageCode
): LanguageCode {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as { language?: LanguageCode } | undefined;
  return stored?.language ?? fallback;
}

const InlineMathNodeView: React.FC<ReactNodeViewProps> = ({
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
  const [isEditing, setIsEditing] = useState<boolean>(() => !latex.trim());
  const [draft, setDraft] = useState<string>(latex);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wrapperRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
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
    if (!isEditing) return;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const handleOutsideClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as globalThis.Node)) {
        if (draft.trim()) {
          updateAttributes({ latex: draft });
          setIsEditing(false);
        } else {
          deleteNode();
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [deleteNode, draft, isEditing, updateAttributes]);

  const finishEditing = useCallback(() => {
    if (!draft.trim()) {
      deleteNode();
      editor.commands.focus();
      return;
    }
    updateAttributes({ latex: draft });
    setIsEditing(false);
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos === 'number') {
      const targetPos = Math.min(pos + node.nodeSize, editor.state.doc.content.size);
      editor.chain().setTextSelection(targetPos).focus().run();
    } else {
      editor.commands.focus();
    }
  }, [deleteNode, draft, editor, getPos, node.nodeSize, updateAttributes]);

  const rendered = useMemo(() => {
    const src = isEditing ? draft : latex;
    if (!src.trim()) {
      return { html: '', error: null, empty: true };
    }
    try {
      const html = katex.renderToString(src, {
        displayMode: false,
        throwOnError: true,
        strict: 'ignore',
      });
      return { html, error: null, empty: false };
    } catch (err) {
      return {
        html: '',
        error: err instanceof Error ? err.message : 'Invalid LaTeX',
        empty: false,
      };
    }
  }, [draft, isEditing, latex]);

  return (
    <NodeViewWrapper
      as="span"
      ref={wrapperRef}
      className={`math-inline${isEditing ? ' editing' : ''}${
        selected ? ' ProseMirror-selectednode' : ''
      }`}
      contentEditable={false}
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation();
        setIsEditing(true);
      }}
    >
      {rendered.empty ? (
        <span style={{ color: 'var(--text-muted)', fontSize: '0.9em' }}>$...$</span>
      ) : rendered.error ? (
        <span className="math-error" style={{ padding: '1px 4px', fontSize: 11 }}>
          {rendered.error}
        </span>
      ) : (
        <span dangerouslySetInnerHTML={{ __html: rendered.html }} />
      )}

      {isEditing ? (
        <span
          className="math-inline-popover"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            ref={inputRef}
            className="find-input"
            style={{ paddingRight: 8, minWidth: 165 }}
            value={draft}
            placeholder="E = mc^2"
            onChange={(e) => {
              const next = e.target.value;
              setDraft(next);
              updateAttributes({ latex: next });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault();
                finishEditing();
              }
            }}
          />
          <button
            type="button"
            className="icon-btn"
            title={language === 'zh-CN' ? '确定' : 'Done'}
            onClick={finishEditing}
          >
            <Check size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={language === 'zh-CN' ? '删除' : 'Delete'}
            onClick={() => {
              deleteNode();
              editor.commands.focus();
            }}
          >
            <Trash2 size={13} />
          </button>
        </span>
      ) : null}
    </NodeViewWrapper>
  );
};

export interface InlineMathOptions {
  languageCode: LanguageCode;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    inlineMath: {
      insertInlineMath: (latex?: string) => ReturnType;
    };
  }
}

export const InlineMathNode = Node.create<InlineMathOptions>({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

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
    return [{ tag: 'span[data-type="inline-math"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'inline-math',
        'data-latex': node.attrs.latex,
      }),
    ];
  },

  addCommands() {
    return {
      insertInlineMath:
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
        find: (text) => {
          const match = /\$([^\s$](?:[^$\n]*?[^\s$])?)\$$/.exec(text);
          if (!match) return null;
          const idx = match.index;
          if (idx > 0 && text[idx - 1] === '$') return null;
          let backslashes = 0;
          for (let i = idx - 1; i >= 0 && text[i] === '\\'; i -= 1) backslashes += 1;
          if (backslashes % 2 === 1) return null;
          // Ignore inside an unclosed inline code backtick span
          let openTicks = 0;
          let i = 0;
          while (i < idx) {
            if (text[i] === '`') {
              let run = 0;
              while (i < idx && text[i] === '`') {
                run += 1;
                i += 1;
              }
              if (openTicks === 0) openTicks = run;
              else if (run === openTicks) openTicks = 0;
            } else {
              i += 1;
            }
          }
          if (openTicks > 0) return null;
          // Guard against currency ranges like "$100-$200" or "$100/$200"
          const latex = match[1].trim();
          if (!latex || /^\d[\d,.]*[-–—/~]$/.test(latex)) return null;
          return {
            index: idx,
            text: match[0],
            replaceWith: match[1],
          };
        },
        handler: ({ state, range, match }) => {
          const latex = match[1].trim();
          if (!latex) return;
          const node = this.type.create({ latex });
          state.tr.replaceWith(range.from, range.to, node);
          const afterPos = Math.min(range.from + node.nodeSize, state.tr.doc.content.size);
          state.tr.setSelection(TextSelection.create(state.tr.doc, afterPos));
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(InlineMathNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('input, button, .math-inline-popover'));
      },
      ignoreMutation: () => true,
    });
  },
});

export default InlineMathNode;
