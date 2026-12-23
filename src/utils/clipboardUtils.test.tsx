import { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import { NodeSelection } from '@tiptap/pm/state';
import {
  TyporaEditor,
  createTyporaExtensions,
  type TyporaEditorRef,
} from '../components/editor/TyporaEditor';
import { SourceEditor, type SourceEditorRef } from '../components/editor/SourceEditor';
import { DEFAULT_PREFERENCES } from '../types/typora';
import { docToMarkdown, markdownToDoc } from './markdownCodec';
import {
  hasRichClipboardHtml,
  normalizePastedHtml,
  serializeSelectionToMarkdown,
  shouldPreferClipboardImageFile,
} from './clipboardUtils';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function createLiveEditor(initialMarkdown = '') {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const editor = new Editor({
    element: el,
    extensions: createTyporaExtensions({
      languageCode: 'zh-CN',
      isDarkTheme: false,
      showLineNumbers: true,
    }),
    content: markdownToDoc(initialMarkdown),
  });
  return {
    editor,
    el,
    destroy: () => {
      editor.destroy();
      el.remove();
    },
  };
}

function createClipboardEvent(
  type: 'paste' | 'copy' | 'cut',
  options: {
    plain?: string;
    html?: string;
    files?: File[];
  } = {}
) {
  const store: Record<string, string> = {};
  if (options.plain !== undefined) store['text/plain'] = options.plain;
  if (options.html !== undefined) store['text/html'] = options.html;

  const ev = new Event(type, { bubbles: true, cancelable: true }) as ClipboardEvent;
  const clipboardData = {
    files: options.files ?? [],
    items: (options.files ?? []).map((f) => ({
      kind: 'file',
      type: f.type,
      getAsFile: () => f,
    })),
    clearData: vi.fn(() => {
      for (const k of Object.keys(store)) delete store[k];
    }),
    getData: (mime: string) => store[mime] ?? '',
    setData: vi.fn((mime: string, val: string) => {
      store[mime] = val;
    }),
  };
  Object.defineProperty(ev, 'clipboardData', { value: clipboardData });
  return { ev, store, clipboardData };
}

function getAllCellPositions(editor: Editor): number[] {
  const positions: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
      positions.push(pos);
      return false;
    }
    return true;
  });
  return positions;
}

async function withRangeRectPolyfill(fn: () => Promise<void> | void) {
  const origGetClientRects = Range.prototype.getClientRects;
  const origGetBoundingClientRect = Range.prototype.getBoundingClientRect;
  if (!origGetClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      } as unknown as DOMRectList);
  }
  if (!origGetBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect);
  }
  try {
    await fn();
  } finally {
    if (!origGetClientRects) {
      delete (Range.prototype as { getClientRects?: unknown }).getClientRects;
    }
    if (!origGetBoundingClientRect) {
      delete (Range.prototype as { getBoundingClientRect?: unknown })
        .getBoundingClientRect;
    }
  }
}

