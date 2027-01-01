import type { DocumentStats, OutlineItem } from '../types/typora';

const CJK_CHAR_RE =
  /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/g;
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:['’_-][A-Za-z0-9]+)*/g;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+\s*)?$/;

export function slugifyHeading(text: string): string {
  const normalized = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return normalized || 'heading';
}

export function slugifyHeadingGfm(text: string): string {
  const normalized = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
  return normalized || 'heading';
}

export function normalizeAnchorFragment(rawAnchor: string): string {
  const stripped = String(rawAnchor ?? '').trim().replace(/^#+/, '');
  if (!stripped) return '';
  try {
    return decodeURIComponent(stripped);
  } catch {
    return stripped;
  }
}

export function findMatchingOutlineHeading(
  outline: OutlineItem[],
  rawAnchor: string
): OutlineItem | undefined {
  const decoded = normalizeAnchorFragment(rawAnchor);
  if (!decoded || outline.length === 0) return undefined;
  const lower = decoded.toLowerCase();

  const exactMatch =
    outline.find((item) => item.id === decoded || item.slug === decoded) ??
    outline.find(
      (item) =>
        item.id.toLowerCase() === lower || item.slug.toLowerCase() === lower
    );
  if (exactMatch) return exactMatch;

  const gfmCounts = new Map<string, number>();
  for (const item of outline) {
    const baseGfm = slugifyHeadingGfm(item.text);
    const count = gfmCounts.get(baseGfm) ?? 0;
    gfmCounts.set(baseGfm, count + 1);
    const gfmSlug = count === 0 ? baseGfm : `${baseGfm}-${count}`;
    if (gfmSlug === lower) {
      return item;
    }
  }

  const textMatch =
    outline.find((item) => item.text.trim() === decoded) ??
    outline.find((item) => item.text.trim().toLowerCase() === lower);
  if (textMatch) return textMatch;

  const normalizedTarget = slugifyHeading(decoded);
  if (normalizedTarget !== 'heading' || lower === 'heading') {
    return outline.find((item) => item.slug === normalizedTarget);
  }
  return undefined;
}

export function stripInlineMarkdownForHeading(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<\/?(?:u|sub|sup|mark|del|s|em|strong|b|i)\b[^>]*>/gi, '')
    .replace(/(\*\*|__|~~|==)(.*?)\1/g, '$2')
    .replace(/(?<!\\)([*_~^])(.*?)\1/g, '$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!~^=$|])/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .trim();
}

export function isValidFrontmatterLines(inner: string[]): boolean {
  if (inner.length === 0) return true;
  const hasYamlKeyValue = inner.some((l) =>
    /^\s*[A-Za-z0-9_.-]+\s*:(?:\s|$)/.test(l)
  );
  if (hasYamlKeyValue) return true;
  const hasListItem = inner.some((l) => /^\s*-\s+/.test(l));
  return (
    hasListItem && inner.every((l) => /^\s*(?:$|-\s+|#)/.test(l))
  );
}

export interface HeadingLikeNode {
  isText?: boolean;
  text?: string;
  type: { name: string };
  attrs?: Record<string, unknown>;
  childCount: number;
  child: (index: number) => unknown;
}

/**
 * Extract readable heading text from a ProseMirror heading node, including
 * inline LaTeX formulas so [TOC] and outline stay aligned.
 */
export function getHeadingPlainText(node: HeadingLikeNode): string {
  let out = '';
  const walk = (cur: HeadingLikeNode) => {
    if (cur.isText) {
      out += cur.text ?? '';
      return;
    }
    if (cur.type.name === 'inlineMath') {
      out += String(cur.attrs?.latex ?? '');
      return;
    }
    for (let i = 0; i < cur.childCount; i += 1) {
      walk(cur.child(i) as HeadingLikeNode);
    }
  };
  walk(node);
  return out.trim();
}

function findFrontmatterEndLine(lines: string[]): number {
  if (lines.length < 2 || lines[0].trim() !== '---') {
    return -1;
  }
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '---' || trimmed === '...') {
      const inner = lines.slice(1, i);
      if (isValidFrontmatterLines(inner)) {
        return i;
      }
      return -1;
    }
  }
  return -1;
}

export function extractOutlineFromMarkdown(markdown: string): OutlineItem[] {
  if (!markdown) return [];

  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const outline: OutlineItem[] = [];
  const slugCounts = new Map<string, number>();

  let startIndex = 0;
  const fmEnd = findFrontmatterEndLine(lines);
  if (fmEnd !== -1) {
    startIndex = fmEnd + 1;
  }

  let fenceChar: string | null = null;
  let fenceLen = 0;
  let inMathBlock = false;
  let inHtmlComment = false;

  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (inHtmlComment) {
      if (line.includes('-->')) {
        inHtmlComment = false;
      }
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

    if (inMathBlock) {
      if (trimmed === '$$' || trimmed.endsWith('$$')) {
        inMathBlock = false;
      }
      continue;
    }

    if (/^ {0,3}<!--/.test(line)) {
      const openIdx = line.indexOf('<!--');
      if (line.indexOf('-->', openIdx + 4) === -1) {
        inHtmlComment = true;
      }
      continue;
    }

    const fenceMatch = line.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const info = fenceMatch[2] ?? '';
      if (marker[0] === '~' || !info.includes('`')) {
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      }
    }

    if (trimmed === '$$') {
      inMathBlock = true;
      continue;
    }
    if (trimmed.startsWith('$$') && (!trimmed.endsWith('$$') || trimmed.length <= 2)) {
      inMathBlock = true;
      continue;
    }
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
      continue;
    }

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const rawText = (headingMatch[2] ?? '').trim();
      const text = stripInlineMarkdownForHeading(rawText);
      if (!text) continue;

      const baseSlug = slugifyHeading(text);
      const count = slugCounts.get(baseSlug) ?? 0;
      slugCounts.set(baseSlug, count + 1);
      const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;

      outline.push({
        id: slug,
        level,
        text,
        slug,
        line: i + 1,
      });
    }
  }

  return outline;
}

