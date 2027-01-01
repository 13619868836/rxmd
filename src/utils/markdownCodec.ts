import type { JSONContent } from '@tiptap/core';
import type { AlertType } from '../types/typora';
import { isValidFrontmatterLines } from './documentStats';

const DIAGRAM_LANGUAGES = new Set(['mermaid', 'flow', 'sequence', 'draw']);

export const ALERT_TYPES = new Set<AlertType>([
  'note',
  'tip',
  'important',
  'warning',
  'caution',
]);

export const ALERT_MARKER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/i;

export function normalizeAlertType(value: unknown): AlertType | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase() as AlertType;
  return ALERT_TYPES.has(lower) ? lower : null;
}

export function matchAlertMarkerLine(line: string): AlertType | null {
  const match = String(line ?? '').match(ALERT_MARKER_RE);
  return match ? (match[1].toLowerCase() as AlertType) : null;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+\s*)?$/;
const HR_RE = /^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/;
const TOC_RE = /^ {0,3}\[TOC\]\s*$/i;
const FOOTNOTE_DEF_RE = /^ {0,3}\[\^([A-Za-z0-9_-]+)\]:\s*(.*)$/;
const LINK_DEF_RE =
  /^ {0,3}\[([^\]]+)\]:\s*(<[^>\n]+>|[^\s]+)(?:[ \t]+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?\s*$/;
const DETAILS_OPEN_RE = /^ {0,3}<details(?:\s+([^>]*))?>\s*(.*)$/i;
const HTML_COMMENT_OPEN_RE = /^ {0,3}<!--/;
const TASK_ITEM_RE = /^(\s*)([-*+])\s+\[([ xX])\](?:\s+(.*))?$/;

interface LinkDefEntry {
  id: string;
  href: string;
  title?: string;
}

function normalizeLinkRefId(id: string): string {
  return id.trim().replace(/\s+/g, ' ').toLowerCase();
}

function matchLinkDefinitionLine(line: string): LinkDefEntry | null {
  const m = line.match(LINK_DEF_RE);
  if (!m) return null;
  const id = m[1].trim();
  if (!id || id.startsWith('^')) return null;
  const rawHref = m[2];
  const href =
    rawHref.startsWith('<') && rawHref.endsWith('>')
      ? rawHref.slice(1, -1)
      : rawHref;
  const title = m[3] ?? m[4] ?? m[5];
  return {
    id,
    href,
    ...(title !== undefined && title !== '' ? { title } : {}),
  };
}

function collectLinkDefinitions(lines: string[]): Map<string, LinkDefEntry> {
  const defs = new Map<string, LinkDefEntry>();
  let start = 0;
  const fmEnd = findFrontmatterEnd(lines);
  if (fmEnd !== -1) start = fmEnd + 1;

  let fenceChar: string | null = null;
  let fenceLen = 0;
  let inMath = false;
  let inComment = false;

  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (inComment) {
      if (line.includes('-->')) inComment = false;
      continue;
    }

    if (fenceChar) {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    if (inMath) {
      if (trimmed === '$$' || trimmed.endsWith('$$')) inMath = false;
      continue;
    }

    if (HTML_COMMENT_OPEN_RE.test(line)) {
      const openIdx = line.indexOf('<!--');
      if (line.indexOf('-->', openIdx + 4) === -1) {
        inComment = true;
      }
      continue;
    }

    const fence = parseFenceOpen(line);
    if (fence) {
      fenceChar = fence.char;
      fenceLen = fence.length;
      continue;
    }

    if (trimmed === '$$') {
      inMath = true;
      continue;
    }
    if (trimmed.startsWith('$$') && (!trimmed.endsWith('$$') || trimmed.length <= 2)) {
      inMath = true;
      continue;
    }

    const def = matchLinkDefinitionLine(line);
    if (def) {
      const key = normalizeLinkRefId(def.id);
      if (!defs.has(key)) {
        defs.set(key, def);
      }
    }
  }
  return defs;
}

function findMatchingDetailsClose(lines: string[], startIndex: number): number {
  let depth = 0;
  let fenceChar: string | null = null;
  let fenceLen = 0;

  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (fenceChar) {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }
    const fence = parseFenceOpen(line);
    if (fence) {
      fenceChar = fence.char;
      fenceLen = fence.length;
      continue;
    }
    const opens = (line.match(/<details\b[^>]*>/gi) ?? []).length;
    const closes = (line.match(/<\/details\s*>/gi) ?? []).length;
    depth += opens - closes;
    if (depth <= 0 && closes > 0) {
      return i;
    }
  }
  return -1;
}
const BULLET_ITEM_RE = /^(\s*)([-*+])(?:\s+(.*))?$/;
const ORDERED_ITEM_RE = /^(\s*)(\d+)[.)](?:\s+(.*))?$/;
const TABLE_SEP_RE =
  /^\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/;

type TableAlign = 'left' | 'center' | 'right' | null;
type ListKind = 'task' | 'bullet' | 'ordered';

interface MarkSpec {
  type: string;
  attrs?: Record<string, unknown>;
}

function getIndentWidth(line: string): number {
  let width = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === ' ') width += 1;
    else if (line[i] === '\t') width += 2;
    else break;
  }
  return width;
}

function stripIndent(line: string, count: number): string {
  let remaining = count;
  let idx = 0;
  while (idx < line.length && remaining > 0) {
    if (line[idx] === ' ') {
      remaining -= 1;
      idx += 1;
    } else if (line[idx] === '\t') {
      remaining -= Math.min(2, remaining);
      idx += 1;
    } else {
      break;
    }
  }
  return line.slice(idx);
}

function findFrontmatterEnd(lines: string[]): number {
  if (lines.length < 2 || lines[0].trim() !== '---') return -1;
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '---' || trimmed === '...') {
      const inner = lines.slice(1, i);
      return isValidFrontmatterLines(inner) ? i : -1;
    }
  }
  return -1;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  if (!trimmed.includes('|') && !/^:?-{3,}:?$/.test(trimmed)) return false;
  return TABLE_SEP_RE.test(trimmed);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) {
    let backslashes = 0;
    for (let k = trimmed.length - 2; k >= 0 && trimmed[k] === '\\'; k -= 1) {
      backslashes += 1;
    }
    if (backslashes % 2 === 0) {
      trimmed = trimmed.slice(0, -1);
    }
  }

  const cells: string[] = [];
  let current = '';
  let inBackticks = false;
  let backtickCount = 0;
  let inInlineMath = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];

    if (ch === '\\' && i + 1 < trimmed.length) {
      if (trimmed[i + 1] === '|' && !inBackticks && !inInlineMath) {
        current += '|';
        i += 1;
        continue;
      }
      current += ch + trimmed[i + 1];
      i += 1;
      continue;
    }

    if (ch === '`') {
      let run = 1;
      while (i + run < trimmed.length && trimmed[i + run] === '`') {
        run += 1;
      }
      if (!inInlineMath) {
        if (!inBackticks) {
          inBackticks = true;
          backtickCount = run;
        } else if (run === backtickCount) {
          inBackticks = false;
          backtickCount = 0;
        }
      }
      current += trimmed.slice(i, i + run);
      i += run - 1;
      continue;
    }

    if (ch === '$' && !inBackticks && trimmed[i + 1] !== '$') {
      if (!inInlineMath) {
        if (i + 1 < trimmed.length && !/\s/.test(trimmed[i + 1])) {
          inInlineMath = true;
        }
      } else if (i > 0 && !/\s/.test(trimmed[i - 1])) {
        inInlineMath = false;
      }
      current += ch;
      continue;
    }

    if (ch === '|' && !inBackticks && !inInlineMath) {
      cells.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(sepLine: string): TableAlign[] {
  const rawCells = splitTableRow(sepLine);
  return rawCells.map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(':');
    const right = t.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

function parseFenceOpen(line: string): {
  char: string;
  length: number;
  lang: string;
} | null {
  const match = line.match(FENCE_OPEN_RE);
  if (!match) return null;
  const marker = match[1];
  const info = (match[2] ?? '').trim();
  if (marker[0] === '`' && info.includes('`')) return null;
  const lang = info.split(/\s+/)[0] ?? '';
  return {
    char: marker[0],
    length: marker.length,
    lang,
  };
}

function matchListLine(line: string): {
  kind: ListKind;
  indent: number;
  contentIndent: number;
  checked?: boolean;
  start?: number;
  rest: string;
} | null {
  const taskMatch = line.match(TASK_ITEM_RE);
  if (taskMatch) {
    const indent = getIndentWidth(taskMatch[1]);
    return {
      kind: 'task',
      indent,
      contentIndent: indent + 6,
      checked: taskMatch[3].toLowerCase() === 'x',
      rest: taskMatch[4] ?? '',
    };
  }

  const bulletMatch = line.match(BULLET_ITEM_RE);
  if (bulletMatch && !HR_RE.test(line)) {
    const indent = getIndentWidth(bulletMatch[1]);
    return {
      kind: 'bullet',
      indent,
      contentIndent: indent + 2,
      rest: bulletMatch[3] ?? '',
    };
  }

  const orderedMatch = line.match(ORDERED_ITEM_RE);
  if (orderedMatch) {
    const indent = getIndentWidth(orderedMatch[1]);
    const numStr = orderedMatch[2];
    return {
      kind: 'ordered',
      indent,
      contentIndent: indent + numStr.length + 2,
      start: Number.parseInt(numStr, 10),
      rest: orderedMatch[3] ?? '',
    };
  }

  return null;
}

function parseHtmlImgTag(
  raw: string
): { attrs: Record<string, unknown>; length: number } | null {
  const tagMatch = raw.match(
    /^<img\b((?:[^>"']|"[^"]*"|'[^']*')*?)\s*\/?>/i
  );
  if (!tagMatch) return null;

  const attrStr = tagMatch[1] ?? '';
  const attrMap = new Map<string, string>();
  const attrRe =
    /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(attrStr)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrMap.set(key, val);
  }

  const src = (attrMap.get('src') ?? '').trim();
  if (!src) return null;

  const alt = attrMap.get('alt');
  const title = attrMap.get('title');
  const width = attrMap.get('width');
  const height = attrMap.get('height');

  return {
    attrs: {
      src,
      alt: alt ? alt : null,
      title: title ? title : null,
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
    },
    length: tagMatch[0].length,
  };
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function serializeImageAttrs(attrs?: Record<string, unknown>): string {
  const src = String(attrs?.src ?? '');
  const alt = attrs?.alt ? String(attrs.alt) : '';
  const title = attrs?.title ? String(attrs.title) : '';
  const width = attrs?.width ? String(attrs.width) : '';
  const height = attrs?.height ? String(attrs.height) : '';

  if (width || height) {
    const parts = [`src="${escapeHtmlAttr(src)}"`];
    if (alt) parts.push(`alt="${escapeHtmlAttr(alt)}"`);
    if (title) parts.push(`title="${escapeHtmlAttr(title)}"`);
    if (width) parts.push(`width="${escapeHtmlAttr(width)}"`);
    if (height) parts.push(`height="${escapeHtmlAttr(height)}"`);
    return `<img ${parts.join(' ')} />`;
  }

  const formattedSrc = /\s/.test(src) ? `<${src}>` : src;
  const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return title
    ? `![${alt}](${formattedSrc} "${escapedTitle}")`
    : `![${alt}](${formattedSrc})`;
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (parseFenceOpen(line)) return true;
  if (trimmed === '$$' || trimmed.startsWith('$$')) return true;
  if (TOC_RE.test(line)) return true;
  if (FOOTNOTE_DEF_RE.test(line)) return true;
  if (matchLinkDefinitionLine(line)) return true;
  if (HTML_COMMENT_OPEN_RE.test(line)) return true;
  if (DETAILS_OPEN_RE.test(line) && findMatchingDetailsClose(lines, index) !== -1) {
    return true;
  }
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (matchListLine(line)) return true;
  if (/^ {0,3}<img\b/i.test(line) && parseHtmlImgTag(trimmed)?.length === trimmed.length) {
    return true;
  }
  if (
    index + 1 < lines.length &&
    line.includes('|') &&
    isTableSeparatorLine(lines[index + 1])
  ) {
    return true;
  }
  return false;
}

function marksEqual(a?: MarkSpec[], b?: MarkSpec[]): boolean {
  const lenA = a?.length ?? 0;
  const lenB = b?.length ?? 0;
  if (lenA !== lenB) return false;
  if (lenA === 0) return true;
  for (let i = 0; i < lenA; i += 1) {
    const ma = a![i];
    const mb = b![i];
    if (ma.type !== mb.type) return false;
    const keysA = Object.keys(ma.attrs ?? {});
    const keysB = Object.keys(mb.attrs ?? {});
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (ma.attrs?.[k] !== mb.attrs?.[k]) return false;
    }
  }
  return true;
}

function pushInlineNode(target: JSONContent[], node: JSONContent): void {
  if (node.type === 'text') {
    if (!node.text) return;
    const prev = target[target.length - 1];
    if (
      prev &&
      prev.type === 'text' &&
      marksEqual(prev.marks as MarkSpec[] | undefined, node.marks as MarkSpec[] | undefined)
    ) {
      prev.text = (prev.text ?? '') + node.text;
      return;
    }
  }
  target.push(node);
}

function applyMarkToNodes(nodes: JSONContent[], mark: MarkSpec): JSONContent[] {
  return nodes.map((node) => {
    if (node.type !== 'text') return node;
    const existing = (node.marks as MarkSpec[] | undefined) ?? [];
    if (existing.some((m) => m.type === mark.type)) {
      return node;
    }
    return {
      ...node,
      marks: [...existing, mark],
    };
  });
}

function findClosingInlineCode(text: string, start: number, tickLen: number): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === '`') {
      let run = 1;
      while (i + run < text.length && text[i + run] === '`') {
        run += 1;
      }
      if (run === tickLen) {
        return i;
      }
      i += run;
      continue;
    }
    i += 1;
  }
  return -1;
}

function findClosingInlineMath(text: string, start: number): number {
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n') return -1;
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '$') {
      if (text[i + 1] === '$') {
        i += 1;
        continue;
      }
      // Abort when another unescaped opening `$` (e.g. currency "$10" or start of "$x$")
      // appears inside the candidate span so prose between "$5" and "$x$" is not swallowed.
      if (i > start && /\s/.test(text[i - 1])) {
        if (i + 1 < text.length && !/\s/.test(text[i + 1])) {
          return -1;
        }
        continue;
      }
      if (i > start && !/\s/.test(text[i - 1])) {
        const nextChar = text[i + 1];
        if (!nextChar || !/\d/.test(nextChar)) {
          return i;
        }
        return -1;
      }
    }
  }
  return -1;
}

