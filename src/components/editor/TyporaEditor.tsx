import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Extension,
  InputRule,
  Node as TiptapNode,
  createChainableState,
  createDocument,
  getExtensionField,
  getMarksBetween,
  getSchemaTypeByName,
  getTextContentFromNodes,
  isExtensionRulesEnabled,
  isRegExp,
  mergeAttributes,
  sortExtensions,
  type Editor,
  type ExtendedRegExpMatchArray,
  type Extensions,
} from '@tiptap/core';
import { Fragment, type MarkType, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { sinkListItem } from '@tiptap/pm/schema-list';
import {
  EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import {
  EditorContent,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type ReactNodeViewProps,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Code2,
  GitBranch,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListTree,
  PenTool,
  Sigma,
  Table as TableIcon,
  FileCode2,
} from 'lucide-react';
import {
  THEME_OPTIONS,
  type AppPreferences,
  type DocumentStats,
  type EditorCursorSnapshot,
  type FindState,
  type MenuAction,
  type OutlineItem,
  type RestoreCursorRequest,
} from '../../types/typora';
import {
  DIAGRAM_TEMPLATES,
  getDefaultStarterDrawScene,
  getDiagramTemplateById,
} from '../diagrams';
import { DiagramNode } from '../../extensions/DiagramNode';
import { MathBlockNode } from '../../extensions/MathBlockNode';
import { InlineMathNode } from '../../extensions/InlineMathNode';
import { FrontmatterNode } from '../../extensions/FrontmatterNode';
import { TocNode } from '../../extensions/TocNode';
import {
  DetailsBlockNode,
  HtmlCommentNode,
  LinkDefinitionNode,
} from '../../extensions/ReaderBlocks';
import { CodeBlockEnhanced } from '../../extensions/CodeBlockEnhanced';
import { ImageNode } from '../../extensions/ImageNode';
import {
  docToMarkdownPreservingSource,
  getMarkdownOffsetForPmPos,
  getPmPosForMarkdownOffset,
  lfOffsetToRawOffset,
  markdownToDoc,
  matchAlertMarkerLine,
  normalizeAlertType,
  offsetToLineColumn,
  parseSourceDocument,
  type ParsedSourceDocument,
} from '../../utils/markdownCodec';
import {
  createTyporaClipboardSerializer,
  finalizeClipboardWrapperHtml,
  getClipboardImageFiles,
  hasRichClipboardHtml,
  insertPlainText,
  normalizePastedHtml,
  serializeSelectionToMarkdown,
  serializeSliceToPlainText,
  shouldPreferClipboardImageFile,
  writeClipboardText,
} from '../../utils/clipboardUtils';
import {
  computeDocumentStats,
  findMatchingOutlineHeading,
  getHeadingPlainText,
  normalizeAnchorFragment,
  slugifyHeading,
} from '../../utils/documentStats';
import {
  buildSearchRegex,
  expandRegexReplacement,
} from '../../utils/searchUtils';
export { expandRegexReplacement };
import { TableFloatingToolbar } from './TableFloatingToolbar';

export interface TyporaEditorRef {
  applyMenuAction: (action: MenuAction, payload?: unknown) => void;
  insertMarkdownBlock: (markdownSnippet: string) => void;
  insertDiagramTemplate: (language: string, code: string) => void;
  insertTable: (rows: number, cols: number) => void;
  scrollToHeading: (slugOrId: string) => void;
  getExportBodyHtml: () => string;
  getCursorSnapshot: () => EditorCursorSnapshot | null;
  focus: () => void;
  findNext?: () => void;
  findPrevious?: () => void;
  replaceCurrent?: () => void;
  replaceAll?: () => void;
}

export interface ScrollToAnchorRequest {
  docKey: string;
  anchor: string;
  seq: number;
}

export interface TyporaEditorProps {
  markdown: string;
  docKey: string;
  documentPath?: string | null;
  isVisible?: boolean;
  preferences: AppPreferences;
  onChange: (markdown: string) => void;
  onStatsChange?: (stats: DocumentStats) => void;
  onOutlineChange?: (outline: OutlineItem[]) => void;
  onCursorChange?: (line: number, column: number) => void;
  onOpenDiagramGallery?: () => void;
  onSaveAssetImage?: (file: File) => Promise<string | null>;
  onOpenLink?: (href: string) => void | Promise<void>;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', message: string) => void;
  scrollToAnchorRequest?: ScrollToAnchorRequest | null;
  restoreCursorRequest?: RestoreCursorRequest | null;
  findState?: FindState;
  onFindMatchesChange?: (total: number, current: number) => void;
}

export interface DocMatchRange {
  from: number;
  to: number;
  kind: 'text' | 'atom';
  nodePos?: number;
  nodeSize?: number;
  attrName?: 'code' | 'latex' | 'value';
  attrStart?: number;
  attrEnd?: number;
  execResult: RegExpExecArray;
}

const FIND_PLUGIN_KEY = new PluginKey('typoraFindHighlight');
const FOCUS_PLUGIN_KEY = new PluginKey('typoraFocusHighlight');
const HEADING_SLUG_PLUGIN_KEY = new PluginKey('typoraHeadingSlug');

// ============================================================================
// Footnote Extensions (inline [^id] ref + [^id]: definition block)
// ============================================================================

const FootnoteRefView: React.FC<ReactNodeViewProps> = ({ node, selected }) => {
  const id = String(node.attrs.id ?? '1');
  const jumpToDef = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = document.querySelector(
      `[data-footnote-id="${CSS.escape(id)}"]`
    );
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  return (
    <NodeViewWrapper
      as="sup"
      className={`footnote-ref${selected ? ' ProseMirror-selectednode' : ''}`}
      contentEditable={false}
    >
      <a
        href={`#fn-${id}`}
        className="footnote-ref"
        onClick={jumpToDef}
      >
        [{id}]
      </a>
    </NodeViewWrapper>
  );
};

export const FootnoteRefNode = TiptapNode.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      id: {
        default: '1',
        parseHTML: (el) => el.getAttribute('data-footnote-ref') || '1',
      },
    };
  },
  parseHTML() {
    return [{ tag: 'sup[data-footnote-ref]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'sup',
      mergeAttributes(HTMLAttributes, {
        'data-footnote-ref': node.attrs.id,
        class: 'footnote-ref',
      }),
      `[${node.attrs.id}]`,
    ];
  },
  addInputRules() {
    return [
      new InputRule({
        find: (text) => {
          const match = /\[\^([A-Za-z0-9_-]+)\]$/.exec(text);
          if (!match) return null;
          const idx = match.index;
          // Require text before [^id] so typing "[^1]: " at line start is not intercepted.
          if (idx === 0 || !text.slice(0, idx).trim()) return null;
          if (isEscapedAt(text, idx)) return null;
          if (isInsideUnclosedCodeSpan(text, idx)) return null;
          return { index: idx, text: match[0], replaceWith: match[1] };
        },
        handler: ({ state, range, match }) => {
          const id = match[1];
          if (!id) return;
          const node = this.type.create({ id });
          state.tr.replaceWith(range.from, range.to, node);
          const afterPos = Math.min(range.from + node.nodeSize, state.tr.doc.content.size);
          state.tr.setSelection(TextSelection.create(state.tr.doc, afterPos));
        },
      }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(FootnoteRefView);
  },
});

const FootnoteDefView: React.FC<ReactNodeViewProps> = ({ node, selected }) => {
  const id = String(node.attrs.id ?? '1');
  return (
    <NodeViewWrapper
      id={`fn-${id}`}
      className={`footnote-block${selected ? ' ProseMirror-selectednode' : ''}`}
      data-footnote-id={id}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span
          contentEditable={false}
          style={{
            fontFamily: 'var(--doc-mono-font)',
            fontWeight: 600,
            color: 'var(--accent-color)',
            userSelect: 'none',
            flexShrink: 0,
          }}
        >
          [^{id}]:
        </span>
        <NodeViewContent<'span'> as="span" style={{ flex: 1, minWidth: 0 }} />
      </div>
    </NodeViewWrapper>
  );
};

export const FootnoteDefinitionNode = TiptapNode.create({
  name: 'footnoteDefinition',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return {
      id: {
        default: '1',
        parseHTML: (el) => el.getAttribute('data-footnote-id') || '1',
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-footnote-id]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        id: `fn-${node.attrs.id}`,
        class: 'footnote-block',
        'data-footnote-id': node.attrs.id,
      }),
      0,
    ];
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^\[\^([A-Za-z0-9_-]+)\]:\s$/,
        handler: ({ state, range, match }) => {
          const id = match[1];
          if (!id) return;
          const $start = state.doc.resolve(range.from);
          const blockStart = $start.before($start.depth);
          const blockEnd = $start.after($start.depth);
          const node = this.type.create({ id });
          state.tr.replaceWith(blockStart, blockEnd, node);
          const insidePos = Math.min(blockStart + 1, state.tr.doc.content.size);
          state.tr.setSelection(TextSelection.create(state.tr.doc, insidePos));
        },
      }),
    ];
  },
  addNodeView() {
    return ReactNodeViewRenderer(FootnoteDefView, {
      contentDOMElementTag: 'span',
    });
  },
});

// ============================================================================
// Focus Mode Highlight + Sub/Sup Input Rules + Find Highlight Plugins
// ============================================================================

const FocusHighlightExtension = Extension.create({
  name: 'typoraFocusHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: FOCUS_PLUGIN_KEY,
        props: {
          decorations: ({ doc, selection }) => {
            const { anchor } = selection;
            const decorations: Decoration[] = [];
            let currentLevel = 0;
            doc.descendants((node, pos) => {
              if (node.isText) return false;
              if (!(anchor >= pos && anchor <= pos + node.nodeSize)) {
                return false;
              }
              currentLevel += 1;
              if (currentLevel === 1) {
                decorations.push(
                  Decoration.node(pos, pos + node.nodeSize, {
                    class: 'has-focus',
                  })
                );
                return false;
              }
              return false;
            });
            return DecorationSet.create(doc, decorations);
          },
        },
      }),
    ];
  },
});

function buildHeadingSlugDecorations(doc: PMNode): DecorationSet {
  const outline = extractOutlineFromDoc(doc);
  if (outline.length === 0) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  for (const item of outline) {
    if (typeof item.pos !== 'number') continue;
    const node = doc.nodeAt(item.pos);
    if (!node || node.type.name !== 'heading') continue;
    decorations.push(
      Decoration.node(item.pos, item.pos + node.nodeSize, {
        id: item.slug,
      })
    );
  }
  return DecorationSet.create(doc, decorations);
}

const HeadingSlugExtension = Extension.create({
  name: 'typoraHeadingSlug',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: HEADING_SLUG_PLUGIN_KEY,
        state: {
          init: (_config, state) => buildHeadingSlugDecorations(state.doc),
          apply: (tr, value) =>
            tr.docChanged
              ? buildHeadingSlugDecorations(tr.doc)
              : value.map(tr.mapping, tr.doc),
        },
        props: {
          decorations: (state) => HEADING_SLUG_PLUGIN_KEY.getState(state),
        },
      }),
    ];
  },
});

// ============================================================================
// Inline Markdown Input Rules (CJK-adjacent, Escape-safe, Non-trapping) & IME Flush
// ============================================================================

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function isInsideUnclosedCodeSpan(text: string, matchIndex: number): boolean {
  let openLen = 0;
  let i = 0;
  while (i < matchIndex) {
    if (text[i] !== '`') {
      i += 1;
      continue;
    }
    if (openLen === 0 && isEscapedAt(text, i)) {
      i += 1;
      continue;
    }
    let run = 0;
    while (i < matchIndex && text[i] === '`') {
      run += 1;
      i += 1;
    }
    if (openLen === 0) openLen = run;
    else if (run === openLen) openLen = 0;
  }
  return openLen > 0;
}

function createDelimiterMarkInputRule(config: {
  markType: MarkType;
  extraMarkTypes?: MarkType[];
  openLength?: number;
  closeLength?: number;
  allowInsideCode?: boolean;
  find: (text: string) => {
    index: number;
    text: string;
    replaceWith: string;
    data?: { openLen?: number; closeLen?: number };
  } | null;
}): InputRule {
  return new InputRule({
    find: config.find,
    handler: ({ state, range, match }) => {
      const data = (
        match as RegExpMatchArray & {
          data?: { openLen?: number; closeLen?: number };
        }
      ).data;
      const openLen = data?.openLen ?? config.openLength ?? 1;
      const closeLen = data?.closeLen ?? config.closeLength ?? openLen;
      const contentFrom = range.from + openLen;
      const contentTo = range.to - closeLen;
      if (contentTo <= contentFrom) return null;

      const targetMarks = [config.markType, ...(config.extraMarkTypes ?? [])];
      const existingMarks = getMarksBetween(range.from, range.to, state.doc);
      const hasConflictingMark = existingMarks.some(
        (item) =>
          item.to > contentFrom &&
          targetMarks.some(
            (target) =>
              item.mark.type !== target && item.mark.type.excludes(target)
          )
      );
      if (hasConflictingMark) return null;

      const { tr } = state;
      tr.delete(contentTo, range.to);
      tr.delete(range.from, contentFrom);
      const markEnd = range.from + (contentTo - contentFrom);
      for (const markType of targetMarks) {
        tr.addMark(range.from, markEnd, markType.create());
      }
      for (const markType of targetMarks) {
        tr.removeStoredMark(markType);
      }
    },
  });
}

