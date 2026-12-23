import type { Editor, JSONContent } from '@tiptap/core';
import {
  DOMSerializer,
  Fragment,
  Slice,
  type DOMOutputSpec,
  type Node as PMNode,
  type Schema,
} from '@tiptap/pm/model';
import { Selection, TextSelection, type EditorState } from '@tiptap/pm/state';
import { docToMarkdown } from './markdownCodec';

const DIAGRAM_LANGUAGES = new Set(['mermaid', 'flow', 'sequence', 'draw']);

const SEMANTIC_HTML_RE =
  /<(?:h[1-6]|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|blockquote|pre|code|strong|b|em|i|u|s|del|strike|mark|sub|sup|hr|img|figure|figcaption|math|annotation)\b|<a\b[^>]*\bhref\s*=|class\s*=\s*["'][^"']*(?:\bkatex\b|\bmarkdown-alert\b|\bmd-alert\b)|\bdata-(?:type|pm-slice|alert-type)\s*=|\bmdtype\s*=/i;

const RICH_INLINE_STYLE_RE =
  /font-weight\s*:\s*(?:bold|bolder|[6-9]\d\d)\b|font-style\s*:\s*italic\b|text-decoration(?:-line)?\s*:[^;"']*(?:underline|line-through)/i;

const MARKDOWN_HINT_LINE_RE =
  /^(?: {0,3}#{1,6}\s| {0,3}(?:`{3,}|~{3,})| {0,3}\$\$| {0,3}\|.*\|| {0,3}>(?:\s|$)|\s*[-*+]\s|\s*\d+[.)]\s| {0,3}\[TOC\]\s*$| {0,3}(?:---+|===+|\*\*\*+)\s*$| {0,3}\[\^[A-Za-z0-9_-]+\]:\s)/im;

const MARKDOWN_HINT_INLINE_RE =
  /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|==[^=\n]+==|`[^`\n]+`|\$[^\s$\n](?:[^$\n]*?[^\s$\n])?\$|!?\[[^[\]\n]*\]\([^\n)]+\))/;

/**
 * Write plain text to the system clipboard with a textarea execCommand fallback.
 */
export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok =
      typeof document.execCommand === 'function'
        ? document.execCommand('copy')
        : false;
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Determine whether clipboard `text/html` carries real semantic rich formatting
 * (e.g. from Antigravity, Typora, browsers, Word, Excel, Notion) rather than
 * plain syntax-colored `<div><span>` wrappers emitted by code editors like VS Code.
 */
export function hasRichClipboardHtml(
  html: string,
  plainText = ''
): boolean {
  const raw = String(html ?? '').trim();
  if (!raw) return false;
  if (raw.includes('data-pm-slice')) return true;

  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(raw);
  const fragment = (bodyMatch ? bodyMatch[1] : raw)
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b(?![^>]*type\s*=\s*["']math\/tex)[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?(?:meta|link|title|html|body)\b[^>]*>/gi, '')
    .trim();

  if (!fragment) return false;
  if (SEMANTIC_HTML_RE.test(fragment)) return true;

  // Non-code-editor inline rich styles (e.g. Google Docs / web spans)
  const isCodeEditorWrapper =
    /white-space\s*:\s*pre\b/i.test(fragment) &&
    !/<(?:p|h[1-6]|table|ul|ol|li|blockquote)\b/i.test(fragment);
  if (!isCodeEditorWrapper && RICH_INLINE_STYLE_RE.test(fragment)) {
    return true;
  }

  // Plain <p> wrappers with no rich tags/styles should still allow Markdown paste
  // when plainText explicitly looks like raw Markdown source.
  if (/<p\b/i.test(fragment)) {
    const normalizedPlain = plainText.replace(/\r\n?/g, '\n');
    if (
      normalizedPlain &&
      (MARKDOWN_HINT_LINE_RE.test(normalizedPlain) ||
        MARKDOWN_HINT_INLINE_RE.test(normalizedPlain))
    ) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Determine whether clipboard `files` should take precedence over HTML/text paste.
 * Office apps (Excel/Word) often attach a PNG screenshot alongside `text/html` tables/text;
 * in those cases, prefer the rich HTML/text rather than pasting a static image.
 */
export function shouldPreferClipboardImageFile(clipboardData: DataTransfer): boolean {
  const files = getClipboardImageFiles(clipboardData);
  if (files.length === 0) return false;

  const html = clipboardData.getData('text/html') ?? '';
  const plain = (clipboardData.getData('text/plain') ?? '').trim();

  if (!html.trim() && !plain) return true;

  if (html.trim()) {
    const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
    const cleaned = (bodyMatch ? bodyMatch[1] : html)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\/?(?:meta|link|title|html|body|div|span|figure|figcaption)\b[^>]*>/gi, '')
      .trim();
    // Chrome/Edge "Copy image" produces only <img> in text/html
    if (/^<img\b[^>]*\/?>$/i.test(cleaned)) {
      return true;
    }
    return false;
  }

  return !plain;
}

export function getClipboardImageFiles(clipboardData: DataTransfer): File[] {
  const result: File[] = [];
  if (clipboardData.files && clipboardData.files.length > 0) {
    for (const file of Array.from(clipboardData.files)) {
      if (file.type.startsWith('image/')) {
        result.push(file);
      }
    }
  }
  if (result.length === 0 && clipboardData.items && clipboardData.items.length > 0) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) result.push(file);
      }
    }
  }
  return result;
}

function extractLanguageFromElement(el: Element | null): string | null {
  if (!el) return null;
  const classNames = Array.from(el.classList);
  for (const cls of classNames) {
    if (cls.startsWith('language-') && cls.length > 'language-'.length) {
      return cls.slice('language-'.length);
    }
    if (cls.startsWith('lang-') && cls.length > 'lang-'.length) {
      return cls.slice('lang-'.length);
    }
  }
  const attr =
    el.getAttribute('lang') ||
    el.getAttribute('data-lang') ||
    el.getAttribute('data-language');
  return attr?.trim() || null;
}

function extractRawCodeFromPre(preEl: Element): string {
  const clone = preEl.cloneNode(true) as Element;

  // Remove line-number gutters & copy UI inside <pre>
  clone
    .querySelectorAll(
      'button, [role="button"], .code-actions, .code-copy-btn, .code-lang-pill, .copy-button, .hljs-ln-numbers, .code-line-numbers, .line-number'
    )
    .forEach((el) => el.remove());

  // Replace <br> with explicit newline text nodes
  clone.querySelectorAll('br').forEach((br) => {
    br.replaceWith(clone.ownerDocument.createTextNode('\n'));
  });

  // Preserve newlines between block line wrappers if they don't already end with \n
  const lineWrappers = Array.from(
    clone.querySelectorAll('div, tr, .line, .ec-line')
  );
  for (const wrapper of lineWrappers) {
    if (wrapper.querySelector('div, tr, .line, .ec-line')) continue;
    const text = wrapper.textContent ?? '';
    if (!text.endsWith('\n') && wrapper.nextSibling) {
      wrapper.appendChild(clone.ownerDocument.createTextNode('\n'));
    }
  }

  return (clone.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

function isLikelyCodeHeaderSibling(el: Element): { isHeader: boolean; lang: string | null } {
  if (el.tagName !== 'DIV' && el.tagName !== 'HEADER') {
    return { isHeader: false, lang: null };
  }
  const hasCopyBtn = Boolean(
    el.querySelector(
      'button, [role="button"], .code-copy-btn, .copy-button, [data-testid*="copy"]'
    )
  );
  if (!hasCopyBtn) {
    return { isHeader: false, lang: null };
  }
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('button, [role="button"], svg').forEach((n) => n.remove());
  const remaining = (clone.textContent ?? '').trim();
  const tokens = remaining.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { isHeader: true, lang: null };
  }
  if (
    tokens.length === 1 &&
    /^[a-zA-Z0-9_+#.-]{1,24}$/.test(tokens[0]) &&
    !/^(?:copy|copied|复制|已复制)$/i.test(tokens[0])
  ) {
    return { isHeader: true, lang: tokens[0].toLowerCase() };
  }
  return { isHeader: false, lang: null };
}

function findCheckboxInListItem(li: Element): {
  checkbox: HTMLInputElement;
  checked: boolean;
} | null {
  if (li.getAttribute('data-type') === 'taskItem') return null;
  const directInput = Array.from(li.children).find(
    (c): c is HTMLInputElement =>
      c.tagName === 'INPUT' &&
      (c as HTMLInputElement).type.toLowerCase() === 'checkbox'
  );
  if (directInput) {
    return {
      checkbox: directInput,
      checked: directInput.checked || directInput.hasAttribute('checked'),
    };
  }
  const firstChild = li.firstElementChild;
  if (
    firstChild &&
    (firstChild.tagName === 'LABEL' ||
      firstChild.tagName === 'P' ||
      firstChild.tagName === 'DIV')
  ) {
    const nestedInput = Array.from(firstChild.children).find(
      (c): c is HTMLInputElement =>
        c.tagName === 'INPUT' &&
        (c as HTMLInputElement).type.toLowerCase() === 'checkbox'
    );
    if (nestedInput) {
      return {
        checkbox: nestedInput,
        checked: nestedInput.checked || nestedInput.hasAttribute('checked'),
      };
    }
  }
  return null;
}

function convertListItemToTaskItem(
  doc: Document,
  li: Element,
  checkbox: HTMLInputElement,
  checked: boolean
): HTMLLIElement {
  const parentOfCheckbox = checkbox.parentElement;
  checkbox.remove();
  if (
    parentOfCheckbox &&
    parentOfCheckbox !== li &&
    parentOfCheckbox.tagName === 'LABEL' &&
    !(parentOfCheckbox.textContent ?? '').trim() &&
    parentOfCheckbox.children.length === 0
  ) {
    parentOfCheckbox.remove();
  }

  li.setAttribute('data-type', 'taskItem');
  li.setAttribute('data-checked', checked ? 'true' : 'false');

  // TipTap TaskItem parseHTML looks inside `div` if present, or `li` directly
  const cloned = li.cloneNode(true) as HTMLLIElement;
  const hasSingleDivWrapper =
    cloned.children.length === 1 &&
    cloned.firstElementChild?.tagName === 'DIV' &&
    !Array.from(cloned.childNodes).some(
      (n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0
    );
  if (!hasSingleDivWrapper) {
    const wrapperDiv = doc.createElement('div');
    while (cloned.firstChild) {
      wrapperDiv.appendChild(cloned.firstChild);
    }
    cloned.appendChild(wrapperDiv);
  }
  return cloned;
}

/**
 * Normalize external HTML from Antigravity, Typora, ChatGPT, Notion, Chrome, Word, or Excel
 * into clean HTML compatible with TipTap/ProseMirror schemas before parsing.
 */
export function normalizePastedHtml(html: string): string {
  const raw = String(html ?? '');
  if (!raw.trim() || raw.includes('data-pm-slice')) {
    return raw;
  }
  if (typeof window === 'undefined' || typeof window.DOMParser === 'undefined') {
    return raw;
  }

  const parsedDoc = new window.DOMParser().parseFromString(raw, 'text/html');
  const body = parsedDoc.body;
  if (!body) return raw;

  // 1. Convert <script type="math/tex"> (MathJax v2) before stripping scripts
  Array.from(body.querySelectorAll('script')).forEach((script) => {
    const typeAttr = (script.getAttribute('type') || '').toLowerCase();
    if (typeAttr.startsWith('math/tex')) {
      const tex = (script.textContent ?? '').trim();
      const isDisplay = typeAttr.includes('mode=display');
      const prev = script.previousElementSibling;
      if (
        prev &&
        (prev.classList.contains('MathJax') ||
          prev.classList.contains('MathJax_Display') ||
          prev.classList.contains('MathJax_Preview'))
      ) {
        prev.remove();
      }
      if (tex) {
        const node = parsedDoc.createElement(isDisplay ? 'div' : 'span');
        node.setAttribute('data-type', isDisplay ? 'math-block' : 'inline-math');
        node.setAttribute('data-latex', tex);
        script.replaceWith(node);
      } else {
        script.remove();
      }
    } else {
      script.remove();
    }
  });

  // 2. Convert KaTeX display & inline math + Typora math DOM
  Array.from(
    body.querySelectorAll('.katex-display, div[mdtype="math_block"]')
  ).forEach((el) => {
    const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
    const tex = (
      annotation?.textContent ??
      el.getAttribute('data-latex') ??
      el.textContent ??
      ''
    ).trim();
    if (!tex) return;
    const mathDiv = parsedDoc.createElement('div');
    mathDiv.setAttribute('data-type', 'math-block');
    mathDiv.setAttribute('data-latex', tex);
    el.replaceWith(mathDiv);
  });

  Array.from(
    body.querySelectorAll('.katex, span[mdtype="inline_math"]')
  ).forEach((el) => {
    if (!el.isConnected) return;
    const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
    const tex = (
      annotation?.textContent ??
      el.getAttribute('data-latex') ??
      el.textContent ??
      ''
    ).trim();
    if (!tex) return;
    const mathSpan = parsedDoc.createElement('span');
    mathSpan.setAttribute('data-type', 'inline-math');
    mathSpan.setAttribute('data-latex', tex);
    el.replaceWith(mathSpan);
  });

  // 3. Remove non-content tags
  body
    .querySelectorAll('style, meta, link, title, noscript')
    .forEach((el) => el.remove());

  // 4. Clean <pre> code blocks, code-block headers/copy buttons, and diagram fences
  Array.from(body.querySelectorAll('pre')).forEach((pre) => {
    if (!pre.isConnected) return;

    let headerLang: string | null = null;
    const prev = pre.previousElementSibling;
    if (prev) {
      const headerInfo = isLikelyCodeHeaderSibling(prev);
      if (headerInfo.isHeader) {
        headerLang = headerInfo.lang;
        prev.remove();
      }
    }

    const codeEl = pre.querySelector('code');
    const lang =
      extractLanguageFromElement(codeEl) ??
      extractLanguageFromElement(pre) ??
      headerLang;
    const rawCode = extractRawCodeFromPre(codeEl ?? pre);

    if (lang && DIAGRAM_LANGUAGES.has(lang.toLowerCase())) {
      const diagramDiv = parsedDoc.createElement('div');
      diagramDiv.setAttribute('data-type', 'diagram-block');
      diagramDiv.setAttribute('data-language', lang.toLowerCase());
      diagramDiv.setAttribute('data-code', rawCode);
      pre.replaceWith(diagramDiv);
      return;
    }

    const cleanCode = parsedDoc.createElement('code');
    if (lang) {
      cleanCode.className = `language-${lang}`;
    }
    cleanCode.textContent = rawCode;
    while (pre.firstChild) {
      pre.removeChild(pre.firstChild);
    }
    pre.appendChild(cleanCode);
  });

  // Remove remaining interactive UI buttons / copy chrome outside prose
  body
    .querySelectorAll(
      'button, [role="button"], .code-actions, .code-copy-btn, .code-lang-pill, .copy-button'
    )
    .forEach((el) => el.remove());

  // 5. Convert external task lists (GitHub, Antigravity, Typora, Marked)
  Array.from(body.querySelectorAll('ul')).forEach((ul) => {
    if (ul.getAttribute('data-type') === 'taskList') return;
    const directLis = Array.from(ul.children).filter(
      (c): c is HTMLLIElement => c.tagName === 'LI'
    );
    if (directLis.length === 0) return;

    const classified = directLis.map((li) => ({
      li,
      task: findCheckboxInListItem(li),
    }));
    if (!classified.some((item) => item.task !== null)) return;

    if (classified.every((item) => item.task !== null)) {
      ul.setAttribute('data-type', 'taskList');
      classified.forEach(({ li, task }) => {
        const converted = convertListItemToTaskItem(
          parsedDoc,
          li,
          task!.checkbox,
          task!.checked
        );
        li.replaceWith(converted);
      });
      return;
    }

    // Split mixed lists cleanly into separate <ul> and <ul data-type="taskList">
    const frag = parsedDoc.createDocumentFragment();
    let currentList: HTMLUListElement | null = null;
    let currentIsTask: boolean | null = null;
    for (const { li, task } of classified) {
      const isTask = task !== null;
      if (!currentList || currentIsTask !== isTask) {
        currentList = parsedDoc.createElement('ul');
        if (isTask) {
          currentList.setAttribute('data-type', 'taskList');
        }
        frag.appendChild(currentList);
        currentIsTask = isTask;
      }
      if (isTask && task) {
        currentList.appendChild(
          convertListItemToTaskItem(parsedDoc, li, task.checkbox, task.checked)
        );
      } else {
        currentList.appendChild(li.cloneNode(true));
      }
    }
    ul.replaceWith(frag);
  });

  // 5b. Normalize GitHub / Typora alert callouts into <blockquote data-alert-type="...">
  Array.from(
    body.querySelectorAll('.markdown-alert, .md-alert')
  ).forEach((el) => {
    const classNames = Array.from(el.classList);
    let alertType: string | null = el.getAttribute('data-alert-type');
    if (!alertType) {
      for (const cls of classNames) {
        const m = cls.match(/^(?:markdown-alert|md-alert)-(note|tip|important|warning|caution)$/i);
        if (m) {
          alertType = m[1].toLowerCase();
          break;
        }
      }
    }
    if (!alertType) return;

    const bq = parsedDoc.createElement('blockquote');
    bq.setAttribute('data-alert-type', alertType.toLowerCase());
    bq.setAttribute('class', `md-alert md-alert-${alertType.toLowerCase()}`);

    Array.from(el.children).forEach((child) => {
      if (
        child.classList.contains('markdown-alert-title') ||
        child.classList.contains('md-alert-text')
      ) {
        return;
      }
      bq.appendChild(child.cloneNode(true));
    });
    if (bq.children.length === 0) {
      bq.appendChild(parsedDoc.createElement('p'));
    }
    el.replaceWith(bq);
  });

  // 6. Normalize external tables (drop percentage <col width> bloat, move <caption>, normalize <thead> td->th)
  Array.from(body.querySelectorAll('table')).forEach((table) => {
    table.querySelectorAll('colgroup').forEach((colgroup) => {
      const cols = Array.from(colgroup.querySelectorAll('col'));
      const hasOnlyNonPixelOrEmpty = cols.every((col) => {
        const w = (col.getAttribute('width') || '').trim();
        return !w || /%|NaN|^0$/i.test(w);
      });
      if (hasOnlyNonPixelOrEmpty) {
        colgroup.remove();
      }
    });

    const caption = table.querySelector(':scope > caption');
    if (caption) {
      const capText = (caption.textContent ?? '').trim();
      caption.remove();
      if (capText && table.parentNode) {
        const p = parsedDoc.createElement('p');
        p.textContent = capText;
        table.parentNode.insertBefore(p, table);
      }
    }

    const thead = table.querySelector(':scope > thead');
    if (thead) {
      thead.querySelectorAll('tr > td').forEach((td) => {
        const th = parsedDoc.createElement('th');
        for (const attr of Array.from(td.attributes)) {
          th.setAttribute(attr.name, attr.value);
        }
        while (td.firstChild) {
          th.appendChild(td.firstChild);
        }
        td.replaceWith(th);
      });
    }
  });

  // 7. Normalize <img> auto sizing so markdownCodec doesn't emit width="auto"
  Array.from(body.querySelectorAll('img')).forEach((img) => {
    const cleanDim = (val: string | null) =>
      !val || /^(?:auto|inherit|initial|unset|none)$/i.test(val.trim());
    if (cleanDim(img.getAttribute('width'))) img.removeAttribute('width');
    if (cleanDim(img.getAttribute('height'))) img.removeAttribute('height');
    if (img.style.width && cleanDim(img.style.width)) img.style.width = '';
    if (img.style.height && cleanDim(img.style.height)) img.style.height = '';
  });

  return body.innerHTML;
}

function isAllHeaderRow(tr: HTMLTableRowElement): boolean {
  const cells = Array.from(tr.children).filter(
    (c) => c.tagName === 'TH' || c.tagName === 'TD'
  );
  return cells.length > 0 && cells.every((c) => c.tagName === 'TH');
}

function unwrapSingleParagraphInCell(cell: Element): void {
  cell
    .querySelectorAll('.ProseMirror-trailingBreak, .ProseMirror-separator')
    .forEach((el) => el.remove());

  const children = Array.from(cell.children);
  if (children.length !== 1 || children[0].tagName !== 'P') {
    return;
  }

  const hasNonWsDirectText = Array.from(cell.childNodes).some(
    (n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0
  );
  if (hasNonWsDirectText) return;

  const p = children[0];
  while (p.firstChild) {
    cell.insertBefore(p.firstChild, p);
  }
  p.remove();
}

function promoteTableHeaders(table: HTMLTableElement, doc: Document): boolean {
  if (table.querySelector(':scope > thead')) return false;
  const tbody = table.querySelector(':scope > tbody');
  if (!tbody) return false;

  const rows = Array.from(tbody.children).filter(
    (c): c is HTMLTableRowElement => c.tagName === 'TR'
  );
  let headerCount = 0;
  while (headerCount < rows.length && isAllHeaderRow(rows[headerCount])) {
    headerCount += 1;
  }
  if (headerCount === 0) return false;

  const thead = doc.createElement('thead');
  for (let i = 0; i < headerCount; i += 1) {
    thead.appendChild(rows[i]);
  }
  table.insertBefore(thead, tbody);

  if (tbody.children.length === 0) {
    tbody.remove();
  }
  return true;
}

const CLIPBOARD_TABLE_STYLE =
  'border-collapse: collapse; border-spacing: 0; width: 100%; max-width: 100%; margin: 8px 0; border: 1px solid #d0d7de;';

const CLIPBOARD_TH_STYLE_BASE =
  'border: 1px solid #d0d7de; padding: 8px 12px; background-color: #f6f8fa; color: #1f2328; vertical-align: top;';

const CLIPBOARD_TD_STYLE_BASE =
  'border: 1px solid #d0d7de; padding: 8px 12px; vertical-align: top;';

function styleTableForClipboard(table: HTMLTableElement): void {
  table.setAttribute('border', '1');
  table.setAttribute('cellspacing', '0');
  table.setAttribute('cellpadding', '6');
  table.setAttribute('style', CLIPBOARD_TABLE_STYLE);

  table.querySelectorAll('th, td').forEach((cell) => {
    const cellEl = cell as HTMLElement;
    const isDefaultAlign = cellEl.hasAttribute('data-align-default');
    const rawAlign = !isDefaultAlign
      ? (cellEl.style.textAlign || cellEl.getAttribute('align') || '')
          .trim()
          .toLowerCase()
      : '';
    const explicitAlign =
      rawAlign === 'left' || rawAlign === 'center' || rawAlign === 'right'
        ? rawAlign
        : '';

    const baseStyle =
      cellEl.tagName === 'TH'
        ? CLIPBOARD_TH_STYLE_BASE
        : CLIPBOARD_TD_STYLE_BASE;

    if (explicitAlign) {
      cellEl.removeAttribute('data-align-default');
      cellEl.setAttribute('style', `${baseStyle} text-align: ${explicitAlign};`);
    } else {
      cellEl.setAttribute('data-align-default', '1');
      cellEl.setAttribute('style', `${baseStyle} text-align: left;`);
    }

    const directParagraphs = Array.from(cellEl.children).filter(
      (child): child is HTMLParagraphElement => child.tagName === 'P'
    );
    directParagraphs.forEach((p, idx) => {
      p.style.margin = idx === directParagraphs.length - 1 ? '0' : '0 0 4px 0';
    });
  });
}

function styleTablesForExternalClipboard(
  root: HTMLElement | DocumentFragment
): void {
  root.querySelectorAll('table').forEach((table) => {
    styleTableForClipboard(table as HTMLTableElement);
  });
}

/**
 * Clean clipboard HTML produced by ProseMirror DOMSerializer:
 * - Unwrap single `<p>` inside `<th>` / `<td>` so Typora/Word/Excel paste clean inline cells
 * - Promote leading `<th>` rows into `<thead>` on full `<table>` elements
 * - Apply inline email-compatible table/cell borders, padding, and alignment styles
 */
export function cleanupSerializedClipboardDom(
  root: HTMLElement | DocumentFragment,
  doc: Document
): void {
  root.querySelectorAll('th, td').forEach((cell) => {
    unwrapSingleParagraphInCell(cell);
  });
  root.querySelectorAll('table').forEach((table) => {
    promoteTableHeaders(table as HTMLTableElement, doc);
    styleTableForClipboard(table as HTMLTableElement);
  });
}

/**
 * Finalize clipboard HTML wrapper generated by `view.serializeForClipboard` so
 * partial CellSelection tables that start with header rows also include `<thead>`
 * while keeping `data-pm-slice` consistent for internal ProseMirror paste, and
 * every serialized `<table>` (including ProseMirror `wrapMap` wrappers) carries
 * email-compatible borders, padding, and alignment styles.
 */
export function finalizeClipboardWrapperHtml(wrap: HTMLElement): void {
  const firstEl = wrap.firstElementChild;
  if (firstEl && firstEl.tagName === 'TABLE') {
    const sliceAttr = firstEl.getAttribute('data-pm-slice') ?? '';
    const match = /^(\d+) (\d+) -2 (.*)$/.exec(sliceAttr);
    if (match) {
      const promoted = promoteTableHeaders(
        firstEl as HTMLTableElement,
        wrap.ownerDocument
      );
      if (promoted) {
        firstEl.setAttribute(
          'data-pm-slice',
          `${match[1]} ${match[2]} ${match[3]}`
        );
      }
    }
  }
  styleTablesForExternalClipboard(wrap);
}

class TyporaClipboardDOMSerializer extends DOMSerializer {
  override serializeFragment(
    fragment: Fragment,
    options: { document?: Document } = {},
    target?: HTMLElement | DocumentFragment
  ): HTMLElement | DocumentFragment {
    const result = super.serializeFragment(fragment, options, target);
    if (!target) {
      cleanupSerializedClipboardDom(
        result,
        options.document ?? (typeof document !== 'undefined' ? document : (result as DocumentFragment).ownerDocument!)
      );
    }
    return result;
  }
}

/**
 * Build a ProseMirror DOMSerializer tailored for clean cross-app HTML clipboard export
 * (no `.tableWrapper` div, no editor `min-width`/`colgroup` bloat, proper `<thead>`,
 * and readable fallback HTML inside custom atom blocks).
 */
export function createTyporaClipboardSerializer(schema: Schema): DOMSerializer {
  const baseNodes = DOMSerializer.nodesFromSchema(schema);
  const baseMarks = DOMSerializer.marksFromSchema(schema);

  const nodes: { [node: string]: (node: PMNode) => DOMOutputSpec } = {
    ...baseNodes,
    table: () => ['table', ['tbody', 0]],
    diagramBlock: (node) => {
      const lang = String(node.attrs.language ?? 'mermaid');
      const code = String(node.attrs.code ?? '');
      return [
        'div',
        {
          'data-type': 'diagram-block',
          'data-language': lang,
          'data-code': code,
        },
        ['pre', ['code', { class: `language-${lang}` }, code]],
      ];
    },
    mathBlock: (node) => {
      const latex = String(node.attrs.latex ?? '');
      return [
        'div',
        {
          'data-type': 'math-block',
          'data-latex': latex,
        },
        latex ? `$$\n${latex}\n$$` : '$$$$',
      ];
    },
    inlineMath: (node) => {
      const latex = String(node.attrs.latex ?? '');
      return [
        'span',
        {
          'data-type': 'inline-math',
          'data-latex': latex,
        },
        `$${latex}$`,
      ];
    },
    frontmatter: (node) => {
      const value = String(node.attrs.value ?? '');
      return [
        'div',
        {
          'data-type': 'frontmatter',
          'data-value': value,
        },
        ['pre', value ? `---\n${value}\n---` : '---\n\n---'],
      ];
    },
    tocBlock: () => ['div', { 'data-type': 'toc-block' }, '[TOC]'],
  };

  return new TyporaClipboardDOMSerializer(nodes, baseMarks);
}

function unwrapSingleChildSlice(slice: Slice): {
  content: Fragment;
  openStart: number;
  openEnd: number;
} {
  let { content, openStart, openEnd } = slice;
  while (
    openStart > 1 &&
    openEnd > 1 &&
    content.childCount === 1 &&
    content.firstChild &&
    content.firstChild.childCount === 1
  ) {
    openStart -= 1;
    openEnd -= 1;
    content = content.firstChild.content;
  }
  return { content, openStart, openEnd };
}

function serializeInlinePlainText(fragment: Fragment): string {
  let out = '';
  fragment.forEach((node) => {
    if (node.isText) {
      out += node.text ?? '';
    } else if (node.type.name === 'hardBreak') {
      out += '\n';
    } else if (node.type.name === 'inlineMath') {
      out += `$${String(node.attrs.latex ?? '')}$`;
    } else if (node.type.name === 'footnoteRef') {
      out += `[^${String(node.attrs.id ?? '1')}]`;
    } else if (node.type.name === 'image') {
      const alt = node.attrs.alt ? String(node.attrs.alt) : '';
      const src = String(node.attrs.src ?? '');
      const formattedSrc = /\s/.test(src) ? `<${src}>` : src;
      out += `![${alt}](${formattedSrc})`;
    } else {
      out += node.textContent;
    }
  });
  return out;
}

function serializeListItemPlainText(
  item: PMNode,
  prefix: string,
  indentStr: string
): string {
  const blocks: string[] = [];
  item.forEach((child) => {
    if (
      child.type.name === 'bulletList' ||
      child.type.name === 'orderedList' ||
      child.type.name === 'taskList'
    ) {
      const nested = serializeBlockNodePlainText(child);
      if (nested) {
        blocks.push(
          nested
            .split('\n')
            .map((line) => (line ? indentStr + line : ''))
            .join('\n')
        );
      }
    } else {
      const rendered = serializeBlockNodePlainText(child);
      blocks.push(rendered);
    }
  });
  if (blocks.length === 0) return prefix.trimEnd();
  const firstLines = blocks[0].split('\n').map((line, idx) =>
    idx === 0 ? `${prefix}${line}` : line ? `${indentStr}${line}` : ''
  );
  let out = firstLines.join('\n');
  for (let i = 1; i < blocks.length; i += 1) {
    const childNode = item.child(i);
    const isSubList =
      childNode.type.name === 'bulletList' ||
      childNode.type.name === 'orderedList' ||
      childNode.type.name === 'taskList';
    out += (isSubList ? '\n' : '\n\n') + blocks[i];
  }
  return out;
}

function serializeBlockNodePlainText(node: PMNode): string {
  switch (node.type.name) {
    case 'paragraph':
    case 'heading':
      return serializeInlinePlainText(node.content);
    case 'hardBreak':
      return '\n';
    case 'horizontalRule':
      return '---';
    case 'tocBlock':
      return '[TOC]';
    case 'frontmatter': {
      const value = String(node.attrs.value ?? '');
      return value ? `---\n${value}\n---` : '---\n\n---';
    }
    case 'mathBlock': {
      const latex = String(node.attrs.latex ?? '');
      return `$$\n${latex}\n$$`;
    }
    case 'diagramBlock': {
      const lang = String(node.attrs.language ?? 'mermaid');
      const code = String(node.attrs.code ?? '');
      return code ? `\`\`\`${lang}\n${code}\n\`\`\`` : `\`\`\`${lang}\n\`\`\``;
    }
    case 'codeBlock': {
      const lang = node.attrs.language ? String(node.attrs.language) : '';
      const code = node.textContent ?? '';
      return code ? `\`\`\`${lang}\n${code}\n\`\`\`` : `\`\`\`${lang}\n\`\`\``;
    }
    case 'table':
      return docToMarkdown({
        type: 'doc',
        content: [node.toJSON() as JSONContent],
      });
    case 'blockquote': {
      const parts: string[] = [];
      node.forEach((child) => parts.push(serializeBlockNodePlainText(child)));
      return parts
        .join('\n\n')
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
    }
    case 'bulletList': {
      const lines: string[] = [];
      node.forEach((child) => {
        lines.push(serializeListItemPlainText(child, '- ', '  '));
      });
      return lines.join('\n');
    }
    case 'orderedList': {
      const start = Number(node.attrs.start ?? 1);
      const lines: string[] = [];
      node.forEach((child, _offset, idx) => {
        const prefix = `${start + idx}. `;
        lines.push(
          serializeListItemPlainText(child, prefix, ' '.repeat(prefix.length))
        );
      });
      return lines.join('\n');
    }
    case 'taskList': {
      const lines: string[] = [];
      node.forEach((child) => {
        const checked = Boolean(child.attrs.checked);
        lines.push(
          serializeListItemPlainText(
            child,
            checked ? '- [x] ' : '- [ ] ',
            '  '
          )
        );
      });
      return lines.join('\n');
    }
    case 'listItem':
      return serializeListItemPlainText(node, '- ', '  ');
    case 'taskItem': {
      const checked = Boolean(node.attrs.checked);
      return serializeListItemPlainText(
        node,
        checked ? '- [x] ' : '- [ ] ',
        '  '
      );
    }
    case 'footnoteDefinition': {
      const id = String(node.attrs.id ?? '1');
      return `[^${id}]: ${serializeInlinePlainText(node.content)}`.trimEnd();
    }
    case 'image': {
      const alt = node.attrs.alt ? String(node.attrs.alt) : '';
      const src = String(node.attrs.src ?? '');
      const formattedSrc = /\s/.test(src) ? `<${src}>` : src;
      return `![${alt}](${formattedSrc})`;
    }
    case 'inlineMath':
      return `$${String(node.attrs.latex ?? '')}$`;
    case 'footnoteRef':
      return `[^${String(node.attrs.id ?? '1')}]`;
    case 'text':
      return node.text ?? '';
    default:
      return node.textContent;
  }
}

