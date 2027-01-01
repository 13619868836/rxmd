import React, { useEffect, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Link2,
  MessageSquareDashed,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import type { LanguageCode } from '../types/typora';

function getLanguageFromEditor(
  editor: ReactNodeViewProps['editor'],
  fallback: LanguageCode
): LanguageCode {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as { language?: LanguageCode } | undefined;
  return stored?.language ?? fallback;
}

function useEditorLanguage(
  editor: ReactNodeViewProps['editor'],
  fallback: LanguageCode
): LanguageCode {
  const [language, setLanguage] = useState<LanguageCode>(() =>
    getLanguageFromEditor(editor, fallback)
  );
  useEffect(() => {
    const sync = () => {
      const next = getLanguageFromEditor(editor, fallback);
      setLanguage((prev) => (prev === next ? prev : next));
    };
    const onTransaction = ({
      transaction,
    }: {
      transaction: { getMeta: (k: string) => unknown };
    }) => {
      if (transaction.getMeta('typoraPrefsUpdated')) {
        sync();
      }
    };
    sync();
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
    };
  }, [editor, fallback]);
  return language;
}

// ============================================================================
// HTML Comment Block (<!-- ... -->)
// ============================================================================

const HtmlCommentNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const fallbackLang = (extension.options as { languageCode: LanguageCode })
    .languageCode;
  const language = useEditorLanguage(editor, fallbackLang);
  const value = String(node.attrs.value ?? '');
  const [expanded, setExpanded] = useState(false);

  const singleLinePreview = value.replace(/\s+/g, ' ').trim();
  const isZh = language === 'zh-CN';

  return (
    <NodeViewWrapper
      className={`html-comment-block${
        selected ? ' ProseMirror-selectednode' : ''
      }`}
      data-value={value}
      contentEditable={false}
    >
      <div
        className="html-comment-header"
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="html-comment-label">
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <MessageSquareDashed size={13} />
          <span className="html-comment-badge">
            {isZh ? 'HTML 注释' : 'HTML Comment'}
          </span>
          {!expanded && singleLinePreview ? (
            <span className="html-comment-preview">{singleLinePreview}</span>
          ) : null}
        </span>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 22, height: 22 }}
          title={isZh ? '删除注释' : 'Remove comment'}
          onClick={(e) => {
            e.stopPropagation();
            deleteNode();
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>
      {expanded ? (
        <textarea
          className="html-comment-textarea"
          rows={Math.min(10, Math.max(2, value.split('\n').length))}
          value={value}
          spellCheck={false}
          placeholder={isZh ? '注释内容（导出时自动隐藏）' : 'Comment (hidden on export)'}
          onChange={(e) => updateAttributes({ value: e.target.value })}
        />
      ) : null}
    </NodeViewWrapper>
  );
};

export interface ReaderBlockOptions {
  languageCode: LanguageCode;
}

export const HtmlCommentNode = Node.create<ReaderBlockOptions>({
  name: 'htmlComment',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return { languageCode: 'zh-CN' };
  },

  addAttributes() {
    return {
      value: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-value') ?? '',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="html-comment"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'html-comment',
        class: 'html-comment-block',
        'data-value': node.attrs.value,
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(HtmlCommentNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('textarea, button, .html-comment-header'));
      },
      ignoreMutation: () => true,
    });
  },
});

// ============================================================================
// Reference-Style Link Definition Block ([id]: href "title")
// ============================================================================

const LinkDefinitionNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const fallbackLang = (extension.options as { languageCode: LanguageCode })
    .languageCode;
  const language = useEditorLanguage(editor, fallbackLang);
  const id = String(node.attrs.id ?? '');
  const href = String(node.attrs.href ?? '');
  const title = node.attrs.title ? String(node.attrs.title) : '';

  const [editing, setEditing] = useState(false);
  const [draftId, setDraftId] = useState(id);
  const [draftHref, setDraftHref] = useState(href);
  const [draftTitle, setDraftTitle] = useState(title);

  const isZh = language === 'zh-CN';

  const commit = () => {
    const nextId = draftId.trim();
    const nextHref = draftHref.trim();
    if (nextId && nextHref) {
      updateAttributes({
        id: nextId,
        href: nextHref,
        title: draftTitle.trim() || null,
      });
    }
    setEditing(false);
  };

  return (
    <NodeViewWrapper
      className={`link-def-block${selected ? ' ProseMirror-selectednode' : ''}`}
      data-link-def-id={id}
      contentEditable={false}
    >
      {!editing ? (
        <div className="link-def-row">
          <Link2 size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <span className="link-def-id">[{id}]:</span>
          <a
            href={href}
            className="link-def-href"
            target="_blank"
            rel="noopener noreferrer"
            title={href}
            onClick={(e) => {
              if (!e.ctrlKey && !e.metaKey) {
                e.preventDefault();
              }
            }}
          >
            {href}
          </a>
          {title ? <span className="link-def-title">&ldquo;{title}&rdquo;</span> : null}
          <span className="link-def-actions">
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              title={isZh ? '编辑引用定义' : 'Edit link reference'}
              onClick={() => {
                setDraftId(id);
                setDraftHref(href);
                setDraftTitle(title);
                setEditing(true);
              }}
            >
              <Pencil size={11} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              title={isZh ? '删除引用定义' : 'Delete link reference'}
              onClick={() => deleteNode()}
            >
              <Trash2 size={11} />
            </button>
          </span>
        </div>
      ) : (
        <div className="link-def-edit">
          <input
            type="text"
            className="pref-input"
            style={{ width: 110 }}
            value={draftId}
            placeholder="ref"
            onChange={(e) => setDraftId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
          <input
            type="text"
            className="pref-input"
            style={{ flex: 1, minWidth: 160 }}
            value={draftHref}
            placeholder="https://..."
            onChange={(e) => setDraftHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
          <input
            type="text"
            className="pref-input"
            style={{ width: 130 }}
            value={draftTitle}
            placeholder={isZh ? '标题（可选）' : 'Title (optional)'}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
          <button
            type="button"
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            title={isZh ? '确定' : 'Save'}
            onClick={commit}
          >
            <Check size={12} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            title={isZh ? '取消' : 'Cancel'}
            onClick={() => setEditing(false)}
          >
            <X size={12} />
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const LinkDefinitionNode = Node.create<ReaderBlockOptions>({
  name: 'linkDefinition',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return { languageCode: 'zh-CN' };
  },

  addAttributes() {
    return {
      id: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-link-def-id') ?? '',
      },
      href: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-link-def-href') ?? '',
      },
      title: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-link-def-title') || null,
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="link-definition"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'link-definition',
        class: 'link-def-block',
        'data-link-def-id': node.attrs.id,
        'data-link-def-href': node.attrs.href,
        ...(node.attrs.title ? { 'data-link-def-title': node.attrs.title } : {}),
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(LinkDefinitionNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('input, button, a, .link-def-edit'));
      },
      ignoreMutation: () => true,
    });
  },
});