function createCodeInputRules(codeType: MarkType): InputRule[] {
  return [
    createDelimiterMarkInputRule({
      markType: codeType,
      allowInsideCode: true,
      find: (text) => {
        const multi = /(`{2,})([\s\S]+?)\1(?!`)$/.exec(text);
        if (multi) {
          const idx = multi.index;
          const tickLen = multi[1].length;
          const inner = multi[2];
          if (
            (idx === 0 || (text[idx - 1] !== '`' && !isEscapedAt(text, idx))) &&
            !/^`+$/.test(inner) &&
            !inner.includes('\n')
          ) {
            return {
              index: idx,
              text: multi[0],
              replaceWith: inner,
              data: { openLen: tickLen, closeLen: tickLen },
            };
          }
        }
        const single = /`([^`\n]+)`(?!`)$/.exec(text);
        if (!single) return null;
        const idx = single.index;
        if (idx > 0 && (text[idx - 1] === '`' || isEscapedAt(text, idx))) {
          return null;
        }
        return {
          index: idx,
          text: single[0],
          replaceWith: single[1],
          data: { openLen: 1, closeLen: 1 },
        };
      },
    }),
  ];
}

function createBoldInputRules(boldType: MarkType): InputRule[] {
  return [
    createDelimiterMarkInputRule({
      markType: boldType,
      openLength: 2,
      closeLength: 2,
      find: (text) => {
        const match = /\*\*(?=\S)([^*]+?)(?<=\S)\*\*$/.exec(text);
        if (!match) return null;
        const idx = match.index;
        if (idx > 0 && (text[idx - 1] === '*' || isEscapedAt(text, idx))) {
          return null;
        }
        if (isInsideUnclosedCodeSpan(text, idx)) return null;
        return { index: idx, text: match[0], replaceWith: match[1] };
      },
    }),
    createDelimiterMarkInputRule({
      markType: boldType,
      openLength: 2,
      closeLength: 2,
      find: (text) => {
        const match = /__(?=\S)([^_]+?)(?<=\S)__$/.exec(text);
        if (!match) return null;
        const idx = match.index;
        if (
          idx > 0 &&
          (/[A-Za-z0-9_]/.test(text[idx - 1]) || isEscapedAt(text, idx))
        ) {
          return null;
        }
        if (isInsideUnclosedCodeSpan(text, idx)) return null;
        return { index: idx, text: match[0], replaceWith: match[1] };
      },
    }),
  ];
}

function createItalicInputRules(italicType: MarkType): InputRule[] {
  return [
    createDelimiterMarkInputRule({
      markType: italicType,
      openLength: 1,
      closeLength: 1,
      find: (text) => {
        const match = /\*(?=\S)([^*]+?)(?<=\S)\*$/.exec(text);
        if (!match) return null;
        const idx = match.index;
        if (idx > 0 && (text[idx - 1] === '*' || isEscapedAt(text, idx))) {
          return null;
        }
        if (isInsideUnclosedCodeSpan(text, idx)) return null;
        return { index: idx, text: match[0], replaceWith: match[1] };
      },
    }),
    createDelimiterMarkInputRule({
      markType: italicType,
      openLength: 1,
      closeLength: 1,
      find: (text) => {
        const match = /_(?=\S)([^_]+?)(?<=\S)_$/.exec(text);
        if (!match) return null;
        const idx = match.index;
        if (
          idx > 0 &&
          (/[A-Za-z0-9_]/.test(text[idx - 1]) || isEscapedAt(text, idx))
        ) {
          return null;
        }
        if (isInsideUnclosedCodeSpan(text, idx)) return null;
        return { index: idx, text: match[0], replaceWith: match[1] };
      },
    }),
  ];
}

const TyporaTripleEmphasisInputRules = Extension.create({
  name: 'typoraTripleEmphasisInputRules',
  priority: 120,
  addInputRules() {
    const boldType = this.editor.schema.marks.bold;
    const italicType = this.editor.schema.marks.italic;
    if (!boldType || !italicType) return [];
    return [
      createDelimiterMarkInputRule({
        markType: boldType,
        extraMarkTypes: [italicType],
        openLength: 3,
        closeLength: 3,
        find: (text) => {
          const match = /\*\*\*(?=\S)([^*]+?)(?<=\S)\*\*\*$/.exec(text);
          if (!match) return null;
          const idx = match.index;
          if (idx > 0 && (text[idx - 1] === '*' || isEscapedAt(text, idx))) {
            return null;
          }
          if (isInsideUnclosedCodeSpan(text, idx)) return null;
          return { index: idx, text: match[0], replaceWith: match[1] };
        },
      }),
      createDelimiterMarkInputRule({
        markType: boldType,
        extraMarkTypes: [italicType],
        openLength: 3,
        closeLength: 3,
        find: (text) => {
          const match = /___(?=\S)([^_]+?)(?<=\S)___$/.exec(text);
          if (!match) return null;
          const idx = match.index;
          if (
            idx > 0 &&
            (/[A-Za-z0-9_]/.test(text[idx - 1]) || isEscapedAt(text, idx))
          ) {
            return null;
          }
          if (isInsideUnclosedCodeSpan(text, idx)) return null;
          return { index: idx, text: match[0], replaceWith: match[1] };
        },
      }),
    ];
  },
});

const TyporaSubSupInputRules = Extension.create({
  name: 'typoraSubSupInputRules',
  addInputRules() {
    const rules: InputRule[] = [];
    const subType = this.editor.schema.marks.subscript;
    const supType = this.editor.schema.marks.superscript;

    if (subType) {
      rules.push(
        createDelimiterMarkInputRule({
          markType: subType,
          openLength: 1,
          closeLength: 1,
          find: (text) => {
            const match = /~([^\s~]+)~$/.exec(text);
            if (!match) return null;
            const idx = match.index;
            if (idx > 0 && (text[idx - 1] === '~' || isEscapedAt(text, idx))) {
              return null;
            }
            if (isInsideUnclosedCodeSpan(text, idx)) return null;
            if (match[1].includes('/')) return null;
            const before = text.slice(0, idx);
            if (/https?:\/\/\S*$/i.test(before)) return null;
            if (idx > 0 && /\d/.test(text[idx - 1]) && /^\d+$/.test(match[1])) {
              return null;
            }
            return { index: idx, text: match[0], replaceWith: match[1] };
          },
        })
      );
    }

    if (supType) {
      rules.push(
        createDelimiterMarkInputRule({
          markType: supType,
          openLength: 1,
          closeLength: 1,
          find: (text) => {
            const match = /\^([^\s^]+)\^$/.exec(text);
            if (!match) return null;
            const idx = match.index;
            if (idx > 0 && (text[idx - 1] === '^' || isEscapedAt(text, idx))) {
              return null;
            }
            if (isInsideUnclosedCodeSpan(text, idx)) return null;
            if (/https?:\/\/\S*$/i.test(text.slice(0, idx))) return null;
            return { index: idx, text: match[0], replaceWith: match[1] };
          },
        })
      );
    }

    return rules;
  },
});

// ============================================================================
// Nested Lists, Indented List Prefix Input Rules & Task Item Support
// ============================================================================

type TyporaListKind = 'bullet' | 'ordered' | 'task';

function countIndentSpaces(prefix: string): number {
  let width = 0;
  for (let i = 0; i < prefix.length; i += 1) {
    width += prefix[i] === '\t' ? 2 : 1;
  }
  return width;
}

function getInnermostListItemDepth(
  state: EditorState
): { depth: number; name: 'listItem' | 'taskItem' } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d -= 1) {
    const name = $from.node(d).type.name;
    if (name === 'listItem' || name === 'taskItem') {
      return { depth: d, name };
    }
  }
  return null;
}

function isListNodeType(node: PMNode | null | undefined): boolean {
  if (!node) return false;
  const name = node.type.name;
  return name === 'bulletList' || name === 'orderedList' || name === 'taskList';
}

function nestParagraphIntoPrecedingList(
  state: EditorState,
  rangeFrom: number,
  kind: TyporaListKind,
  indentWidth: number,
  checked = false,
  orderedStart = 1
): boolean {
  // Sync createChainableState with inputTransaction / prior steps
  void state.tr;
  const { doc, schema } = state;
  const $from = doc.resolve(rangeFrom);
  if ($from.depth < 1 || rangeFrom !== $from.start()) return false;

  const parentDepth = $from.depth - 1;
  const indexInParent = $from.index(parentDepth);
  if (indexInParent === 0) return false;

  const prevList = $from.node(parentDepth).child(indexInParent - 1);
  if (!isListNodeType(prevList)) return false;

  const targetListTypeName =
    kind === 'task'
      ? 'taskList'
      : kind === 'ordered'
      ? 'orderedList'
      : 'bulletList';
  const targetListType = schema.nodes[targetListTypeName];
  const targetItemType =
    kind === 'task' ? schema.nodes.taskItem : schema.nodes.listItem;
  const paraType = schema.nodes.paragraph;
  if (!targetListType || !targetItemType || !paraType) return false;

  const paraBefore = $from.before($from.depth);
  const paraAfter = $from.after($from.depth);
  const prevListStart = paraBefore - prevList.nodeSize;

  const targetSubLevels = Math.max(1, Math.floor(indentWidth / 2));
  let curList: PMNode = prevList;
  let curListPos = prevListStart;
  let insertPos: number | null = null;
  let wrapInNewList = true;

  for (let level = 1; level <= targetSubLevels; level += 1) {
    const lastItem = curList.lastChild;
    if (!lastItem) break;
    const lastItemPos =
      curListPos + 1 + curList.content.size - lastItem.nodeSize;
    const lastItemEnd = lastItemPos + lastItem.nodeSize;
    const lastChild = lastItem.lastChild;

    if (isListNodeType(lastChild) && lastChild) {
      const subListPos = lastItemEnd - 1 - lastChild.nodeSize;
      const subListEnd = lastItemEnd - 1;
      if (level === targetSubLevels) {
        if (lastChild.type.name === targetListTypeName) {
          insertPos = subListEnd - 1;
          wrapInNewList = false;
        } else {
          insertPos = subListEnd;
          wrapInNewList = true;
        }
        break;
      }
      curList = lastChild;
      curListPos = subListPos;
    } else {
      insertPos = lastItemEnd - 1;
      wrapInNewList = true;
      break;
    }
  }

  if (insertPos === null) return false;

  const newItem =
    kind === 'task'
      ? targetItemType.create({ checked }, paraType.create())
      : targetItemType.create(null, paraType.create());
  const nodeToInsert = wrapInNewList
    ? targetListType.create(
        kind === 'ordered' ? { start: orderedStart } : null,
        newItem
      )
    : newItem;

  const { tr } = state;
  tr.delete(paraBefore, paraAfter);
  tr.insert(insertPos, nodeToInsert);
  const cursorOffset = wrapInNewList ? 3 : 2;
  tr.setSelection(TextSelection.create(tr.doc, insertPos + cursorOffset));
  tr.scrollIntoView();
  return true;
}

function convertCurrentListItemKind(
  state: EditorState,
  targetKind: TyporaListKind,
  checked = false,
  orderedStart = 1
): boolean {
  void state.tr;
  const info = getInnermostListItemDepth(state);
  if (!info) return false;

  const { schema } = state;
  const { $from } = state.selection;
  const itemPos = $from.before(info.depth);
  const itemNode = $from.node(info.depth);
  const listDepth = info.depth - 1;
  if (listDepth < 0) return false;

  const enclosingList = $from.node(listDepth);
  if (!isListNodeType(enclosingList)) return false;

  const targetListTypeName =
    targetKind === 'task'
      ? 'taskList'
      : targetKind === 'ordered'
      ? 'orderedList'
      : 'bulletList';

  if (enclosingList.type.name === targetListTypeName) {
    if (targetKind === 'task') {
      state.tr.setNodeMarkup(itemPos, undefined, {
        ...itemNode.attrs,
        checked,
      });
    }
    return true;
  }

  const targetListType = schema.nodes[targetListTypeName];
  const targetItemType =
    targetKind === 'task' ? schema.nodes.taskItem : schema.nodes.listItem;
  if (!targetListType || !targetItemType) return false;

  const listPos = $from.before(listDepth);
  const listEnd = $from.after(listDepth);
  const itemIndex = $from.index(listDepth);

  const beforeItems: PMNode[] = [];
  const afterItems: PMNode[] = [];
  for (let i = 0; i < enclosingList.childCount; i += 1) {
    if (i < itemIndex) beforeItems.push(enclosingList.child(i));
    else if (i > itemIndex) afterItems.push(enclosingList.child(i));
  }

  const convertedItem =
    targetKind === 'task'
      ? targetItemType.create({ checked }, itemNode.content)
      : targetItemType.create(null, itemNode.content);

  const replacementNodes: PMNode[] = [];
  let beforeSize = 0;
  if (beforeItems.length > 0) {
    const beforeList = enclosingList.type.create(
      enclosingList.attrs,
      Fragment.from(beforeItems)
    );
    beforeSize = beforeList.nodeSize;
    replacementNodes.push(beforeList);
  }
  const targetList = targetListType.create(
    targetKind === 'ordered' ? { start: orderedStart } : null,
    convertedItem
  );
  replacementNodes.push(targetList);
  if (afterItems.length > 0) {
    replacementNodes.push(
      enclosingList.type.create(enclosingList.attrs, Fragment.from(afterItems))
    );
  }

  const { tr } = state;
  tr.replaceWith(listPos, listEnd, Fragment.from(replacementNodes));
  const cursorTarget = Math.min(listPos + beforeSize + 3, tr.doc.content.size);
  tr.setSelection(TextSelection.create(tr.doc, cursorTarget));
  tr.scrollIntoView();
  return true;
}

function handleIndentedListInsideItem(
  state: EditorState,
  rangeFrom: number,
  rangeTo: number,
  targetKind: TyporaListKind,
  indentWidth: number,
  checked = false,
  orderedStart = 1
): boolean {
  void state.tr;
  const info = getInnermostListItemDepth(state);
  if (!info) return false;

  state.tr.delete(rangeFrom, rangeTo);
  void state.tr;
  const sinkLevels = indentWidth > 0 ? Math.max(1, Math.floor(indentWidth / 2)) : 0;
  for (let step = 0; step < sinkLevels; step += 1) {
    const current = getInnermostListItemDepth(state);
    if (!current) break;
    const itemType = state.schema.nodes[current.name];
    if (!itemType) break;
    const sank = sinkListItem(itemType)(state, () => undefined);
    void state.tr;
    if (!sank) break;
  }

  convertCurrentListItemKind(state, targetKind, checked, orderedStart);
  void state.tr;
  state.tr.scrollIntoView();
  return true;
}

const TyporaNestedListInputRules = Extension.create({
  name: 'typoraNestedListInputRules',
  priority: 180,
  addInputRules() {
    return [
      // 1) Task prefix "- [ ] " or "- [x] " (with optional indentation)
      new InputRule({
        find: /^(\s*)[-*+]\s+\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const indentWidth = countIndentSpaces(match[1] ?? '');
          const checked = (match[2] ?? '').toLowerCase() === 'x';
          if (getInnermostListItemDepth(state)) {
            if (
              !handleIndentedListInsideItem(
                state,
                range.from,
                range.to,
                'task',
                indentWidth,
                checked
              )
            ) {
              return null;
            }
            return;
          }
          if (
            indentWidth >= 2 &&
            nestParagraphIntoPrecedingList(
              state,
              range.from,
              'task',
              indentWidth,
              checked
            )
          ) {
            return;
          }
          const taskListType = state.schema.nodes.taskList;
          const taskItemType = state.schema.nodes.taskItem;
          const paraType = state.schema.nodes.paragraph;
          if (!taskListType || !taskItemType || !paraType) return null;
          const $from = state.doc.resolve(range.from);
          const blockStart = $from.before($from.depth);
          const blockEnd = $from.after($from.depth);
          const node = taskListType.create(
            null,
            taskItemType.create({ checked }, paraType.create())
          );
          state.tr.replaceWith(blockStart, blockEnd, node);
          state.tr.setSelection(TextSelection.create(state.tr.doc, blockStart + 3));
          state.tr.scrollIntoView();
        },
      }),
      // 2) Bare "[ ] " or "[x] " (fixes "- " then "[ ] " inside bulletList, or standalone "[ ] ")
      new InputRule({
        find: /^(\s*)\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const indentWidth = countIndentSpaces(match[1] ?? '');
          const checked = (match[2] ?? '').toLowerCase() === 'x';
          if (getInnermostListItemDepth(state)) {
            if (
              !handleIndentedListInsideItem(
                state,
                range.from,
                range.to,
                'task',
                indentWidth,
                checked
              )
            ) {
              return null;
            }
            return;
          }
          if (
            indentWidth >= 2 &&
            nestParagraphIntoPrecedingList(
              state,
              range.from,
              'task',
              indentWidth,
              checked
            )
          ) {
            return;
          }
          const taskListType = state.schema.nodes.taskList;
          const taskItemType = state.schema.nodes.taskItem;
          const paraType = state.schema.nodes.paragraph;
          if (!taskListType || !taskItemType || !paraType) return null;
          const $from = state.doc.resolve(range.from);
          const blockStart = $from.before($from.depth);
          const blockEnd = $from.after($from.depth);
          const node = taskListType.create(
            null,
            taskItemType.create({ checked }, paraType.create())
          );
          state.tr.replaceWith(blockStart, blockEnd, node);
          state.tr.setSelection(TextSelection.create(state.tr.doc, blockStart + 3));
          state.tr.scrollIntoView();
        },
      }),
      // 3) Indented bullet prefix ("  - ", "    - ", "\t- ")
      new InputRule({
        find: /^([ \t]+)[-*+]\s$/,
        handler: ({ state, range, match }) => {
          const indentWidth = countIndentSpaces(match[1] ?? '');
          if (indentWidth === 0) return null;
          if (getInnermostListItemDepth(state)) {
            if (
              !handleIndentedListInsideItem(
                state,
                range.from,
                range.to,
                'bullet',
                indentWidth
              )
            ) {
              return null;
            }
            return;
          }
          if (
            indentWidth >= 2 &&
            nestParagraphIntoPrecedingList(
              state,
              range.from,
              'bullet',
              indentWidth
            )
          ) {
            return;
          }
          return null;
        },
      }),
      // 4) Indented ordered prefix ("  1. ", "    1. ", "\t1. ")
      new InputRule({
        find: /^([ \t]+)(\d+)\.\s$/,
        handler: ({ state, range, match }) => {
          const indentWidth = countIndentSpaces(match[1] ?? '');
          if (indentWidth === 0) return null;
          const startNum = Number.parseInt(match[2] ?? '1', 10) || 1;
          if (getInnermostListItemDepth(state)) {
            if (
              !handleIndentedListInsideItem(
                state,
                range.from,
                range.to,
                'ordered',
                indentWidth,
                false,
                startNum
              )
            ) {
              return null;
            }
            return;
          }
          if (
            indentWidth >= 2 &&
            nestParagraphIntoPrecedingList(
              state,
              range.from,
              'ordered',
              indentWidth,
              false,
              startNum
            )
          ) {
            return;
          }
          return null;
        },
      }),
    ];
  },
});

const TyporaListKeyboardExtension = Extension.create({
  name: 'typoraListKeyboard',
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Tab: ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name === 'codeBlock' || editor.isActive('table')) {
          return false;
        }
        const info = getInnermostListItemDepth(editor.state);
        if (!info) return false;
        editor.commands.sinkListItem(info.name);
        // Always prevent Tab from leaving the editor when inside a list item
        return true;
      },
      'Shift-Tab': ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name === 'codeBlock' || editor.isActive('table')) {
          return false;
        }
        const info = getInnermostListItemDepth(editor.state);
        if (!info) return false;
        editor.commands.liftListItem(info.name);
        return true;
      },
    };
  },
});

const TyporaTableKeyboardExtension = Extension.create({
  name: 'typoraTableKeyboard',
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': ({ editor }) => {
        const { state } = editor;
        const { $from } = state.selection;
        let tableDepth = -1;
        for (let d = $from.depth; d > 0; d -= 1) {
          if ($from.node(d).type.name === 'table') {
            tableDepth = d;
            break;
          }
        }
        if (tableDepth === -1) return false;

        const afterTablePos = $from.after(tableDepth);
        const paraType = state.schema.nodes.paragraph;
        if (!paraType) return false;

        return editor.commands.command(({ tr }) => {
          const nextNode = tr.doc.nodeAt(afterTablePos);
          if (nextNode && nextNode.type === paraType && nextNode.content.size === 0) {
            const targetPos = Math.min(afterTablePos + 1, tr.doc.content.size);
            tr.setSelection(TextSelection.create(tr.doc, targetPos));
          } else {
            tr.insert(afterTablePos, paraType.create());
            const targetPos = Math.min(afterTablePos + 1, tr.doc.content.size);
            tr.setSelection(TextSelection.create(tr.doc, targetPos));
          }
          tr.scrollIntoView();
          return true;
        });
      },
    };
  },
});

const TyporaCompositionInputRuleFlush = Extension.create({
  name: 'typoraCompositionInputRuleFlush',
  addProseMirrorPlugins() {
    const editor = this.editor;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let retryCount = 0;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const collectRules = (): InputRule[] => {
      const allRules: InputRule[] = [];
      const sorted = sortExtensions([...editor.extensionManager.extensions].reverse());
      for (const extension of sorted) {
        const context = {
          name: extension.name,
          options: extension.options,
          storage: (editor.extensionStorage as unknown as Record<string, any>)[
            extension.name
          ],
          editor,
          type: getSchemaTypeByName(extension.name, editor.schema),
        };
        const addInputRules = getExtensionField(
          extension,
          'addInputRules',
          context
        ) as (() => InputRule[]) | undefined;
        if (
          isExtensionRulesEnabled(extension, editor.options.enableInputRules) &&
          addInputRules
        ) {
          const extRules = addInputRules();
          if (Array.isArray(extRules) && extRules.length > 0) {
            allRules.push(...extRules);
          }
        }
      }
      return allRules;
    };

    const runPostCompositionRules = () => {
      timer = null;
      if (editor.isDestroyed || !editor.isEditable) return;
      const { view } = editor;
      if (view.composing) {
        if (retryCount < 3) {
          retryCount += 1;
          timer = setTimeout(runPostCompositionRules, 25);
        }
        return;
      }
      retryCount = 0;

      const { selection } = view.state;
      const $cursor = (selection as TextSelection).$cursor;
      if (!$cursor) return;
      if (
        $cursor.parent.type.spec.code ||
        $cursor.marks().some((m) => m.type.spec.code)
      ) {
        return;
      }

      const textBefore = getTextContentFromNodes($cursor);
      if (!textBefore) return;

      const rules = collectRules();
      for (const rule of rules) {
        let match: ExtendedRegExpMatchArray | null = null;
        if (isRegExp(rule.find)) {
          match = rule.find.exec(textBefore) as ExtendedRegExpMatchArray | null;
        } else {
          const found = rule.find(textBefore);
          if (found) {
            const res = [found.text] as ExtendedRegExpMatchArray;
            res.index = found.index;
            res.input = textBefore;
            res.data = found.data;
            if (found.replaceWith) {
              res.push(found.replaceWith);
            }
            match = res;
          }
        }
        if (!match) continue;

        const matchLen = match[0].length;
        const matchStartOffset = $cursor.parentOffset - matchLen;
        if (
          matchStartOffset < 0 ||
          $cursor.parent.textBetween(matchStartOffset, $cursor.parentOffset) !==
            match[0]
        ) {
          continue;
        }

        const tr = view.state.tr;
        const state = createChainableState({
          state: view.state,
          transaction: tr,
        });
        const range = {
          from: $cursor.pos - matchLen,
          to: $cursor.pos,
        };
        const result = rule.handler({
          state,
          range,
          match,
          commands: editor.commands,
          chain: () => editor.chain(),
          can: () => editor.can(),
        });
        if (result === null || !tr.steps.length) continue;

        closeHistory(tr);
        tr.setMeta('inputRule', true);
        view.dispatch(tr);
        return;
      }
    };

    return [
      new Plugin({
        key: new PluginKey('typoraCompositionInputRuleFlush'),
        props: {
          handleDOMEvents: {
            compositionstart: () => {
              clearTimer();
              retryCount = 0;
              return false;
            },
            compositionend: () => {
              clearTimer();
              retryCount = 0;
              // Run after prosemirror-view's 20ms scheduleComposeEnd completes
              timer = setTimeout(runPostCompositionRules, 28);
              return false;
            },
          },
        },
        view: () => ({
          destroy: () => {
            clearTimer();
          },
        }),
      }),
    ];
  },
});