function matchBareUrlAt(text: string, index: number): string | null {
  if (index > 0 && /[A-Za-z0-9]/.test(text[index - 1])) return null;
  const slice = text.slice(index);
  const match = slice.match(/^https?:\/\/[^\s<>"'`]+/i);
  if (!match) return null;
  let url = match[0];
  while (url.length > 0 && /[.,;:!?]/.test(url[url.length - 1])) {
    url = url.slice(0, -1);
  }
  while (url.endsWith(')')) {
    const opens = (url.match(/\(/g) ?? []).length;
    const closes = (url.match(/\)/g) ?? []).length;
    if (closes > opens) {
      url = url.slice(0, -1);
    } else {
      break;
    }
  }
  return url.length > 'https://'.length - 1 ? url : null;
}

function matchSubscriptAt(text: string, index: number): RegExpMatchArray | null {
  if (
    text[index] !== '~' ||
    text[index + 1] === '~' ||
    index + 1 >= text.length ||
    /\s/.test(text[index + 1])
  ) {
    return null;
  }
  const subMatch = text.slice(index).match(/^~([^\s~][^~\n]*?[^\s~]|[^\s~])~(?!~)/);
  if (!subMatch || /\s/.test(subMatch[1])) return null;
  if (subMatch[1].includes('/')) return null;
  const prevChar = index > 0 ? text[index - 1] : '';
  const nextChar = text[index + subMatch[0].length] ?? '';
  // Guard numeric range prose such as "10~20~30" while allowing "H~2~O" and "CO~2~".
  if (/\d/.test(prevChar) && /\d/.test(nextChar)) return null;
  return subMatch;
}

function matchSuperscriptAt(text: string, index: number): RegExpMatchArray | null {
  if (
    text[index] !== '^' ||
    text[index + 1] === '^' ||
    index + 1 >= text.length ||
    /\s/.test(text[index + 1])
  ) {
    return null;
  }
  const supMatch = text.slice(index).match(/^\^([^\s^][^^\n]*?[^\s^]|[^\s^])\^/);
  if (!supMatch || /\s/.test(supMatch[1])) return null;
  const nextChar = text[index + supMatch[0].length] ?? '';
  // Guard algebraic expressions such as "x^2+y^2" while allowing "x^n+1^" and "2^10^".
  if (/[+\-*/=]/.test(supMatch[1]) && /[A-Za-z0-9]/.test(nextChar)) return null;
  return supMatch;
}

function findClosingDelim(
  text: string,
  start: number,
  delim: string,
  allowSingleNest = false
): number {
  let i = start;
  let insideSingle = false;
  const singleChar = delim[0];

  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      let run = 1;
      while (i + run < text.length && text[i + run] === '`') run += 1;
      const closeTick = findClosingInlineCode(text, i + run, run);
      if (closeTick !== -1) {
        i = closeTick + run;
        continue;
      }
    }
    if (ch === '$' && text[i + 1] !== '$' && i + 1 < text.length && !/\s/.test(text[i + 1])) {
      const closeMath = findClosingInlineMath(text, i + 1);
      if (closeMath !== -1) {
        i = closeMath + 1;
        continue;
      }
    }

    if (
      allowSingleNest &&
      delim.length === 2 &&
      ch === singleChar
    ) {
      if (text.startsWith(singleChar.repeat(3), i) && insideSingle) {
        if (i > start && !/\s/.test(text[i - 1])) {
          return i + 1;
        }
      }
      if (!text.startsWith(delim, i)) {
        if (!insideSingle && i + 1 < text.length && !/\s/.test(text[i + 1])) {
          insideSingle = true;
          i += 1;
          continue;
        }
        if (insideSingle && i > start && !/\s/.test(text[i - 1])) {
          insideSingle = false;
          i += 1;
          continue;
        }
      }
    }

    if (text.startsWith(delim, i)) {
      if (i > start && !/\s/.test(text[i - 1])) {
        if (singleChar === '_') {
          const after = text[i + delim.length];
          if (after && /[A-Za-z0-9]/.test(after)) {
            i += 1;
            continue;
          }
        }
        return i;
      }
    }
    i += 1;
  }
  return -1;
}

function hasTitleOrParenAhead(text: string, spaceIdx: number): boolean {
  let k = spaceIdx;
  while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k += 1;
  if (k >= text.length) return false;
  if (text[k] === ')') return true;
  if (text[k] === '"' || text[k] === "'") {
    const quote = text[k];
    k += 1;
    while (k < text.length) {
      if (text[k] === '\n' || text[k] === '\r') return false;
      if (text[k] === '\\' && k + 1 < text.length) {
        k += 2;
        continue;
      }
      if (text[k] === quote) {
        k += 1;
        while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k += 1;
        return text[k] === ')';
      }
      k += 1;
    }
  }
  return false;
}