/**
 * Serialize a ProseMirror clipboard `Slice` into clean plain text (`text/plain`).
 * Preserves tables as Markdown tables, preserves math/diagrams/images/lists/quotes
 * instead of returning empty strings or `\n\n`-mangled cells, and returns raw code
 * when selecting inside a single codeBlock.
 */
export function serializeSliceToPlainText(slice: Slice): string {
  const { content, openStart, openEnd } = unwrapSingleChildSlice(slice);
  if (content.childCount === 0) return '';

  // Inner selection inside a single codeBlock -> copy raw code without fences
  if (
    content.childCount === 1 &&
    content.firstChild?.type.name === 'codeBlock' &&
    openStart > 0 &&
    openEnd > 0
  ) {
    return content.firstChild.textContent;
  }

  // Inline fragment directly in slice (e.g. partial text selection inside a paragraph)
  const nodes: PMNode[] = [];
  content.forEach((n) => nodes.push(n));

  if (nodes.every((n) => n.isInline)) {
    return serializeInlinePlainText(content);
  }

  const parts: string[] = [];
  let i = 0;
  while (i < nodes.length) {
    const node = nodes[i];

    // Group consecutive orphaned tableRow nodes (partial CellSelection) into a single table
    if (node.type.name === 'tableRow') {
      const rowNodes: JSONContent[] = [];
      while (i < nodes.length && nodes[i].type.name === 'tableRow') {
        rowNodes.push(nodes[i].toJSON() as JSONContent);
        i += 1;
      }
      parts.push(
        docToMarkdown({
          type: 'doc',
          content: [{ type: 'table', content: rowNodes }],
        })
      );
      continue;
    }

    if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
      const cellNodes: JSONContent[] = [];
      while (
        i < nodes.length &&
        (nodes[i].type.name === 'tableCell' ||
          nodes[i].type.name === 'tableHeader')
      ) {
        cellNodes.push(nodes[i].toJSON() as JSONContent);
        i += 1;
      }
      parts.push(
        docToMarkdown({
          type: 'doc',
          content: [
            { type: 'table', content: [{ type: 'tableRow', content: cellNodes }] },
          ],
        })
      );
      continue;
    }

    // Group consecutive orphaned listItem / taskItem nodes cleanly
    if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
      const itemType = node.type.name;
      const lines: string[] = [];
      while (i < nodes.length && nodes[i].type.name === itemType) {
        lines.push(serializeBlockNodePlainText(nodes[i]));
        i += 1;
      }
      parts.push(lines.join('\n'));
      continue;
    }

    parts.push(serializeBlockNodePlainText(node));
    i += 1;
  }

  return parts.join('\n\n');
}