const RAW_TEXT_PASTE_NODE_TYPES = new Set([
  'codeBlock',
  'diagramBlock',
  'mathBlock',
  'frontmatter',
]);

const INLINE_RESOLVE_TEXTBLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'tableCell',
  'tableHeader',
]);

const INLINE_RESOLVE_META = 'typoraInlineResolve';
const BLOCK_FENCE_LINE_RE = /^(?:```|~~~)([a-zA-Z0-9_+#.-]*)\s*$/;
const BLOCK_HR_LINE_RE = /^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;

export interface ResolveInlineMarkdownOptions {
  /**
   * Offset (or range) inside the textblock content (0..block.content.size).
   * When provided, spans that the cursor/selection is still inside are skipped
   * so active typing inside delimiters like `**a|**` is never collapsed early.
   */
  cursorOffset?: number | { from: number; to: number } | null;
}

type ResolvedInlineSpan =
  | {
      kind: 'mark';
      start: number;
      end: number;
      openLen: number;
      closeLen: number;
      marks: ReturnType<MarkType['create']>[];
    }
  | {
      kind: 'node';
      start: number;
      end: number;
      openLen: number;
      closeLen: number;
      node: PMNode;
    };

function isBlockFenceOrHrLine(node: PMNode): boolean {
  if (node.type.name !== 'paragraph') return false;
  const raw = node.textContent;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (BLOCK_FENCE_LINE_RE.test(raw)) return true;
  if (BLOCK_HR_LINE_RE.test(trimmed)) return true;
  if (trimmed === '$$' || (trimmed.startsWith('$$') && trimmed.endsWith('$$'))) {
    return true;
  }
  return false;
}

function isEligibleInlineResolveBlock(
  doc: PMNode,
  blockPos: number,
  block: PMNode | null | undefined
): block is PMNode {
  if (!block || !block.isTextblock || block.type.spec.code) return false;
  if (!INLINE_RESOLVE_TEXTBLOCK_TYPES.has(block.type.name)) return false;
  const $pos = doc.resolve(blockPos);
  for (let d = $pos.depth; d >= 0; d -= 1) {
    if (RAW_TEXT_PASTE_NODE_TYPES.has($pos.node(d).type.name)) {
      return false;
    }
  }
  return true;
}

function parseInlineImageDestination(destRaw: string): {
  src: string;
  title: string | null;
} | null {
  const trimmed = destRaw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length > 2) {
    const inner = trimmed.slice(1, -1).trim();
    return inner ? { src: inner, title: null } : null;
  }
  const titleMatch = /^(\S+)\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')$/.exec(
    trimmed
  );
  if (titleMatch) {
    const src = titleMatch[1].trim();
    if (!src) return null;
    const rawTitle = (titleMatch[2] ?? titleMatch[3] ?? '').replace(/\\(["'\\])/g, '$1');
    return { src, title: rawTitle || null };
  }
  return { src: trimmed, title: null };
}

function scanRegexCandidates(
  text: string,
  re: RegExp,
  accepted: ResolvedInlineSpan[],
  blockStartOffset: number,
  buildSpan: (
    match: RegExpExecArray,
    idx: number,
    end: number
  ) => ResolvedInlineSpan | null
): void {
  const localRe = new RegExp(
    re.source,
    re.flags.includes('g') ? re.flags : `${re.flags}g`
  );
  let match: RegExpExecArray | null;
  let guard = 0;
  while ((match = localRe.exec(text)) !== null) {
    guard += 1;
    if (guard > 5000) break;
    if (match[0].length === 0) {
      localRe.lastIndex = match.index + 1;
      continue;
    }
    const idx = match.index;
    const end = idx + match[0].length;
    const absStart = blockStartOffset + idx;
    const absEnd = blockStartOffset + end;

    const overlaps = accepted.some(
      (existing) => absStart < existing.end && absEnd > existing.start
    );
    if (overlaps) {
      localRe.lastIndex = idx + 1;
      continue;
    }

    const span = buildSpan(match, idx, end);
    if (!span) {
      localRe.lastIndex = idx + 1;
      continue;
    }
    accepted.push(span);
  }
}

function collectInlineMatchesInRun(
  text: string,
  runBlockStart: number,
  schema: Schema
): ResolvedInlineSpan[] {
  const accepted: ResolvedInlineSpan[] = [];
  const { marks, nodes } = schema;

  // 1. Inline code (highest precedence so contents are never parsed as emphasis/math)
  if (marks.code) {
    const codeType = marks.code;
    scanRegexCandidates(text, /(`{2,})([^\n]+?)\1/g, accepted, runBlockStart, (m, idx, end) => {
      const ticks = m[1];
      const inner = m[2];
      if ((idx > 0 && text[idx - 1] === '`') || isEscapedAt(text, idx)) return null;
      if (end < text.length && text[end] === '`') return null;
      if (/^`+$/.test(inner) || inner.startsWith('`') || inner.endsWith('`')) {
        return null;
      }
      return {
        kind: 'mark',
        start: runBlockStart + idx,
        end: runBlockStart + end,
        openLen: ticks.length,
        closeLen: ticks.length,
        marks: [codeType.create()],
      };
    });

    scanRegexCandidates(text, /`([^`\n]+)`/g, accepted, runBlockStart, (_m, idx, end) => {
      if ((idx > 0 && text[idx - 1] === '`') || isEscapedAt(text, idx)) return null;
      if (end < text.length && text[end] === '`') return null;
      return {
        kind: 'mark',
        start: runBlockStart + idx,
        end: runBlockStart + end,
        openLen: 1,
        closeLen: 1,
        marks: [codeType.create()],
      };
    });
  }

  // 2. Inline math (protects ^, _, * inside LaTeX formulas)
  if (nodes.inlineMath) {
    const mathType = nodes.inlineMath;
    scanRegexCandidates(
      text,
      /(?<!\$)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g,
      accepted,
      runBlockStart,
      (m, idx, end) => {
        if ((idx > 0 && text[idx - 1] === '$') || isEscapedAt(text, idx)) return null;
        if ((end < text.length && text[end] === '$') || isEscapedAt(text, end - 1)) {
          return null;
        }
        const latex = m[1].trim();
        if (!latex || /^\d[\d,.]*[-–—/~]$/.test(latex)) return null;
        return {
          kind: 'node',
          start: runBlockStart + idx,
          end: runBlockStart + end,
          openLen: 1,
          closeLen: 1,
          node: mathType.create({ latex }),
        };
      }
    );
  }

  // 3. Images (protects URLs/alt before links and emphasis)
  if (nodes.image) {
    const imageType = nodes.image;
    scanRegexCandidates(
      text,
      /!\[([^\]\n]*)\]\(([^)\n]+)\)/g,
      accepted,
      runBlockStart,
      (m, idx, end) => {
        if (isEscapedAt(text, idx) || isEscapedAt(text, end - 1)) return null;
        const dest = parseInlineImageDestination(m[2]);
        if (!dest) return null;
        const alt = m[1] ? m[1] : null;
        return {
          kind: 'node',
          start: runBlockStart + idx,
          end: runBlockStart + end,
          openLen: 2,
          closeLen: m[0].length - 2 - m[1].length,
          node: imageType.create({
            src: dest.src,
            alt,
            title: dest.title,
          }),
        };
      }
    );
  }

  // 4. Markdown links (protects URLs containing _ or ~ or *)
  if (marks.link) {
    const linkType = marks.link;
    scanRegexCandidates(
      text,
      /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:|tel:|file:\/\/|\.\/|\.\.\/|\/|#)[^\s)]+|(?:[^\s()[\]]+\/)*[^\s()[\]/]+\.[A-Za-z0-9]{1,12}(?:#[^\s()]*)?|[^\s()[\]/]+\/[^\s()]*)\)/g,
      accepted,
      runBlockStart,
      (m, idx, end) => {
        if (isEscapedAt(text, idx) || isEscapedAt(text, end - 1)) return null;
        if (idx > 0 && text[idx - 1] === '!' && !isEscapedAt(text, idx - 1)) {
          return null;
        }
        if (m[1].includes('[')) return null;
        return {
          kind: 'mark',
          start: runBlockStart + idx,
          end: runBlockStart + end,
          openLen: 1,
          closeLen: m[0].length - 1 - m[1].length,
          marks: [linkType.create({ href: m[2] })],
        };
      }
    );
  }

  // 5. Delimiter emphasis, strike, highlight, subscript, superscript
  const delimConfigs: Array<{
    re: RegExp;
    delimChar: string;
    len: number;
    wordBoundary: boolean;
    markTypes: Array<MarkType | undefined>;
  }> = [
    {
      re: /\*\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*\*/g,
      delimChar: '*',
      len: 3,
      wordBoundary: false,
      markTypes: [marks.bold, marks.italic],
    },
    {
      re: /___([^\s_](?:[^_\n]*?[^\s_])?)___/g,
      delimChar: '_',
      len: 3,
      wordBoundary: true,
      markTypes: [marks.bold, marks.italic],
    },
    {
      re: /\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/g,
      delimChar: '*',
      len: 2,
      wordBoundary: false,
      markTypes: [marks.bold],
    },
    {
      re: /__([^\s_](?:[^_\n]*?[^\s_])?)__/g,
      delimChar: '_',
      len: 2,
      wordBoundary: true,
      markTypes: [marks.bold],
    },
    {
      re: /~~([^\s~](?:[^~\n]*?[^\s~])?)~~/g,
      delimChar: '~',
      len: 2,
      wordBoundary: false,
      markTypes: [marks.strike],
    },
    {
      re: /==([^\s=](?:[^=\n]*?[^\s=])?)==/g,
      delimChar: '=',
      len: 2,
      wordBoundary: false,
      markTypes: [marks.highlight],
    },
    {
      re: /\*([^\s*](?:[^*\n]*?[^\s*])?)\*/g,
      delimChar: '*',
      len: 1,
      wordBoundary: false,
      markTypes: [marks.italic],
    },
    {
      re: /_([^\s_](?:[^_\n]*?[^\s_])?)_/g,
      delimChar: '_',
      len: 1,
      wordBoundary: true,
      markTypes: [marks.italic],
    },
    {
      re: /~([^\s~]+)~/g,
      delimChar: '~',
      len: 1,
      wordBoundary: false,
      markTypes: [marks.subscript],
    },
    {
      re: /\^([^\s^]+)\^/g,
      delimChar: '^',
      len: 1,
      wordBoundary: false,
      markTypes: [marks.superscript],
    },
  ];

  for (const cfg of delimConfigs) {
    if (cfg.markTypes.some((m) => !m)) continue;
    const resolvedMarks = cfg.markTypes.map((m) => m!.create());
    scanRegexCandidates(text, cfg.re, accepted, runBlockStart, (_m, idx, end) => {
      if (isEscapedAt(text, idx) || isEscapedAt(text, end - cfg.len)) {
        return null;
      }
      if (cfg.wordBoundary) {
        if (idx > 0 && /[A-Za-z0-9_]/.test(text[idx - 1])) return null;
        if (end < text.length && /[A-Za-z0-9_]/.test(text[end])) return null;
      } else {
        if (idx > 0 && text[idx - 1] === cfg.delimChar) return null;
        if (end < text.length && text[end] === cfg.delimChar) return null;
      }
      return {
        kind: 'mark',
        start: runBlockStart + idx,
        end: runBlockStart + end,
        openLen: cfg.len,
        closeLen: cfg.len,
        marks: resolvedMarks,
      };
    });
  }

  return accepted;
}

/**
 * Resolves complete, non-empty inline Markdown tokens inside an eligible textblock
 * (`paragraph`, `heading`, `tableCell`, `tableHeader`) across plain-text runs,
 * never modifying nodes that already carry `code` or `link` marks.
 */
export function resolveInlineMarkdownInBlock(
  tr: Transaction,
  blockPos: number,
  options?: ResolveInlineMarkdownOptions
): boolean {
  const initialBlock = tr.doc.nodeAt(blockPos);
  if (!isEligibleInlineResolveBlock(tr.doc, blockPos, initialBlock)) {
    return false;
  }
  if (initialBlock.content.size === 0) return false;

  const blockContentStart = blockPos + 1;
  const origSel = tr.selection;
  const selWasEmptyInBlock =
    origSel.empty &&
    origSel.from >= blockContentStart &&
    origSel.from <= blockContentStart + initialBlock.content.size;

  let passCursor: { from: number; to: number } | null = null;
  if (typeof options?.cursorOffset === 'number') {
    passCursor = { from: options.cursorOffset, to: options.cursorOffset };
  } else if (options?.cursorOffset) {
    passCursor = { ...options.cursorOffset };
  }

  const cursorDocPos = selWasEmptyInBlock ? origSel.from : null;
  const origHeadMarkTypes = new Set(
    selWasEmptyInBlock ? origSel.$head.marks().map((m) => m.type) : []
  );
  let currentAbsCursor = cursorDocPos;

  let changed = false;
  const resolvedMarkTypes = new Set<MarkType>();
  const keepMarkTypes = new Set<MarkType>();

  for (let pass = 0; pass < 4; pass += 1) {
    const block = tr.doc.nodeAt(blockPos);
    if (!isEligibleInlineResolveBlock(tr.doc, blockPos, block)) break;
    if (block.content.size === 0) break;

    const runs: Array<{ text: string; blockStart: number }> = [];
    let currentText = '';
    let currentStart = 0;

    const flushRun = () => {
      if (currentText) {
        runs.push({ text: currentText, blockStart: currentStart });
        currentText = '';
      }
    };

    block.forEach((child, offset) => {
      const hasProtectedMark = child.marks.some(
        (m) =>
          m.type.name === 'code' ||
          Boolean(m.type.spec.code) ||
          m.type.name === 'link'
      );
      if (child.isText && child.text && !hasProtectedMark) {
        if (!currentText) currentStart = offset;
        currentText += child.text;
      } else {
        flushRun();
      }
    });
    flushRun();

    const candidateSpans: ResolvedInlineSpan[] = [];
    for (const run of runs) {
      const spans = collectInlineMatchesInRun(run.text, run.blockStart, tr.doc.type.schema);
      for (const span of spans) {
        if (
          passCursor !== null &&
          !(passCursor.to <= span.start || passCursor.from >= span.end)
        ) {
          continue;
        }
        candidateSpans.push(span);
      }
    }

    if (candidateSpans.length === 0) break;

    candidateSpans.sort((a, b) => b.start - a.start);

    const passMapStart = tr.mapping.maps.length;
    const passAbsCursorOffset =
      currentAbsCursor !== null ? currentAbsCursor - blockContentStart : null;
    let passChanged = false;

    for (const span of candidateSpans) {
      const pmStart = blockContentStart + span.start;
      const pmEnd = blockContentStart + span.end;

      if (span.kind === 'node') {
        tr.replaceWith(pmStart, pmEnd, span.node);
        passChanged = true;
        continue;
      }

      const contentFrom = pmStart + span.openLen;
      const contentTo = pmEnd - span.closeLen;
      if (contentTo <= contentFrom) continue;

      const existingMarks = getMarksBetween(contentFrom, contentTo, tr.doc);
      const hasConflictingMark = existingMarks.some(
        (item) =>
          item.to > contentFrom &&
          span.marks.some(
            (target) =>
              item.mark.type !== target.type && item.mark.type.excludes(target.type)
          )
      );
      if (hasConflictingMark) continue;

      const contentLen = contentTo - contentFrom;
      tr.delete(contentTo, pmEnd);
      tr.delete(pmStart, contentFrom);
      for (const mark of span.marks) {
        tr.addMark(pmStart, pmStart + contentLen, mark);
        resolvedMarkTypes.add(mark.type);
        if (
          passAbsCursorOffset !== null &&
          passAbsCursorOffset > span.start + span.openLen &&
          passAbsCursorOffset < span.end - span.closeLen
        ) {
          keepMarkTypes.add(mark.type);
        }
      }
      passChanged = true;
    }

    if (!passChanged) break;
    changed = true;

    const passMapping = tr.mapping.slice(passMapStart);
    if (passCursor !== null) {
      const mappedFrom =
        passMapping.map(blockContentStart + passCursor.from) - blockContentStart;
      const mappedTo =
        passMapping.map(blockContentStart + passCursor.to) - blockContentStart;
      passCursor = {
        from: Math.max(0, mappedFrom),
        to: Math.max(0, mappedTo),
      };
    }
    if (currentAbsCursor !== null) {
      currentAbsCursor = passMapping.map(currentAbsCursor);
    }
  }

  if (changed && selWasEmptyInBlock) {
    for (const markType of resolvedMarkTypes) {
      if (!keepMarkTypes.has(markType) && !origHeadMarkTypes.has(markType)) {
        tr.removeStoredMark(markType);
      }
    }
  }

  return changed;
}

interface CursorTextblockInfo {
  blockPos: number;
  node: PMNode;
  fromOffset: number;
  toOffset: number;
  empty: boolean;
}

function getCursorTextblockInfo(state: EditorState): CursorTextblockInfo | null {
  if (state.selection instanceof NodeSelection) return null;
  const { $from, $to, empty } = state.selection;
  const parent = $from.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  if (!INLINE_RESOLVE_TEXTBLOCK_TYPES.has(parent.type.name)) return null;

  for (let d = $from.depth; d >= 0; d -= 1) {
    if (RAW_TEXT_PASTE_NODE_TYPES.has($from.node(d).type.name)) {
      return null;
    }
  }

  const blockPos = $from.before($from.depth);
  const fromOffset = $from.parentOffset;
  const toOffset = $to.sameParent($from) ? $to.parentOffset : parent.content.size;
  return { blockPos, node: parent, fromOffset, toOffset, empty };
}

