import React, { useEffect, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import type { LanguageCode } from '../types/typora';

function getLanguageFromEditor(
  editor: ReactNodeViewProps['editor'],
  fallback: LanguageCode
): LanguageCode {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as { language?: LanguageCode } | undefined;
  return stored?.language ?? fallback;
}

const FrontmatterNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const fallbackLang = (extension.options as { languageCode: LanguageCode })
    .languageCode;
  const value = String(node.attrs.value ?? '');

  const [collapsed, setCollapsed] = useState(false);
  const [language, setLanguage] = useState<LanguageCode>(() =>
    getLanguageFromEditor(editor, fallbackLang)
  );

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

  const lineCount = Math.max(2, value.split('\n').length);

  return (
    <NodeViewWrapper
      className={`frontmatter-block${
        selected ? ' ProseMirror-selectednode' : ''
      }`}
      contentEditable={false}
    >
      <div
        className="frontmatter-header"
        onClick={() => setCollapsed((prev) => !prev)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          <span>YAML Front Matter</span>
        </span>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 22, height: 22 }}
          title={language === 'zh-CN' ? '删除 Front Matter' : 'Remove Front Matter'}
          onClick={(e) => {
            e.stopPropagation();
            deleteNode();
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>

      {!collapsed ? (
        <textarea
          className="frontmatter-textarea"
          rows={Math.min(12, lineCount)}
          value={value}
          spellCheck={false}
          placeholder="title: Document Title&#10;author: Author Name"
          onChange={(e) => updateAttributes({ value: e.target.value })}
        />
      ) : null}
    </NodeViewWrapper>
  );
};

export interface FrontmatterOptions {
  languageCode: LanguageCode;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    frontmatter: {
      insertFrontmatter: (value?: string) => ReturnType;
    };
  }
}

export const FrontmatterNode = Node.create<FrontmatterOptions>({
  name: 'frontmatter',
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
      value: {
        default: '',
        parseHTML: (element) =>
          element.getAttribute('data-value') || element.textContent || '',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="frontmatter"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'frontmatter',
        'data-value': node.attrs.value,
      }),
    ];
  },

  addCommands() {
    return {
      insertFrontmatter:
        (value = 'title: Untitled\ndate: ' + new Date().toISOString().slice(0, 10)) =>
        ({ editor, commands }) => {
          // Check if frontmatter already exists at top
          const first = editor.state.doc.firstChild;
          if (first?.type.name === this.name) {
            return false;
          }
          return commands.insertContentAt(0, {
            type: this.name,
            attrs: { value },
          });
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(FrontmatterNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('textarea, button, .frontmatter-header'));
      },
      ignoreMutation: () => true,
    });
  },
});

export default FrontmatterNode;