function parseLinkDestination(
  text: string,
  parenStart: number
): { href: string; title?: string; endIndex: number } | null {
  if (text[parenStart] !== '(') return null;
  let i = parenStart + 1;
  while (i < text.length && /\s/.test(text[i])) i += 1;

  let href = '';
  if (text[i] === '<') {
    const closeAngle = text.indexOf('>', i + 1);
    if (closeAngle === -1) return null;
    href = text.slice(i + 1, closeAngle);
    i = closeAngle + 1;
  } else {
    let depth = 0;
    const hrefStart = i;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\n' || ch === '\r') return null;
      if (ch === '\\' && i + 1 < text.length) {
        i += 2;
        continue;
      }
      if (ch === '(') {
        depth += 1;
      } else if (ch === ')') {
        if (depth === 0) break;
        depth -= 1;
      } else if (ch === ' ' || ch === '\t') {
        if (depth === 0 && hasTitleOrParenAhead(text, i)) {
          break;
        }
      } else if (/\s/.test(ch)) {
        break;
      }
      i += 1;
    }
    href = text.slice(hrefStart, i).replace(/\\([()])/g, '$1');
  }

  while (i < text.length && /\s/.test(text[i])) i += 1;

  let title: string | undefined;
  if (text[i] === '"' || text[i] === "'") {
    const quote = text[i];
    i += 1;
    const titleStart = i;
    while (i < text.length) {
      if (text[i] === '\\' && i + 1 < text.length) {
        i += 2;
        continue;
      }
      if (text[i] === quote) break;
      i += 1;
    }
    if (i >= text.length) return null;
    title = text.slice(titleStart, i).replace(/\\(["'\\])/g, '$1');
    i += 1;
    while (i < text.length && /\s/.test(text[i])) i += 1;
  }

  if (text[i] !== ')') return null;
  return { href, title, endIndex: i + 1 };
}

function findMatchingBracket(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) {
      i += 1;
      continue;
    }
    if (text[i] === '`') {
      let run = 1;
      while (i + run < text.length && text[i + run] === '`') run += 1;
      const closeTick = findClosingInlineCode(text, i + run, run);
      if (closeTick !== -1) {
        i = closeTick + run - 1;
        continue;
      }
    }
    if (text[i] === '[') depth += 1;
    else if (text[i] === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function parseInline(
  rawText: string,
  linkDefs?: ReadonlyMap<string, LinkDefEntry>
): JSONContent[] {
  const text = rawText.includes('\r') ? rawText.replace(/\r\n?/g, '\n') : rawText;
  const result: JSONContent[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // Hard break represented by two spaces + newline or backslash + newline;
    // single newline inside a paragraph is preserved as a soft break.
    if (text.startsWith('  \n', i)) {
      pushInlineNode(result, { type: 'hardBreak' });
      i += 3;
      continue;
    }

    if (text.startsWith('\\\n', i)) {
      pushInlineNode(result, { type: 'hardBreak' });
      i += 2;
      continue;
    }

    if (ch === '\n') {
      pushInlineNode(result, { type: 'hardBreak', attrs: { soft: true } });
      i += 1;
      continue;
    }

    // Backslash escape
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      if (/[\\`*_{}[\]()#+\-.!~^=$|<>]/.test(next)) {
        pushInlineNode(result, { type: 'text', text: next });
        i += 2;
        continue;
      }
    }

    // Preserve bare URLs verbatim so ~, ^, _, * inside URLs are not turned into marks
    if (ch === 'h' || ch === 'H') {
      const bareUrl = matchBareUrlAt(text, i);
      if (bareUrl) {
        pushInlineNode(result, { type: 'text', text: bareUrl });
        i += bareUrl.length;
        continue;
      }
    }

    // Inline code
    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < text.length && text[i + tickLen] === '`') {
        tickLen += 1;
      }
      const closeIdx = findClosingInlineCode(text, i + tickLen, tickLen);
      if (closeIdx !== -1) {
        let codeText = text.slice(i + tickLen, closeIdx).replace(/\r?\n/g, ' ');
        if (
          codeText.length >= 2 &&
          codeText.startsWith(' ') &&
          codeText.endsWith(' ') &&
          codeText.trim().length > 0
        ) {
          codeText = codeText.slice(1, -1);
        }
        if (codeText.length > 0) {
          pushInlineNode(result, {
            type: 'text',
            text: codeText,
            marks: [{ type: 'code' }],
          });
        }
        i = closeIdx + tickLen;
        continue;
      }
    }

    // Inline math $...$
    if (
      ch === '$' &&
      text[i + 1] !== '$' &&
      i + 1 < text.length &&
      !/\s/.test(text[i + 1])
    ) {
      const closeIdx = findClosingInlineMath(text, i + 1);
      if (closeIdx !== -1) {
        const latex = text.slice(i + 1, closeIdx);
        pushInlineNode(result, {
          type: 'inlineMath',
          attrs: { latex },
        });
        i = closeIdx + 1;
        continue;
      }
    }

    // Inline HTML tags & angle-bracket autolinks: <br>, <img>, <u>, <sub>, <sup>, <mark>, <del>, <s>, <https://...>, <email>
    if (ch === '<') {
      const slice = text.slice(i);
      const urlAutolink = slice.match(/^<(https?:\/\/[^\s<>]+)>/i);
      if (urlAutolink) {
        const href = urlAutolink[1];
        pushInlineNode(result, {
          type: 'text',
          text: href,
          marks: [{ type: 'link', attrs: { href } }],
        });
        i += urlAutolink[0].length;
        continue;
      }

      const emailAutolink = slice.match(
        /^<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/
      );
      if (emailAutolink) {
        const email = emailAutolink[1];
        pushInlineNode(result, {
          type: 'text',
          text: email,
          marks: [{ type: 'link', attrs: { href: `mailto:${email}` } }],
        });
        i += emailAutolink[0].length;
        continue;
      }

      const brMatch = slice.match(/^<br\s*\/?>/i);
      if (brMatch) {
        pushInlineNode(result, { type: 'hardBreak' });
        i += brMatch[0].length;
        if (text[i] === '\n') {
          i += 1;
        }
        continue;
      }

      const imgMatch = parseHtmlImgTag(text.slice(i));
      if (imgMatch) {
        pushInlineNode(result, {
          type: 'image',
          attrs: imgMatch.attrs,
        });
        i += imgMatch.length;
        continue;
      }

      const tagMatch = text
        .slice(i)
        .match(/^<(u|sub|sup|mark|del|s)>([\s\S]*?)<\/\1>/i);
      if (tagMatch) {
        const tag = tagMatch[1].toLowerCase();
        const innerNodes = parseInline(tagMatch[2], linkDefs);
        const markType =
          tag === 'u'
            ? 'underline'
            : tag === 'sub'
            ? 'subscript'
            : tag === 'sup'
            ? 'superscript'
            : tag === 'mark'
            ? 'highlight'
            : 'strike';
        for (const n of applyMarkToNodes(innerNodes, { type: markType })) {
          pushInlineNode(result, n);
        }
        i += tagMatch[0].length;
        continue;
      }
    }

    // Image ![alt](src "title")
    if (ch === '!' && text[i + 1] === '[') {
      const closeBracket = findMatchingBracket(text, i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest) {
          const alt = text.slice(i + 2, closeBracket).replace(/\r?\n/g, ' ');
          pushInlineNode(result, {
            type: 'image',
            attrs: {
              src: dest.href,
              alt: alt || null,
              title: dest.title ?? null,
            },
          });
          i = dest.endIndex;
          continue;
        }
      }
    }

    // Footnote reference [^id]
    if (ch === '[' && text[i + 1] === '^') {
      const fnMatch = text.slice(i).match(/^\[\^([A-Za-z0-9_-]+)\](?!:)/);
      if (fnMatch) {
        pushInlineNode(result, {
          type: 'footnoteRef',
          attrs: { id: fnMatch[1] },
        });
        i += fnMatch[0].length;
        continue;
      }
    }

    // Link [text](href "title"), reference [text][ref] / [text][], or shortcut [ref]
    if (ch === '[') {
      const closeBracket = findMatchingBracket(text, i);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest) {
          const innerText = text.slice(i + 1, closeBracket);
          const innerNodes = parseInline(innerText, linkDefs);
          const markedNodes = applyMarkToNodes(innerNodes, {
            type: 'link',
            attrs: {
              href: dest.href,
              ...(dest.title ? { title: dest.title } : {}),
            },
          });
          for (const n of markedNodes) {
            pushInlineNode(result, n);
          }
          i = dest.endIndex;
          continue;
        }
      }

      if (closeBracket !== -1 && linkDefs && linkDefs.size > 0) {
        const innerText = text.slice(i + 1, closeBracket);
        // Full [text][ref] or collapsed [ref][]
        if (text[closeBracket + 1] === '[') {
          const closeRef = findMatchingBracket(text, closeBracket + 1);
          if (closeRef !== -1) {
            const rawRef = text.slice(closeBracket + 2, closeRef);
            const lookupKey = normalizeLinkRefId(rawRef || innerText);
            const def = linkDefs.get(lookupKey);
            if (def) {
              const innerNodes = parseInline(innerText, linkDefs);
              const markedNodes = applyMarkToNodes(innerNodes, {
                type: 'link',
                attrs: {
                  href: def.href,
                  ...(def.title ? { title: def.title } : {}),
                },
              });
              for (const n of markedNodes) {
                pushInlineNode(result, n);
              }
              i = closeRef + 1;
              continue;
            }
          }
        } else if (text[closeBracket + 1] !== '(' && text[closeBracket + 1] !== ':') {
          // Shortcut [ref]
          const def = linkDefs.get(normalizeLinkRefId(innerText));
          if (def) {
            const innerNodes = parseInline(innerText, linkDefs);
            const markedNodes = applyMarkToNodes(innerNodes, {
              type: 'link',
              attrs: {
                href: def.href,
                ...(def.title ? { title: def.title } : {}),
              },
            });
            for (const n of markedNodes) {
              pushInlineNode(result, n);
            }
            i = closeBracket + 1;
            continue;
          }
        }
      }
    }

    // Triple emphasis *** or ___
    if (
      (text.startsWith('***', i) || text.startsWith('___', i)) &&
      i + 3 < text.length &&
      !/\s/.test(text[i + 3])
    ) {
      const delim = text.slice(i, i + 3);
      const canOpen =
        delim[0] !== '_' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]);
      if (canOpen) {
        const closeIdx = findClosingDelim(text, i + 3, delim);
        if (closeIdx !== -1) {
          const innerNodes = parseInline(text.slice(i + 3, closeIdx), linkDefs);
          const marked = applyMarkToNodes(
            applyMarkToNodes(innerNodes, { type: 'bold' }),
            { type: 'italic' }
          );
          for (const n of marked) pushInlineNode(result, n);
          i = closeIdx + 3;
          continue;
        }
      }
    }

    // Bold ** or __
    if (
      (text.startsWith('**', i) || text.startsWith('__', i)) &&
      i + 2 < text.length &&
      !/\s/.test(text[i + 2])
    ) {
      const delim = text.slice(i, i + 2);
      const canOpen =
        delim[0] !== '_' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]);
      if (canOpen) {
        const closeIdx = findClosingDelim(text, i + 2, delim, true);
        if (closeIdx !== -1) {
          const innerNodes = parseInline(text.slice(i + 2, closeIdx), linkDefs);
          const marked = applyMarkToNodes(innerNodes, { type: 'bold' });
          for (const n of marked) pushInlineNode(result, n);
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Strike ~~
    if (text.startsWith('~~', i) && i + 2 < text.length && !/\s/.test(text[i + 2])) {
      const closeIdx = findClosingDelim(text, i + 2, '~~');
      if (closeIdx !== -1) {
        const innerNodes = parseInline(text.slice(i + 2, closeIdx), linkDefs);
        const marked = applyMarkToNodes(innerNodes, { type: 'strike' });
        for (const n of marked) pushInlineNode(result, n);
        i = closeIdx + 2;
        continue;
      }
    }

    // Highlight ==
    if (text.startsWith('==', i) && i + 2 < text.length && !/\s/.test(text[i + 2])) {
      const closeIdx = findClosingDelim(text, i + 2, '==');
      if (closeIdx !== -1) {
        const innerNodes = parseInline(text.slice(i + 2, closeIdx), linkDefs);
        const marked = applyMarkToNodes(innerNodes, { type: 'highlight' });
        for (const n of marked) pushInlineNode(result, n);
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic * or _
    if (
      (ch === '*' || ch === '_') &&
      text[i + 1] !== ch &&
      i + 1 < text.length &&
      !/\s/.test(text[i + 1])
    ) {
      const canOpen = ch !== '_' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]);
      if (canOpen) {
        const closeIdx = findClosingDelim(text, i + 1, ch);
        if (closeIdx !== -1) {
          const innerNodes = parseInline(text.slice(i + 1, closeIdx), linkDefs);
          const marked = applyMarkToNodes(innerNodes, { type: 'italic' });
          for (const n of marked) pushInlineNode(result, n);
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // Subscript ~...~ (no whitespace inside)
    if (ch === '~') {
      const subMatch = matchSubscriptAt(text, i);
      if (subMatch) {
        const innerNodes = parseInline(subMatch[1], linkDefs);
        const marked = applyMarkToNodes(innerNodes, { type: 'subscript' });
        for (const n of marked) pushInlineNode(result, n);
        i += subMatch[0].length;
        continue;
      }
    }

    // Superscript ^...^ (no whitespace inside)
    if (ch === '^') {
      const supMatch = matchSuperscriptAt(text, i);
      if (supMatch) {
        const innerNodes = parseInline(supMatch[1], linkDefs);
        const marked = applyMarkToNodes(innerNodes, { type: 'superscript' });
        for (const n of marked) pushInlineNode(result, n);
        i += supMatch[0].length;
        continue;
      }
    }

    // Plain character
    pushInlineNode(result, { type: 'text', text: ch });
    i += 1;
  }

  return result;
}

export interface ParsedSourceBlock {
  node: JSONContent;
  raw: string;
  sepBefore: string;
  fingerprint: string;
  startChar: number;
  endChar: number;
}

export interface ParsedSourceDocument {
  lineEnding: '\r\n' | '\n';
  blocks: ParsedSourceBlock[];
  trailingWhitespace: string;
  raw: string;
}

interface BlockSpan {
  startLine: number;
  endLine: number;
}

function parseBlocks(
  lines: string[],
  allowFrontmatter = false,
  spansOut?: BlockSpan[],
  linkDefs?: ReadonlyMap<string, LinkDefEntry>
): JSONContent[] {
  const blocks: JSONContent[] = [];
  const pushBlock = (
    block: JSONContent,
    startLine: number,
    endLine: number
  ) => {
    blocks.push(block);
    if (spansOut) {
      spansOut.push({ startLine, endLine });
    }
  };
  let i = 0;

  if (allowFrontmatter) {
    const fmEnd = findFrontmatterEnd(lines);
    if (fmEnd !== -1) {
      const value = lines.slice(1, fmEnd).join('\n');
      pushBlock(
        {
          type: 'frontmatter',
          attrs: { value },
        },
        0,
        fmEnd + 1
      );
      i = fmEnd + 1;
    }
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code / diagram block
    const fence = parseFenceOpen(line);
    if (fence) {
      const closeRe = new RegExp(
        `^ {0,3}${fence.char}{${fence.length},}\\s*$`
      );
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !closeRe.test(lines[j])) {
        codeLines.push(lines[j]);
        j += 1;
      }
      const code = codeLines.join('\n');
      const lowerLang = fence.lang.toLowerCase();

      const nextI = j < lines.length ? j + 1 : j;
      if (DIAGRAM_LANGUAGES.has(lowerLang)) {
        pushBlock(
          {
            type: 'diagramBlock',
            attrs: {
              language: lowerLang,
              code,
            },
          },
          i,
          nextI
        );
      } else {
        pushBlock(
          {
            type: 'codeBlock',
            attrs: { language: fence.lang || null },
            ...(code ? { content: [{ type: 'text', text: code }] } : {}),
          },
          i,
          nextI
        );
      }

      i = nextI;
      continue;
    }

    // Math block $$...$$ (single line or multi-line)
    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        const latex = trimmed.slice(2, -2).trim();
        pushBlock(
          {
            type: 'mathBlock',
            attrs: { latex },
          },
          i,
          i + 1
        );
        i += 1;
        continue;
      }

      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2);
      if (firstRest) {
        mathLines.push(firstRest);
      }
      let j = i + 1;
      while (j < lines.length) {
        const curTrim = lines[j].trim();
        if (curTrim === '$$') {
          break;
        }
        if (curTrim.endsWith('$$')) {
          const beforeEnd = lines[j].slice(0, lines[j].lastIndexOf('$$'));
          if (beforeEnd.trim()) mathLines.push(beforeEnd);
          break;
        }
        mathLines.push(lines[j]);
        j += 1;
      }
      const nextI = j < lines.length ? j + 1 : j;
      pushBlock(
        {
          type: 'mathBlock',
          attrs: { latex: mathLines.join('\n') },
        },
        i,
        nextI
      );
      i = nextI;
      continue;
    }

    // HTML Comment block (<!-- ... -->)
    if (HTML_COMMENT_OPEN_RE.test(line)) {
      const openIdx = line.indexOf('<!--');
      const sameLineClose = line.indexOf('-->', openIdx + 4);
      if (sameLineClose !== -1 && line.slice(sameLineClose + 3).trim() === '') {
        pushBlock(
          {
            type: 'htmlComment',
            attrs: { value: line.slice(openIdx + 4, sameLineClose) },
          },
          i,
          i + 1
        );
        i += 1;
        continue;
      }
      if (sameLineClose === -1) {
        const commentLines: string[] = [line.slice(openIdx + 4)];
        let j = i + 1;
        let foundClose = false;
        while (j < lines.length) {
          const closePos = lines[j].indexOf('-->');
          if (closePos !== -1) {
            commentLines.push(lines[j].slice(0, closePos));
            foundClose = true;
            j += 1;
            break;
          }
          commentLines.push(lines[j]);
          j += 1;
        }
        if (foundClose) {
          pushBlock(
            {
              type: 'htmlComment',
              attrs: { value: commentLines.join('\n') },
            },
            i,
            j
          );
          i = j;
          continue;
        }
      }
    }

    // Collapsible <details> / <summary> block
    const detailsOpenMatch = line.match(DETAILS_OPEN_RE);
    if (detailsOpenMatch) {
      const closeLineIdx = findMatchingDetailsClose(lines, i);
      if (closeLineIdx !== -1) {
        const attrText = detailsOpenMatch[1] ?? '';
        const isOpen = /\bopen\b/i.test(attrText);
        const firstRest = (detailsOpenMatch[2] ?? '').trim();
        const innerRawLines =
          closeLineIdx === i
            ? [firstRest.replace(/<\/details\s*>\s*$/i, '')]
            : [
                ...(firstRest ? [firstRest] : []),
                ...lines.slice(i + 1, closeLineIdx),
              ];

        const closingTail =
          closeLineIdx > i
            ? lines[closeLineIdx].replace(/<\/details\s*>\s*$/i, '')
            : '';
        if (closeLineIdx > i && closingTail.trim()) {
          innerRawLines.push(closingTail);
        }

        let summary = '';
        let bodyStart = 0;
        while (bodyStart < innerRawLines.length && !innerRawLines[bodyStart].trim()) {
          bodyStart += 1;
        }
        if (bodyStart < innerRawLines.length) {
          const sumMatch = innerRawLines[bodyStart]
            .trim()
            .match(/^<summary\b[^>]*>([\s\S]*?)<\/summary\s*>\s*([\s\S]*)$/i);
          if (sumMatch) {
            summary = sumMatch[1].trim();
            const afterSum = sumMatch[2].trim();
            if (afterSum) {
              innerRawLines[bodyStart] = afterSum;
            } else {
              bodyStart += 1;
            }
          }
        }
        const innerBody = innerRawLines.slice(bodyStart);
        const innerBlocks = parseBlocks(innerBody, false, undefined, linkDefs);
        pushBlock(
          {
            type: 'detailsBlock',
            attrs: { summary, open: isOpen },
            content: innerBlocks.length > 0 ? innerBlocks : [{ type: 'paragraph' }],
          },
          i,
          closeLineIdx + 1
        );
        i = closeLineIdx + 1;
        continue;
      }
    }

    // Reference-style link definition ([id]: href "title")
    const linkDef = matchLinkDefinitionLine(line);
    if (linkDef) {
      pushBlock(
        {
          type: 'linkDefinition',
          attrs: {
            id: linkDef.id,
            href: linkDef.href,
            ...(linkDef.title ? { title: linkDef.title } : {}),
          },
        },
        i,
        i + 1
      );
      i += 1;
      continue;
    }

    // [TOC]
    if (TOC_RE.test(line)) {
      pushBlock({ type: 'tocBlock' }, i, i + 1);
      i += 1;
      continue;
    }

    // Footnote definition [^id]: ...
    const fnMatch = line.match(FOOTNOTE_DEF_RE);
    if (fnMatch) {
      const id = fnMatch[1];
      const parts = [fnMatch[2]];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j];
        if (!nextLine.trim()) break;
        if (/^(?: {2,}|\t)/.test(nextLine)) {
          parts.push(nextLine.trim());
          j += 1;
        } else {
          break;
        }
      }
      const inlineNodes = parseInline(parts.join(' ').trim(), linkDefs);
      pushBlock(
        {
          type: 'footnoteDefinition',
          attrs: { id },
          ...(inlineNodes.length ? { content: inlineNodes } : {}),
        },
        i,
        j
      );
      i = j;
      continue;
    }

    // Standalone HTML <img ... /> line -> schema-valid paragraph wrapping inline image
    if (/^ {0,3}<img\b/i.test(line)) {
      const standaloneImg = parseHtmlImgTag(trimmed);
      if (standaloneImg && standaloneImg.length === trimmed.length) {
        pushBlock(
          {
            type: 'paragraph',
            content: [{ type: 'image', attrs: standaloneImg.attrs }],
          },
          i,
          i + 1
        );
        i += 1;
        continue;
      }
    }

    // Horizontal Rule
    if (HR_RE.test(line)) {
      pushBlock({ type: 'horizontalRule' }, i, i + 1);
      i += 1;
      continue;
    }

    // ATX Heading
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const inlineNodes = parseInline((headingMatch[2] ?? '').trim(), linkDefs);
      pushBlock(
        {
          type: 'heading',
          attrs: { level },
          ...(inlineNodes.length ? { content: inlineNodes } : {}),
        },
        i,
        i + 1
      );
      i += 1;
      continue;
    }

    // Blockquote (including GitHub/Typora alerts: > [!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION])
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      let j = i;
      while (j < lines.length) {
        const cur = lines[j];
        const qm = cur.match(BLOCKQUOTE_RE);
        if (qm) {
          quoteLines.push(qm[1]);
          j += 1;
          continue;
        }
        if (!cur.trim()) break;
        if (isBlockStart(lines, j)) break;
        quoteLines.push(cur);
        j += 1;
      }
      const alertType =
        quoteLines.length > 0 ? matchAlertMarkerLine(quoteLines[0]) : null;
      const bodyLines = alertType ? quoteLines.slice(1) : quoteLines;
      if (alertType) {
        while (bodyLines.length > 0 && !bodyLines[0].trim()) {
          bodyLines.shift();
        }
      }
      const innerBlocks =
        bodyLines.length > 0 ? parseBlocks(bodyLines, false, undefined, linkDefs) : [];
      pushBlock(
        {
          type: 'blockquote',
          ...(alertType ? { attrs: { alertType } } : {}),
          content: innerBlocks.length ? innerBlocks : [{ type: 'paragraph' }],
        },
        i,
        j
      );
      i = j;
      continue;
    }

    // GFM Table
    if (
      i + 1 < lines.length &&
      line.includes('|') &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headerCells = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      const colCount = Math.max(headerCells.length, alignments.length);

      const rows: JSONContent[] = [];
      const headerRowCells: JSONContent[] = [];
      for (let c = 0; c < colCount; c += 1) {
        const cellInline = parseInline(headerCells[c] ?? '', linkDefs);
        headerRowCells.push({
          type: 'tableHeader',
          attrs: {
            colspan: 1,
            rowspan: 1,
            colwidth: null,
            align: alignments[c] ?? null,
          },
          content: [
            {
              type: 'paragraph',
              ...(cellInline.length ? { content: cellInline } : {}),
            },
          ],
        });
      }
      rows.push({ type: 'tableRow', content: headerRowCells });

      let j = i + 2;
      while (j < lines.length) {
        const rowLine = lines[j];
        if (!rowLine.trim() || !rowLine.includes('|')) break;
        if (parseFenceOpen(rowLine) || HEADING_RE.test(rowLine) || BLOCKQUOTE_RE.test(rowLine)) {
          break;
        }
        const rawCells = splitTableRow(rowLine);
        const rowCells: JSONContent[] = [];
        for (let c = 0; c < colCount; c += 1) {
          const cellInline = parseInline(rawCells[c] ?? '', linkDefs);
          rowCells.push({
            type: 'tableCell',
            attrs: {
              colspan: 1,
              rowspan: 1,
              colwidth: null,
              align: alignments[c] ?? null,
            },
            content: [
              {
                type: 'paragraph',
                ...(cellInline.length ? { content: cellInline } : {}),
              },
            ],
          });
        }
        rows.push({ type: 'tableRow', content: rowCells });
        j += 1;
      }

      pushBlock(
        {
          type: 'table',
          content: rows,
        },
        i,
        j
      );
      i = j;
      continue;
    }

    // Lists (taskList, bulletList, orderedList)
    const firstItem = matchListLine(line);
    if (firstItem) {
      const listKind = firstItem.kind;
      const baseIndent = firstItem.indent;
      const startNum = firstItem.start ?? 1;
      const listItems: JSONContent[] = [];

      let j = i;
      while (j < lines.length) {
        const itemHeader = matchListLine(lines[j]);
        if (
          !itemHeader ||
          itemHeader.kind !== listKind ||
          itemHeader.indent !== baseIndent
        ) {
          break;
        }

        const rawSubLines: string[] = [];
        let minChildIndent = Number.POSITIVE_INFINITY;
        j += 1;

        while (j < lines.length) {
          const cur = lines[j];
          if (!cur.trim()) {
            // Blank line inside list: look ahead to see if continuation is indented
            let peek = j + 1;
            while (peek < lines.length && !lines[peek].trim()) {
              peek += 1;
            }
            if (peek < lines.length) {
              const peekIndent = getIndentWidth(lines[peek]);
              const peekItem = matchListLine(lines[peek]);
              if (
                peekIndent >= baseIndent + 2 ||
                (peekItem &&
                  peekItem.kind === listKind &&
                  peekItem.indent === baseIndent)
              ) {
                if (peekIndent >= baseIndent + 2) {
                  rawSubLines.push('');
                  j += 1;
                  continue;
                }
              }
            }
            break;
          }

          const curIndent = getIndentWidth(cur);
          const curItem = matchListLine(cur);
          if (curItem && curItem.indent <= baseIndent) {
            break;
          }
          if (curIndent > baseIndent) {
            minChildIndent = Math.min(minChildIndent, curIndent);
            rawSubLines.push(cur);
            j += 1;
            continue;
          }
          if (isBlockStart(lines, j)) {
            break;
          }
          // Lazy continuation line
          rawSubLines.push(cur.trim());
          j += 1;
        }

        const effectiveStrip = Number.isFinite(minChildIndent)
          ? Math.min(itemHeader.contentIndent, minChildIndent)
          : itemHeader.contentIndent;
        const itemLines: string[] = [
          itemHeader.rest,
          ...rawSubLines.map((sub) =>
            sub === '' || getIndentWidth(sub) === 0
              ? sub
              : stripIndent(sub, Math.min(getIndentWidth(sub), effectiveStrip))
          ),
        ];

        const itemBlocks = parseBlocks(itemLines, false, undefined, linkDefs);
        const normalizedContent: JSONContent[] =
          itemBlocks.length === 0
            ? [{ type: 'paragraph' }]
            : itemBlocks[0].type === 'paragraph'
            ? itemBlocks
            : [{ type: 'paragraph' }, ...itemBlocks];

        if (listKind === 'task') {
          listItems.push({
            type: 'taskItem',
            attrs: { checked: Boolean(itemHeader.checked) },
            content: normalizedContent,
          });
        } else {
          listItems.push({
            type: 'listItem',
            content: normalizedContent,
          });
        }

        // Skip single blank line between list items of the same list
        if (j < lines.length && !lines[j].trim()) {
          let peek = j + 1;
          while (peek < lines.length && !lines[peek].trim()) peek += 1;
          const nextHeader = peek < lines.length ? matchListLine(lines[peek]) : null;
          if (
            nextHeader &&
            nextHeader.kind === listKind &&
            nextHeader.indent === baseIndent
          ) {
            j = peek;
          } else {
            break;
          }
        }
      }

      if (listKind === 'task') {
        pushBlock({ type: 'taskList', content: listItems }, i, j);
      } else if (listKind === 'ordered') {
        pushBlock(
          {
            type: 'orderedList',
            attrs: { start: startNum },
            content: listItems,
          },
          i,
          j
        );
      } else {
        pushBlock({ type: 'bulletList', content: listItems }, i, j);
      }

      i = j;
      continue;
    }

    // Paragraph (or Setext heading)
    const paraLines: string[] = [line];
    let j = i + 1;
    while (j < lines.length) {
      const next = lines[j];
      if (!next.trim()) break;
      if (/^ {0,3}=+\s*$/.test(next) && paraLines.length === 1) {
        const inlineNodes = parseInline(paraLines[0].trim(), linkDefs);
        j += 1;
        pushBlock(
          {
            type: 'heading',
            attrs: { level: 1 },
            ...(inlineNodes.length ? { content: inlineNodes } : {}),
          },
          i,
          j
        );
        paraLines.length = 0;
        break;
      }
      if (/^ {0,3}-+\s*$/.test(next) && paraLines.length === 1) {
        const inlineNodes = parseInline(paraLines[0].trim(), linkDefs);
        j += 1;
        pushBlock(
          {
            type: 'heading',
            attrs: { level: 2 },
            ...(inlineNodes.length ? { content: inlineNodes } : {}),
          },
          i,
          j
        );
        paraLines.length = 0;
        break;
      }
      if (isBlockStart(lines, j)) break;
      paraLines.push(next);
      j += 1;
    }

    if (paraLines.length > 0) {
      const inlineNodes = parseInline(paraLines.join('\n'), linkDefs);
      pushBlock(
        {
          type: 'paragraph',
          ...(inlineNodes.length ? { content: inlineNodes } : {}),
        },
        i,
        j
      );
    }

    i = j;
  }

  return blocks;
}

