import React, { useEffect, useState } from 'react';
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import type { LanguageCode, OutlineItem } from '../types/typora';
import { getHeadingPlainText, slugifyHeading } from '../utils/documentStats';
import { getMessages } from '../utils/i18n';

function extractHeadingsFromEditor(
  editor: ReactNodeViewProps['editor']
): OutlineItem[] {
  const items: OutlineItem[] = [];
  const slugCounts = new Map<string, number>();

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Math.min(6, Math.max(1, Number(node.attrs.level || 1))) as
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6;
      const text = getHeadingPlainText(node);
      if (!text) return;

      const baseSlug = slugifyHeading(text);
      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;

      items.push({
        id: slug,
        level,
        text,
        slug,
        pos,
      });
    }
  });

  return items;
}

function getLanguageFromEditor(
  editor: ReactNodeViewProps['editor'],
  fallback: LanguageCode
): LanguageCode {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as { language?: LanguageCode } | undefined;
  return stored?.language ?? fallback;
}

const TocNodeView: React.FC<ReactNodeViewProps> = ({
  editor,
  selected,
  extension,
}) => {
  const fallbackLang = (extension.options as { languageCode: LanguageCode })
    .languageCode;
  const [headings, setHeadings] = useState<OutlineItem[]>(() =>
    extractHeadingsFromEditor(editor)
  );
  const [language, setLanguage] = useState<LanguageCode>(() =>
    getLanguageFromEditor(editor, fallbackLang)
  );

  useEffect(() => {
    const syncHeadings = () => {
      const nextHeadings = extractHeadingsFromEditor(editor);
      setHeadings((prev) => {
        if (
          prev.length === nextHeadings.length &&
          prev.every(
            (p, idx) =>
              p.id === nextHeadings[idx].id &&
              p.level === nextHeadings[idx].level &&
              p.text === nextHeadings[idx].text &&
              p.pos === nextHeadings[idx].pos
          )
        ) {
          return prev;
        }
        return nextHeadings;
      });
    };
    const syncLang = () => {
      const nextLang = getLanguageFromEditor(editor, fallbackLang);
      setLanguage((prev) => (prev === nextLang ? prev : nextLang));
    };
    const onTransaction = ({
      transaction,
    }: {
      transaction: { docChanged?: boolean; getMeta: (k: string) => unknown };
    }) => {
      if (transaction.docChanged) {
        syncHeadings();
      }
      if (transaction.getMeta('typoraPrefsUpdated')) {
        syncLang();
      }
    };
    syncHeadings();
    syncLang();
    editor.on('update', syncHeadings);
    editor.on('selectionUpdate', syncHeadings);
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('update', syncHeadings);
      editor.off('selectionUpdate', syncHeadings);
      editor.off('transaction', onTransaction);
    };
  }, [editor, fallbackLang]);

  const msg = getMessages(language);

  const handleJump = (item: OutlineItem) => {
    if (typeof item.pos !== 'number') return;
    const domInfo = editor.view.domAtPos(Math.min(item.pos + 1, editor.state.doc.content.size));
    const el =
      domInfo.node instanceof HTMLElement
        ? domInfo.node
        : domInfo.node.parentElement;
    const headingEl = el?.closest('h1, h2, h3, h4, h5, h6') ?? el;
    headingEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <NodeViewWrapper
      className={`toc-block${selected ? ' ProseMirror-selectednode' : ''}`}
      contentEditable={false}
    >
      <div className="toc-block-title">{msg.outline.tocTitle}</div>
      {headings.length === 0 ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          {msg.outline.empty}
        </div>
      ) : (
        <ul className="toc-block-list">
          {headings.map((item) => (
            <li
              key={item.id}
              style={{ paddingLeft: `${(item.level - 1) * 16}px` }}
            >
              <a
                href={`#${item.slug}`}
                className="toc-block-link"
                onClick={(e) => {
                  e.preventDefault();
                  handleJump(item);
                }}
              >
                {item.text}
              </a>
            </li>
          ))}
        </ul>
      )}
    </NodeViewWrapper>
  );
};

export interface TocOptions {
  languageCode: LanguageCode;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tocBlock: {
      insertToc: () => ReturnType;
    };
  }
}

export const TocNode = Node.create<TocOptions>({
  name: 'tocBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return {
      languageCode: 'zh-CN',
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="toc-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'toc-block' })];
  },

  addCommands() {
    return {
      insertToc:
        () =>
        ({ commands }) => {
          return commands.insertContent({ type: this.name });
        },
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\[TOC\]\s$/i,
        handler: ({ state, range }) => {
          const $start = state.doc.resolve(range.from);
          const blockStart = $start.before($start.depth);
          const blockEnd = $start.after($start.depth);
          state.tr
            .replaceWith(blockStart, blockEnd, this.type.create())
            .scrollIntoView();
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const { $from, empty } = selection;
        if (!empty || $from.parent.type.name !== 'paragraph') return false;
        if ($from.parent.textContent.trim().toUpperCase() !== '[TOC]') {
          return false;
        }
        const blockStart = $from.before($from.depth);
        const blockEnd = $from.after($from.depth);
        return editor.commands.command(({ tr }) => {
          tr.replaceWith(blockStart, blockEnd, this.type.create()).scrollIntoView();
          return true;
        });
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(TocNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('a, button'));
      },
      ignoreMutation: () => true,
    });
  },
});

export default TocNode;