function isHistoryTransaction(tr: Transaction, state: EditorState): boolean {
  return state.plugins.some((plugin) => {
    const specKey = plugin.spec.key as (PluginKey & { key?: string }) | undefined;
    if (specKey?.key?.startsWith('history$')) {
      return Boolean(tr.getMeta(specKey));
    }
    const rawKey = (plugin as unknown as { key?: string }).key;
    return Boolean(rawKey && rawKey.startsWith('history$') && tr.getMeta(rawKey));
  });
}

const TyporaLeaveOrEnterInlineResolve = Extension.create({
  name: 'typoraLeaveOrEnterInlineResolve',
  priority: 1100,
  addProseMirrorPlugins() {
    const editor = this.editor;
    let currentView: EditorView | null = null;

    const resolveBlockAll = (view: EditorView) => {
      if (editor.isDestroyed || !editor.isEditable || view.composing) return false;
      const info = getCursorTextblockInfo(view.state);
      if (!info || isBlockFenceOrHrLine(info.node)) return false;

      const tr = view.state.tr;
      const changed = resolveInlineMarkdownInBlock(tr, info.blockPos, {
        cursorOffset: null,
      });
      if (!changed) return false;

      closeHistory(tr);
      tr.setMeta(INLINE_RESOLVE_META, true);
      view.dispatch(tr);
      return true;
    };

    return [
      new Plugin({
        key: new PluginKey('typoraLeaveOrEnterInlineResolve'),
        props: {
          handleKeyDown: (view, event) => {
            if (
              event.key !== 'Enter' ||
              event.defaultPrevented ||
              event.ctrlKey ||
              event.metaKey ||
              event.altKey ||
              event.isComposing ||
              event.keyCode === 229 ||
              view.composing
            ) {
              return false;
            }
            resolveBlockAll(view);
            return false;
          },
          handleDOMEvents: {
            blur: (view) => {
              resolveBlockAll(view);
              return false;
            },
          },
        },
        appendTransaction: (transactions, oldState, newState) => {
          if (editor.isDestroyed || !editor.isEditable || currentView?.composing) {
            return null;
          }

          const shouldSkip = transactions.some(
            (tx) =>
              Boolean(tx.getMeta(INLINE_RESOLVE_META)) ||
              Boolean(tx.getMeta('preventUpdate')) ||
              Boolean(tx.getMeta('composition')) ||
              tx.getMeta('addToHistory') === false ||
              isHistoryTransaction(tx, newState)
          );
          if (shouldSkip) return null;

          const anyDocChanged = transactions.some((tx) => tx.docChanged);
          const anySelectionSet = transactions.some((tx) => tx.selectionSet);
          if (!anyDocChanged && !anySelectionSet) return null;

          const oldInfo = getCursorTextblockInfo(oldState);
          const newInfo = getCursorTextblockInfo(newState);

          let mappedOldBlockPos: number | null = null;
          if (oldInfo) {
            let pos = oldInfo.blockPos;
            let deleted = false;
            for (const tx of transactions) {
              if (!tx.docChanged) continue;
              const res = tx.mapping.mapResult(pos, 1);
              if (res.deleted) {
                deleted = true;
                break;
              }
              pos = res.pos;
            }
            if (!deleted) {
              mappedOldBlockPos = pos;
            }
          }

          // Case 1: Cursor left the previous textblock (click another line, ArrowUp/Down, Tab, etc.)
          if (
            mappedOldBlockPos !== null &&
            (!newInfo || newInfo.blockPos !== mappedOldBlockPos)
          ) {
            const prevNode = newState.doc.nodeAt(mappedOldBlockPos);
            if (prevNode && !isBlockFenceOrHrLine(prevNode)) {
              const tr = newState.tr;
              if (
                resolveInlineMarkdownInBlock(tr, mappedOldBlockPos, {
                  cursorOffset: null,
                })
              ) {
                closeHistory(tr);
                tr.setMeta(INLINE_RESOLVE_META, true);
                return tr;
              }
            }
          }

          // Case 2: Cursor moved within the same textblock (e.g. ArrowRight past `**` or `` ` ``)
          if (
            newInfo &&
            mappedOldBlockPos === newInfo.blockPos &&
            !anyDocChanged &&
            anySelectionSet &&
            !isBlockFenceOrHrLine(newInfo.node)
          ) {
            const tr = newState.tr;
            const changed = resolveInlineMarkdownInBlock(tr, newInfo.blockPos, {
              cursorOffset: { from: newInfo.fromOffset, to: newInfo.toOffset },
            });
            if (changed) {
              closeHistory(tr);
              tr.setMeta(INLINE_RESOLVE_META, true);
              return tr;
            }
          }

          return null;
        },
        view: (editorView) => {
          currentView = editorView;
          return {
            update: (view) => {
              currentView = view;
            },
            destroy: () => {
              currentView = null;
            },
          };
        },
      }),
    ];
  },
});

const TyporaStarterKit = StarterKit.extend({
  addExtensions() {
    const baseExtensions = this.parent?.() ?? [];
    return baseExtensions.map((ext) => {
      if (ext.name === 'code') {
        return (ext as any).extend({
          inclusive: false,
          addInputRules() {
            return createCodeInputRules(this.type);
          },
        });
      }
      if (ext.name === 'bold') {
        return (ext as any).extend({
          addInputRules() {
            return createBoldInputRules(this.type);
          },
        });
      }
      if (ext.name === 'italic') {
        return (ext as any).extend({
          addInputRules() {
            return createItalicInputRules(this.type);
          },
        });
      }
      if (ext.name === 'strike') {
        return (ext as any).extend({
          addInputRules() {
            return [
              createDelimiterMarkInputRule({
                markType: this.type,
                openLength: 2,
                closeLength: 2,
                find: (text) => {
                  const match = /~~(?=\S)([^~]+?)(?<=\S)~~$/.exec(text);
                  if (!match) return null;
                  const idx = match.index;
                  if (
                    idx > 0 &&
                    (text[idx - 1] === '~' || isEscapedAt(text, idx))
                  ) {
                    return null;
                  }
                  if (isInsideUnclosedCodeSpan(text, idx)) return null;
                  return { index: idx, text: match[0], replaceWith: match[1] };
                },
              }),
            ];
          },
        });
      }
      if (ext.name === 'hardBreak') {
        return (ext as any).extend({
          addAttributes() {
            return {
              ...this.parent?.(),
              soft: {
                default: false,
                parseHTML: (el: HTMLElement) =>
                  el.getAttribute('data-soft-break') === 'true',
                renderHTML: (attrs: Record<string, unknown>) =>
                  attrs.soft ? { 'data-soft-break': 'true' } : {},
              },
            };
          },
        });
      }
      if (ext.name === 'horizontalRule') {
        return (ext as any).extend({
          addKeyboardShortcuts() {
            return {
              ...this.parent?.(),
              Enter: ({ editor }: { editor: Editor }) => {
                const { $from, empty } = editor.state.selection;
                if (!empty || $from.parent.type.name !== 'paragraph') {
                  return false;
                }
                const text = $from.parent.textContent.trim();
                if (!/^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(text)) {
                  return false;
                }
                const blockStart = $from.before($from.depth);
                const blockEnd = $from.after($from.depth);
                return editor.commands.command(({ tr }) => {
                  const hr = this.type.create();
                  const para = editor.schema.nodes.paragraph?.create();
                  const nodes = para ? [hr, para] : [hr];
                  tr.replaceWith(blockStart, blockEnd, Fragment.from(nodes));
                  if (para) {
                    tr.setSelection(
                      Selection.near(tr.doc.resolve(blockStart + hr.nodeSize + 1))
                    );
                  }
                  tr.scrollIntoView();
                  return true;
                });
              },
            };
          },
        });
      }
      if (ext.name === 'blockquote') {
        const convertFirstParagraphAlert = (
          view: EditorView,
          blockPos: number,
          options?: { requireExactMatch?: boolean }
        ): boolean => {
          const { state } = view;
          const pNode = state.doc.nodeAt(blockPos);
          if (!pNode || pNode.type.name !== 'paragraph') return false;
          const $pos = state.doc.resolve(blockPos + 1);
          if ($pos.depth < 2) return false;
          const parent = $pos.node($pos.depth - 1);
          if (parent.type.name !== 'blockquote') return false;
          if (normalizeAlertType(parent.attrs?.alertType)) return false;
          if ($pos.index($pos.depth - 1) !== 0) return false;

          let firstLineEndOffset = pNode.content.size;
          let softBreakNodeSize = 0;
          for (let i = 0; i < pNode.childCount; i += 1) {
            const child = pNode.child(i);
            if (child.type.name === 'hardBreak') {
              let off = 0;
              for (let j = 0; j < i; j += 1) off += pNode.child(j).nodeSize;
              firstLineEndOffset = off;
              softBreakNodeSize = child.nodeSize;
              break;
            }
          }

          if (options?.requireExactMatch && softBreakNodeSize > 0) {
            return false;
          }

          const firstLineText = pNode.textBetween(0, firstLineEndOffset, '', '');
          const alertType = matchAlertMarkerLine(firstLineText);
          if (!alertType) return false;

          const bqPos = $pos.before($pos.depth - 1);
          const tr = state.tr;
          tr.setNodeMarkup(bqPos, undefined, { ...parent.attrs, alertType });
          const deleteEnd = blockPos + 1 + firstLineEndOffset + softBreakNodeSize;
          if (deleteEnd > blockPos + 1) {
            tr.delete(blockPos + 1, deleteEnd);
          }
          if (
            softBreakNodeSize === 0 &&
            parent.childCount > 1 &&
            pNode.content.size === firstLineEndOffset
          ) {
            const nextParaStart = blockPos + 1;
            tr.delete(blockPos, blockPos + 2);
            const safePos = Math.min(nextParaStart, tr.doc.content.size);
            tr.setSelection(Selection.near(tr.doc.resolve(safePos), 1));
          } else {
            tr.setSelection(TextSelection.create(tr.doc, blockPos + 1));
          }
          closeHistory(tr);
          tr.setMeta('typoraAlertConvert', true);
          view.dispatch(tr);
          return true;
        };

        return (ext as any).extend({
          addAttributes() {
            return {
              ...this.parent?.(),
              alertType: {
                default: null,
                parseHTML: (element: HTMLElement) =>
                  normalizeAlertType(element.getAttribute('data-alert-type')),
                renderHTML: (attributes: Record<string, unknown>) => {
                  const alertType = normalizeAlertType(attributes.alertType);
                  if (!alertType) return {};
                  return {
                    'data-alert-type': alertType,
                    class: `md-alert md-alert-${alertType}`,
                  };
                },
              },
            };
          },
          addKeyboardShortcuts() {
            return {
              ...this.parent?.(),
              Enter: ({ editor }: { editor: Editor }) => {
                const { selection } = editor.state;
                if (!selection.empty) return false;
                const { $from } = selection;
                if ($from.depth < 2 || $from.parent.type.name !== 'paragraph') {
                  return false;
                }
                const parent = $from.node($from.depth - 1);
                if (
                  parent.type.name !== 'blockquote' ||
                  normalizeAlertType(parent.attrs?.alertType) ||
                  $from.index($from.depth - 1) !== 0
                ) {
                  return false;
                }
                let firstBreakOffset = -1;
                let off = 0;
                for (let i = 0; i < $from.parent.childCount; i += 1) {
                  const child = $from.parent.child(i);
                  if (child.type.name === 'hardBreak') {
                    firstBreakOffset = off;
                    break;
                  }
                  off += child.nodeSize;
                }
                if (firstBreakOffset !== -1 && $from.parentOffset > firstBreakOffset) {
                  return false;
                }
                return convertFirstParagraphAlert(
                  editor.view,
                  $from.before($from.depth)
                );
              },
              Backspace: ({ editor }: { editor: Editor }) => {
                const { selection, doc, schema } = editor.state;
                if (!selection.empty) return false;
                const { $from } = selection;
                if (
                  $from.depth < 2 ||
                  $from.parentOffset !== 0 ||
                  $from.parent.type.name !== 'paragraph'
                ) {
                  return false;
                }
                const parent = $from.node($from.depth - 1);
                const alertType = normalizeAlertType(parent.attrs?.alertType);
                if (
                  parent.type.name !== 'blockquote' ||
                  !alertType ||
                  $from.index($from.depth - 1) !== 0
                ) {
                  return false;
                }
                const markerText = `[!${alertType.toUpperCase()}]`;
                const bqPos = $from.before($from.depth - 1);
                const pStart = $from.start($from.depth);
                const hasBodyContent = $from.parent.content.size > 0;
                const tr = editor.state.tr;
                tr.setNodeMarkup(bqPos, undefined, {
                  ...parent.attrs,
                  alertType: null,
                });
                const nodes: PMNode[] = [schema.text(markerText)];
                if (hasBodyContent && schema.nodes.hardBreak) {
                  nodes.push(schema.nodes.hardBreak.create({ soft: true }));
                }
                tr.insert(pStart, Fragment.from(nodes));
                tr.setSelection(
                  TextSelection.create(tr.doc, pStart + markerText.length)
                );
                closeHistory(tr);
                tr.setMeta('typoraAlertConvert', true);
                editor.view.dispatch(tr);
                return Boolean(doc);
              },
            };
          },
          addProseMirrorPlugins() {
            const parentPlugins = this.parent?.() ?? [];
            let currentView: EditorView | null = null;
            return [
              ...parentPlugins,
              new Plugin({
                key: new PluginKey('typoraBlockquoteAlert'),
                props: {
                  handleDOMEvents: {
                    blur: (view) => {
                      if (view.composing) return false;
                      const { $from } = view.state.selection;
                      if (
                        $from.depth >= 2 &&
                        $from.parent.type.name === 'paragraph' &&
                        $from.node($from.depth - 1).type.name === 'blockquote'
                      ) {
                        convertFirstParagraphAlert(
                          view,
                          $from.before($from.depth),
                          { requireExactMatch: true }
                        );
                      }
                      return false;
                    },
                  },
                },
                appendTransaction: (transactions, oldState, newState) => {
                  if (currentView?.composing) return null;
                  const skip = transactions.some(
                    (tx) =>
                      Boolean(tx.getMeta('typoraAlertConvert')) ||
                      Boolean(tx.getMeta('preventUpdate')) ||
                      Boolean(tx.getMeta('composition')) ||
                      tx.getMeta('addToHistory') === false ||
                      isHistoryTransaction(tx, newState)
                  );
                  if (skip) return null;
                  if (!transactions.some((tx) => tx.selectionSet)) return null;

                  const oldFrom = oldState.selection.$from;
                  if (
                    oldFrom.depth < 2 ||
                    oldFrom.parent.type.name !== 'paragraph'
                  ) {
                    return null;
                  }
                  const oldParent = oldFrom.node(oldFrom.depth - 1);
                  if (
                    oldParent.type.name !== 'blockquote' ||
                    normalizeAlertType(oldParent.attrs?.alertType) ||
                    oldFrom.index(oldFrom.depth - 1) !== 0
                  ) {
                    return null;
                  }
                  let blockPos = oldFrom.before(oldFrom.depth);
                  for (const tx of transactions) {
                    if (!tx.docChanged) continue;
                    const mapped = tx.mapping.mapResult(blockPos, 1);
                    if (mapped.deleted) return null;
                    blockPos = mapped.pos;
                  }
                  const newFrom = newState.selection.$from;
                  if (
                    newFrom.depth >= 2 &&
                    newFrom.parent.type.name === 'paragraph' &&
                    newFrom.before(newFrom.depth) === blockPos
                  ) {
                    return null;
                  }
                  const pNode = newState.doc.nodeAt(blockPos);
                  if (!pNode || pNode.type.name !== 'paragraph') return null;
                  const $p = newState.doc.resolve(blockPos + 1);
                  if ($p.depth < 2) return null;
                  const bq = $p.node($p.depth - 1);
                  if (
                    bq.type.name !== 'blockquote' ||
                    normalizeAlertType(bq.attrs?.alertType) ||
                    $p.index($p.depth - 1) !== 0
                  ) {
                    return null;
                  }
                  let hasHardBreak = false;
                  pNode.forEach((child) => {
                    if (child.type.name === 'hardBreak') hasHardBreak = true;
                  });
                  if (hasHardBreak) return null;
                  const alertType = matchAlertMarkerLine(pNode.textContent);
                  if (!alertType) return null;

                  const bqPos = $p.before($p.depth - 1);
                  const tr = newState.tr;
                  tr.setNodeMarkup(bqPos, undefined, { ...bq.attrs, alertType });
                  if (pNode.content.size > 0) {
                    tr.delete(blockPos + 1, blockPos + 1 + pNode.content.size);
                  }
                  closeHistory(tr);
                  tr.setMeta('typoraAlertConvert', true);
                  return tr;
                },
                view: (view) => {
                  currentView = view;
                  return {
                    update: (v) => {
                      currentView = v;
                    },
                    destroy: () => {
                      currentView = null;
                    },
                  };
                },
              }),
            ];
          },
        });
      }
      return ext;
    });
  },
});

const TyporaLink = Link.extend({
  inclusive: false,
});

const TyporaHighlight = Highlight.extend({
  addInputRules() {
    return [
      createDelimiterMarkInputRule({
        markType: this.type,
        openLength: 2,
        closeLength: 2,
        find: (text) => {
          const match = /==(?=\S)([^=]+?)(?<=\S)==$/.exec(text);
          if (!match) return null;
          const idx = match.index;
          if (idx > 0 && (text[idx - 1] === '=' || isEscapedAt(text, idx))) {
            return null;
          }
          if (isInsideUnclosedCodeSpan(text, idx)) return null;
          return { index: idx, text: match[0], replaceWith: match[1] };
        },
      }),
    ];
  },
});

const TyporaSubscript = Subscript.extend({
  inclusive: false,
});

const TyporaSuperscript = Superscript.extend({
  inclusive: false,
});

const TyporaTaskItem = TaskItem.extend({
  addInputRules() {
    // Handled by TyporaNestedListInputRules so "- [ ] " and indented "  - [ ] " work cleanly
    return [];
  },
});

function createTyporaTableAlignAttribute(parentAlign: unknown) {
  const baseAttr =
    parentAlign && typeof parentAlign === 'object'
      ? (parentAlign as {
          default?: unknown;
          parseHTML?: (element: HTMLElement) => unknown;
          renderHTML?: (attributes: Record<string, unknown>) => unknown;
        })
      : {};
  const parentParseHTML =
    typeof baseAttr.parseHTML === 'function' ? baseAttr.parseHTML : null;

  return {
    ...baseAttr,
    parseHTML: (element: HTMLElement) => {
      if (element.hasAttribute('data-align-default')) {
        return null;
      }
      return parentParseHTML ? parentParseHTML(element) : null;
    },
  };
}