export function markdownToDoc(markdown: string): JSONContent {
  const normalized = (markdown ?? '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const linkDefs = collectLinkDefinitions(lines);
  const blocks = parseBlocks(lines, true, undefined, linkDefs);
  return {
    type: 'doc',
    content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
  };
}

// ============================================================================
// Serializer: TipTap JSONContent -> Markdown
// ============================================================================

const MARK_ORDER = [
  'link',
  'underline',
  'highlight',
  'strike',
  'bold',
  'italic',
  'subscript',
  'superscript',
  'code',
] as const;

function hasMark(node: JSONContent, markType: string, attrs?: Record<string, unknown>): boolean {
  const marks = (node.marks as MarkSpec[] | undefined) ?? [];
  return marks.some((m) => {
    if (m.type !== markType) return false;
    if (!attrs) return true;
    return (
      (m.attrs?.href ?? '') === (attrs.href ?? '') &&
      (m.attrs?.title ?? '') === (attrs.title ?? '')
    );
  });
}

function stripMark(node: JSONContent, markType: string): JSONContent {
  const marks = ((node.marks as MarkSpec[] | undefined) ?? []).filter(
    (m) => m.type !== markType
  );
  return {
    ...node,
    marks,
  };
}

function wrapWithDelimiters(
  inner: string,
  open: string,
  close: string
): string {
  if (!inner) return '';
  const leadMatch = inner.match(/^(\s+)/);
  const trailMatch = inner.match(/(\s+)$/);
  const lead = leadMatch ? leadMatch[1] : '';
  const trail = trailMatch ? trailMatch[1] : '';
  const core = inner.slice(lead.length, inner.length - trail.length);
  if (!core) return inner;
  return `${lead}${open}${core}${close}${trail}`;
}

function serializeCodeSpan(text: string): string {
  const backtickRuns = text.match(/`+/g) ?? [];
  const maxRun = backtickRuns.reduce((max, r) => Math.max(max, r.length), 0);
  const fence = '`'.repeat(maxRun + 1);
  const needsPad =
    text.startsWith('`') ||
    text.endsWith('`') ||
    (text.startsWith(' ') && text.endsWith(' ') && text.trim().length > 0);
  return needsPad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function escapeDelimSequence(delim: string): string {
  return delim
    .split('')
    .map((ch) => `\\${ch}`)
    .join('');
}

/**
 * Minimally escape characters inside an unmarked text node that would
 * otherwise be re-parsed as Markdown inline syntax on round-trip.
 */
function escapePlainTextForMarkdown(text: string): string {
  if (!text) return '';
  if (!/[`*$~^=_\[\]<>]/.test(text)) return text;

  let out = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // Skip bare URLs verbatim
    if (ch === 'h' || ch === 'H') {
      const bareUrl = matchBareUrlAt(text, i);
      if (bareUrl) {
        out += bareUrl;
        i += bareUrl.length;
        continue;
      }
    }

    // Inline code backticks
    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < text.length && text[i + tickLen] === '`') {
        tickLen += 1;
      }
      const closeIdx = findClosingInlineCode(text, i + tickLen, tickLen);
      if (closeIdx !== -1) {
        const escapedRun = '\\`'.repeat(tickLen);
        out += escapedRun;
        out += text.slice(i + tickLen, closeIdx);
        out += escapedRun;
        i = closeIdx + tickLen;
        continue;
      }
    }

    // Inline math $...$
    if (
      ch === '$' &&
      text[i + 1] !== '$' &&
      i + 1 < text.length &&
      !/\s/.test(text[i + 1])
    ) {
      const closeIdx = findClosingInlineMath(text, i + 1);
      if (closeIdx !== -1) {
        out += '\\$';
        out += escapePlainTextForMarkdown(text.slice(i + 1, closeIdx));
        out += '\\$';
        i = closeIdx + 1;
        continue;
      }
    }

    // Supported inline HTML tags & angle-bracket autolinks
    if (ch === '<') {
      const slice = text.slice(i);
      if (
        /^<(https?:\/\/[^\s<>]+)>/i.test(slice) ||
        /^<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/.test(
          slice
        ) ||
        /^<br\s*\/?>/i.test(slice) ||
        parseHtmlImgTag(slice) ||
        /^<(u|sub|sup|mark|del|s)>([\s\S]*?)<\/\1>/i.test(slice)
      ) {
        out += '\\<';
        i += 1;
        continue;
      }
    }

    // Image ![alt](src)
    if (ch === '!' && text[i + 1] === '[') {
      const closeBracket = findMatchingBracket(text, i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest) {
          out += '!\\[';
          i += 2;
          continue;
        }
      }
    }

    // Footnote reference [^id]
    if (ch === '[' && text[i + 1] === '^') {
      if (/^\[\^([A-Za-z0-9_-]+)\](?!:)/.test(text.slice(i))) {
        out += '\\[';
        i += 1;
        continue;
      }
    }

    // Link [text](href)
    if (ch === '[') {
      const closeBracket = findMatchingBracket(text, i);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest) {
          out += '\\[';
          i += 1;
          continue;
        }
      }
    }

    // Triple emphasis *** / ___
    if (
      (text.startsWith('***', i) || text.startsWith('___', i)) &&
      i + 3 < text.length &&
      !/\s/.test(text[i + 3])
    ) {
      const delim = text.slice(i, i + 3);
      const canOpen =
        delim[0] !== '_' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]);
      if (canOpen) {
        const closeIdx = findClosingDelim(text, i + 3, delim);
        if (closeIdx !== -1) {
          const esc = escapeDelimSequence(delim);
          out += esc;
          out += escapePlainTextForMarkdown(text.slice(i + 3, closeIdx));
          out += esc;
          i = closeIdx + 3;
          continue;
        }
      }
    }

    // Double delimiters **, __, ~~, ==
    if (
      (text.startsWith('**', i) ||
        text.startsWith('__', i) ||
        text.startsWith('~~', i) ||
        text.startsWith('==', i)) &&
      i + 2 < text.length &&
      !/\s/.test(text[i + 2])
    ) {
      const delim = text.slice(i, i + 2);
      const isBold = delim === '**' || delim === '__';
      const canOpen =
        delim[0] !== '_' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]);
      if (canOpen) {
        const closeIdx = findClosingDelim(text, i + 2, delim, isBold);
        if (closeIdx !== -1) {
          const esc = escapeDelimSequence(delim);
          out += esc;
          out += escapePlainTextForMarkdown(text.slice(i + 2, closeIdx));
          out += esc;
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Single emphasis * / _
    if (
      (ch === '*' || ch === '_') &&
      text[i + 1] !== ch &&
      i + 1 < text.length &&
      !/\s/.test(text[i + 1])
    ) {
      const canOpen = ch !== '_' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]);
      if (canOpen) {
        const closeIdx = findClosingDelim(text, i + 1, ch);
        if (closeIdx !== -1) {
          out += `\\${ch}`;
          out += escapePlainTextForMarkdown(text.slice(i + 1, closeIdx));
          out += `\\${ch}`;
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // Subscript ~...~
    if (ch === '~') {
      const subMatch = matchSubscriptAt(text, i);
      if (subMatch) {
        out += '\\~';
        out += escapePlainTextForMarkdown(subMatch[1]);
        out += '\\~';
        i += subMatch[0].length;
        continue;
      }
    }

    // Superscript ^...^
    if (ch === '^') {
      const supMatch = matchSuperscriptAt(text, i);
      if (supMatch) {
        out += '\\^';
        out += escapePlainTextForMarkdown(supMatch[1]);
        out += '\\^';
        i += supMatch[0].length;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function serializeInline(nodes?: JSONContent[], escapeTablePipes = false): string {
  if (!nodes || nodes.length === 0) return '';

  let out = '';
  let idx = 0;

  while (idx < nodes.length) {
    const node = nodes[idx];

    if (node.type !== 'text') {
      if (node.type === 'hardBreak') {
        if (escapeTablePipes) {
          out += '<br>';
        } else {
          out += node.attrs?.soft ? '\n' : '  \n';
        }
      } else if (node.type === 'inlineMath') {
        const latex = String(node.attrs?.latex ?? '');
        out += `$${latex}$`;
      } else if (node.type === 'footnoteRef') {
        const id = String(node.attrs?.id ?? '1');
        out += `[^${id}]`;
      } else if (node.type === 'image') {
        out += serializeImageAttrs(node.attrs);
      }
      idx += 1;
      continue;
    }

    const marks = (node.marks as MarkSpec[] | undefined) ?? [];
    if (marks.length === 0) {
      let txt = escapePlainTextForMarkdown(node.text ?? '');
      if (escapeTablePipes) {
        txt = txt.replace(/\|/g, '\\|');
      }
      out += txt;
      idx += 1;
      continue;
    }

    // Find highest-priority active mark on current text node
    let outerMark: MarkSpec | undefined;
    for (const mType of MARK_ORDER) {
      const found = marks.find((m) => m.type === mType);
      if (found) {
        outerMark = found;
        break;
      }
    }

    if (!outerMark) {
      let txt = node.text ?? '';
      if (escapeTablePipes) txt = txt.replace(/\|/g, '\\|');
      out += txt;
      idx += 1;
      continue;
    }

    if (outerMark.type === 'code') {
      out += serializeCodeSpan(node.text ?? '');
      idx += 1;
      continue;
    }

    // Collect contiguous text nodes sharing this outer mark
    let end = idx + 1;
    while (
      end < nodes.length &&
      nodes[end].type === 'text' &&
      hasMark(nodes[end], outerMark.type, outerMark.attrs)
    ) {
      end += 1;
    }

    const groupNodes = nodes
      .slice(idx, end)
      .map((n) => stripMark(n, outerMark!.type));
    const inner = serializeInline(groupNodes, escapeTablePipes);

    switch (outerMark.type) {
      case 'link': {
        const href = String(outerMark.attrs?.href ?? '');
        const title = outerMark.attrs?.title ? String(outerMark.attrs.title) : '';
        const formattedHref = /\s/.test(href) ? `<${href}>` : href;
        const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        out += title
          ? `[${inner}](${formattedHref} "${escapedTitle}")`
          : `[${inner}](${formattedHref})`;
        break;
      }
      case 'underline':
        out += `<u>${inner}</u>`;
        break;
      case 'highlight':
        out += wrapWithDelimiters(inner, '==', '==');
        break;
      case 'strike':
        out += wrapWithDelimiters(inner, '~~', '~~');
        break;
      case 'bold':
        out += wrapWithDelimiters(inner, '**', '**');
        break;
      case 'italic':
        out += wrapWithDelimiters(inner, '*', '*');
        break;
      case 'subscript':
        out += `~${inner}~`;
        break;
      case 'superscript':
        out += `^${inner}^`;
        break;
      default:
        out += inner;
        break;
    }

    idx = end;
  }

  return out;
}

function chooseBacktickFence(code: string): string {
  const matches = code.match(/`{3,}/g) ?? [];
  const maxLen = matches.reduce((max, m) => Math.max(max, m.length), 2);
  return '`'.repeat(Math.max(3, maxLen + 1));
}

function indentBlockLines(text: string, prefix: string): string {
  const lines = text.split('\n');
  return lines
    .map((line, i) => {
      if (i === 0) return line;
      if (line === '') return '';
      return prefix + line;
    })
    .join('\n');
}

function serializeListItem(
  item: JSONContent,
  prefix: string,
  indentStr: string
): string {
  const children = item.content ?? [];
  if (children.length === 0) return prefix.trimEnd();

  const renderedChildren: string[] = [];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    renderedChildren.push(serializeBlock(child));
  }

  const first = renderedChildren[0] ?? '';
  let result = `${prefix}${indentBlockLines(first, indentStr)}`;

  for (let i = 1; i < renderedChildren.length; i += 1) {
    const prev = children[i - 1];
    const cur = children[i];
    const isTightSubList =
      (prev.type === 'paragraph' ||
        prev.type === 'bulletList' ||
        prev.type === 'orderedList' ||
        prev.type === 'taskList') &&
      (cur.type === 'bulletList' ||
        cur.type === 'orderedList' ||
        cur.type === 'taskList');
    const sep = isTightSubList ? '\n' : '\n\n';
    const indented = renderedChildren[i]
      .split('\n')
      .map((line) => (line === '' ? '' : indentStr + line))
      .join('\n');
    result += `${sep}${indented}`;
  }

  return result;
}

function serializeList(
  node: JSONContent,
  kind: ListKind
): string {
  const items = node.content ?? [];
  const start = Number(node.attrs?.start ?? 1);
  const renderedItems: string[] = [];
  let hasMultiParagraphItem = false;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const children = item.content ?? [];
    const nonListBlocks = children.filter(
      (c) =>
        c.type !== 'bulletList' &&
        c.type !== 'orderedList' &&
        c.type !== 'taskList'
    );
    if (nonListBlocks.length > 1) {
      hasMultiParagraphItem = true;
    }

    let prefix = '- ';
    let indent = '  ';
    if (kind === 'ordered') {
      prefix = `${start + i}. `;
      indent = ' '.repeat(prefix.length);
    } else if (kind === 'task') {
      const checked = Boolean(item.attrs?.checked);
      prefix = checked ? '- [x] ' : '- [ ] ';
      indent = '  ';
    }

    renderedItems.push(serializeListItem(item, prefix, indent));
  }

  return renderedItems.join(hasMultiParagraphItem ? '\n\n' : '\n');
}

function serializeTable(node: JSONContent): string {
  const rows = node.content ?? [];
  if (rows.length === 0) return '';

  const firstRowCells = rows[0]?.content ?? [];
  const colCount = firstRowCells.length;
  if (colCount === 0) return '';

  const alignments: TableAlign[] = firstRowCells.map(
    (cell) => (cell.attrs?.align as TableAlign | undefined) ?? null
  );

  const formatRow = (row: JSONContent): string => {
    const cells = row.content ?? [];
    const values: string[] = [];
    for (let c = 0; c < colCount; c += 1) {
      const cell = cells[c];
      if (!cell || !cell.content || cell.content.length === 0) {
        values.push('');
        continue;
      }
      const cellText = cell.content
        .map((block) =>
          block.type === 'paragraph' || block.type === 'heading'
            ? serializeInline(block.content, true)
            : serializeBlock(block).replace(/\r?\n/g, '<br>')
        )
        .join('<br>')
        .trim();
      values.push(cellText);
    }
    return `| ${values.join(' | ')} |`;
  };

  const sepRow = `| ${alignments
    .map((align) => {
      if (align === 'left') return ':---';
      if (align === 'center') return ':---:';
      if (align === 'right') return '---:';
      return '---';
    })
    .join(' | ')} |`;

  const lines = [formatRow(rows[0]), sepRow];
  for (let r = 1; r < rows.length; r += 1) {
    lines.push(formatRow(rows[r]));
  }
  return lines.join('\n');
}

function serializeBlock(node: JSONContent): string {
  switch (node.type) {
    case 'frontmatter': {
      const value = String(node.attrs?.value ?? '');
      return value ? `---\n${value}\n---` : `---\n\n---`;
    }
    case 'tocBlock':
      return '[TOC]';
    case 'horizontalRule':
      return '---';
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      const text = serializeInline(node.content);
      return `${'#'.repeat(level)} ${text}`.trimEnd();
    }
    case 'paragraph':
      return serializeInline(node.content);
    case 'blockquote': {
      const alertType = normalizeAlertType(node.attrs?.alertType);
      const children = node.content ?? [];
      const isEmptySingleParagraph =
        children.length === 0 ||
        (children.length === 1 &&
          children[0].type === 'paragraph' &&
          (!children[0].content || children[0].content.length === 0));

      if (alertType && isEmptySingleParagraph) {
        return `> [!${alertType.toUpperCase()}]`;
      }

      const inner = children
        .map((child) => serializeBlock(child))
        .join('\n\n');
      const quoted = inner
        .split('\n')
        .map((line) => (line === '' ? '>' : `> ${line}`))
        .join('\n');
      return alertType ? `> [!${alertType.toUpperCase()}]\n${quoted}` : quoted;
    }
    case 'bulletList':
      return serializeList(node, 'bullet');
    case 'orderedList':
      return serializeList(node, 'ordered');
    case 'taskList':
      return serializeList(node, 'task');
    case 'codeBlock': {
      const lang = node.attrs?.language ? String(node.attrs.language) : '';
      const code = (node.content ?? []).map((n) => n.text ?? '').join('');
      const fence = chooseBacktickFence(code);
      return code
        ? `${fence}${lang}\n${code}\n${fence}`
        : `${fence}${lang}\n${fence}`;
    }
    case 'diagramBlock': {
      const lang = String(node.attrs?.language ?? 'mermaid');
      const code = String(node.attrs?.code ?? '');
      const fence = chooseBacktickFence(code);
      return code
        ? `${fence}${lang}\n${code}\n${fence}`
        : `${fence}${lang}\n${fence}`;
    }
    case 'mathBlock': {
      const latex = String(node.attrs?.latex ?? '');
      return `$$\n${latex}\n$$`;
    }
    case 'table':
      return serializeTable(node);
    case 'footnoteDefinition': {
      const id = String(node.attrs?.id ?? '1');
      const text = serializeInline(node.content);
      return `[^${id}]: ${text}`.trimEnd();
    }
    case 'htmlComment': {
      const value = String(node.attrs?.value ?? '');
      return `<!--${value}-->`;
    }
    case 'linkDefinition': {
      const id = String(node.attrs?.id ?? '');
      const href = String(node.attrs?.href ?? '');
      const title = node.attrs?.title ? String(node.attrs.title) : '';
      const formattedHref = /\s/.test(href) ? `<${href}>` : href;
      const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      return title
        ? `[${id}]: ${formattedHref} "${escapedTitle}"`
        : `[${id}]: ${formattedHref}`;
    }
    case 'detailsBlock': {
      const openTag = node.attrs?.open ? '<details open>' : '<details>';
      const summary = String(node.attrs?.summary ?? '').trim();
      const body = (node.content ?? [])
        .map((child) => serializeBlock(child))
        .join('\n\n');
      const parts = [openTag];
      if (summary) parts.push(`<summary>${summary}</summary>`);
      if (body) parts.push('', body, '');
      parts.push('</details>');
      return parts.join('\n');
    }
    case 'image': {
      return serializeImageAttrs(node.attrs);
    }
    default:
      if (node.content) {
        return node.content.map((c) => serializeBlock(c)).join('\n\n');
      }
      return '';
  }
}

function getEffectiveDocBlocks(doc: JSONContent): JSONContent[] {
  const content = doc.content ?? [];
  if (content.length === 0) return [];

  // Trim trailing empty paragraph left by TipTap TrailingNode if preceded by another block
  let effective = content;
  if (
    effective.length > 1 &&
    effective[effective.length - 1].type === 'paragraph' &&
    (!effective[effective.length - 1].content ||
      effective[effective.length - 1].content!.length === 0)
  ) {
    effective = effective.slice(0, -1);
  }

  if (
    effective.length === 1 &&
    effective[0].type === 'paragraph' &&
    (!effective[0].content || effective[0].content.length === 0)
  ) {
    return [];
  }

  return effective;
}

/**
 * Parse a Markdown document into top-level blocks along with exact raw slices,
 * inter-block separators, trailing whitespace, and line-ending style so untouched
 * blocks can be preserved verbatim on save.
 */
export function parseSourceDocument(markdown: string): ParsedSourceDocument {
  const rawInput = String(markdown ?? '');
  const lineEnding: '\r\n' | '\n' = rawInput.includes('\r\n') ? '\r\n' : '\n';
  const normalized = rawInput.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const spans: BlockSpan[] = [];
  const linkDefs = collectLinkDefinitions(lines);
  const nodes = parseBlocks(lines, true, spans, linkDefs);

  const lineStartOffsets: number[] = new Array(lines.length);
  let offset = 0;
  for (let k = 0; k < lines.length; k += 1) {
    lineStartOffsets[k] = offset;
    offset += lines[k].length + 1;
  }

  const blocks: ParsedSourceBlock[] = [];
  let prevEndChar = 0;

  for (let idx = 0; idx < nodes.length; idx += 1) {
    const span = spans[idx];
    const startChar = lineStartOffsets[span.startLine];
    const endChar =
      span.endLine < lines.length
        ? lineStartOffsets[span.endLine] - 1
        : normalized.length;
    const sepBefore = normalized.slice(prevEndChar, startChar);
    const raw = normalized.slice(startChar, endChar);
    blocks.push({
      node: nodes[idx],
      raw,
      sepBefore,
      fingerprint: serializeBlock(nodes[idx]),
      startChar,
      endChar,
    });
    prevEndChar = endChar;
  }

  return {
    lineEnding,
    blocks,
    trailingWhitespace: normalized.slice(prevEndChar),
    raw: rawInput,
  };
}

function alignBlockFingerprints(
  liveFps: string[],
  origFps: string[]
): Array<number | null> {
  const n = liveFps.length;
  const m = origFps.length;
  const matched = new Array<number | null>(n).fill(null);

  let prefix = 0;
  while (prefix < n && prefix < m && liveFps[prefix] === origFps[prefix]) {
    matched[prefix] = prefix;
    prefix += 1;
  }

  let suffix = 0;
  while (
    prefix + suffix < n &&
    prefix + suffix < m &&
    liveFps[n - 1 - suffix] === origFps[m - 1 - suffix]
  ) {
    matched[n - 1 - suffix] = m - 1 - suffix;
    suffix += 1;
  }

  const liveMidLen = n - prefix - suffix;
  const origMidLen = m - prefix - suffix;
  if (liveMidLen <= 0 || origMidLen <= 0) {
    return matched;
  }

  if (liveMidLen * origMidLen <= 4_000_000) {
    const cols = origMidLen + 1;
    const dp = new Int32Array((liveMidLen + 1) * cols);

    for (let i = liveMidLen - 1; i >= 0; i -= 1) {
      const lfp = liveFps[prefix + i];
      const rowOff = i * cols;
      const nextRowOff = (i + 1) * cols;
      for (let j = origMidLen - 1; j >= 0; j -= 1) {
        if (lfp === origFps[prefix + j]) {
          dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
        } else {
          const down = dp[nextRowOff + j];
          const right = dp[rowOff + j + 1];
          dp[rowOff + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < liveMidLen && j < origMidLen) {
      if (liveFps[prefix + i] === origFps[prefix + j]) {
        matched[prefix + i] = prefix + j;
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
        i += 1;
      } else {
        j += 1;
      }
    }
    return matched;
  }

  // Greedy monotonic fallback for extremely large documents
  const origBuckets = new Map<string, number[]>();
  for (let j = 0; j < origMidLen; j += 1) {
    const fp = origFps[prefix + j];
    const bucket = origBuckets.get(fp);
    if (bucket) bucket.push(prefix + j);
    else origBuckets.set(fp, [prefix + j]);
  }
  let cursor = prefix;
  for (let i = 0; i < liveMidLen; i += 1) {
    const bucket = origBuckets.get(liveFps[prefix + i]);
    if (!bucket) continue;
    const found = bucket.find((idx) => idx >= cursor);
    if (found !== undefined) {
      matched[prefix + i] = found;
      cursor = found + 1;
    }
  }
  return matched;
}

export function docToMarkdown(doc: JSONContent): string {
  const effective = getEffectiveDocBlocks(doc);
  if (effective.length === 0) return '';
  return effective.map((block) => serializeBlock(block)).join('\n\n');
}

/**
 * Serialize a TipTap `doc` to Markdown while preserving untouched blocks,
 * separators, trailing newlines, and line endings from the provided source
 * baseline(s). When the full AST matches a baseline (e.g. after Undo), returns
 * that baseline's exact raw text byte-for-byte.
 */
export function docToMarkdownPreservingSource(
  doc: JSONContent,
  baselines: readonly ParsedSourceDocument[]
): string {
  const effective = getEffectiveDocBlocks(doc);
  if (baselines.length === 0) {
    if (effective.length === 0) return '';
    return effective.map((block) => serializeBlock(block)).join('\n\n');
  }

  if (effective.length === 0) {
    const emptyBase = baselines.find((b) => b.blocks.length === 0);
    return emptyBase ? emptyBase.raw : '';
  }

  const liveFps = effective.map((block) => serializeBlock(block));

  for (const base of baselines) {
    if (
      liveFps.length === base.blocks.length &&
      liveFps.every((fp, idx) => fp === base.blocks[idx].fingerprint)
    ) {
      return base.raw;
    }
  }

  const primary = baselines[0];
  const fallbacks = baselines.slice(1);
  const usedFallback = fallbacks.map(() => new Set<number>());

  const findFallbackRaw = (fp: string, hintIdx: number): string | null => {
    for (let f = 0; f < fallbacks.length; f += 1) {
      const base = fallbacks[f];
      let bestIdx = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let j = 0; j < base.blocks.length; j += 1) {
        if (usedFallback[f].has(j)) continue;
        if (base.blocks[j].fingerprint !== fp) continue;
        const dist = Math.abs(j - hintIdx);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = j;
          if (dist === 0) break;
        }
      }
      if (bestIdx !== -1) {
        usedFallback[f].add(bestIdx);
        return base.blocks[bestIdx].raw;
      }
    }
    return null;
  };

  const matchedOrigIdx = alignBlockFingerprints(
    liveFps,
    primary.blocks.map((b) => b.fingerprint)
  );

  const anchors: Array<{ liveIdx: number; origIdx: number }> = [];
  for (let k = 0; k < matchedOrigIdx.length; k += 1) {
    const origIdx = matchedOrigIdx[k];
    if (origIdx !== null) {
      anchors.push({ liveIdx: k, origIdx });
    }
  }
  anchors.push({ liveIdx: effective.length, origIdx: primary.blocks.length });

  let out = '';
  let prevLive = -1;
  let prevOrig = -1;
  let lastGapInPlace = false;

  for (const anchor of anchors) {
    const nextLive = anchor.liveIdx;
    const nextOrig = anchor.origIdx;
    const liveGap = nextLive - prevLive - 1;
    const origGap = nextOrig - prevOrig - 1;
    const isInPlaceGap = liveGap === origGap;

    for (let offset = 0; offset < liveGap; offset += 1) {
      const k = prevLive + 1 + offset;
      const rawBlock = findFallbackRaw(liveFps[k], k) ?? liveFps[k];
      let sep = '';
      if (k === 0) {
        sep = isInPlaceGap ? (primary.blocks[0]?.sepBefore ?? '') : '';
      } else if (isInPlaceGap) {
        sep = primary.blocks[prevOrig + 1 + offset].sepBefore;
      } else {
        sep = '\n\n';
      }
      out += sep + rawBlock;
    }

    if (nextLive < effective.length) {
      const rawBlock = primary.blocks[nextOrig].raw;
      let sep = '';
      if (nextLive === 0) {
        sep = nextOrig === 0 ? primary.blocks[0].sepBefore : '';
      } else if (isInPlaceGap) {
        sep = primary.blocks[nextOrig].sepBefore;
      } else {
        const origSep = primary.blocks[nextOrig].sepBefore;
        sep = origSep.includes('\n\n') ? origSep : '\n\n';
      }
      out += sep + rawBlock;
    } else {
      lastGapInPlace = isInPlaceGap;
    }

    prevLive = nextLive;
    prevOrig = nextOrig;
  }

  const lastLiveMatchedOrig = matchedOrigIdx[effective.length - 1];
  let trailing = '';
  if (
    lastLiveMatchedOrig === primary.blocks.length - 1 ||
    lastGapInPlace
  ) {
    trailing = primary.trailingWhitespace;
  } else {
    trailing = primary.trailingWhitespace.startsWith('\n') ? '\n' : '';
  }

  out += trailing;

  if (primary.lineEnding === '\r\n') {
    out = out.replace(/\n/g, '\r\n');
  }

  return out;
}

// ============================================================================
// Bidirectional Cursor Offset Mapping (ProseMirror <-> Markdown Source)
// ============================================================================

export interface OffsetSegment {
  mdStart: number;
  mdEnd: number;
  pmStart: number;
  pmEnd: number;
  isText: boolean;
}

interface MappedFragment {
  text: string;
  segments: OffsetSegment[];
}

interface PmLikeNode {
  type: { name: string };
  attrs?: Record<string, unknown>;
  isText?: boolean;
  text?: string;
  marks?: ReadonlyArray<{ type: { name: string }; attrs?: Record<string, unknown> }>;
  nodeSize: number;
  childCount: number;
  child: (index: number) => PmLikeNode;
}

export function rawOffsetToLfOffset(raw: string, rawOffset: number): number {
  const clamped = Math.max(0, Math.min(raw.length, rawOffset));
  let lfOffset = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (raw[i] === '\r' && raw[i + 1] === '\n') continue;
    lfOffset += 1;
  }
  return lfOffset;
}

export function lfOffsetToRawOffset(raw: string, lfOffset: number): number {
  const target = Math.max(0, lfOffset);
  let lf = 0;
  let i = 0;
  while (i < raw.length && lf < target) {
    if (raw[i] === '\r' && raw[i + 1] === '\n') {
      i += 2;
    } else {
      i += 1;
    }
    lf += 1;
  }
  return i;
}

export function offsetToLineColumn(
  text: string,
  rawOffset: number
): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(text.length, rawOffset));
  const before = text.slice(0, clamped).replace(/\r\n?/g, '\n');
  const lines = before.split('\n');
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

function appendMapped(target: MappedFragment, piece: MappedFragment): void {
  const shift = target.text.length;
  target.text += piece.text;
  for (const seg of piece.segments) {
    target.segments.push({
      mdStart: seg.mdStart + shift,
      mdEnd: seg.mdEnd + shift,
      pmStart: seg.pmStart,
      pmEnd: seg.pmEnd,
      isText: seg.isText,
    });
  }
}

function appendLiteral(target: MappedFragment, literal: string): void {
  if (literal) target.text += literal;
}

function pushTextWithLineSplitting(
  out: OffsetSegment[],
  mdBase: number,
  pmBase: number,
  text: string,
  escapeTablePipes: boolean
): string {
  let emitted = '';
  let segStartMd = mdBase;
  let segStartPm = pmBase;
  let runLen = 0;

  const flush = () => {
    if (runLen > 0) {
      out.push({
        mdStart: segStartMd,
        mdEnd: segStartMd + runLen,
        pmStart: segStartPm,
        pmEnd: segStartPm + runLen,
        isText: true,
      });
      runLen = 0;
    }
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n') {
      flush();
      emitted += '\n';
      segStartMd = mdBase + emitted.length;
      segStartPm = pmBase + i + 1;
      continue;
    }
    if (escapeTablePipes && ch === '|') {
      flush();
      out.push({
        mdStart: mdBase + emitted.length,
        mdEnd: mdBase + emitted.length + 2,
        pmStart: pmBase + i,
        pmEnd: pmBase + i + 1,
        isText: false,
      });
      emitted += '\\|';
      segStartMd = mdBase + emitted.length;
      segStartPm = pmBase + i + 1;
      continue;
    }
    emitted += ch;
    runLen += 1;
  }
  flush();
  return emitted;
}

interface PositionedInlineItem {
  node: PmLikeNode;
  pmPos: number;
  marks: MarkSpec[];
}

function pmMarksToSpecs(node: PmLikeNode): MarkSpec[] {
  if (!node.marks || node.marks.length === 0) return [];
  return node.marks.map((m) => ({
    type: m.type.name,
    ...(m.attrs ? { attrs: { ...m.attrs } } : {}),
  }));
}

function itemHasMark(
  item: PositionedInlineItem,
  markType: string,
  attrs?: Record<string, unknown>
): boolean {
  return item.marks.some((m) => {
    if (m.type !== markType) return false;
    if (!attrs) return true;
    return (
      (m.attrs?.href ?? '') === (attrs.href ?? '') &&
      (m.attrs?.title ?? '') === (attrs.title ?? '')
    );
  });
}

function stripItemMark(
  item: PositionedInlineItem,
  markType: string
): PositionedInlineItem {
  return {
    ...item,
    marks: item.marks.filter((m) => m.type !== markType),
  };
}

function wrapMappedWithDelimiters(
  inner: MappedFragment,
  open: string,
  close: string
): MappedFragment {
  if (!inner.text) return inner;
  const leadMatch = inner.text.match(/^(\s+)/);
  const trailMatch = inner.text.match(/(\s+)$/);
  const leadLen = leadMatch ? leadMatch[1].length : 0;
  const trailLen = trailMatch ? trailMatch[1].length : 0;
  const coreEnd = inner.text.length - trailLen;
  if (coreEnd <= leadLen) return inner;

  const text =
    inner.text.slice(0, leadLen) +
    open +
    inner.text.slice(leadLen, coreEnd) +
    close +
    inner.text.slice(coreEnd);

  const shiftOffset = (pos: number, isEnd: boolean): number => {
    if (pos < leadLen || (pos === leadLen && !isEnd && leadLen > 0)) {
      return pos;
    }
    if (pos === leadLen) return pos + open.length;
    if (pos < coreEnd) return pos + open.length;
    if (pos === coreEnd) return pos + open.length;
    return pos + open.length + close.length;
  };

  const segments: OffsetSegment[] = [];
  for (const seg of inner.segments) {
    if (seg.isText && seg.mdStart < leadLen && seg.mdEnd > leadLen) {
      segments.push({
        mdStart: seg.mdStart,
        mdEnd: leadLen,
        pmStart: seg.pmStart,
        pmEnd: seg.pmStart + (leadLen - seg.mdStart),
        isText: true,
      });
      const afterLeadPm = seg.pmStart + (leadLen - seg.mdStart);
      if (seg.mdEnd <= coreEnd) {
        segments.push({
          mdStart: leadLen + open.length,
          mdEnd: seg.mdEnd + open.length,
          pmStart: afterLeadPm,
          pmEnd: seg.pmEnd,
          isText: true,
        });
      } else {
        const coreLen = coreEnd - leadLen;
        segments.push({
          mdStart: leadLen + open.length,
          mdEnd: coreEnd + open.length,
          pmStart: afterLeadPm,
          pmEnd: afterLeadPm + coreLen,
          isText: true,
        });
        segments.push({
          mdStart: coreEnd + open.length + close.length,
          mdEnd: seg.mdEnd + open.length + close.length,
          pmStart: afterLeadPm + coreLen,
          pmEnd: seg.pmEnd,
          isText: true,
        });
      }
      continue;
    }
    if (seg.isText && seg.mdStart < coreEnd && seg.mdEnd > coreEnd) {
      const mdStartShifted = shiftOffset(seg.mdStart, false);
      const beforeTrailLen = coreEnd - seg.mdStart;
      segments.push({
        mdStart: mdStartShifted,
        mdEnd: coreEnd + open.length,
        pmStart: seg.pmStart,
        pmEnd: seg.pmStart + beforeTrailLen,
        isText: true,
      });
      segments.push({
        mdStart: coreEnd + open.length + close.length,
        mdEnd: seg.mdEnd + open.length + close.length,
        pmStart: seg.pmStart + beforeTrailLen,
        pmEnd: seg.pmEnd,
        isText: true,
      });
      continue;
    }
    segments.push({
      mdStart: shiftOffset(seg.mdStart, false),
      mdEnd: shiftOffset(seg.mdEnd, true),
      pmStart: seg.pmStart,
      pmEnd: seg.pmEnd,
      isText: seg.isText,
    });
  }

  return { text, segments };
}

function mapInlineItems(
  items: PositionedInlineItem[],
  escapeTablePipes = false
): MappedFragment {
  const result: MappedFragment = { text: '', segments: [] };
  let idx = 0;

  while (idx < items.length) {
    const item = items[idx];
    const node = item.node;

    if (!node.isText) {
      const mdStart = result.text.length;
      if (node.type.name === 'hardBreak') {
        const piece = escapeTablePipes
          ? '<br>'
          : node.attrs?.soft
          ? '\n'
          : '  \n';
        result.text += piece;
        result.segments.push({
          mdStart,
          mdEnd: mdStart + piece.length,
          pmStart: item.pmPos,
          pmEnd: item.pmPos + node.nodeSize,
          isText: false,
        });
      } else if (node.type.name === 'inlineMath') {
        const piece = `$${String(node.attrs?.latex ?? '')}$`;
        result.text += piece;
        result.segments.push({
          mdStart,
          mdEnd: mdStart + piece.length,
          pmStart: item.pmPos,
          pmEnd: item.pmPos + node.nodeSize,
          isText: false,
        });
      } else if (node.type.name === 'footnoteRef') {
        const piece = `[^${String(node.attrs?.id ?? '1')}]`;
        result.text += piece;
        result.segments.push({
          mdStart,
          mdEnd: mdStart + piece.length,
          pmStart: item.pmPos,
          pmEnd: item.pmPos + node.nodeSize,
          isText: false,
        });
      } else if (node.type.name === 'image') {
        const piece = serializeImageAttrs(node.attrs);
        result.text += piece;
        result.segments.push({
          mdStart,
          mdEnd: mdStart + piece.length,
          pmStart: item.pmPos,
          pmEnd: item.pmPos + node.nodeSize,
          isText: false,
        });
      }
      idx += 1;
      continue;
    }

    const txt = node.text ?? '';
    if (item.marks.length === 0) {
      result.text += pushTextWithLineSplitting(
        result.segments,
        result.text.length,
        item.pmPos,
        txt,
        escapeTablePipes
      );
      idx += 1;
      continue;
    }

    let outerMark: MarkSpec | undefined;
    for (const mType of MARK_ORDER) {
      const found = item.marks.find((m) => m.type === mType);
      if (found) {
        outerMark = found;
        break;
      }
    }

    if (!outerMark) {
      result.text += pushTextWithLineSplitting(
        result.segments,
        result.text.length,
        item.pmPos,
        txt,
        escapeTablePipes
      );
      idx += 1;
      continue;
    }

    if (outerMark.type === 'code') {
      const backtickRuns = txt.match(/`+/g) ?? [];
      const maxRun = backtickRuns.reduce((max, r) => Math.max(max, r.length), 0);
      const fence = '`'.repeat(maxRun + 1);
      const needsPad =
        txt.startsWith('`') ||
        txt.endsWith('`') ||
        (txt.startsWith(' ') && txt.endsWith(' ') && txt.trim().length > 0);
      const open = needsPad ? `${fence} ` : fence;
      const close = needsPad ? ` ${fence}` : fence;
      appendLiteral(result, open);
      result.text += pushTextWithLineSplitting(
        result.segments,
        result.text.length,
        item.pmPos,
        txt,
        false
      );
      appendLiteral(result, close);
      idx += 1;
      continue;
    }

    let end = idx + 1;
    while (
      end < items.length &&
      items[end].node.isText &&
      itemHasMark(items[end], outerMark.type, outerMark.attrs)
    ) {
      end += 1;
    }

    const groupItems = items
      .slice(idx, end)
      .map((it) => stripItemMark(it, outerMark!.type));
    const inner = mapInlineItems(groupItems, escapeTablePipes);

    switch (outerMark.type) {
      case 'link': {
        const href = String(outerMark.attrs?.href ?? '');
        const title = outerMark.attrs?.title ? String(outerMark.attrs.title) : '';
        const formattedHref = /\s/.test(href) ? `<${href}>` : href;
        const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        appendLiteral(result, '[');
        appendMapped(result, inner);
        appendLiteral(
          result,
          title ? `](${formattedHref} "${escapedTitle}")` : `](${formattedHref})`
        );
        break;
      }
      case 'underline':
        appendLiteral(result, '<u>');
        appendMapped(result, inner);
        appendLiteral(result, '</u>');
        break;
      case 'highlight':
        appendMapped(result, wrapMappedWithDelimiters(inner, '==', '=='));
        break;
      case 'strike':
        appendMapped(result, wrapMappedWithDelimiters(inner, '~~', '~~'));
        break;
      case 'bold':
        appendMapped(result, wrapMappedWithDelimiters(inner, '**', '**'));
        break;
      case 'italic':
        appendMapped(result, wrapMappedWithDelimiters(inner, '*', '*'));
        break;
      case 'subscript':
        appendLiteral(result, '~');
        appendMapped(result, inner);
        appendLiteral(result, '~');
        break;
      case 'superscript':
        appendLiteral(result, '^');
        appendMapped(result, inner);
        appendLiteral(result, '^');
        break;
      default:
        appendMapped(result, inner);
        break;
    }

    idx = end;
  }

  return result;
}

function collectInlineItems(parent: PmLikeNode, contentStartPos: number): PositionedInlineItem[] {
  const items: PositionedInlineItem[] = [];
  let cursor = contentStartPos;
  for (let i = 0; i < parent.childCount; i += 1) {
    const child = parent.child(i);
    items.push({
      node: child,
      pmPos: cursor,
      marks: pmMarksToSpecs(child),
    });
    cursor += child.nodeSize;
  }
  return items;
}

function applyLinePrefixToMapped(
  inner: MappedFragment,
  firstPrefix: string,
  contPrefix: string,
  emptyLineText: string,
  keepFirstPrefixWhenEmpty = false
): MappedFragment {
  const lines = inner.text.split('\n');
  const posMap = new Array<number>(inner.text.length + 1).fill(0);
  let outText = '';
  let srcOffset = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const lineContent = lines[i];
    const prefix =
      lineContent === ''
        ? i === 0 && keepFirstPrefixWhenEmpty
          ? firstPrefix
          : emptyLineText
        : i === 0
        ? firstPrefix
        : contPrefix;
    const baseOut = outText.length + prefix.length;
    for (let col = 0; col <= lineContent.length; col += 1) {
      posMap[srcOffset + col] = baseOut + col;
    }
    outText += prefix + lineContent;
    if (i < lines.length - 1) {
      outText += '\n';
      srcOffset += lineContent.length + 1;
    } else {
      srcOffset += lineContent.length;
    }
  }

  const segments: OffsetSegment[] = [];
  for (const seg of inner.segments) {
    if (!seg.isText) {
      const start = posMap[Math.min(seg.mdStart, inner.text.length)];
      const end = posMap[Math.min(seg.mdEnd, inner.text.length)];
      segments.push({
        mdStart: start,
        mdEnd: end,
        pmStart: seg.pmStart,
        pmEnd: seg.pmEnd,
        isText: false,
      });
      continue;
    }
    const piece = inner.text.slice(seg.mdStart, seg.mdEnd);
    if (!piece.includes('\n')) {
      const start = posMap[Math.min(seg.mdStart, inner.text.length)];
      const end = posMap[Math.min(seg.mdEnd, inner.text.length)];
      segments.push({
        mdStart: start,
        mdEnd: end,
        pmStart: seg.pmStart,
        pmEnd: seg.pmEnd,
        isText: true,
      });
    } else {
      let localStart = 0;
      for (let k = 0; k <= piece.length; k += 1) {
        if (k === piece.length || piece[k] === '\n') {
          if (k > localStart) {
            segments.push({
              mdStart: posMap[seg.mdStart + localStart],
              mdEnd: posMap[seg.mdStart + k],
              pmStart: seg.pmStart + localStart,
              pmEnd: seg.pmStart + k,
              isText: true,
            });
          }
          localStart = k + 1;
        }
      }
    }
  }

  return { text: outText, segments };
}

function mapListBlock(node: PmLikeNode, nodePos: number, kind: ListKind): MappedFragment {
  const start = Number(node.attrs?.start ?? 1);
  const renderedItems: MappedFragment[] = [];
  let hasMultiParagraphItem = false;

  let itemPos = nodePos + 1;
  for (let i = 0; i < node.childCount; i += 1) {
    const item = node.child(i);
    let nonListBlocks = 0;
    for (let c = 0; c < item.childCount; c += 1) {
      const t = item.child(c).type.name;
      if (t !== 'bulletList' && t !== 'orderedList' && t !== 'taskList') {
        nonListBlocks += 1;
      }
    }
    if (nonListBlocks > 1) hasMultiParagraphItem = true;

    let prefix = '- ';
    let indent = '  ';
    if (kind === 'ordered') {
      prefix = `${start + i}. `;
      indent = ' '.repeat(prefix.length);
    } else if (kind === 'task') {
      prefix = Boolean(item.attrs?.checked) ? '- [x] ' : '- [ ] ';
      indent = '  ';
    }

    const itemResult: MappedFragment = { text: '', segments: [] };
    if (item.childCount === 0) {
      itemResult.text = prefix.trimEnd();
    } else {
      let childPos = itemPos + 1;
      const firstChild = item.child(0);
      const firstMapped = mapBlockNode(firstChild, childPos);
      appendMapped(
        itemResult,
        applyLinePrefixToMapped(firstMapped, prefix, indent, '', true)
      );
      childPos += firstChild.nodeSize;

      let prevType = firstChild.type.name;
      for (let c = 1; c < item.childCount; c += 1) {
        const child = item.child(c);
        const curType = child.type.name;
        const isTightSubList =
          prevType === 'paragraph' &&
          (curType === 'bulletList' ||
            curType === 'orderedList' ||
            curType === 'taskList');
        appendLiteral(itemResult, isTightSubList ? '\n' : '\n\n');
        const childMapped = mapBlockNode(child, childPos);
        appendMapped(
          itemResult,
          applyLinePrefixToMapped(childMapped, indent, indent, '', false)
        );
        prevType = curType;
        childPos += child.nodeSize;
      }
    }

    renderedItems.push(itemResult);
    itemPos += item.nodeSize;
  }

  const out: MappedFragment = { text: '', segments: [] };
  const sep = hasMultiParagraphItem ? '\n\n' : '\n';
  for (let i = 0; i < renderedItems.length; i += 1) {
    if (i > 0) appendLiteral(out, sep);
    appendMapped(out, renderedItems[i]);
  }
  return out;
}

function mapTableBlock(node: PmLikeNode, nodePos: number): MappedFragment {
  const out: MappedFragment = { text: '', segments: [] };
  if (node.childCount === 0) return out;

  const firstRow = node.child(0);
  const colCount = firstRow.childCount;
  if (colCount === 0) return out;

  const alignments: TableAlign[] = [];
  for (let c = 0; c < colCount; c += 1) {
    alignments.push(
      (firstRow.child(c).attrs?.align as TableAlign | undefined) ?? null
    );
  }

  const appendRow = (row: PmLikeNode, rowPos: number) => {
    appendLiteral(out, '| ');
    let cellPos = rowPos + 1;
    for (let c = 0; c < colCount; c += 1) {
      if (c > 0) appendLiteral(out, ' | ');
      if (c >= row.childCount) continue;
      const cell = row.child(c);
      let blockPos = cellPos + 1;
      for (let b = 0; b < cell.childCount; b += 1) {
        if (b > 0) appendLiteral(out, '<br>');
        const block = cell.child(b);
        if (block.type.name === 'paragraph' || block.type.name === 'heading') {
          const items = collectInlineItems(block, blockPos + 1);
          const mapped = mapInlineItems(items, true);
          if (mapped.segments.length === 0) {
            const mdHere = out.text.length;
            out.segments.push({
              mdStart: mdHere,
              mdEnd: mdHere,
              pmStart: blockPos + 1,
              pmEnd: blockPos + 1,
              isText: false,
            });
          } else {
            appendMapped(out, mapped);
          }
        } else {
          const mapped = mapBlockNode(block, blockPos);
          const replaced = applyLinePrefixToMapped(mapped, '', '', '', false);
          appendMapped(out, {
            text: replaced.text.replace(/\r?\n/g, '<br>'),
            segments: replaced.segments,
          });
        }
        blockPos += block.nodeSize;
      }
      cellPos += cell.nodeSize;
    }
    appendLiteral(out, ' |');
  };

  let rowPos = nodePos + 1;
  appendRow(firstRow, rowPos);
  rowPos += firstRow.nodeSize;

  const sepRow = `\n| ${alignments
    .map((align) => {
      if (align === 'left') return ':---';
      if (align === 'center') return ':---:';
      if (align === 'right') return '---:';
      return '---';
    })
    .join(' | ')} |`;
  appendLiteral(out, sepRow);

  for (let r = 1; r < node.childCount; r += 1) {
    appendLiteral(out, '\n');
    const row = node.child(r);
    appendRow(row, rowPos);
    rowPos += row.nodeSize;
  }

  return out;
}

function mapBlockNode(node: PmLikeNode, nodePos: number): MappedFragment {
  const name = node.type.name;

  if (name === 'paragraph') {
    const items = collectInlineItems(node, nodePos + 1);
    const mapped = mapInlineItems(items, false);
    if (mapped.segments.length === 0) {
      mapped.segments.push({
        mdStart: 0,
        mdEnd: 0,
        pmStart: nodePos + 1,
        pmEnd: nodePos + 1,
        isText: false,
      });
    }
    return mapped;
  }

  if (name === 'heading') {
    const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
    const prefix = `${'#'.repeat(level)} `;
    const out: MappedFragment = { text: prefix, segments: [] };
    const items = collectInlineItems(node, nodePos + 1);
    const mapped = mapInlineItems(items, false);
    if (mapped.segments.length === 0) {
      out.segments.push({
        mdStart: prefix.length,
        mdEnd: prefix.length,
        pmStart: nodePos + 1,
        pmEnd: nodePos + 1,
        isText: false,
      });
    } else {
      appendMapped(out, mapped);
    }
    return out;
  }

  if (name === 'footnoteDefinition') {
    const id = String(node.attrs?.id ?? '1');
    const prefix = `[^${id}]: `;
    const out: MappedFragment = { text: prefix, segments: [] };
    const items = collectInlineItems(node, nodePos + 1);
    const mapped = mapInlineItems(items, false);
    if (mapped.segments.length === 0) {
      out.segments.push({
        mdStart: prefix.length,
        mdEnd: prefix.length,
        pmStart: nodePos + 1,
        pmEnd: nodePos + 1,
        isText: false,
      });
    } else {
      appendMapped(out, mapped);
    }
    return out;
  }

  if (name === 'blockquote') {
    const alertType = normalizeAlertType(node.attrs?.alertType);
    const isEmptySingleParagraph =
      node.childCount === 0 ||
      (node.childCount === 1 &&
        node.child(0).type.name === 'paragraph' &&
        node.child(0).childCount === 0);

    if (alertType && isEmptySingleParagraph) {
      const text = `> [!${alertType.toUpperCase()}]`;
      const targetPm = node.childCount > 0 ? nodePos + 2 : nodePos + 1;
      return {
        text,
        segments: [
          {
            mdStart: 0,
            mdEnd: text.length,
            pmStart: targetPm,
            pmEnd: targetPm,
            isText: false,
          },
        ],
      };
    }

    const inner: MappedFragment = { text: '', segments: [] };
    let childPos = nodePos + 1;
    for (let i = 0; i < node.childCount; i += 1) {
      if (i > 0) appendLiteral(inner, '\n\n');
      const child = node.child(i);
      appendMapped(inner, mapBlockNode(child, childPos));
      childPos += child.nodeSize;
    }

    const quoted = applyLinePrefixToMapped(inner, '> ', '> ', '>', false);
    if (!alertType) return quoted;

    const out: MappedFragment = {
      text: `> [!${alertType.toUpperCase()}]\n`,
      segments: [],
    };
    appendMapped(out, quoted);
    return out;
  }

  if (name === 'bulletList') return mapListBlock(node, nodePos, 'bullet');
  if (name === 'orderedList') return mapListBlock(node, nodePos, 'ordered');
  if (name === 'taskList') return mapListBlock(node, nodePos, 'task');
  if (name === 'table') return mapTableBlock(node, nodePos);

  if (name === 'codeBlock') {
    const lang = node.attrs?.language ? String(node.attrs.language) : '';
    let code = '';
    const segments: OffsetSegment[] = [];
    for (let i = 0; i < node.childCount; i += 1) {
      const child = node.child(i);
      code += child.text ?? '';
    }
    const fence = chooseBacktickFence(code);
    const open = `${fence}${lang}\n`;
    const out: MappedFragment = { text: open, segments };
    if (code) {
      out.text += pushTextWithLineSplitting(
        out.segments,
        out.text.length,
        nodePos + 1,
        code,
        false
      );
      appendLiteral(out, `\n${fence}`);
    } else {
      out.segments.push({
        mdStart: open.length,
        mdEnd: open.length,
        pmStart: nodePos + 1,
        pmEnd: nodePos + 1,
        isText: false,
      });
      appendLiteral(out, fence);
    }
    return out;
  }

  if (name === 'frontmatter') {
    const value = String(node.attrs?.value ?? '');
    const text = value ? `---\n${value}\n---` : `---\n\n---`;
    return {
      text,
      segments: [
        {
          mdStart: 0,
          mdEnd: text.length,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'htmlComment') {
    const text = `<!--${String(node.attrs?.value ?? '')}-->`;
    return {
      text,
      segments: [
        {
          mdStart: 0,
          mdEnd: text.length,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'linkDefinition') {
    const id = String(node.attrs?.id ?? '');
    const href = String(node.attrs?.href ?? '');
    const title = node.attrs?.title ? String(node.attrs.title) : '';
    const formattedHref = /\s/.test(href) ? `<${href}>` : href;
    const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const text = title
      ? `[${id}]: ${formattedHref} "${escapedTitle}"`
      : `[${id}]: ${formattedHref}`;
    return {
      text,
      segments: [
        {
          mdStart: 0,
          mdEnd: text.length,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'detailsBlock') {
    const openTag = node.attrs?.open ? '<details open>' : '<details>';
    const summary = String(node.attrs?.summary ?? '').trim();
    const header = summary ? `${openTag}\n<summary>${summary}</summary>` : openTag;
    const out: MappedFragment = { text: header, segments: [] };
    if (node.childCount > 0) {
      appendLiteral(out, '\n\n');
      let childPos = nodePos + 1;
      for (let i = 0; i < node.childCount; i += 1) {
        if (i > 0) appendLiteral(out, '\n\n');
        const child = node.child(i);
        appendMapped(out, mapBlockNode(child, childPos));
        childPos += child.nodeSize;
      }
      appendLiteral(out, '\n\n</details>');
    } else {
      appendLiteral(out, '\n</details>');
    }
    return out;
  }

  if (name === 'diagramBlock') {
    const lang = String(node.attrs?.language ?? 'mermaid');
    const code = String(node.attrs?.code ?? '');
    const fence = chooseBacktickFence(code);
    const text = code
      ? `${fence}${lang}\n${code}\n${fence}`
      : `${fence}${lang}\n${fence}`;
    return {
      text,
      segments: [
        {
          mdStart: 0,
          mdEnd: text.length,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'mathBlock') {
    const latex = String(node.attrs?.latex ?? '');
    const text = `$$\n${latex}\n$$`;
    return {
      text,
      segments: [
        {
          mdStart: 0,
          mdEnd: text.length,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'tocBlock') {
    return {
      text: '[TOC]',
      segments: [
        {
          mdStart: 0,
          mdEnd: 5,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'horizontalRule') {
    return {
      text: '---',
      segments: [
        {
          mdStart: 0,
          mdEnd: 3,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  if (name === 'image') {
    const text = serializeImageAttrs(node.attrs);
    return {
      text,
      segments: [
        {
          mdStart: 0,
          mdEnd: text.length,
          pmStart: nodePos,
          pmEnd: nodePos + node.nodeSize,
          isText: false,
        },
      ],
    };
  }

  const fallback: MappedFragment = { text: '', segments: [] };
  let childPos = nodePos + 1;
  for (let i = 0; i < node.childCount; i += 1) {
    if (i > 0) appendLiteral(fallback, '\n\n');
    const child = node.child(i);
    appendMapped(fallback, mapBlockNode(child, childPos));
    childPos += child.nodeSize;
  }
  return fallback;
}

function mapOffsetBetweenStrings(src: string, dst: string, srcOffset: number): number {
  const clamped = Math.max(0, Math.min(src.length, srcOffset));
  if (src === dst) return clamped;
  if (dst.length === 0) return 0;

  // Fast path: identical line count (common for * vs - list markers, |---|---| tables, ___ vs ---)
  const srcLines = src.split('\n');
  const dstLines = dst.split('\n');
  if (srcLines.length === dstLines.length) {
    let accSrc = 0;
    let lineIdx = 0;
    let col = 0;
    for (let i = 0; i < srcLines.length; i += 1) {
      const len = srcLines[i].length;
      if (clamped <= accSrc + len || i === srcLines.length - 1) {
        lineIdx = i;
        col = Math.max(0, Math.min(len, clamped - accSrc));
        break;
      }
      accSrc += len + 1;
    }

    let accDst = 0;
    for (let i = 0; i < lineIdx; i += 1) {
      accDst += dstLines[i].length + 1;
    }
    const sLine = srcLines[lineIdx];
    const dLine = dstLines[lineIdx];
    if (sLine === dLine) {
      return accDst + col;
    }

    // Match small anchor snippet around col inside dst line
    const anchor = sLine.slice(col, Math.min(sLine.length, col + 8));
    if (anchor.length >= 2) {
      const idx = dLine.indexOf(anchor, Math.max(0, col - 8));
      if (idx !== -1) return accDst + idx;
    }
    const back = sLine.slice(Math.max(0, col - 8), col);
    if (back.length >= 2) {
      const idx = dLine.indexOf(back, Math.max(0, col - 16));
      if (idx !== -1) return accDst + idx + back.length;
    }
    const ratio = sLine.length > 0 ? col / sLine.length : 0;
    return accDst + Math.round(ratio * dLine.length);
  }

  // Fallback for differing line counts (e.g. > [!TIP]\n>\n> Body vs > [!TIP]\n> Body)
  const beforeCtx = src.slice(Math.max(0, clamped - 12), clamped).trimStart();
  const afterCtx = src.slice(clamped, Math.min(src.length, clamped + 12)).trimEnd();
  if (afterCtx.length >= 2) {
    const idx = dst.indexOf(afterCtx);
    if (idx !== -1) return idx;
  }
  if (beforeCtx.length >= 2) {
    const idx = dst.indexOf(beforeCtx);
    if (idx !== -1) return idx + beforeCtx.length;
  }
  const ratio = src.length > 0 ? clamped / src.length : 0;
  return Math.round(ratio * dst.length);
}

function resolveMdOffsetFromSegments(
  segments: OffsetSegment[],
  canonicalLen: number,
  targetPmPos: number
): number {
  if (segments.length === 0) return 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (targetPmPos >= seg.pmStart && targetPmPos <= seg.pmEnd) {
      if (seg.isText) {
        return Math.min(seg.mdEnd, seg.mdStart + (targetPmPos - seg.pmStart));
      }
      if (targetPmPos === seg.pmEnd && seg.mdEnd > seg.mdStart) {
        return seg.mdEnd;
      }
      return seg.mdStart;
    }
    if (targetPmPos < seg.pmStart) {
      if (i > 0) {
        const prev = segments[i - 1];
        if (targetPmPos - prev.pmEnd <= seg.pmStart - targetPmPos) {
          return prev.mdEnd;
        }
      }
      return seg.mdStart;
    }
  }

  return Math.min(canonicalLen, segments[segments.length - 1].mdEnd);
}

function resolvePmPosFromSegments(
  segments: OffsetSegment[],
  blockStartPm: number,
  blockEndPm: number,
  targetMdOffset: number
): number {
  if (segments.length === 0) {
    return Math.min(blockEndPm, blockStartPm + 1);
  }

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (targetMdOffset >= seg.mdStart && targetMdOffset <= seg.mdEnd) {
      if (seg.isText) {
        return Math.min(seg.pmEnd, seg.pmStart + (targetMdOffset - seg.mdStart));
      }
      if (seg.pmStart === seg.pmEnd) return seg.pmStart;
      return targetMdOffset === seg.mdEnd ? seg.pmEnd : seg.pmStart;
    }
    if (targetMdOffset < seg.mdStart) {
      // If cursor sits in an opening prefix (e.g. "## ", "- ", "> [!NOTE]\n> "), snap to start of next text
      return seg.pmStart;
    }
  }

  return segments[segments.length - 1].pmEnd;
}

/**
 * Map a ProseMirror document position to an exact UTF-16 character offset in
 * the active Markdown string (handles CRLF, preserved non-canonical syntax,
 * alerts, nested lists, tables, code blocks, and inline marks).
 */
export function getMarkdownOffsetForPmPos(
  pmDoc: PmLikeNode,
  pmPos: number,
  markdown: string
): number {
  if (!markdown) return 0;
  const parsed = parseSourceDocument(markdown);
  if (parsed.blocks.length === 0) return 0;

  let blockStartPos = 0;
  let targetBlockIdx = Math.max(0, parsed.blocks.length - 1);
  let targetBlockNode: PmLikeNode | null = null;
  let targetBlockPmPos = 0;

  const limit = Math.min(pmDoc.childCount, parsed.blocks.length);
  for (let i = 0; i < limit; i += 1) {
    const child = pmDoc.child(i);
    const childEnd = blockStartPos + child.nodeSize;
    if (pmPos <= childEnd || i === limit - 1) {
      targetBlockIdx = i;
      targetBlockNode = child;
      targetBlockPmPos = blockStartPos;
      break;
    }
    blockStartPos = childEnd;
  }

  if (!targetBlockNode) {
    return lfOffsetToRawOffset(markdown, parsed.blocks[0].startChar);
  }

  const blockMeta = parsed.blocks[targetBlockIdx];
  const mapped = mapBlockNode(targetBlockNode, targetBlockPmPos);
  const canonicalMdOffset = resolveMdOffsetFromSegments(
    mapped.segments,
    mapped.text.length,
    pmPos
  );
  const rawBlockLfOffset = mapOffsetBetweenStrings(
    mapped.text,
    blockMeta.raw,
    canonicalMdOffset
  );
  const totalLfOffset = blockMeta.startChar + rawBlockLfOffset;
  return lfOffsetToRawOffset(markdown, totalLfOffset);
}

/**
 * Map a UTF-16 character offset in a Markdown string to the corresponding
 * ProseMirror document position inside `pmDoc`.
 */
export function getPmPosForMarkdownOffset(
  pmDoc: PmLikeNode,
  markdown: string,
  rawOffset: number
): { pos: number; isAtomNode: boolean; line: number; column: number } {
  const { line, column } = offsetToLineColumn(markdown, rawOffset);
  if (!markdown || pmDoc.childCount === 0) {
    return { pos: Math.min(1, pmDoc.nodeSize - 1), isAtomNode: false, line, column };
  }

  const parsed = parseSourceDocument(markdown);
  if (parsed.blocks.length === 0) {
    return { pos: Math.min(1, pmDoc.nodeSize - 1), isAtomNode: false, line, column };
  }

  const lfOffset = rawOffsetToLfOffset(markdown, rawOffset);

  // Pick block containing lfOffset (or closest block if cursor is in blank gap)
  let blockIdx = parsed.blocks.length - 1;
  for (let i = 0; i < parsed.blocks.length; i += 1) {
    const blk = parsed.blocks[i];
    if (lfOffset < blk.startChar) {
      if (i > 0) {
        const prev = parsed.blocks[i - 1];
        blockIdx = lfOffset - prev.endChar <= blk.startChar - lfOffset ? i - 1 : i;
      } else {
        blockIdx = 0;
      }
      break;
    }
    if (lfOffset <= blk.endChar) {
      blockIdx = i;
      break;
    }
  }

  const safeIdx = Math.min(blockIdx, pmDoc.childCount - 1);
  let pmBlockPos = 0;
  for (let i = 0; i < safeIdx; i += 1) {
    pmBlockPos += pmDoc.child(i).nodeSize;
  }
  const pmNode = pmDoc.child(safeIdx);
  const blockMeta = parsed.blocks[safeIdx];
  const nodeName = pmNode.type.name;

  if (
    nodeName === 'frontmatter' ||
    nodeName === 'htmlComment' ||
    nodeName === 'linkDefinition' ||
    nodeName === 'diagramBlock' ||
    nodeName === 'mathBlock' ||
    nodeName === 'tocBlock' ||
    nodeName === 'horizontalRule'
  ) {
    return { pos: pmBlockPos, isAtomNode: true, line, column };
  }

  const rawLocalOffset = Math.max(
    0,
    Math.min(blockMeta.raw.length, lfOffset - blockMeta.startChar)
  );
  const mapped = mapBlockNode(pmNode, pmBlockPos);
  const canonicalLocalOffset = mapOffsetBetweenStrings(
    blockMeta.raw,
    mapped.text,
    rawLocalOffset
  );
  const pmPos = resolvePmPosFromSegments(
    mapped.segments,
    pmBlockPos,
    pmBlockPos + pmNode.nodeSize,
    canonicalLocalOffset
  );

  return {
    pos: Math.max(0, Math.min(pmDoc.nodeSize, pmPos)),
    isAtomNode: false,
    line,
    column,
  };
}