describe('Comprehensive copy & paste behavior', () => {
  it('preserves Antigravity rich HTML formatting (inline code, nested lists, and tables) even when text/plain has blank lines and numbered markers', () => {
    const { editor, el, destroy } = createLiveEditor('');
    try {
      const antigravityHtml = [
        '<h3>一、根本原因：<code>docker network disconnect</code> 导致连接泄漏 + TCP Keepalive 未到期</h3>',
        '<p>从 <code>pg_stat_activity</code>、PostgreSQL 日志、<code>/var/log/syslog</code> 可以完整还原整个过程：</p>',
        '<ol>',
        '  <li>',
        '    <p>离线演练反复热拔插网卡，导致旧连接在无 <code>FIN/RST</code> 情况下成为半开连接</p>',
        '    <ul>',
        '      <li><p><code>/root/.bash_history</code> 与 syslog 显示执行了 <code>docker network disconnect proxy iotedge</code>。</p></li>',
        '    </ul>',
        '  </li>',
        '  <li>',
        '    <p>每次 <code>docker network connect</code> 后 HikariCP 重建新连接池</p>',
        '    <div class="overflow-x-auto">',
        '      <table>',
        '        <thead>',
        '          <tr>',
        '            <th>批次</th>',
        '            <th>建连时间（<code>backend_start</code>）</th>',
        '            <th>对应断网操作时间</th>',
        '            <th>当前残留</th>',
        '          </tr>',
        '        </thead>',
        '        <tbody>',
        '          <tr>',
        '            <td>第1批</td>',
        '            <td><code>13:27:27</code> - <code>13:28:34</code></td>',
        '            <td><code>13:29:54</code> 断开 <code>eth7</code></td>',
        '            <td>22</td>',
        '          </tr>',
        '          <tr>',
        '            <td>第2批</td>',
        '            <td><code>13:31:46.316</code><br><code>13:31:46.764</code></td>',
        '            <td><code>13:31:34</code> 重连 <code>eth8</code></td>',
        '            <td>25</td>',
        '          </tr>',
        '        </tbody>',
        '      </table>',
        '    </div>',
        '  </li>',
        '</ol>',
      ].join('\n');

      const browserPlainText = [
        '一、根本原因：docker network disconnect 导致连接泄漏 + TCP Keepalive 未到期',
        '',
        '从 pg_stat_activity、PostgreSQL 日志、/var/log/syslog 可以完整还原整个过程：',
        '',
        '1. 离线演练反复热拔插网卡，导致旧连接在无 FIN/RST 情况下成为半开连接',
        '- /root/.bash_history 与 syslog 显示执行了 docker network disconnect proxy iotedge。',
        '2. 每次 docker network connect 后 HikariCP 重建新连接池',
        '批次\t建连时间（backend_start）\t对应断网操作时间\t当前残留',
        '第1批\t13:27:27 - 13:28:34\t13:29:54 断开 eth7\t22',
      ].join('\n');

      expect(hasRichClipboardHtml(antigravityHtml, browserPlainText)).toBe(true);

      const { ev } = createClipboardEvent('paste', {
        html: antigravityHtml,
        plain: browserPlainText,
      });
      editor.view.dom.dispatchEvent(ev);

      expect(el.querySelector('h3')).not.toBeNull();
      expect(el.querySelectorAll('code').length).toBeGreaterThanOrEqual(8);
      expect(el.querySelector('ol')).not.toBeNull();
      expect(el.querySelector('ol ul')).not.toBeNull();
      expect(el.querySelector('table')).not.toBeNull();
      expect(el.querySelectorAll('table th')).toHaveLength(4);
      expect(el.querySelectorAll('table td')).toHaveLength(8);

      const md = docToMarkdown(editor.getJSON());
      expect(md).toContain('### 一、根本原因：`docker network disconnect`');
      expect(md).toContain('| 批次 | 建连时间（`backend_start`） | 对应断网操作时间 | 当前残留 |');
      // Multi-line <br> inside table cell must serialize as <br> without breaking the GFM row
      expect(md).toContain('`13:31:46.316`<br>`13:31:46.764`');
      expect(markdownToDoc(md).content?.some((n) => n.type === 'orderedList')).toBe(true);
    } finally {
      destroy();
    }
  });

  it('normalizes Typora tables, code blocks with copy buttons, Mermaid diagrams, KaTeX math, task lists, and auto-sized images on paste', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      const externalHtml = [
        '<figure><table><colgroup><col width="20%"><col width="80%"></colgroup><thead><tr><td>Key</td><td>Val</td></tr></thead><tbody><tr><td>A</td><td>B</td></tr></tbody></table></figure>',
        '<div class="code-wrapper"><div class="code-header"><span>typescript</span><button>Copy</button></div><pre><code>const x = 1;<br>const y = 2;</code></pre></div>',
        '<pre><code class="language-mermaid">flowchart TD\nA --&gt; B</code></pre>',
        '<p>Inline <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">x^2 + y^2</annotation></semantics></math></span><span class="katex-html">x2 + y2</span></span> here.</p>',
        '<span class="katex-display"><span class="katex"><span class="katex-mathml"><math><semantics><mrow></mrow><annotation encoding="application/x-tex">\\sum_{i=1}^n i</annotation></semantics></math></span><span class="katex-html">sum</span></span></span>',
        '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked disabled> Done task</li><li><input type="checkbox"> Open task</li></ul>',
        '<p><img src="https://example.com/pic.png" alt="Demo" style="width: auto; height: auto;" /></p>',
      ].join('');

      const { ev } = createClipboardEvent('paste', {
        html: externalHtml,
        plain: 'Key\tVal\nA\tB\n\nconst x = 1;',
      });
      editor.view.dom.dispatchEvent(ev);

      const json = editor.getJSON();
      const types = (json.content ?? []).map((n) => n.type);
      expect(types).toContain('table');
      expect(types).toContain('codeBlock');
      expect(types).toContain('diagramBlock');
      expect(types).toContain('mathBlock');
      expect(types).toContain('taskList');

      // Table thead td -> tableHeader and percentage colgroup removed
      const tableNode = json.content?.find((n) => n.type === 'table') as
        | JSONContent
        | undefined;
      const firstRow = tableNode?.content?.[0] as JSONContent | undefined;
      const firstCell = firstRow?.content?.[0] as JSONContent | undefined;
      expect(firstCell?.type).toBe('tableHeader');
      expect(firstCell?.attrs?.colwidth).toBeNull();

      // Code block extracted language from sibling header, stripped Copy button, converted <br>
      const codeNode = json.content?.find((n) => n.type === 'codeBlock') as
        | JSONContent
        | undefined;
      expect(codeNode?.attrs?.language).toBe('typescript');
      const codeChild = codeNode?.content?.[0] as JSONContent | undefined;
      expect(codeChild?.text).toBe('const x = 1;\nconst y = 2;');

      // Mermaid block parsed as diagramBlock
      const diagramNode = json.content?.find((n) => n.type === 'diagramBlock');
      expect(diagramNode?.attrs?.language).toBe('mermaid');
      expect(diagramNode?.attrs?.code).toBe('flowchart TD\nA --> B');

      // KaTeX converted without duplicate fallback text
      const md = docToMarkdown(json);
      expect(md).toContain('Inline $x^2 + y^2$ here.');
      expect(md).not.toContain('x2 + y2');
      expect(md).toContain('$$\n\\sum_{i=1}^n i\n$$');
      expect(md).toContain('- [x] Done task\n- [ ] Open task');
      expect(md).toContain('![Demo](https://example.com/pic.png)');
      expect(md).not.toContain('width="auto"');
    } finally {
      destroy();
    }
  });

  it('still parses VS Code syntax-colored wrapper HTML and raw plain-text Markdown as Markdown blocks', () => {
    const vscodeHtml =
      '<div style="color: #d4d4d4; background-color: #1e1e1e; font-family: Consolas, monospace; white-space: pre;"><div><span style="color: #569cd6"># VSCode Heading</span></div><div><span>- item one</span></div></div>';
    const rawMd = '# VSCode Heading\n\n- item one';
    expect(hasRichClipboardHtml(vscodeHtml, rawMd)).toBe(false);

    const { editor, destroy } = createLiveEditor('');
    try {
      const { ev } = createClipboardEvent('paste', {
        html: vscodeHtml,
        plain: rawMd,
      });
      editor.view.dom.dispatchEvent(ev);
      expect(docToMarkdown(editor.getJSON())).toBe('# VSCode Heading\n\n- item one');
      expect(editor.getJSON().content?.slice(0, 2).map((n) => n.type)).toEqual([
        'heading',
        'bulletList',
      ]);
    } finally {
      destroy();
    }
  });

  it('copies tables out cleanly as semantic <table><thead>...<tbody>...</table> HTML and GFM Markdown text, and pastes back cleanly', () => {
    const md = [
      '| 批次 | 建连时间 | 当前残留 |',
      '| :--- | :---: | ---: |',
      '| 第1批 | 13:27:27 | 22 |',
      '| 第2批 | 13:31:46 | 25 |',
    ].join('\n');

    const { editor, destroy } = createLiveEditor(md);
    try {
      const cellPositions = getAllCellPositions(editor);
      expect(cellPositions).toHaveLength(9);

      // 1. Full-table CellSelection copy
      editor.view.dispatch(
        editor.state.tr.setSelection(
          CellSelection.create(
            editor.state.doc,
            cellPositions[0],
            cellPositions[cellPositions.length - 1]
          )
        )
      );

      const copyFull = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copyFull.ev);

      const fullHtml = copyFull.store['text/html'];
      const fullPlain = copyFull.store['text/plain'];

      expect(fullHtml).not.toContain('tableWrapper');
      expect(fullHtml).not.toContain('<colgroup');
      expect(fullHtml).toMatch(/^<table\b[^>]*data-pm-slice="1 1 \[\]"/);
      expect(fullHtml).toContain('border="1"');
      expect(fullHtml).toContain('border-collapse: collapse');
      expect(fullHtml).toContain('<thead>');
      expect(fullHtml).toContain('<tbody>');
      expect(fullHtml).not.toMatch(/<th[^>]*><p>/);
      expect(fullHtml).not.toMatch(/<td[^>]*><p>/);

      const parsedFull = new DOMParser().parseFromString(fullHtml, 'text/html');
      const fullThs = Array.from(parsedFull.querySelectorAll('th'));
      const fullTds = Array.from(parsedFull.querySelectorAll('td'));
      expect(fullThs.map((th) => th.style.textAlign)).toEqual([
        'left',
        'center',
        'right',
      ]);
      expect(fullThs.every((th) => th.style.border.includes('1px solid'))).toBe(true);
      expect(fullThs.every((th) => Boolean(th.style.padding))).toBe(true);
      expect(fullThs.every((th) => Boolean(th.style.backgroundColor))).toBe(true);
      expect(fullTds.slice(0, 3).map((td) => td.style.textAlign)).toEqual([
        'left',
        'center',
        'right',
      ]);
      expect(fullTds.every((td) => td.style.border.includes('1px solid'))).toBe(true);
      expect(fullTds.every((td) => Boolean(td.style.padding))).toBe(true);

      expect(fullPlain).toBe(
        [
          '| 批次 | 建连时间 | 当前残留 |',
          '| :--- | :---: | ---: |',
          '| 第1批 | 13:27:27 | 22 |',
          '| 第2批 | 13:31:46 | 25 |',
        ].join('\n')
      );

      // Paste full table into a fresh editor (simulating paste into Typora or Rxmd)
      const target = createLiveEditor('');
      try {
        const pasteBack = createClipboardEvent('paste', {
          html: fullHtml,
          plain: fullPlain,
        });
        target.editor.view.dom.dispatchEvent(pasteBack.ev);
        expect(docToMarkdown(target.editor.getJSON())).toBe(md);
      } finally {
        target.destroy();
      }

      // 2. Partial CellSelection (header row + first body row, first 2 cols)
      editor.view.dispatch(
        editor.state.tr.setSelection(
          CellSelection.create(editor.state.doc, cellPositions[0], cellPositions[4])
        )
      );
      const copyPartial = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copyPartial.ev);
      expect(copyPartial.store['text/html']).toContain('<thead>');
      expect(copyPartial.store['text/html']).toContain('<tbody>');
      expect(copyPartial.store['text/html']).toContain('data-pm-slice="1 1 []"');
      expect(copyPartial.store['text/plain']).toBe(
        ['| 批次 | 建连时间 |', '| :--- | :---: |', '| 第1批 | 13:27:27 |'].join('\n')
      );

      // 3. Body-only CellSelection (row 1 + row 2, no header row) -> preserves <td> inside <tbody> with email-safe table styles
      editor.view.dispatch(
        editor.state.tr.setSelection(
          CellSelection.create(editor.state.doc, cellPositions[3], cellPositions[8])
        )
      );
      const copyBodyOnly = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copyBodyOnly.ev);
      expect(copyBodyOnly.store['text/html']).not.toContain('<thead>');
      expect(copyBodyOnly.store['text/html']).toContain('<tbody>');
      expect(copyBodyOnly.store['text/html']).toContain('border="1"');
      expect(copyBodyOnly.store['text/html']).toContain('border-collapse: collapse');
      const parsedBodyOnly = new DOMParser().parseFromString(
        copyBodyOnly.store['text/html'],
        'text/html'
      );
      expect(
        Array.from(parsedBodyOnly.querySelectorAll('td')).every(
          (td) => td.style.border.includes('1px solid') && Boolean(td.style.padding)
        )
      ).toBe(true);

      // 4. Single-cell inner TextSelection -> copies only the cell's text, not a table
      const firstBodyCellPos = cellPositions[3];
      editor.commands.setTextSelection({
        from: firstBodyCellPos + 2,
        to: firstBodyCellPos + 5,
      });
      const copySingleCellText = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copySingleCellText.ev);
      expect(copySingleCellText.store['text/plain']).toBe('第1批');

      // 5. Pasting copied 2x2 table HTML into an existing 3x3 table inserts cells at target cell
      const existingTableEditor = createLiveEditor(
        '| C1 | C2 | C3 |\n| --- | --- | --- |\n| a | b | c |\n| d | e | f |'
      );
      try {
        const destCells = getAllCellPositions(existingTableEditor.editor);
        existingTableEditor.editor.commands.setTextSelection(destCells[4] + 2);
        const pasteIntoTable = createClipboardEvent('paste', {
          html: copyPartial.store['text/html'],
          plain: copyPartial.store['text/plain'],
        });
        existingTableEditor.editor.view.dom.dispatchEvent(pasteIntoTable.ev);
        const mergedMd = docToMarkdown(existingTableEditor.editor.getJSON());
        expect(mergedMd).toContain('| a | 批次 | 建连时间 |');
        expect(mergedMd).toContain('| d | 第1批 | 13:27:27 |');
      } finally {
        existingTableEditor.destroy();
      }
    } finally {
      destroy();
    }
  });

  it('styles unaligned tables for email editors (borders, padding, left-aligned headers) in both CellSelection and Ctrl+A copy while preserving --- round-trip', () => {
    const md = [
      '## 部署方案',
      '',
      '| 类型 | 数据量 | 基础数据 |',
      '| --- | --- | --- |',
      '| 边 | 2.6 万点以内 | postgreSQL |',
      '| 云+边 | 2.6 万点 ~ 7.8 万点 | PostgreSQL |',
    ].join('\n');

    const { editor, destroy } = createLiveEditor(md);
    try {
      // 1. Ctrl+A (Select All) where <table> is NOT the first element in the clipboard wrapper
      editor.commands.selectAll();
      const copyAll = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copyAll.ev);

      const allHtml = copyAll.store['text/html'];
      const parsed = new DOMParser().parseFromString(allHtml, 'text/html');
      const table = parsed.querySelector('table');
      expect(table).not.toBeNull();
      expect(table?.getAttribute('border')).toBe('1');
      expect(table?.getAttribute('cellspacing')).toBe('0');
      expect(table?.style.borderCollapse).toBe('collapse');

      const ths = Array.from(parsed.querySelectorAll('th'));
      const tds = Array.from(parsed.querySelectorAll('td'));
      expect(ths).toHaveLength(3);
      expect(tds).toHaveLength(6);
      expect(ths.every((th) => th.style.textAlign === 'left')).toBe(true);
      expect(ths.every((th) => th.style.border.includes('1px solid'))).toBe(true);
      expect(ths.every((th) => Boolean(th.style.padding))).toBe(true);
      expect(ths.every((th) => Boolean(th.style.backgroundColor))).toBe(true);
      expect(tds.every((td) => td.style.textAlign === 'left')).toBe(true);
      expect(tds.every((td) => td.style.border.includes('1px solid'))).toBe(true);
      expect(tds.every((td) => Boolean(td.style.padding))).toBe(true);

      // Pasting back into Rxmd must preserve unaligned `| --- |` without adding **bold** or `:---`
      const target = createLiveEditor('');
      try {
        const pasteBack = createClipboardEvent('paste', {
          html: allHtml,
          plain: copyAll.store['text/plain'],
        });
        target.editor.view.dom.dispatchEvent(pasteBack.ev);
        expect(docToMarkdown(target.editor.getJSON())).toBe(md);
      } finally {
        target.destroy();
      }
    } finally {
      destroy();
    }
  });

  it('copies and pastes math, diagrams, images, frontmatter, TOC, lists, and code blocks cleanly', () => {
    const md = [
      '---',
      'title: Spec',
      '---',
      '',
      '[TOC]',
      '',
      'Inline $E=mc^2$ and `code` and **bold**.',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '```mermaid',
      'flowchart LR',
      'A --> B',
      '```',
      '',
      '- [x] Task one',
      '- [ ] Task two',
      '',
      '```ts',
      'const a = 1;',
      'const b = 2;',
      '```',
    ].join('\n');

    const { editor, destroy } = createLiveEditor(md);
    try {
      // Select entire document
      editor.commands.selectAll();
      const copyAll = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copyAll.ev);

      const plain = copyAll.store['text/plain'];
      const html = copyAll.store['text/html'];

      expect(plain).toContain('---\ntitle: Spec\n---');
      expect(plain).toContain('[TOC]');
      expect(plain).toContain('Inline $E=mc^2$ and code and bold.');
      expect(plain).toContain('$$\na^2 + b^2 = c^2\n$$');
      expect(plain).toContain('```mermaid\nflowchart LR\nA --> B\n```');
      expect(plain).toContain('- [x] Task one\n- [ ] Task two');
      expect(plain).toContain('```ts\nconst a = 1;\nconst b = 2;\n```');

      // HTML contains readable fallbacks for external editors AND data-type for Rxmd
      expect(html).toContain('data-type="diagram-block"');
      expect(html).toContain('<code class="language-mermaid">');
      expect(html).toContain('data-type="math-block"');
      expect(html).toContain('data-type="inline-math"');

      // Round-trip paste into a fresh Rxmd editor restores every node identically
      const target = createLiveEditor('');
      try {
        const pasteAll = createClipboardEvent('paste', { html, plain });
        target.editor.view.dom.dispatchEvent(pasteAll.ev);
        expect(docToMarkdown(target.editor.getJSON())).toBe(md);
      } finally {
        target.destroy();
      }

      // Inner selection inside codeBlock copies raw code without fences
      let codePos = -1;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'codeBlock') {
          codePos = pos;
          return false;
        }
        return true;
      });
      expect(codePos).toBeGreaterThan(-1);
      const codeNode = editor.state.doc.nodeAt(codePos)!;
      editor.commands.setTextSelection({
        from: codePos + 1,
        to: codePos + 1 + codeNode.content.size,
      });
      const copyCode = createClipboardEvent('copy');
      editor.view.dom.dispatchEvent(copyCode.ev);
      expect(copyCode.store['text/plain']).toBe('const a = 1;\nconst b = 2;');

      // NodeSelection cut on mathBlock removes node and populates clipboard
      let mathPos = -1;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'mathBlock') {
          mathPos = pos;
          return false;
        }
        return true;
      });
      editor.view.dispatch(
        editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, mathPos))
      );
      const cutMath = createClipboardEvent('cut');
      editor.view.dom.dispatchEvent(cutMath.ev);
      expect(cutMath.store['text/plain']).toBe('$$\na^2 + b^2 = c^2\n$$');
      expect(docToMarkdown(editor.getJSON())).not.toContain('a^2 + b^2 = c^2');
    } finally {
      destroy();
    }
  });

  it('supports Copy as Markdown for CellSelection and Paste as Plain Text without HTML/Markdown conversion in WYSIWYG and SourceEditor', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi
      .fn()
      .mockResolvedValue('<div>literal</div>\n**not bold**');
    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText },
      configurable: true,
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const ref = createRef<TyporaEditorRef>();
    let latestMd = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\nTarget: ';

    try {
      await withRangeRectPolyfill(async () => {
      await act(async () => {
        root.render(
          <TyporaEditor
            ref={ref}
            markdown={latestMd}
            docKey="copy-md-test"
            preferences={{ ...DEFAULT_PREFERENCES }}
            onChange={(next) => {
              latestMd = next;
            }}
          />
        );
        await Promise.resolve();
      });

      // Test paste-as-plain-text inserts literal <div>literal</div> and **not bold**
      await act(async () => {
        ref.current?.applyMenuAction('paste-as-plain-text');
        await Promise.resolve();
      });
      const pm = host.querySelector<HTMLElement>('.ProseMirror')!;
      expect(pm.textContent).toContain('<div>literal</div>');
      expect(pm.textContent).toContain('**not bold**');
      expect(pm.querySelector('strong')).toBeNull();
      });

      // Test Ctrl+Shift+V (Shift plain paste) in TyporaEditor
      const shiftHost = createLiveEditor('');
      try {
        (
          shiftHost.editor.view as unknown as {
            input: { shiftKey: boolean; lastKeyCode: number };
          }
        ).input.shiftKey = true;
        const shiftPaste = createClipboardEvent('paste', {
          html: '<h1>HTML Heading</h1>',
          plain: '# Heading\n**bold**',
        });
        shiftHost.editor.view.dom.dispatchEvent(shiftPaste.ev);
        expect(shiftHost.el.querySelector('h1')).toBeNull();
        expect(shiftHost.el.querySelector('strong')).toBeNull();
        expect(shiftHost.el.textContent).toContain('# Heading');
        expect(shiftHost.el.textContent).toContain('**bold**');
      } finally {
        shiftHost.destroy();
      }

      // Test serializeSelectionToMarkdown on CellSelection and orderedList partial selection
      const selEditor = createLiveEditor(
        '| H1 | H2 |\n| --- | --- |\n| R1 | R2 |\n| R3 | R4 |\n\n1. First\n2. Second\n3. Third'
      );
      try {
        const cells = getAllCellPositions(selEditor.editor);
        selEditor.editor.view.dispatch(
          selEditor.editor.state.tr.setSelection(
            CellSelection.create(selEditor.editor.state.doc, cells[0], cells[3])
          )
        );
        expect(serializeSelectionToMarkdown(selEditor.editor.state)).toBe(
          '| H1 | H2 |\n| --- | --- |\n| R1 | R2 |'
        );

        const text = selEditor.editor.state.doc.textBetween(0, selEditor.editor.state.doc.content.size, '\n', '\n');
        void text;
        let olPos = -1;
        selEditor.editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'orderedList') {
            olPos = pos;
            return false;
          }
          return true;
        });
        const olNode = selEditor.editor.state.doc.nodeAt(olPos)!;
        const firstItemEnd = olPos + 1 + olNode.child(0).nodeSize;
        selEditor.editor.commands.setTextSelection({
          from: olPos + 3,
          to: firstItemEnd + olNode.child(1).nodeSize - 2,
        });
        expect(serializeSelectionToMarkdown(selEditor.editor.state)).toBe(
          '1. First\n2. Second'
        );
      } finally {
        selEditor.destroy();
      }

      // Test SourceEditor paste-as-plain-text inserts inline without wrapping \n\n
      const srcHost = document.createElement('div');
      document.body.appendChild(srcHost);
      const srcRoot = createRoot(srcHost);
      const srcRef = createRef<SourceEditorRef>();
      let sourceMd = 'Hello  world';
      const onSourceChange = vi.fn((next: string) => {
        sourceMd = next;
      });
      readText.mockResolvedValueOnce('PLAIN');

      try {
        await act(async () => {
          srcRoot.render(
            <SourceEditor
              ref={srcRef}
              markdown={sourceMd}
              docKey="src-paste"
              preferences={{ ...DEFAULT_PREFERENCES }}
              onChange={onSourceChange}
            />
          );
          await Promise.resolve();
        });
        const ta = srcHost.querySelector<HTMLTextAreaElement>('textarea')!;
        ta.setSelectionRange(6, 6);
        await act(async () => {
          srcRef.current?.applyMenuAction?.('paste-as-plain-text');
          await Promise.resolve();
        });
        expect(sourceMd).toBe('Hello PLAIN world');
      } finally {
        act(() => {
          srcRoot.unmount();
        });
        srcHost.remove();
      }
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        configurable: true,
      });
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it('prefers Excel/Word HTML tables over attached screenshot PNG files, while still pasting standalone image files', () => {
    const pngFile = new File(['png-bytes'], 'clipboard.png', { type: 'image/png' });

    const excelPaste = createClipboardEvent('paste', {
      html: '<table><tr><td>A</td><td>B</td></tr></table>',
      plain: 'A\tB',
      files: [pngFile],
    });
    expect(shouldPreferClipboardImageFile(excelPaste.clipboardData as unknown as DataTransfer)).toBe(false);

    const screenshotPaste = createClipboardEvent('paste', {
      html: '',
      plain: '',
      files: [pngFile],
    });
    expect(shouldPreferClipboardImageFile(screenshotPaste.clipboardData as unknown as DataTransfer)).toBe(true);

    const chromeCopyImgPaste = createClipboardEvent('paste', {
      html: '<img src="https://example.com/a.png" alt="pic">',
      plain: '',
      files: [pngFile],
    });
    expect(shouldPreferClipboardImageFile(chromeCopyImgPaste.clipboardData as unknown as DataTransfer)).toBe(true);
  });

  it('normalizes pasted HTML safely without mutating internal data-pm-slice payloads', () => {
    const pmHtml = '<div data-pm-slice="1 1 []"><p>Internal</p></div>';
    expect(normalizePastedHtml(pmHtml)).toBe(pmHtml);
  });
});