export function computeDocumentStats(markdown: string): DocumentStats {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const characters = markdown.length;
  const charactersNoSpaces = markdown.replace(/\s/g, '').length;
  const lines = markdown.length === 0 ? 0 : normalized.split('\n').length;

  const splitLines = normalized.split('\n');
  const fmEnd = findFrontmatterEndLine(splitLines);
  const bodyLines = fmEnd !== -1 ? splitLines.slice(fmEnd + 1) : splitLines;

  // Strip structural Markdown-only tokens from lines when counting prose words & paragraphs
  const cleanedLines: string[] = [];
  let fenceChar: string | null = null;
  let fenceLen = 0;
  let fenceLang = '';
  let inHtmlComment = false;

  for (const line of bodyLines) {
    const trimmed = line.trim();
    if (inHtmlComment) {
      if (line.includes('-->')) {
        inHtmlComment = false;
      }
      cleanedLines.push('');
      continue;
    }

    if (fenceChar) {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        fenceChar = null;
        fenceLen = 0;
        fenceLang = '';
        cleanedLines.push('');
      } else if (fenceLang !== 'draw') {
        cleanedLines.push(line);
      }
      continue;
    }

    if (/^ {0,3}<!--/.test(line)) {
      const openIdx = line.indexOf('<!--');
      if (line.indexOf('-->', openIdx + 4) === -1) {
        inHtmlComment = true;
      }
      cleanedLines.push('');
      continue;
    }

    if (/^ {0,3}\[(?!\^)[^\]]+\]:\s*\S+/.test(line)) {
      cleanedLines.push('');
      continue;
    }

    const fenceMatch = line.match(FENCE_OPEN_RE);
    if (fenceMatch && (fenceMatch[1][0] === '~' || !fenceMatch[2].includes('`'))) {
      fenceChar = fenceMatch[1][0];
      fenceLen = fenceMatch[1].length;
      fenceLang = (fenceMatch[2].trim().split(/\s+/)[0] ?? '').toLowerCase();
      cleanedLines.push('');
      continue;
    }

    if (
      trimmed === '$$' ||
      trimmed.toUpperCase() === '[TOC]' ||
      /^ {0,3}(?:-\s*){3,}$|^ {0,3}(?:\*\s*){3,}$|^ {0,3}(?:_\s*){3,}$/.test(trimmed) ||
      /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(trimmed)
    ) {
      cleanedLines.push('');
      continue;
    }

    const strippedLine = line
      .replace(/^\s{0,3}>\s?/, '')
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
      .replace(/^\s*[-*+]\s+/, '')
      .replace(/^\s*\d+[.)]\s+/, '')
      .replace(/^\[\^([A-Za-z0-9_-]+)\]:\s*/, '')
      .replace(/\[\^([A-Za-z0-9_-]+)\]/g, '');

    cleanedLines.push(strippedLine);
  }

  const proseText = cleanedLines.join('\n');
  const cjkMatches = proseText.match(CJK_CHAR_RE);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  const nonCjkText = proseText.replace(CJK_CHAR_RE, ' ');
  const latinMatches = nonCjkText.match(LATIN_WORD_RE);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const words = cjkChars + latinWords;

  const rawParagraphs = bodyLines
    .join('\n')
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter((block) => {
      if (!block) return false;
      if (/^\[TOC\]$/i.test(block)) return false;
      if (/^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/.test(block)) return false;
      return true;
    });

  const paragraphs = rawParagraphs.length;
  const readingTimeMinutes =
    words === 0 ? 0 : Math.max(1, Math.ceil(cjkChars / 300 + latinWords / 200));

  return {
    words,
    characters,
    charactersNoSpaces,
    cjkChars,
    latinWords,
    lines,
    paragraphs,
    readingTimeMinutes,
  };
}