// ============================================================================
// Collapsible <details> / <summary> Block
// ============================================================================

const DetailsBlockNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const fallbackLang = (extension.options as { languageCode: LanguageCode })
    .languageCode;
  const language = useEditorLanguage(editor, fallbackLang);
  const summary = String(node.attrs.summary ?? '');
  const initialOpen = Boolean(node.attrs.open);
  const [isOpen, setIsOpen] = useState<boolean>(initialOpen);
  const [editingSummary, setEditingSummary] = useState(false);
  const [draftSummary, setDraftSummary] = useState(summary);

  useEffect(() => {
    setDraftSummary(summary);
  }, [summary]);

  const isZh = language === 'zh-CN';
  const displaySummary = summary || (isZh ? '详细信息' : 'Details');

  const commitSummary = () => {
    updateAttributes({ summary: draftSummary.trim() });
    setEditingSummary(false);
  };

  return (
    <NodeViewWrapper
      className={`details-block${isOpen ? ' is-open' : ''}${
        selected ? ' ProseMirror-selectednode' : ''
      }`}
      data-details-summary={summary}
      data-details-open={isOpen ? 'true' : 'false'}
    >
      <div
        className="details-block-summary"
        contentEditable={false}
        onClick={() => {
          if (editingSummary) return;
          setIsOpen((prev) => !prev);
        }}
      >
        <span className="details-block-summary-left">
          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          {editingSummary ? (
            <input
              type="text"
              className="pref-input"
              style={{ height: 24, padding: '0 6px', fontSize: 13 }}
              value={draftSummary}
              autoFocus
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraftSummary(e.target.value)}
              onBlur={commitSummary}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitSummary();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraftSummary(summary);
                  setEditingSummary(false);
                }
              }}
            />
          ) : (
            <span
              className="details-block-summary-text"
              onDoubleClick={(e) => {
                e.stopPropagation();
                setDraftSummary(summary);
                setEditingSummary(true);
              }}
            >
              {displaySummary}
            </span>
          )}
        </span>
        <span
          className="details-block-actions"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            title={isZh ? '编辑标题' : 'Edit summary'}
            onClick={() => {
              setDraftSummary(summary);
              setEditingSummary(true);
            }}
          >
            <Pencil size={11} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            title={isZh ? '删除折叠块' : 'Delete details block'}
            onClick={() => deleteNode()}
          >
            <Trash2 size={11} />
          </button>
        </span>
      </div>

      <div
        className="details-block-body"
        style={isOpen ? undefined : { display: 'none' }}
      >
        <NodeViewContent className="details-block-content" />
      </div>
    </NodeViewWrapper>
  );
};

export const DetailsBlockNode = Node.create<ReaderBlockOptions>({
  name: 'detailsBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addOptions() {
    return { languageCode: 'zh-CN' };
  },

  addAttributes() {
    return {
      summary: {
        default: '',
        parseHTML: (el) =>
          el.getAttribute('data-details-summary') ||
          el.querySelector(':scope > summary')?.textContent?.trim() ||
          '',
      },
      open: {
        default: false,
        parseHTML: (el) =>
          el.hasAttribute('open') ||
          el.getAttribute('data-details-open') === 'true',
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'details' },
      { tag: 'div.details-block' },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const attrs = mergeAttributes(HTMLAttributes, {
      ...(node.attrs.open ? { open: '' } : {}),
    });
    const summaryText = String(node.attrs.summary ?? '').trim() || 'Details';
    return ['details', attrs, ['summary', summaryText], 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DetailsBlockNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('input, button, .details-block-summary'));
      },
    });
  },
});