const TyporaTableHeader = TableHeader.extend({
  addAttributes() {
    const parentAttrs = (this.parent?.() ?? {}) as Record<string, unknown>;
    return {
      ...parentAttrs,
      align: createTyporaTableAlignAttribute(parentAttrs.align),
    };
  },
});

const TyporaTableCell = TableCell.extend({
  addAttributes() {
    const parentAttrs = (this.parent?.() ?? {}) as Record<string, unknown>;
    return {
      ...parentAttrs,
      align: createTyporaTableAlignAttribute(parentAttrs.align),
    };
  },
});

export function createTyporaExtensions(options?: {
  languageCode?: 'zh-CN' | 'en-US';
  isDarkTheme?: boolean;
  showLineNumbers?: boolean;
  documentPath?: string | null;
  placeholder?: (props: { node: PMNode }) => string;
}): Extensions {
  const languageCode = options?.languageCode ?? 'zh-CN';
  const isDarkTheme = options?.isDarkTheme ?? false;
  const showLineNumbers = options?.showLineNumbers ?? true;
  const documentPath = options?.documentPath ?? null;

  return [
    TyporaLeaveOrEnterInlineResolve,
    TyporaClipboardExtension,
    TyporaNestedListInputRules,
    TyporaListKeyboardExtension,
    TyporaTableKeyboardExtension,
    TyporaTripleEmphasisInputRules,
    TyporaStarterKit.configure({
      codeBlock: false,
      link: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
    }),
    TyporaLink.configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      markdownLinks: true,
      HTMLAttributes: {
        rel: 'noopener noreferrer',
      },
    }),
    Underline,
    TyporaHighlight,
    TyporaSubscript,
    TyporaSuperscript,
    TyporaSubSupInputRules,
    ImageNode.configure({
      inline: true,
      allowBase64: true,
      languageCode,
      documentPath,
    }),
    Table.configure({
      resizable: true,
      cellMinWidth: 64,
      renderWrapper: true,
    }),
    TableRow,
    TyporaTableHeader,
    TyporaTableCell,
    TaskList,
    TyporaTaskItem.configure({
      nested: true,
      HTMLAttributes: {
        'data-type': 'taskItem',
        class: 'task-list-item',
      },
    }),
    ...(options?.placeholder
      ? [
          Placeholder.configure({
            placeholder: options.placeholder,
          }),
        ]
      : []),
    DiagramNode.configure({
      languageCode,
      isDarkTheme,
    }),
    CodeBlockEnhanced.configure({
      showLineNumbers,
      languageCode,
    }),
    MathBlockNode.configure({
      languageCode,
    }),
    InlineMathNode.configure({
      languageCode,
    }),
    FrontmatterNode.configure({
      languageCode,
    }),
    HtmlCommentNode.configure({
      languageCode,
    }),
    LinkDefinitionNode.configure({
      languageCode,
    }),
    DetailsBlockNode.configure({
      languageCode,
    }),
    TocNode.configure({
      languageCode,
    }),
    FootnoteRefNode,
    FootnoteDefinitionNode,
    TyporaCompositionInputRuleFlush,
    FocusHighlightExtension,
    HeadingSlugExtension,
    FindHighlightExtension,
  ];
}

const EXTERNAL_URL_SCHEME_RE = /^(?:https?|mailto|tel|sms):/i;
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WINDOWS_DRIVE_PATH_RE = /^[a-zA-Z]:[\\/]/;

export type ClassifiedLinkHref =
  | { kind: 'anchor'; href: string }
  | { kind: 'external'; href: string }
  | { kind: 'local'; href: string };

export function classifyEditorLinkHref(
  rawHref: string
): ClassifiedLinkHref | null {
  let href = String(rawHref ?? '').trim();
  if (href.startsWith('<') && href.endsWith('>') && href.length > 2) {
    href = href.slice(1, -1).trim();
  }
  if (!href) return null;

  if (href.startsWith('#')) {
    return { kind: 'anchor', href };
  }
  if (EXTERNAL_URL_SCHEME_RE.test(href)) {
    return { kind: 'external', href };
  }
  if (
    /^file:\/\//i.test(href) ||
    WINDOWS_DRIVE_PATH_RE.test(href) ||
    !URI_SCHEME_RE.test(href)
  ) {
    return { kind: 'local', href };
  }
  return { kind: 'external', href };
}

function getEditorCtrlLinkTarget(
  event: MouseEvent
): ClassifiedLinkHref | null {
  if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) {
    return null;
  }
  const target = event.target as HTMLElement | null;
  const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
  if (!anchor) return null;
  if (
    anchor.closest('.toc-block, .footnote-ref, .diagram-block, .draw-block')
  ) {
    return null;
  }
  return classifyEditorLinkHref(anchor.getAttribute('href') ?? '');
}

function collectRegexMatches(
  text: string,
  re: RegExp,
  onMatch: (match: RegExpExecArray) => void
): void {
  if (!text) return;
  const localRe = new RegExp(re.source, re.flags);
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = localRe.exec(text)) !== null) {
    if (m[0].length === 0) {
      localRe.lastIndex += 1;
    } else {
      onMatch(m);
    }
    guard += 1;
    if (guard > 5000) break;
  }
}

export function findMatchesInDoc(
  doc: Parameters<typeof DecorationSet.create>[0],
  findState?: FindState
): DocMatchRange[] {
  const re = buildSearchRegex(findState);
  if (!re) return [];

  const results: DocMatchRange[] = [];

  doc.descendants((node, pos) => {
    if (
      node.type.name === 'diagramBlock' ||
      node.type.name === 'mathBlock' ||
      node.type.name === 'frontmatter'
    ) {
      const attrName: 'code' | 'latex' | 'value' =
        node.type.name === 'diagramBlock'
          ? 'code'
          : node.type.name === 'mathBlock'
          ? 'latex'
          : 'value';
      const attrText = String(node.attrs[attrName] ?? '');
      collectRegexMatches(attrText, re, (m) => {
        results.push({
          from: pos,
          to: pos + node.nodeSize,
          kind: 'atom',
          nodePos: pos,
          nodeSize: node.nodeSize,
          attrName,
          attrStart: m.index,
          attrEnd: m.index + m[0].length,
          execResult: m,
        });
      });
      return false;
    }

    if (!node.isTextblock) return true;

    let segments: Array<{
      textStart: number;
      textEnd: number;
      pmStart: number;
    }> = [];
    let fullText = '';

    const flushTextRun = () => {
      if (!fullText) {
        segments = [];
        return;
      }
      const capturedSegments = segments;
      const capturedText = fullText;
      segments = [];
      fullText = '';

      collectRegexMatches(capturedText, re, (m) => {
        const mStart = m.index;
        const mEnd = m.index + m[0].length;
        const mapPos = (offset: number): number | null => {
          for (const seg of capturedSegments) {
            if (offset >= seg.textStart && offset <= seg.textEnd) {
              return seg.pmStart + (offset - seg.textStart);
            }
          }
          return null;
        };
        const from = mapPos(mStart);
        const to = mapPos(mEnd);
        if (from !== null && to !== null && from < to) {
          results.push({ from, to, kind: 'text', execResult: m });
        }
      });
    };

    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        const textStart = fullText.length;
        fullText += child.text;
        segments.push({
          textStart,
          textEnd: fullText.length,
          pmStart: pos + 1 + offset,
        });
      } else {
        flushTextRun();
        if (child.type.name === 'inlineMath') {
          const childPos = pos + 1 + offset;
          const latex = String(child.attrs.latex ?? '');
          collectRegexMatches(latex, re, (m) => {
            results.push({
              from: childPos,
              to: childPos + child.nodeSize,
              kind: 'atom',
              nodePos: childPos,
              nodeSize: child.nodeSize,
              attrName: 'latex',
              attrStart: m.index,
              attrEnd: m.index + m[0].length,
              execResult: m,
            });
          });
        }
      }
    });

    flushTextRun();
    return false;
  });

  return results;
}

const FindHighlightExtension = Extension.create({
  name: 'typoraFindHighlight',
  addStorage() {
    return {
      matches: [] as DocMatchRange[],
      activeIndex: 0,
    };
  },
  addProseMirrorPlugins() {
    const ext = this;
    return [
      new Plugin({
        key: FIND_PLUGIN_KEY,
        props: {
          decorations: ({ doc }) => {
            const storage = ext.storage as {
              matches: DocMatchRange[];
              activeIndex: number;
            };
            if (!storage.matches || storage.matches.length === 0) {
              return DecorationSet.empty;
            }
            const decos: Decoration[] = [];
            const atomNodes = new Map<
              number,
              { nodeSize: number; isActive: boolean }
            >();

            storage.matches.forEach((m, idx) => {
              const isActive = idx === storage.activeIndex;
              if (
                m.kind === 'atom' &&
                typeof m.nodePos === 'number' &&
                typeof m.nodeSize === 'number'
              ) {
                const prev = atomNodes.get(m.nodePos);
                atomNodes.set(m.nodePos, {
                  nodeSize: m.nodeSize,
                  isActive: Boolean(prev?.isActive) || isActive,
                });
                return;
              }
              decos.push(
                Decoration.inline(m.from, m.to, {
                  class: isActive
                    ? 'typora-find-match typora-find-match-active'
                    : 'typora-find-match',
                  style: isActive
                    ? 'background-color: rgba(249, 115, 22, 0.78); color: #ffffff; border-radius: 2px; box-shadow: 0 0 0 1px rgba(249, 115, 22, 0.95);'
                    : 'background-color: rgba(250, 204, 21, 0.42); border-radius: 2px;',
                })
              );
            });

            atomNodes.forEach((info, nodePos) => {
              decos.push(
                Decoration.node(nodePos, nodePos + info.nodeSize, {
                  class: info.isActive
                    ? 'typora-find-node-match typora-find-node-match-active'
                    : 'typora-find-node-match',
                })
              );
            });

            return DecorationSet.create(doc, decos);
          },
        },
      }),
    ];
  },
});

// ============================================================================
// Slash Quick-Insert Commands
// ============================================================================

interface SlashCommandItem {
  id: string;
  keywords: string;
  label: Record<'zh-CN' | 'en-US', string>;
  icon: React.ReactNode;
  run: (editor: NonNullable<ReturnType<typeof useEditor>>, onOpenGallery?: () => void) => void;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'h1',
    keywords: 'h1 heading title 标题 一级',
    label: { 'zh-CN': '一级标题 H1', 'en-US': 'Heading 1' },
    icon: <Heading1 size={14} />,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    id: 'h2',
    keywords: 'h2 heading 标题 二级',
    label: { 'zh-CN': '二级标题 H2', 'en-US': 'Heading 2' },
    icon: <Heading2 size={14} />,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: 'h3',
    keywords: 'h3 heading 标题 三级',
    label: { 'zh-CN': '三级标题 H3', 'en-US': 'Heading 3' },
    icon: <Heading3 size={14} />,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: 'bullet',
    keywords: 'ul bullet list 列表 无序',
    label: { 'zh-CN': '无序列表', 'en-US': 'Bullet List' },
    icon: <List size={14} />,
    run: (ed) => ed.chain().focus().toggleBulletList().run(),
  },
  {
    id: 'task',
    keywords: 'todo task checkbox 任务',
    label: { 'zh-CN': '任务清单', 'en-US': 'Task List' },
    icon: <ListChecks size={14} />,
    run: (ed) => ed.chain().focus().toggleTaskList().run(),
  },
  {
    id: 'table',
    keywords: 'table grid 表格',
    label: { 'zh-CN': '表格 (3×3)', 'en-US': 'Table (3×3)' },
    icon: <TableIcon size={14} />,
    run: (ed) =>
      ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    id: 'code',
    keywords: 'code fence block 代码块',
    label: { 'zh-CN': '代码块', 'en-US': 'Code Block' },
    icon: <Code2 size={14} />,
    run: (ed) => ed.chain().focus().setCodeBlock({ language: 'typescript' }).run(),
  },
  {
    id: 'math',
    keywords: 'math latex katex 公式',
    label: { 'zh-CN': 'KaTeX 公式块', 'en-US': 'Math Block' },
    icon: <Sigma size={14} />,
    run: (ed) => ed.chain().focus().insertMathBlock('').run(),
  },
  {
    id: 'mermaid',
    keywords: 'mermaid flowchart diagram 图表',
    label: { 'zh-CN': 'Mermaid 图表', 'en-US': 'Mermaid Diagram' },
    icon: <GitBranch size={14} />,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertDiagramBlock({
          language: 'mermaid',
          code: 'flowchart TD\n    A[Start] --> B{Decision}\n    B -->|Yes| C[Done]\n    B -->|No| D[Retry]',
        })
        .run(),
  },
  {
    id: 'draw',
    keywords: 'draw whiteboard sketch canvas 白板 画图',
    label: { 'zh-CN': '交互式手绘白板', 'en-US': 'Interactive Whiteboard' },
    icon: <PenTool size={14} />,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertDiagramBlock({
          language: 'draw',
          code: JSON.stringify(getDefaultStarterDrawScene(), null, 2),
        })
        .run(),
  },
  {
    id: 'toc',
    keywords: 'toc table of contents 目录',
    label: { 'zh-CN': '目录 [TOC]', 'en-US': 'Table of Contents [TOC]' },
    icon: <ListTree size={14} />,
    run: (ed) => ed.chain().focus().insertToc().run(),
  },
  {
    id: 'frontmatter',
    keywords: 'yaml frontmatter metadata 属性',
    label: { 'zh-CN': 'YAML Front Matter', 'en-US': 'YAML Front Matter' },
    icon: <FileCode2 size={14} />,
    run: (ed) => ed.chain().focus().insertFrontmatter().run(),
  },
];

// ============================================================================
// Helper Functions
// ============================================================================

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function extractOutlineFromDoc(
  doc: Parameters<typeof DecorationSet.create>[0]
): OutlineItem[] {
  const outline: OutlineItem[] = [];
  const slugCounts = new Map<string, number>();

  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Math.min(6, Math.max(1, Number(node.attrs.level || 1))) as
        | 1
        | 2
        | 3
        | 4
        | 5
        | 6;
      const text = getHeadingPlainText(node);
      if (!text) return false;
      const baseSlug = slugifyHeading(text);
      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
      outline.push({
        id: slug,
        level,
        text,
        slug,
        pos,
      });
      return false;
    }
    return true;
  });

  return outline;
}