/**
 * Serialize the current editor selection (including CellSelection, NodeSelection,
 * or partial TextSelection across list items/tables) into Markdown for `Copy as Markdown`.
 */
export function serializeSelectionToMarkdown(state: EditorState): string {
  const { selection, doc } = state;
  if (selection.empty) {
    return docToMarkdown(doc.toJSON() as JSONContent);
  }

  const slice = selection.content();
  const { content } = unwrapSingleChildSlice(slice);
  if (content.childCount === 0) return '';

  const nodes: PMNode[] = [];
  content.forEach((n) => nodes.push(n));

  if (nodes.every((n) => n.isInline)) {
    return docToMarkdown({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: nodes.map((n) => n.toJSON() as JSONContent),
        },
      ],
    });
  }

  let ancestorListType: 'bulletList' | 'orderedList' | 'taskList' = 'bulletList';
  let orderedStart = 1;
  const { $from } = selection;
  for (let d = $from.depth; d >= 0; d -= 1) {
    const ancestor = $from.node(d);
    if (
      ancestor.type.name === 'orderedList' ||
      ancestor.type.name === 'bulletList' ||
      ancestor.type.name === 'taskList'
    ) {
      ancestorListType = ancestor.type.name as
        | 'bulletList'
        | 'orderedList'
        | 'taskList';
      if (ancestor.type.name === 'orderedList') {
        orderedStart = Number(ancestor.attrs.start ?? 1);
      }
      break;
    }
  }

  const normalizedBlocks: JSONContent[] = [];
  let i = 0;
  while (i < nodes.length) {
    const cur = nodes[i];
    if (cur.type.name === 'tableRow') {
      const rows: JSONContent[] = [];
      while (i < nodes.length && nodes[i].type.name === 'tableRow') {
        rows.push(nodes[i].toJSON() as JSONContent);
        i += 1;
      }
      normalizedBlocks.push({ type: 'table', content: rows });
      continue;
    }
    if (cur.type.name === 'tableCell' || cur.type.name === 'tableHeader') {
      const cells: JSONContent[] = [];
      while (
        i < nodes.length &&
        (nodes[i].type.name === 'tableCell' ||
          nodes[i].type.name === 'tableHeader')
      ) {
        cells.push(nodes[i].toJSON() as JSONContent);
        i += 1;
      }
      normalizedBlocks.push({
        type: 'table',
        content: [{ type: 'tableRow', content: cells }],
      });
      continue;
    }
    if (cur.type.name === 'taskItem') {
      const items: JSONContent[] = [];
      while (i < nodes.length && nodes[i].type.name === 'taskItem') {
        items.push(nodes[i].toJSON() as JSONContent);
        i += 1;
      }
      normalizedBlocks.push({ type: 'taskList', content: items });
      continue;
    }
    if (cur.type.name === 'listItem') {
      const items: JSONContent[] = [];
      while (i < nodes.length && nodes[i].type.name === 'listItem') {
        items.push(nodes[i].toJSON() as JSONContent);
        i += 1;
      }
      normalizedBlocks.push(
        ancestorListType === 'orderedList'
          ? {
              type: 'orderedList',
              attrs: { start: orderedStart },
              content: items,
            }
          : { type: 'bulletList', content: items }
      );
      continue;
    }

    normalizedBlocks.push(cur.toJSON() as JSONContent);
    i += 1;
  }

  return docToMarkdown({ type: 'doc', content: normalizedBlocks });
}

