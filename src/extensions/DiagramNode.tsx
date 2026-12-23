import React, { useEffect, useRef, useState } from 'react';
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { MermaidDiagramBlock, DrawCanvasBlock } from '../components/diagrams';
import type { LanguageCode } from '../types/typora';

export interface TyporaRuntimePreferences {
  language: LanguageCode;
  isDarkTheme: boolean;
  showLineNumbers?: boolean;
}

const DEFAULT_DRAW_CODE = JSON.stringify(
  {
    version: 1,
    width: 760,
    height: 340,
    elements: [],
  },
  null,
  2
);

function getRuntimePrefs(
  editor: ReactNodeViewProps['editor'],
  fallbackLang: LanguageCode,
  fallbackDark: boolean
): TyporaRuntimePreferences {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as Partial<TyporaRuntimePreferences> | undefined;
  return {
    language: stored?.language ?? fallbackLang,
    isDarkTheme: stored?.isDarkTheme ?? fallbackDark,
  };
}

const DiagramNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const options = extension.options as {
    languageCode: LanguageCode;
    isDarkTheme: boolean;
  };

  const [prefs, setPrefs] = useState<TyporaRuntimePreferences>(() =>
    getRuntimePrefs(editor, options.languageCode, options.isDarkTheme)
  );
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const autoFocusedOnEmptyRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      const next = getRuntimePrefs(editor, options.languageCode, options.isDarkTheme);
      setPrefs((prev) =>
        prev.language === next.language && prev.isDarkTheme === next.isDarkTheme
          ? prev
          : next
      );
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
  }, [editor, options.languageCode, options.isDarkTheme]);

  const language = String(node.attrs.language || 'mermaid').toLowerCase();
  const code = String(node.attrs.code ?? '');

  useEffect(() => {
    if (autoFocusedOnEmptyRef.current) return;
    autoFocusedOnEmptyRef.current = true;
    if (language === 'draw' || code.trim()) return;
    requestAnimationFrame(() => {
      const ta = wrapperRef.current?.querySelector<HTMLTextAreaElement>(
        'textarea.diagram-code-textarea'
      );
      if (ta && document.activeElement !== ta) {
        ta.focus();
      }
    });
  }, [code, language]);

  const handleWrapperInteractCapture = (e: React.SyntheticEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('textarea, input, select')) {
      return;
    }
    const activeEl =
      typeof document !== 'undefined'
        ? (document.activeElement as HTMLElement | null)
        : null;
    if (
      activeEl &&
      activeEl !== document.body &&
      wrapperRef.current &&
      !wrapperRef.current.contains(activeEl)
    ) {
      activeEl.blur();
    }
  };

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className="typora-diagram-node-view"
      contentEditable={false}
      onPointerDownCapture={handleWrapperInteractCapture}
      onMouseDownCapture={handleWrapperInteractCapture}
      onClickCapture={handleWrapperInteractCapture}
    >
      {language === 'draw' ? (
        <DrawCanvasBlock
          code={code || DEFAULT_DRAW_CODE}
          isDarkTheme={prefs.isDarkTheme}
          languageCode={prefs.language}
          selected={selected}
          onChange={(newJsonCode) => updateAttributes({ code: newJsonCode })}
          onDelete={deleteNode}
        />
      ) : (
        <MermaidDiagramBlock
          code={code}
          language={language}
          isDarkTheme={prefs.isDarkTheme}
          languageCode={prefs.language}
          selected={selected}
          onChange={(newCode) => updateAttributes({ code: newCode })}
          onLanguageChange={(nextLang) => updateAttributes({ language: nextLang })}
          onDelete={deleteNode}
        />
      )}
    </NodeViewWrapper>
  );
};

export interface DiagramNodeOptions {
  languageCode: LanguageCode;
  isDarkTheme: boolean;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    diagramBlock: {
      insertDiagramBlock: (attrs: { language: string; code: string }) => ReturnType;
    };
  }
}

const DIAGRAM_FENCE_RE = /^(?:```|~~~)(mermaid|draw|flow|sequence)[\s\n]$/i;
const DIAGRAM_ENTER_RE = /^(?:```|~~~)(mermaid|draw|flow|sequence)\s*$/i;

export const DiagramNode = Node.create<DiagramNodeOptions>({
  name: 'diagramBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return {
      languageCode: 'zh-CN',
      isDarkTheme: false,
    };
  },

  addAttributes() {
    return {
      language: {
        default: 'mermaid',
        parseHTML: (element) =>
          element.getAttribute('data-language') || 'mermaid',
      },
      code: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-code') || '',
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="diagram-block"]',
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'diagram-block',
        'data-language': node.attrs.language,
        'data-code': node.attrs.code,
      }),
    ];
  },

  addCommands() {
    return {
      insertDiagramBlock:
        (attrs) =>
        ({ commands }) => {
          const language = (attrs.language || 'mermaid').toLowerCase();
          const code =
            attrs.code || (language === 'draw' ? DEFAULT_DRAW_CODE : '');
          return commands.insertContent({
            type: this.name,
            attrs: { language, code },
          });
        },
    };
  },

      addInputRules() {
    return [
      new InputRule({
        find: DIAGRAM_FENCE_RE,
        handler: ({ state, range, match }) => {
          const lang = match[1].toLowerCase();
          const $start = state.doc.resolve(range.from);
          const blockStart = $start.before($start.depth);
          const blockEnd = $start.after($start.depth);
          const node = this.type.create({
            language: lang,
            code: lang === 'draw' ? DEFAULT_DRAW_CODE : '',
          });
          state.tr.replaceWith(blockStart, blockEnd, node).scrollIntoView();
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    const moveBelowDiagram = (editor: ReactNodeViewProps['editor']) => {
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
      ArrowDown: ({ editor }) => moveBelowDiagram(editor),
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        const { $from, empty } = selection;
        if (empty && $from.parent.type.name === 'paragraph') {
          const text = $from.parent.textContent;
          const match = text.match(DIAGRAM_ENTER_RE);
          if (match) {
            const lang = match[1].toLowerCase();
            const blockStart = $from.before($from.depth);
            const blockEnd = $from.after($from.depth);
            return editor.commands.command(({ tr }) => {
              const node = this.type.create({
                language: lang,
                code: lang === 'draw' ? DEFAULT_DRAW_CODE : '',
              });
              tr.replaceWith(blockStart, blockEnd, node).scrollIntoView();
              return true;
            });
          }
        }
        return moveBelowDiagram(editor);
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(DiagramNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        if (!target) return false;
        return Boolean(
          target.closest(
            'textarea, input, select, button, .draw-canvas-stage, .diagram-svg-stage, .diagram-code-pane, .code-source-editor, .diagram-split-editor, .diagram-error-banner, .diagram-toolbar, .draw-toolbar'
          )
        );
      },
      ignoreMutation: () => true,
    });
  },
});

export default DiagramNode;