const MARKDOWN_BLOCK_LINE_PATTERNS: RegExp[] = [
  /^ {0,3}#{1,6}\s/,
  /^ {0,3}(?:`{3,}|~{3,})/,
  /^ {0,3}\$\$/,
  /^ {0,3}\|.*\|/,
  /^ {0,3}>(?:\s|$)/,
  /^\s*[-*+]\s/,
  /^\s*\d+[.)]\s/,
  /^ {0,3}\[TOC\]\s*$/i,
  /^ {0,3}(?:---+|===+|\*\*\*+)\s*$/,
  /^ {0,3}\[\^[A-Za-z0-9_-]+\]:\s/,
  /^ {0,3}<img\b[^>]*\/?>\s*$/i,
];

const INLINE_MARKDOWN_SYNTAX_RE =
  /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|==[^=\n]+==|`[^`\n]+`|\$[^\s$\n](?:[^$\n]*?[^\s$\n])?\$|!?\[[^[\]\n]*\]\([^\n)]+\)|\*[^\s*\n][^*\n]*[^\s*\n]\*|<\/?(?:u|sub|sup|mark|del|s|img)\b)/;

export function shouldParseAsMarkdownPaste(plainText: string): boolean {
  const normalized = plainText.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return false;
  const lines = normalized.split('\n');
  const hasBlockMarker = lines.some((line) =>
    MARKDOWN_BLOCK_LINE_PATTERNS.some((re) => re.test(line))
  );
  if (hasBlockMarker) return true;
  if (lines.length > 1) {
    if (/\n\s*\n/.test(normalized)) return true;
    if (INLINE_MARKDOWN_SYNTAX_RE.test(normalized)) return true;
  }
  return false;
}

function isShiftPlainPaste(view: Editor['view']): boolean {
  const input = (
    view as unknown as { input?: { shiftKey?: boolean; lastKeyCode?: number } }
  ).input;
  return Boolean(input?.shiftKey && input?.lastKeyCode !== 45);
}

function isInsideRawTextNode(state: EditorState): boolean {
  const { selection } = state;
  if (
    selection instanceof NodeSelection &&
    RAW_TEXT_PASTE_NODE_TYPES.has(selection.node.type.name)
  ) {
    return true;
  }
  const { $from } = selection;
  for (let d = $from.depth; d >= 0; d -= 1) {
    if (RAW_TEXT_PASTE_NODE_TYPES.has($from.node(d).type.name)) {
      return true;
    }
  }
  return false;
}

function handleTyporaCopyOrCut(
  view: EditorView,
  event: ClipboardEvent,
  isCut: boolean
): boolean {
  const target = event.target as HTMLElement | null;
  if (target?.closest('textarea, input')) return false;
  if (isCut && !view.editable) return false;
  const { selection } = view.state;
  if (selection.empty) return false;

  const clipboardData = event.clipboardData;
  if (!clipboardData) return false;

  const { dom, text } = view.serializeForClipboard(selection.content());
  finalizeClipboardWrapperHtml(dom);

  event.preventDefault();
  clipboardData.clearData();
  clipboardData.setData('text/html', dom.innerHTML);
  clipboardData.setData('text/plain', text);

  if (isCut) {
    view.dispatch(
      view.state.tr
        .deleteSelection()
        .scrollIntoView()
        .setMeta('uiEvent', 'cut')
    );
  }
  return true;
}

const TyporaClipboardExtension = Extension.create({
  name: 'typoraClipboard',
  priority: 1050,
  addProseMirrorPlugins() {
    const editor = this.editor;
    const clipboardSerializer = createTyporaClipboardSerializer(editor.schema);
    return [
      new Plugin({
        key: new PluginKey('typoraClipboard'),
        props: {
          clipboardSerializer,
          clipboardTextSerializer: (slice) => serializeSliceToPlainText(slice),
          transformPastedHTML: (html) => normalizePastedHtml(html),
          handlePaste: (view, event) => {
            const clipboardData = event.clipboardData;
            if (!clipboardData) return false;
            const target = event.target as HTMLElement | null;
            if (target?.closest('textarea, input')) return false;

            if (isShiftPlainPaste(view)) {
              const plainText = clipboardData.getData('text/plain') ?? '';
              if (plainText) {
                event.preventDefault();
                return insertPlainText(editor, plainText);
              }
              return false;
            }

            return handleTyporaTextPaste(editor, view, event);
          },
          handleDOMEvents: {
            copy: (view, event) => handleTyporaCopyOrCut(view, event, false),
            cut: (view, event) => handleTyporaCopyOrCut(view, event, true),
          },
        },
      }),
    ];
  },
});

export function handleTyporaTextPaste(
  editor: Editor | null | undefined,
  view: Editor['view'],
  event: ClipboardEvent
): boolean {
  const clipboardData = event.clipboardData;
  if (!clipboardData || !editor) return false;

  if (isShiftPlainPaste(view)) return false;

  const target = event.target as HTMLElement | null;
  if (target?.closest('textarea, input')) return false;

  if (isInsideRawTextNode(view.state)) {
    return false;
  }

  const html = clipboardData.getData('text/html') ?? '';
  const plainText = clipboardData.getData('text/plain') ?? '';

  if (hasRichClipboardHtml(html, plainText)) {
    return false;
  }

  if (!plainText || !shouldParseAsMarkdownPaste(plainText)) {
    return false;
  }

  const parsed = markdownToDoc(plainText);
  const content = parsed.content ?? [];
  if (content.length === 0) return false;

  event.preventDefault();
  editor.chain().focus().insertContent(content).run();
  return true;
}

// ============================================================================
// TyporaEditor Component
// ============================================================================

export const TyporaEditor = forwardRef<TyporaEditorRef, TyporaEditorProps>(
  (
    {
      markdown,
      docKey,
      documentPath = null,
      isVisible = true,
      preferences,
      onChange,
      onStatsChange,
      onOutlineChange,
      onCursorChange,
      onOpenDiagramGallery,
      onSaveAssetImage,
      onOpenLink,
      onNotify,
      scrollToAnchorRequest,
      restoreCursorRequest,
      findState,
      onFindMatchesChange,
    },
    ref
  ) => {
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<Editor | null>(null);
    const lastEmittedMarkdownRef = useRef<string>(markdown);
    const lastDocKeyRef = useRef<string>(docKey);
    const sourceBaselinesRef = useRef<ParsedSourceDocument[] | null>(null);
    if (sourceBaselinesRef.current === null) {
      sourceBaselinesRef.current = [parseSourceDocument(markdown)];
    }
    const suppressUpdateRef = useRef<boolean>(true);
    const scrollPositionsRef = useRef<Map<string, number>>(new Map());
    const isVisibleRef = useRef<boolean>(isVisible);
    isVisibleRef.current = isVisible;
    const prevIsVisibleRef = useRef<boolean>(isVisible);
    const isRestoringScrollRef = useRef<boolean>(false);
    const lastReportedFindRef = useRef<{ total: number; current: number }>({
      total: 0,
      current: 0,
    });
    const activeMatchIndexRef = useRef<number>(0);

    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onStatsRef = useRef(onStatsChange);
    onStatsRef.current = onStatsChange;
    const onOutlineRef = useRef(onOutlineChange);
    onOutlineRef.current = onOutlineChange;
    const onCursorRef = useRef(onCursorChange);
    onCursorRef.current = onCursorChange;
    const onSaveAssetImageRef = useRef(onSaveAssetImage);
    onSaveAssetImageRef.current = onSaveAssetImage;
    const onOpenLinkRef = useRef(onOpenLink);
    onOpenLinkRef.current = onOpenLink;
    const onNotifyRef = useRef(onNotify);
    onNotifyRef.current = onNotify;
    const scrollToHeadingRef = useRef<
      (slugOrId: string, options?: { moveSelection?: boolean }) => boolean
    >(() => false);
    const handledAnchorSeqRef = useRef<number>(-1);
    const handledCursorRestoreSeqRef = useRef<number>(-1);
    const [isModifierPressed, setIsModifierPressed] = useState(false);
    const preferencesRef = useRef(preferences);
    preferencesRef.current = preferences;
    const findStateRef = useRef(findState);
    findStateRef.current = findState;
    const onFindMatchesChangeRef = useRef(onFindMatchesChange);
    onFindMatchesChangeRef.current = onFindMatchesChange;

    // Inline Link / Image prompt modal state (Electron disables window.prompt)
    const [promptModal, setPromptModal] = useState<{
      kind: 'link' | 'image';
      url: string;
      alt: string;
    } | null>(null);

    // Slash command popup state
    const [slashMenu, setSlashMenu] = useState<{
      query: string;
      from: number;
      to: number;
      top: number;
      left: number;
      selectedIndex: number;
    } | null>(null);
    const dismissedSlashPosRef = useRef<number | null>(null);

    const isDarkTheme = useMemo(() => {
      if (!preferences.diagramAutoTheme) return false;
      return (
        THEME_OPTIONS.find((t) => t.id === preferences.theme)?.isDark ?? false
      );
    }, [preferences.diagramAutoTheme, preferences.theme]);

    const initialDoc = useMemo(() => markdownToDoc(markdown), []);

    const handleInsertImageFile = useCallback(
      async (file: File, insertPos?: number) => {
        if (!file.type.startsWith('image/')) return;
        let src: string | null = null;
        try {
          if (onSaveAssetImageRef.current) {
            src = await onSaveAssetImageRef.current(file);
          }
          if (!src) {
            src = await fileToDataUrl(file);
          }
        } catch {
          src = await fileToDataUrl(file).catch(() => null);
        }
        if (!src || !editorRef.current) return;

        const alt = file.name.replace(/\.[^.]+$/, '');
        if (typeof insertPos === 'number') {
          editorRef.current
            .chain()
            .focus()
            .insertContentAt(insertPos, {
              type: 'image',
              attrs: { src, alt },
            })
            .run();
        } else {
          editorRef.current.chain().focus().setImage({ src, alt }).run();
        }
      },
      []
    );

    const updateCursorAndTypewriter = useCallback(
      (ed: NonNullable<typeof editor>) => {
        const { state, view } = ed;
        const { from, head } = state.selection;

        if (onCursorRef.current) {
          const textBefore = state.doc.textBetween(0, from, '\n', '\n');
          const split = textBefore.split('\n');
          onCursorRef.current(split.length, split[split.length - 1].length + 1);
        }

        if (preferencesRef.current.typewriterMode && scrollContainerRef.current) {
          requestAnimationFrame(() => {
            const container = scrollContainerRef.current;
            if (!container) return;
            try {
              const coords = view.coordsAtPos(head);
              const rect = container.getBoundingClientRect();
              const targetY = rect.top + rect.height * 0.45;
              const delta = coords.top - targetY;
              if (Math.abs(delta) > 10) {
                container.scrollBy({ top: delta, behavior: 'smooth' });
              }
            } catch {
              // Ignore invalid selection position during unmount
            }
          });
        }
      },
      []
    );

    const extensions = useMemo(
      () =>
        createTyporaExtensions({
          languageCode: preferencesRef.current.language,
          isDarkTheme,
          showLineNumbers: preferencesRef.current.showLineNumbers,
          documentPath: documentPath ?? null,
          placeholder: ({ node }) => {
            if (node.type.name === 'heading') {
              return preferencesRef.current.language === 'zh-CN'
                ? '输入标题...'
                : 'Heading...';
            }
            return preferencesRef.current.language === 'zh-CN'
              ? '开始写作，或输入 / 快速插入块元素...'
              : 'Type markdown or press / for quick insert...';
          },
        }),
      // Extensions stay reference-stable so TipTap v3 useEditor never re-runs setOptions on re-renders
      // eslint-disable-next-line react-hooks/exhaustive-deps
      []
    );

    const editorProps = useMemo(
      () => ({
        attributes: {
          spellcheck: preferencesRef.current.spellcheck ? 'true' : 'false',
        },
        handleClick: (_view: unknown, _pos: number, event: MouseEvent) => {
          // Claim Ctrl/Cmd+Click during ProseMirror's mouseup phase so blockquote/container
          // NodeSelection does not trigger; actual navigation runs in handleDOMEvents.click.
          return Boolean(getEditorCtrlLinkTarget(event));
        },
        handleDOMEvents: {
          click: (_view: unknown, event: MouseEvent) => {
            if (window.getSelection()?.toString()) return false;
            const classified = getEditorCtrlLinkTarget(event);
            if (!classified) return false;

            event.preventDefault();
            if (classified.kind === 'anchor') {
              const jumped = scrollToHeadingRef.current(classified.href, {
                moveSelection: true,
              });
              if (!jumped) {
                const isZh = preferencesRef.current.language === 'zh-CN';
                onNotifyRef.current?.(
                  'info',
                  isZh
                    ? `未找到对应标题或锚点：${classified.href}`
                    : `Heading or anchor not found: ${classified.href}`
                );
              }
              return true;
            }

            if (classified.kind === 'external') {
              window.open(classified.href, '_blank', 'noopener,noreferrer');
              return true;
            }

            if (onOpenLinkRef.current) {
              void onOpenLinkRef.current(classified.href);
            }
            return true;
          },
        },
        handlePaste: (view: Editor['view'], event: ClipboardEvent) => {
          const clipboardData = event.clipboardData;
          if (!clipboardData) return false;

          const target = event.target as HTMLElement | null;
          if (target?.closest('textarea, input')) return false;

          if (isShiftPlainPaste(view)) return false;

          if (
            !isInsideRawTextNode(view.state) &&
            shouldPreferClipboardImageFile(clipboardData)
          ) {
            const imageFiles = getClipboardImageFiles(clipboardData);
            if (imageFiles.length > 0) {
              event.preventDefault();
              void handleInsertImageFile(imageFiles[0]);
              return true;
            }
          }

          return false;
        },
        handleDrop: (
          view: { posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null },
          event: DragEvent,
          _slice: unknown,
          moved: boolean
        ) => {
          if (moved) return false;
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          const imageFile = Array.from(files).find((f) =>
            f.type.startsWith('image/')
          );
          if (!imageFile) return false;
          event.preventDefault();
          const coords = view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          void handleInsertImageFile(imageFile, coords?.pos);
          return true;
        },
        handleKeyDown: (_view: unknown, event: KeyboardEvent) => {
          const currentEditor = editorRef.current;
          if (!currentEditor) return false;
          if ((event.ctrlKey || event.metaKey) && !event.altKey) {
            const key = event.key.toLowerCase();
            if (!event.shiftKey && ['1', '2', '3', '4', '5', '6'].includes(key)) {
              event.preventDefault();
              const level = Number(key) as 1 | 2 | 3 | 4 | 5 | 6;
              currentEditor.chain().focus().toggleHeading({ level }).run();
              return true;
            }
            if (!event.shiftKey && key === '0') {
              event.preventDefault();
              currentEditor.chain().focus().setParagraph().run();
              return true;
            }
            if (!event.shiftKey && key === 'k') {
              event.preventDefault();
              const existingHref = String(
                currentEditor.getAttributes('link')?.href ?? ''
              );
              setPromptModal({ kind: 'link', url: existingHref, alt: '' });
              return true;
            }
            if (!event.shiftKey && key === 't') {
              event.preventDefault();
              currentEditor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run();
              return true;
            }
            if (event.shiftKey && key === 'm') {
              event.preventDefault();
              currentEditor.chain().focus().insertMathBlock('').run();
              return true;
            }
            if (event.shiftKey && key === 'k') {
              event.preventDefault();
              currentEditor.chain().focus().toggleCodeBlock().run();
              return true;
            }
            if (!event.shiftKey && (key === '\\' || event.code === 'Backslash')) {
              event.preventDefault();
              currentEditor.chain().focus().unsetAllMarks().clearNodes().run();
              return true;
            }
          }
          return false;
        },
      }),
      [handleInsertImageFile]
    );

    // Update Find highlights when query/options/doc change
    const syncFindDecorations = useCallback(
      (ed: NonNullable<typeof editor>, targetIndex?: number) => {
        const storage = (ed.storage as unknown as Record<string, any>)
          .typoraFindHighlight as
          | { matches: DocMatchRange[]; activeIndex: number }
          | undefined;
        if (!storage) return;

        const matches = findMatchesInDoc(ed.state.doc, findStateRef.current);
        const total = matches.length;
        const prevLen = storage.matches?.length ?? 0;
        const nextIdx =
          total === 0
            ? 0
            : typeof targetIndex === 'number'
            ? ((targetIndex % total) + total) % total
            : Math.min(activeMatchIndexRef.current, total - 1);

        activeMatchIndexRef.current = nextIdx;
        storage.matches = matches;
        storage.activeIndex = nextIdx;
        if (total > 0 || prevLen > 0 || typeof targetIndex === 'number') {
          ed.view.dispatch(
            ed.state.tr
              .setMeta('typoraFindUpdated', true)
              .setMeta('preventUpdate', true)
              .setMeta('skipTrailingNode', true)
          );
        }

        const current = total === 0 ? 0 : nextIdx + 1;
        if (
          lastReportedFindRef.current.total !== total ||
          lastReportedFindRef.current.current !== current
        ) {
          lastReportedFindRef.current = { total, current };
          onFindMatchesChangeRef.current?.(total, current);
        }

        if (typeof targetIndex === 'number' && total > 0) {
          const active = matches[nextIdx];
          try {
            if (
              active.kind === 'atom' &&
              typeof active.nodePos === 'number'
            ) {
              const tr = ed.state.tr
                .setSelection(NodeSelection.create(ed.state.doc, active.nodePos))
                .setMeta('preventUpdate', true)
                .setMeta('skipTrailingNode', true);
              ed.view.dispatch(tr);
              const nodeDom = ed.view.nodeDOM(active.nodePos);
              const el =
                nodeDom instanceof HTMLElement
                  ? nodeDom
                  : nodeDom?.parentElement ?? null;
              el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
            } else {
              const tr = ed.state.tr
                .setSelection(
                  TextSelection.create(ed.state.doc, active.from, active.to)
                )
                .setMeta('preventUpdate', true)
                .setMeta('skipTrailingNode', true);
              ed.view.dispatch(tr);
              const domInfo = ed.view.domAtPos(active.from);
              const el =
                domInfo.node instanceof HTMLElement
                  ? domInfo.node
                  : domInfo.node.parentElement;
              el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
            }
          } catch {
            // Ignore selection range errors on atom boundaries
          }
        }
      },
      []
    );

    const editor = useEditor({
      extensions,
      content: initialDoc,
      editorProps,
      onUpdate: ({ editor: ed, transaction }) => {
        if (suppressUpdateRef.current) return;
        if (!transaction.docChanged || transaction.getMeta('preventUpdate')) {
          return;
        }

        const md = docToMarkdownPreservingSource(
          ed.getJSON(),
          sourceBaselinesRef.current ?? []
        );
        if (md !== lastEmittedMarkdownRef.current) {
          lastEmittedMarkdownRef.current = md;
          onChangeRef.current(md);
          onStatsRef.current?.(computeDocumentStats(md));
          onOutlineRef.current?.(extractOutlineFromDoc(ed.state.doc));
        }
        updateCursorAndTypewriter(ed);
        if (findStateRef.current?.isOpen) {
          syncFindDecorations(ed);
        }

        // Check Slash quick-insert trigger
        const { $from, empty } = ed.state.selection;
        if (
          empty &&
          $from.parent.type.name === 'paragraph' &&
          $from.parent.textContent.startsWith('/') &&
          !/\s/.test($from.parent.textContent) &&
          $from.parent.textContent.length <= 18
        ) {
          const blockStart = $from.start($from.depth);
          if (dismissedSlashPosRef.current !== blockStart) {
            const container = scrollContainerRef.current;
            if (container) {
              try {
                const coords = ed.view.coordsAtPos($from.pos);
                const rect = container.getBoundingClientRect();
                setSlashMenu((prev) => ({
                  query: $from.parent.textContent.slice(1),
                  from: blockStart,
                  to: $from.pos,
                  top: coords.bottom - rect.top + container.scrollTop + 4,
                  left: Math.max(16, coords.left - rect.left),
                  selectedIndex:
                    prev && prev.from === blockStart ? prev.selectedIndex : 0,
                }));
                return;
              } catch {
                // Ignore coordinate lookup error
              }
            }
          }
        } else {
          dismissedSlashPosRef.current = null;
        }
        setSlashMenu(null);
      },
      onSelectionUpdate: ({ editor: ed }) => {
        updateCursorAndTypewriter(ed);
        const { $from } = ed.state.selection;
        if (!$from.parent.textContent.startsWith('/')) {
          setSlashMenu(null);
        }
      },
    });

    editorRef.current = editor;

    // Sync runtime preferences (theme, language, line numbers, documentPath, spellcheck) into NodeViews
    useEffect(() => {
      if (!editor) return;
      const normalizedDocPath = documentPath ?? null;
      const storage = editor.storage as unknown as Record<string, any>;
      const prev = storage.typoraPreferences as
        | {
            language?: string;
            isDarkTheme?: boolean;
            showLineNumbers?: boolean;
            documentPath?: string | null;
          }
        | undefined;
      const changed =
        !prev ||
        prev.language !== preferences.language ||
        prev.isDarkTheme !== isDarkTheme ||
        prev.showLineNumbers !== preferences.showLineNumbers ||
        prev.documentPath !== normalizedDocPath;

      storage.typoraPreferences = {
        language: preferences.language,
        isDarkTheme,
        showLineNumbers: preferences.showLineNumbers,
        documentPath: normalizedDocPath,
        onNotify: (
          type: 'success' | 'info' | 'warning' | 'error',
          message: string
        ) => onNotifyRef.current?.(type, message),
      };
      try {
        editor.view.dom.setAttribute(
          'spellcheck',
          preferences.spellcheck ? 'true' : 'false'
        );
        if (changed) {
          editor.view.dispatch(
            editor.state.tr
              .setMeta('typoraPrefsUpdated', true)
              .setMeta('preventUpdate', true)
              .setMeta('skipTrailingNode', true)
          );
        }
        if (preferences.focusMode && isVisible) {
          const activeEl = document.activeElement as HTMLElement | null;
          const isEditingSubcontrol = Boolean(
            activeEl &&
              activeEl.closest(
                'textarea, input, select, .math-block, .diagram-block, .draw-block, .frontmatter-block, .find-replace-bar'
              )
          );
          if (!isEditingSubcontrol) {
            editor.view.focus();
          }
        }
      } catch {
        // Editor view not yet attached
      }
    }, [
      documentPath,
      editor,
      isDarkTheme,
      isVisible,
      preferences.language,
      preferences.showLineNumbers,
      preferences.spellcheck,
      preferences.focusMode,
    ]);

    // Initial stats & outline broadcast once editor mounts
    useEffect(() => {
      if (!editor) return;
      onStatsRef.current?.(computeDocumentStats(markdown));
      onOutlineRef.current?.(extractOutlineFromDoc(editor.state.doc));
    }, [editor, docKey]);

    // Sync external markdown / docKey switches into TipTap without echoing onChange, and preserve per-docKey scrollTop
    useEffect(() => {
      if (!editor) return;
      const docChangedExternally = docKey !== lastDocKeyRef.current;
      const contentDiffersFromEmitted =
        markdown !== lastEmittedMarkdownRef.current;
      const becameVisible = !prevIsVisibleRef.current && isVisible;

      if (
        docChangedExternally &&
        prevIsVisibleRef.current &&
        !isRestoringScrollRef.current &&
        scrollContainerRef.current
      ) {
        scrollPositionsRef.current.set(
          lastDocKeyRef.current,
          scrollContainerRef.current.scrollTop
        );
      }

      if (docChangedExternally || contentDiffersFromEmitted) {
        if (docChangedExternally) {
          sourceBaselinesRef.current = [parseSourceDocument(markdown)];
        } else {
          const nextBaseline = parseSourceDocument(markdown);
          const existing = sourceBaselinesRef.current ?? [];
          const initialBaseline = existing[existing.length - 1];
          sourceBaselinesRef.current =
            initialBaseline && initialBaseline.raw !== nextBaseline.raw
              ? [nextBaseline, initialBaseline]
              : [nextBaseline];
        }
        lastDocKeyRef.current = docKey;
        lastEmittedMarkdownRef.current = markdown;
        const parsed = markdownToDoc(markdown);
        suppressUpdateRef.current = true;
        if (docChangedExternally) {
          isRestoringScrollRef.current = true;
        }
        try {
          if (docChangedExternally) {
            const nextDoc = createDocument(
              parsed,
              editor.schema,
              editor.options.parseOptions
            );
            const freshState = EditorState.create({
              doc: nextDoc,
              plugins: editor.state.plugins,
            });
            editor.view.updateState(freshState);
            editor.emit('selectionUpdate', {
              editor,
              transaction: freshState.tr,
            });
          } else {
            editor.commands.setContent(parsed, { emitUpdate: false });
          }
        } finally {
          suppressUpdateRef.current = false;
        }
        onStatsRef.current?.(computeDocumentStats(markdown));
        onOutlineRef.current?.(extractOutlineFromDoc(editor.state.doc));
        setSlashMenu(null);
      } else if (becameVisible) {
        onStatsRef.current?.(computeDocumentStats(markdown));
        onOutlineRef.current?.(extractOutlineFromDoc(editor.state.doc));
      }

      prevIsVisibleRef.current = isVisible;

      const hasPendingAnchorForCurrentDoc = Boolean(
        scrollToAnchorRequest &&
          scrollToAnchorRequest.docKey === docKey &&
          scrollToAnchorRequest.seq !== handledAnchorSeqRef.current
      );
      const hasPendingCursorRestoreForCurrentDoc = Boolean(
        restoreCursorRequest &&
          restoreCursorRequest.docKey === docKey &&
          restoreCursorRequest.seq !== handledCursorRestoreSeqRef.current
      );

      if (
        (docChangedExternally || becameVisible) &&
        isVisible &&
        !hasPendingAnchorForCurrentDoc &&
        !hasPendingCursorRestoreForCurrentDoc
      ) {
        const targetKey = docKey;
        const savedScrollTop = scrollPositionsRef.current.get(targetKey) ?? 0;
        isRestoringScrollRef.current = true;
        requestAnimationFrame(() => {
          const container = scrollContainerRef.current;
          if (container && lastDocKeyRef.current === targetKey) {
            const prevBehavior = container.style.scrollBehavior;
            container.style.scrollBehavior = 'auto';
            container.scrollTop = savedScrollTop;
            container.style.scrollBehavior = prevBehavior;
          }
          isRestoringScrollRef.current = false;
        });
      }
    }, [editor, docKey, markdown, isVisible, scrollToAnchorRequest, restoreCursorRequest]);

    // Track Ctrl/Cmd modifier key so links show pointer feedback when ready to jump
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey) {
          setIsModifierPressed(true);
        }
      };
      const handleKeyUp = (e: KeyboardEvent) => {
        if (!e.ctrlKey && !e.metaKey) {
          setIsModifierPressed(false);
        }
      };
      const handleBlur = () => setIsModifierPressed(false);
      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      window.addEventListener('blur', handleBlur);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('blur', handleBlur);
      };
    }, []);

    // Release mount-time update suppression once initial mount effects have run
    useEffect(() => {
      if (!editor) return;
      suppressUpdateRef.current = false;
    }, [editor]);

    useEffect(() => {
      if (!editor) return;
      syncFindDecorations(editor);
    }, [
      editor,
      docKey,
      markdown,
      findState?.isOpen,
      findState?.query,
      findState?.caseSensitive,
      findState?.wholeWord,
      findState?.useRegex,
      syncFindDecorations,
    ]);

    const filteredSlashCommands = useMemo(() => {
      if (!slashMenu) return [];
      const q = slashMenu.query.trim().toLowerCase();
      if (!q) return SLASH_COMMANDS;
      return SLASH_COMMANDS.filter(
        (cmd) =>
          cmd.keywords.toLowerCase().includes(q) ||
          cmd.label['zh-CN'].toLowerCase().includes(q) ||
          cmd.label['en-US'].toLowerCase().includes(q)
      );
    }, [slashMenu]);

    const executeSlashCommand = useCallback(
      (item: SlashCommandItem) => {
        if (!editor || !slashMenu) return;
        const { from, to } = slashMenu;
        setSlashMenu(null);
        editor.chain().focus().deleteRange({ from, to }).run();
        item.run(editor, onOpenDiagramGallery);
      },
      [editor, onOpenDiagramGallery, slashMenu]
    );

    // Keyboard navigation for Slash command popover
    useEffect(() => {
      if (!slashMenu || filteredSlashCommands.length === 0) return;
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashMenu((prev) =>
            prev
              ? {
                  ...prev,
                  selectedIndex:
                    (prev.selectedIndex + 1) % filteredSlashCommands.length,
                }
              : null
          );
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashMenu((prev) =>
            prev
              ? {
                  ...prev,
                  selectedIndex:
                    (prev.selectedIndex - 1 + filteredSlashCommands.length) %
                    filteredSlashCommands.length,
                }
              : null
          );
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen =
            filteredSlashCommands[
              Math.min(slashMenu.selectedIndex, filteredSlashCommands.length - 1)
            ];
          if (chosen) executeSlashCommand(chosen);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          dismissedSlashPosRef.current = slashMenu.from;
          setSlashMenu(null);
        }
      };
      window.addEventListener('keydown', handleKey, true);
      return () => window.removeEventListener('keydown', handleKey, true);
    }, [slashMenu, filteredSlashCommands, executeSlashCommand]);

    const insertMarkdownSnippet = useCallback(
      (snippet: string) => {
        if (!editor) return;
        const parsed = markdownToDoc(snippet);
        const content = parsed.content ?? [];
        if (content.length > 0) {
          editor.chain().focus().insertContent(content).run();
        }
      },
      [editor]
    );

    const scrollToHeading = useCallback(
      (slugOrId: string, options?: { moveSelection?: boolean }): boolean => {
        if (!editor) return false;
        const outline = extractOutlineFromDoc(editor.state.doc);
        const target = findMatchingOutlineHeading(outline, slugOrId);
        if (target && typeof target.pos === 'number') {
          try {
            if (options?.moveSelection) {
              const targetPos = Math.min(
                target.pos + 1,
                editor.state.doc.content.size
              );
              const sel = Selection.near(editor.state.doc.resolve(targetPos));
              const tr = editor.state.tr
                .setSelection(sel)
                .setMeta('preventUpdate', true)
                .setMeta('skipTrailingNode', true);
              editor.view.dispatch(tr);
            }
            const domInfo = editor.view.domAtPos(
              Math.min(target.pos + 1, editor.state.doc.content.size)
            );
            const el =
              domInfo.node instanceof HTMLElement
                ? domInfo.node
                : domInfo.node.parentElement;
            const headingEl = el?.closest('h1, h2, h3, h4, h5, h6') ?? el;
            headingEl?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
            return true;
          } catch {
            // Ignore invalid DOM position
          }
        }

        const normalized = normalizeAnchorFragment(slugOrId);
        if (!normalized) return false;
        try {
          const pmRoot = editor.view.dom;
          if (normalized.toLowerCase().startsWith('fn-')) {
            const fnId = normalized.slice(3);
            const fnEl = pmRoot.querySelector(
              `[data-footnote-id="${CSS.escape(fnId)}"]`
            );
            if (fnEl) {
              fnEl.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
              return true;
            }
          }
          const domAnchor =
            pmRoot.querySelector(`[id="${CSS.escape(normalized)}"]`) ??
            pmRoot.querySelector(`a[name="${CSS.escape(normalized)}"]`);
          if (domAnchor) {
            domAnchor.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
            return true;
          }
        } catch {
          // Ignore invalid selector
        }
        return false;
      },
      [editor]
    );
    scrollToHeadingRef.current = scrollToHeading;

    useEffect(() => {
      if (
        !editor ||
        !isVisible ||
        !scrollToAnchorRequest ||
        scrollToAnchorRequest.docKey !== docKey ||
        scrollToAnchorRequest.seq === handledAnchorSeqRef.current
      ) {
        return;
      }
      handledAnchorSeqRef.current = scrollToAnchorRequest.seq;
      const anchor = scrollToAnchorRequest.anchor;
      const targetKey = docKey;
      const rafId = requestAnimationFrame(() => {
        if (lastDocKeyRef.current !== targetKey) return;
        const jumped = scrollToHeading(anchor, { moveSelection: true });
        if (!jumped) {
          const isZh = preferencesRef.current.language === 'zh-CN';
          onNotifyRef.current?.(
            'info',
            isZh
              ? `已打开文档，但未找到对应锚点：#${normalizeAnchorFragment(anchor)}`
              : `Opened document, but anchor not found: #${normalizeAnchorFragment(anchor)}`
          );
        }
      });
      return () => cancelAnimationFrame(rafId);
    }, [editor, docKey, isVisible, scrollToAnchorRequest, scrollToHeading]);

    useEffect(() => {
      if (
        !editor ||
        !isVisible ||
        !restoreCursorRequest ||
        restoreCursorRequest.docKey !== docKey ||
        restoreCursorRequest.seq === handledCursorRestoreSeqRef.current
      ) {
        return;
      }
      handledCursorRestoreSeqRef.current = restoreCursorRequest.seq;
      const { snapshot } = restoreCursorRequest;
      const targetKey = docKey;
      const activeMd = lastEmittedMarkdownRef.current ?? markdown;
      const mapped = getPmPosForMarkdownOffset(
        editor.state.doc,
        activeMd,
        snapshot.offset
      );

      let targetSelection: Selection | null = null;
      try {
        if (mapped.isAtomNode) {
          targetSelection = NodeSelection.create(editor.state.doc, mapped.pos);
        } else {
          const clamped = Math.max(
            0,
            Math.min(editor.state.doc.content.size, mapped.pos)
          );
          targetSelection = Selection.near(editor.state.doc.resolve(clamped), 1);
        }
      } catch {
        try {
          const clamped = Math.max(
            0,
            Math.min(editor.state.doc.content.size, mapped.pos)
          );
          targetSelection = Selection.near(editor.state.doc.resolve(clamped));
        } catch {
          targetSelection = null;
        }
      }

      isRestoringScrollRef.current = true;
      if (targetSelection) {
        const tr = editor.state.tr
          .setSelection(targetSelection)
          .setMeta('preventUpdate', true)
          .setMeta('skipTrailingNode', true);
        editor.view.dispatch(tr);
      }
      // Call ProseMirror's view.focus() so both focusPreventScroll and domSel.sync() run
      editor.view.focus();

      onCursorRef.current?.(mapped.line, mapped.column);

      const rafId = requestAnimationFrame(() => {
        try {
          if (editor.isDestroyed || lastDocKeyRef.current !== targetKey) return;
          if (!editor.view.hasFocus()) {
            editor.view.focus();
          }
          const container = scrollContainerRef.current;
          if (container) {
            try {
              const head = editor.state.selection.head;
              const coords = editor.view.coordsAtPos(head);
              const rect = container.getBoundingClientRect();
              const rawOffset =
                typeof snapshot.viewportOffsetPx === 'number' &&
                container.clientHeight > 0
                  ? Math.max(
                      24,
                      Math.min(
                        Math.max(24, container.clientHeight - 48),
                        snapshot.viewportOffsetPx
                      )
                    )
                  : container.clientHeight * 0.4;
              const delta = coords.top - (rect.top + rawOffset);
              const prevBehavior = container.style.scrollBehavior;
              container.style.scrollBehavior = 'auto';
              container.scrollTop = Math.max(0, container.scrollTop + delta);
              container.style.scrollBehavior = prevBehavior;
            } catch {
              // Ignore coordsAtPos errors in headless test environments
            }
          }
        } finally {
          isRestoringScrollRef.current = false;
        }
      });
      return () => {
        cancelAnimationFrame(rafId);
        isRestoringScrollRef.current = false;
      };
    }, [editor, docKey, isVisible, markdown, restoreCursorRequest]);

    const getExportBodyHtml = useCallback((): string => {
      if (!editor) return '';
      const pmRoot = editor.view.dom;
      const clone = pmRoot.cloneNode(true) as HTMLElement;

      // Strip interactive editor UI controls & transient widgets
      const stripSelectors = [
        '.diagram-toolbar',
        '.draw-toolbar',
        '.diagram-hover-zoom-btn',
        '.diagram-code-pane',
        '.diagram-error-banner',
        '.code-actions',
        '.code-copy-btn',
        '.code-lang-pill',
        '.code-block-lang',
        '.math-toolbar',
        '.math-edit-drawer',
        '.math-inline-popover',
        '.math-block-badge',
        '.code-source-footer',
        '.code-source-mirror',
        '.typora-image-toolbar',
        '.typora-image-zoom-btn',
        '.typora-image-edit-popover',
        '.typora-image-resize-handle',
        '.typora-image-size-badge',
        '[data-export-ignore="true"]',
        '.ProseMirror-trailingBreak',
        '.ProseMirror-separator',
      ];
      clone.querySelectorAll('.math-block[data-mode="code"]').forEach((el) => {
        el.setAttribute('data-mode', 'preview');
      });
      clone.querySelectorAll(stripSelectors.join(',')).forEach((el) => el.remove());

      // Convert interactive frontmatter textareas to clean <pre>
      clone.querySelectorAll('.frontmatter-textarea').forEach((ta) => {
        const pre = document.createElement('pre');
        pre.className = 'frontmatter-content';
        pre.textContent = (ta as HTMLTextAreaElement).value;
        ta.replaceWith(pre);
      });

      // Unwrap find highlight spans & classes
      clone.querySelectorAll('.typora-find-match').forEach((span) => {
        span.replaceWith(document.createTextNode(span.textContent ?? ''));
      });
      clone
        .querySelectorAll('.typora-find-node-match, .typora-find-node-match-active')
        .forEach((el) => {
          el.classList.remove(
            'typora-find-node-match',
            'typora-find-node-match-active'
          );
        });

      return `<div class="ProseMirror">${clone.innerHTML}</div>`;
    }, [editor]);

    const applyMenuAction = useCallback(
      (action: MenuAction, payload?: unknown) => {
        if (!editor) return;

        switch (action) {
          case 'undo':
            editor.chain().focus().undo().run();
            break;
          case 'redo':
            editor.chain().focus().redo().run();
            break;
          case 'copy-as-markdown': {
            const activeEl =
              typeof document !== 'undefined'
                ? document.activeElement
                : null;
            if (
              activeEl &&
              (activeEl instanceof HTMLTextAreaElement ||
                activeEl instanceof HTMLInputElement) &&
              editor.view.dom.contains(activeEl)
            ) {
              const start = activeEl.selectionStart ?? 0;
              const end = activeEl.selectionEnd ?? 0;
              const selected =
                end > start ? activeEl.value.slice(start, end) : activeEl.value;
              void writeClipboardText(selected);
              break;
            }
            const md = serializeSelectionToMarkdown(editor.state);
            void writeClipboardText(md);
            break;
          }
          case 'paste-as-plain-text': {
            const activeEl =
              typeof document !== 'undefined'
                ? document.activeElement
                : null;
            navigator.clipboard
              ?.readText()
              .then((text) => {
                if (!text) return;
                if (
                  activeEl &&
                  (activeEl instanceof HTMLTextAreaElement ||
                    activeEl instanceof HTMLInputElement) &&
                  editor.view.dom.contains(activeEl)
                ) {
                  const start = activeEl.selectionStart ?? activeEl.value.length;
                  const end = activeEl.selectionEnd ?? activeEl.value.length;
                  activeEl.focus();
                  if (
                    typeof document.execCommand === 'function' &&
                    document.execCommand('insertText', false, text)
                  ) {
                    return;
                  }
                  activeEl.setRangeText(text, start, end, 'end');
                  activeEl.dispatchEvent(new Event('input', { bubbles: true }));
                  return;
                }
                editor.commands.focus();
                insertPlainText(editor, text);
              })
              .catch(() => undefined);
            break;
          }
          case 'heading-1':
          case 'heading-2':
          case 'heading-3':
          case 'heading-4':
          case 'heading-5':
          case 'heading-6': {
            const level = Number(action.split('-')[1]) as 1 | 2 | 3 | 4 | 5 | 6;
            editor.chain().focus().toggleHeading({ level }).run();
            break;
          }
          case 'paragraph':
            editor.chain().focus().setParagraph().run();
            break;
          case 'blockquote':
            editor.chain().focus().toggleBlockquote().run();
            break;
          case 'bullet-list':
            editor.chain().focus().toggleBulletList().run();
            break;
          case 'ordered-list':
            editor.chain().focus().toggleOrderedList().run();
            break;
          case 'task-list':
            editor.chain().focus().toggleTaskList().run();
            break;
          case 'horizontal-rule':
            editor.chain().focus().setHorizontalRule().run();
            break;
          case 'insert-table':
            editor
              .chain()
              .focus()
              .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
              .run();
            break;
          case 'insert-code-block':
            editor.chain().focus().toggleCodeBlock().run();
            break;
          case 'insert-math-block':
            editor.chain().focus().insertMathBlock('').run();
            break;
          case 'insert-diagram':
            editor
              .chain()
              .focus()
              .insertDiagramBlock({
                language: 'mermaid',
                code: 'flowchart TD\n    A[Start] --> B{Condition}\n    B -->|Yes| C[Process]\n    B -->|No| D[End]',
              })
              .run();
            break;
          case 'insert-draw':
            editor
              .chain()
              .focus()
              .insertDiagramBlock({
                language: 'draw',
                code: JSON.stringify(getDefaultStarterDrawScene(), null, 2),
              })
              .run();
            break;
          case 'insert-diagram-preset': {
            const presetId = typeof payload === 'string' ? payload : '';
            const tpl =
              getDiagramTemplateById(presetId) ??
              DIAGRAM_TEMPLATES.find(
                (t) => t.diagramType === presetId || t.id === presetId
              );
            if (tpl) {
              editor
                .chain()
                .focus()
                .insertDiagramBlock({
                  language: tpl.language,
                  code: tpl.code,
                })
                .run();
            }
            break;
          }
          case 'diagram-gallery':
            onOpenDiagramGallery?.();
            break;
          case 'insert-toc':
            editor.chain().focus().insertToc().run();
            break;
          case 'insert-alert': {
            const alertType = normalizeAlertType(payload) ?? 'note';
            const { $from } = editor.state.selection;
            let bqPos: number | null = null;
            for (let d = $from.depth; d > 0; d -= 1) {
              if ($from.node(d).type.name === 'blockquote') {
                bqPos = $from.before(d);
                break;
              }
            }
            if (bqPos !== null) {
              editor
                .chain()
                .focus()
                .command(({ tr }) => {
                  const bqNode = tr.doc.nodeAt(bqPos!);
                  if (!bqNode) return false;
                  tr.setNodeMarkup(bqPos!, undefined, {
                    ...bqNode.attrs,
                    alertType,
                  });
                  return true;
                })
                .run();
            } else {
              editor
                .chain()
                .focus()
                .insertContent({
                  type: 'blockquote',
                  attrs: { alertType },
                  content: [{ type: 'paragraph' }],
                })
                .command(({ tr }) => {
                  const { $from: nextFrom } = tr.selection;
                  if (
                    nextFrom.depth >= 2 &&
                    nextFrom.node(nextFrom.depth - 1).type.name === 'blockquote'
                  ) {
                    return true;
                  }
                  const target = Math.max(1, tr.selection.from - 1);
                  tr.setSelection(Selection.near(tr.doc.resolve(target), -1));
                  return true;
                })
                .run();
            }
            break;
          }
          case 'insert-frontmatter':
            editor.chain().focus().insertFrontmatter().run();
            break;
          case 'bold':
            editor.chain().focus().toggleBold().run();
            break;
          case 'italic':
            editor.chain().focus().toggleItalic().run();
            break;
          case 'underline':
            editor.chain().focus().toggleUnderline().run();
            break;
          case 'strike':
            editor.chain().focus().toggleStrike().run();
            break;
          case 'highlight':
            editor.chain().focus().toggleHighlight().run();
            break;
          case 'inline-code':
            editor.chain().focus().toggleCode().run();
            break;
          case 'inline-math': {
            const { from, to, empty } = editor.state.selection;
            const selectedText = empty
              ? ''
              : editor.state.doc.textBetween(from, to, ' ');
            editor
              .chain()
              .focus()
              .insertInlineMath(selectedText || 'E = mc^2')
              .run();
            break;
          }
          case 'subscript':
            editor.chain().focus().toggleSubscript().run();
            break;
          case 'superscript':
            editor.chain().focus().toggleSuperscript().run();
            break;
          case 'link': {
            const existingHref = String(editor.getAttributes('link')?.href ?? '');
            setPromptModal({ kind: 'link', url: existingHref, alt: '' });
            break;
          }
          case 'image':
            setPromptModal({ kind: 'image', url: '', alt: '' });
            break;
          case 'clear-format':
            editor.chain().focus().unsetAllMarks().clearNodes().run();
            break;
          default:
            break;
        }
      },
      [editor, onOpenDiagramGallery]
    );

    const getCursorSnapshot = useCallback((): EditorCursorSnapshot | null => {
      if (!editor || editor.isDestroyed) return null;
      const activeMd = lastEmittedMarkdownRef.current ?? markdown;
      const container = scrollContainerRef.current;

      // Support cursor inside diagram/math/frontmatter code textareas
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLTextAreaElement &&
        editor.view.dom.contains(activeEl)
      ) {
        const blockEl = activeEl.closest(
          '.diagram-block, .math-block, .frontmatter-block'
        );
        if (blockEl) {
          try {
            const domPos = editor.view.posAtDOM(blockEl, 0);
            let blockIdx = -1;
            let cursorPos = 0;
            for (let i = 0; i < editor.state.doc.childCount; i += 1) {
              const child = editor.state.doc.child(i);
              if (domPos >= cursorPos && domPos <= cursorPos + child.nodeSize) {
                blockIdx = i;
                break;
              }
              cursorPos += child.nodeSize;
            }
            if (blockIdx >= 0) {
              const parsed = parseSourceDocument(activeMd);
              const meta = parsed.blocks[blockIdx];
              if (meta) {
                const firstNl = meta.raw.indexOf('\n');
                const lastNl = meta.raw.lastIndexOf('\n');
                const innerBaseLf =
                  firstNl >= 0
                    ? meta.startChar + firstNl + 1
                    : meta.startChar;
                const innerMaxLf =
                  lastNl > firstNl
                    ? meta.startChar + lastNl
                    : meta.endChar;
                const innerLf = Math.min(
                  innerMaxLf,
                  innerBaseLf + (activeEl.selectionStart ?? 0)
                );
                const offset = lfOffsetToRawOffset(activeMd, innerLf);
                const { line, column } = offsetToLineColumn(activeMd, offset);
                const viewportOffsetPx = container
                  ? Math.max(
                      0,
                      activeEl.getBoundingClientRect().top -
                        container.getBoundingClientRect().top
                    )
                  : undefined;
                return { offset, line, column, viewportOffsetPx };
              }
            }
          } catch {
            // Fall through to ProseMirror selection mapping
          }
        }
      }

      const pmPos = editor.state.selection.from;
      const offset = getMarkdownOffsetForPmPos(editor.state.doc, pmPos, activeMd);
      const { line, column } = offsetToLineColumn(activeMd, offset);
      let viewportOffsetPx: number | undefined;
      if (container && container.clientHeight > 0) {
        try {
          const coords = editor.view.coordsAtPos(editor.state.selection.head);
          const rect = container.getBoundingClientRect();
          viewportOffsetPx = Math.max(0, coords.top - rect.top);
        } catch {
          viewportOffsetPx = undefined;
        }
      }
      return { offset, line, column, viewportOffsetPx };
    }, [editor, markdown]);

    useImperativeHandle(
      ref,
      () => ({
        applyMenuAction,
        insertMarkdownBlock: insertMarkdownSnippet,
        insertDiagramTemplate: (language: string, code: string) => {
          editor
            ?.chain()
            .focus()
            .insertDiagramBlock({ language, code })
            .run();
        },
        insertTable: (rows: number, cols: number) => {
          editor
            ?.chain()
            .focus()
            .insertTable({
              rows: Math.max(1, rows),
              cols: Math.max(1, cols),
              withHeaderRow: true,
            })
            .run();
        },
        scrollToHeading,
        getExportBodyHtml,
        getCursorSnapshot,
        focus: () => {
          editor?.commands.focus();
        },
        findNext: () => {
          if (!editor) return;
          syncFindDecorations(editor, activeMatchIndexRef.current + 1);
        },
        findPrevious: () => {
          if (!editor) return;
          syncFindDecorations(editor, activeMatchIndexRef.current - 1);
        },
        replaceCurrent: () => {
          if (!editor) return;
          const storage = (editor.storage as unknown as Record<string, any>)
            .typoraFindHighlight as
            | { matches: DocMatchRange[]; activeIndex: number }
            | undefined;
          if (!storage || storage.matches.length === 0) return;
          const match =
            storage.matches[
              Math.min(storage.activeIndex, storage.matches.length - 1)
            ];
          const replacement = findStateRef.current?.replaceText ?? '';
          const resolved = findStateRef.current?.useRegex
            ? expandRegexReplacement(replacement, match.execResult)
            : replacement;

          if (
            match.kind === 'atom' &&
            typeof match.nodePos === 'number' &&
            match.attrName &&
            typeof match.attrStart === 'number' &&
            typeof match.attrEnd === 'number'
          ) {
            const targetPos = match.nodePos;
            const attrName = match.attrName;
            const start = match.attrStart;
            const end = match.attrEnd;
            editor
              .chain()
              .focus()
              .command(({ tr }) => {
                const targetNode = tr.doc.nodeAt(targetPos);
                if (!targetNode) return false;
                const prevVal = String(targetNode.attrs[attrName] ?? '');
                const nextVal =
                  prevVal.slice(0, start) + resolved + prevVal.slice(end);
                tr.setNodeMarkup(targetPos, undefined, {
                  ...targetNode.attrs,
                  [attrName]: nextVal,
                });
                return true;
              })
              .run();
            return;
          }

          editor
            .chain()
            .focus()
            .command(({ tr }) => {
              if (resolved) {
                tr.insertText(resolved, match.from, match.to);
              } else {
                tr.delete(match.from, match.to);
              }
              return true;
            })
            .run();
        },
        replaceAll: () => {
          if (!editor) return;
          const matches = findMatchesInDoc(
            editor.state.doc,
            findStateRef.current
          );
          if (matches.length === 0) return;
          const replacement = findStateRef.current?.replaceText ?? '';
          const useRegex = Boolean(findStateRef.current?.useRegex);
          editor
            .chain()
            .focus()
            .command(({ tr }) => {
              // Apply in reverse order so earlier positions remain valid
              for (let i = matches.length - 1; i >= 0; i -= 1) {
                const m = matches[i];
                const resolved = useRegex
                  ? expandRegexReplacement(replacement, m.execResult)
                  : replacement;
                if (
                  m.kind === 'atom' &&
                  typeof m.nodePos === 'number' &&
                  m.attrName &&
                  typeof m.attrStart === 'number' &&
                  typeof m.attrEnd === 'number'
                ) {
                  const targetNode = tr.doc.nodeAt(m.nodePos);
                  if (!targetNode) continue;
                  const prevVal = String(targetNode.attrs[m.attrName] ?? '');
                  const nextVal =
                    prevVal.slice(0, m.attrStart) +
                    resolved +
                    prevVal.slice(m.attrEnd);
                  tr.setNodeMarkup(m.nodePos, undefined, {
                    ...targetNode.attrs,
                    [m.attrName]: nextVal,
                  });
                } else if (resolved) {
                  tr.insertText(resolved, m.from, m.to);
                } else {
                  tr.delete(m.from, m.to);
                }
              }
              return true;
            })
            .run();
        },
      }),
      [
        applyMenuAction,
        editor,
        getCursorSnapshot,
        getExportBodyHtml,
        insertMarkdownSnippet,
        scrollToHeading,
        syncFindDecorations,
      ]
    );

    const handleEditorScroll = useCallback(() => {
      if (!isVisibleRef.current || isRestoringScrollRef.current) return;
      const container = scrollContainerRef.current;
      if (!container) return;
      scrollPositionsRef.current.set(lastDocKeyRef.current, container.scrollTop);
    }, []);

    const focusOrAppendTrailingParagraph = useCallback(() => {
      if (!editor || editor.isDestroyed) return;
      const { state, view } = editor;
      const { doc, schema } = state;
      const lastNode = doc.lastChild;
      const paraType = schema.nodes.paragraph;
      if (!paraType) return;

      if (lastNode && lastNode.type === paraType && lastNode.content.size === 0) {
        const targetPos = Math.max(1, doc.content.size - 1);
        const tr = state.tr
          .setSelection(TextSelection.create(doc, targetPos))
          .setMeta('preventUpdate', true)
          .setMeta('skipTrailingNode', true);
        view.dispatch(tr);
        view.focus();
        return;
      }

      const endPos = doc.content.size;
      const tr = state.tr
        .insert(endPos, paraType.create())
        .setMeta('preventUpdate', true);
      tr.setSelection(TextSelection.create(tr.doc, endPos + 1));
      tr.scrollIntoView();
      view.dispatch(tr);
      view.focus();
    }, [editor]);

    const handleEditorContainerClick = useCallback(
      (e: React.MouseEvent<HTMLDivElement>) => {
        if (!editor || editor.isDestroyed || e.button !== 0) return;
        if (window.getSelection()?.toString()) return;

        const target = e.target as HTMLElement | null;
        if (!target) return;

        const scrollEl = scrollContainerRef.current;
        const contentEl = contentRef.current;
        const pmEl = editor.view.dom;
        if (target !== scrollEl && target !== contentEl && target !== pmEl) {
          return;
        }

        const lastChild = pmEl.lastElementChild as HTMLElement | null;
        if (!lastChild) {
          focusOrAppendTrailingParagraph();
          return;
        }

        const lastDocNode = editor.state.doc.lastChild;
        const lastIsEmptyPara =
          lastDocNode?.type.name === 'paragraph' &&
          lastDocNode.content.size === 0;
        const anchorEl =
          lastIsEmptyPara && lastChild.previousElementSibling
            ? (lastChild.previousElementSibling as HTMLElement)
            : lastChild;
        const rect = anchorEl.getBoundingClientRect();
        const isBelow =
          rect.height === 0 ? target !== pmEl : e.clientY > rect.bottom;
        if (isBelow) {
          focusOrAppendTrailingParagraph();
        }
      },
      [editor, focusOrAppendTrailingParagraph]
    );

    const isZh = preferences.language === 'zh-CN';

    return (
      <div
        ref={scrollContainerRef}
        className={`typora-editor-scroll${
          preferences.focusMode ? ' focus-mode' : ''
        }${preferences.typewriterMode ? ' typewriter-mode' : ''}${
          isModifierPressed ? ' typora-mod-key' : ''
        }`}
        data-testid="typora-editor"
        onScroll={handleEditorScroll}
        onClick={handleEditorContainerClick}
        onMouseMove={(e) => {
          const next = Boolean(e.ctrlKey || e.metaKey);
          if (next !== isModifierPressed) {
            setIsModifierPressed(next);
          }
        }}
      >
        <div
          ref={contentRef}
          className="typora-content"
          style={
            {
              '--editor-max-width': `${preferences.contentWidth}px`,
              '--editor-font-size': `${preferences.fontSize}px`,
              '--editor-line-height': `${preferences.lineHeight}`,
            } as React.CSSProperties
          }
        >
          <EditorContent editor={editor} />
        </div>

        {editor ? (
          <TableFloatingToolbar
            editor={editor}
            languageCode={preferences.language}
            scrollContainerRef={scrollContainerRef}
          />
        ) : null}

        {slashMenu && filteredSlashCommands.length > 0 ? (
          <div
            className="menu-dropdown"
            style={{
              position: 'absolute',
              top: slashMenu.top,
              left: slashMenu.left,
              minWidth: 230,
              zIndex: 65,
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="menu-dropdown-label">
              {isZh ? '快速插入' : 'Quick Insert'}
            </div>
            {filteredSlashCommands.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                className="menu-dropdown-item"
                style={{
                  backgroundColor:
                    idx === slashMenu.selectedIndex
                      ? 'var(--accent-soft)'
                      : undefined,
                  color:
                    idx === slashMenu.selectedIndex
                      ? 'var(--accent-color)'
                      : undefined,
                }}
                onClick={() => executeSlashCommand(cmd)}
              >
                <span className="menu-dropdown-item-left">
                  {cmd.icon}
                  <span>{cmd.label[preferences.language]}</span>
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {promptModal ? (
          <div
            className="modal-backdrop"
            onClick={() => setPromptModal(null)}
          >
            <div
              className="modal-card modal-card--sm"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 className="modal-title">
                  {promptModal.kind === 'link'
                    ? isZh
                      ? '插入 / 编辑超链接'
                      : 'Insert / Edit Link'
                    : isZh
                    ? '插入图片'
                    : 'Insert Image'}
                </h3>
              </div>
              <div
                className="modal-body"
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <input
                  type="text"
                  autoFocus
                  className="pref-input"
                  value={promptModal.url}
                  placeholder={
                    promptModal.kind === 'link'
                      ? 'https://example.com'
                      : 'https://... or ./assets/image.png'
                  }
                  onChange={(e) =>
                    setPromptModal((prev) =>
                      prev ? { ...prev, url: e.target.value } : null
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setPromptModal(null);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (promptModal.kind === 'link') {
                        if (promptModal.url.trim()) {
                          editor
                            ?.chain()
                            .focus()
                            .extendMarkRange('link')
                            .setLink({ href: promptModal.url.trim() })
                            .run();
                        } else {
                          editor?.chain().focus().unsetLink().run();
                        }
                      } else if (promptModal.url.trim()) {
                        editor
                          ?.chain()
                          .focus()
                          .setImage({
                            src: promptModal.url.trim(),
                            alt: promptModal.alt.trim() || undefined,
                          })
                          .run();
                      }
                      setPromptModal(null);
                    }
                  }}
                />
                {promptModal.kind === 'image' ? (
                  <>
                    <input
                      type="text"
                      className="pref-input"
                      value={promptModal.alt}
                      placeholder={isZh ? '图片描述 (Alt 文本)' : 'Image Alt Text'}
                      onChange={(e) =>
                        setPromptModal((prev) =>
                          prev ? { ...prev, alt: e.target.value } : null
                        )
                      }
                    />
                    <label
                      className="btn"
                      style={{ alignSelf: 'flex-start', cursor: 'pointer' }}
                    >
                      <span>{isZh ? '从本地选择图片...' : 'Choose Local Image...'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setPromptModal(null);
                            void handleInsertImageFile(file);
                          }
                        }}
                      />
                    </label>
                  </>
                ) : null}
              </div>
              <div className="modal-footer">
                {promptModal.kind === 'link' ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      editor?.chain().focus().unsetLink().run();
                      setPromptModal(null);
                    }}
                  >
                    {isZh ? '移除链接' : 'Remove Link'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPromptModal(null)}
                >
                  {isZh ? '取消' : 'Cancel'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (promptModal.kind === 'link') {
                      if (promptModal.url.trim()) {
                        editor
                          ?.chain()
                          .focus()
                          .extendMarkRange('link')
                          .setLink({ href: promptModal.url.trim() })
                          .run();
                      } else {
                        editor?.chain().focus().unsetLink().run();
                      }
                    } else if (promptModal.url.trim()) {
                      editor
                        ?.chain()
                        .focus()
                        .setImage({
                          src: promptModal.url.trim(),
                          alt: promptModal.alt.trim() || undefined,
                        })
                        .run();
                    }
                    setPromptModal(null);
                  }}
                >
                  {isZh ? '确定' : 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }
);

TyporaEditor.displayName = 'TyporaEditor';

export default TyporaEditor;