/**
 * Insert raw plain text into the editor without HTML parsing, Markdown auto-parsing,
 * or TipTap PasteRules (preserving literal characters like `<div>`, `**bold**`, and newlines).
 */
export function insertPlainText(editor: Editor, rawText: string): boolean {
  const normalized = String(rawText ?? '').replace(/\r\n?/g, '\n');
  if (!normalized) return false;

  const { state, view } = editor;
  const { selection } = state;
  const { $from } = selection;

  let insideCodeBlock = false;
  for (let d = $from.depth; d >= 0; d -= 1) {
    if ($from.node(d).type.spec.code) {
      insideCodeBlock = true;
      break;
    }
  }

  if (insideCodeBlock || !normalized.includes('\n')) {
    const tr = state.tr
      .insertText(normalized, selection.from, selection.to)
      .scrollIntoView()
      .setMeta('paste', true);
    view.dispatch(tr);
    return true;
  }

  // Multi-line plain text outside codeBlock: insert lines as paragraphs without HTML/Markdown parsing
  const lines = normalized.split('\n');
  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) {
    const tr = state.tr
      .insertText(normalized, selection.from, selection.to)
      .scrollIntoView()
      .setMeta('paste', true);
    view.dispatch(tr);
    return true;
  }

  const tr = state.tr;
  const from = selection.from;
  const to = selection.to;
  if (from !== to) {
    tr.delete(from, to);
  }
  const insertAt = tr.mapping.map(from);

  // If inserting inside a textblock, split cleanly across lines
  const paragraphs = lines.map((line) =>
    line
      ? paragraphType.create(null, state.schema.text(line))
      : paragraphType.create()
  );

  const $pos = tr.doc.resolve(insertAt);
  if ($pos.parent.type === paragraphType && $pos.parent.content.size === 0) {
    const blockStart = $pos.before($pos.depth);
    const blockEnd = $pos.after($pos.depth);
    tr.replaceWith(blockStart, blockEnd, Fragment.from(paragraphs));
    const endPos = blockStart + Fragment.from(paragraphs).size - 1;
    tr.setSelection(
      TextSelection.near(
        tr.doc.resolve(Math.min(endPos, tr.doc.content.size)),
        -1
      )
    );
  } else {
    const sliceNodes = Fragment.from(paragraphs);
    const slice = new Slice(sliceNodes, 1, 1);
    tr.replaceRange(insertAt, insertAt, slice);
    const mappedEnd = tr.mapping.map(insertAt, 1);
    tr.setSelection(
      Selection.near(tr.doc.resolve(Math.min(mappedEnd, tr.doc.content.size)), -1)
    );
  }

  tr.scrollIntoView().setMeta('paste', true);
  view.dispatch(tr);
  return true;
}
