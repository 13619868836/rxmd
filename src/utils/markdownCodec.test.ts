import { describe, expect, it } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { DiagramNode } from '../extensions/DiagramNode';
import { MathBlockNode } from '../extensions/MathBlockNode';
import { InlineMathNode } from '../extensions/InlineMathNode';
import { FrontmatterNode } from '../extensions/FrontmatterNode';
import { TocNode } from '../extensions/TocNode';
import { CodeBlockEnhanced } from '../extensions/CodeBlockEnhanced';
import { ImageNode } from '../extensions/ImageNode';
import { FootnoteRefNode, FootnoteDefinitionNode } from '../components/editor/TyporaEditor';
import {
  markdownToDoc,
  docToMarkdown,
  parseSourceDocument,
  docToMarkdownPreservingSource,
  getMarkdownOffsetForPmPos,
  getPmPosForMarkdownOffset,
} from './markdownCodec';
import {
  computeDocumentStats,
  extractOutlineFromMarkdown,
  findMatchingOutlineHeading,
  slugifyHeadingGfm,
} from './documentStats';
import { SAMPLE_DOCUMENTS } from '../samples/demoDocs';

function collectNodes(node: JSONContent, predicate: (n: JSONContent) => boolean): JSONContent[] {
  const out: JSONContent[] = [];
  if (predicate(node)) out.push(node);
  for (const child of node.content ?? []) {
    out.push(...collectNodes(child, predicate));
  }
  return out;
}

describe('markdownCodec', () => {
  it('handles empty and whitespace-only markdown safely', () => {
    const emptyDoc = markdownToDoc('');
    expect(emptyDoc).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(docToMarkdown(emptyDoc)).toBe('');

    const wsDoc = markdownToDoc('   \n\n  ');
    expect(docToMarkdown(wsDoc)).toBe('');
  });

  it('parses and serializes YAML frontmatter and [TOC] losslessly', () => {
    const md = [
      '---',
      'title: Typora Spec',
      'tags: [a, b]',
      '---',
      '',
      '[TOC]',
      '',
      '# Title',
    ].join('\n');

    const doc = markdownToDoc(md);
    expect(doc.content?.[0]).toEqual({
      type: 'frontmatter',
      attrs: { value: 'title: Typora Spec\ntags: [a, b]' },
    });
    expect(doc.content?.[1]).toEqual({ type: 'tocBlock' });
    expect(doc.content?.[2]).toEqual({
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: 'Title' }],
    });
    expect(docToMarkdown(doc)).toBe(md);
  });

  it('parses unencoded spaces in Markdown image destinations and round-trips cleanly', () => {
    const md = [
      '![zh raw](中文 空格.png)',
      '',
      '![spaced title](path with spaces.png "My Title")',
      '',
      'Inline ![first](my (1) pic.png) and ![second](next file.jpg) plus [regular link](https://example.com).',
      '',
      '![broken](unclosed path',
      '![ok](valid.png)',
    ].join('\n');

    const doc = markdownToDoc(md);
    const images = collectNodes(doc, (n) => n.type === 'image');
    expect(images).toHaveLength(5);
    expect(images[0].attrs).toEqual({
      src: '中文 空格.png',
      alt: 'zh raw',
      title: null,
    });
    expect(images[1].attrs).toEqual({
      src: 'path with spaces.png',
      alt: 'spaced title',
      title: 'My Title',
    });
    expect(images[2].attrs).toEqual({
      src: 'my (1) pic.png',
      alt: 'first',
      title: null,
    });
    expect(images[3].attrs).toEqual({
      src: 'next file.jpg',
      alt: 'second',
      title: null,
    });
    expect(images[4].attrs).toEqual({
      src: 'valid.png',
      alt: 'ok',
      title: null,
    });

    const serialized = docToMarkdown(doc);
    expect(serialized).toContain('![zh raw](<中文 空格.png>)');
    expect(serialized).toContain('![spaced title](<path with spaces.png> "My Title")');
    expect(markdownToDoc(serialized)).toEqual(doc);
  });

  it('parses and serializes HTML <img> tags (inline & standalone) and angle-bracket image links with spaces', () => {
    const md = [
      '![spaced](<./assets/my image.png> "Demo")',
      '',
      '<img src="./assets/pic.png" alt="Logo" title="App Logo" width="320" height="180" />',
      '',
      'Inline <img src="images/inline pic.png" width="50%" /> inside paragraph.',
    ].join('\n');

    const doc = markdownToDoc(md);
    const images = collectNodes(doc, (n) => n.type === 'image');
    expect(images).toHaveLength(3);
    expect(images[0].attrs).toEqual({
      src: './assets/my image.png',
      alt: 'spaced',
      title: 'Demo',
    });
    expect(images[1].attrs).toEqual({
      src: './assets/pic.png',
      alt: 'Logo',
      title: 'App Logo',
      width: '320',
      height: '180',
    });
    expect(images[2].attrs).toEqual({
      src: 'images/inline pic.png',
      alt: null,
      title: null,
      width: '50%',
    });

    const serialized = docToMarkdown(doc);
    expect(serialized).toBe(md);
    expect(markdownToDoc(serialized)).toEqual(doc);

    // Verify standalone <img> without width round-trips cleanly to valid ProseMirror JSON
    const bareHtmlDoc = markdownToDoc('<img src="./assets/bare.png" alt="Bare" />');
    expect(bareHtmlDoc.content?.[0]?.type).toBe('paragraph');
    expect(docToMarkdown(bareHtmlDoc)).toBe('![Bare](./assets/bare.png)');
  });

  it('parses and serializes H1-H6, horizontal rules, and nested blockquotes', () => {
    const md = [
      '# H1',
      '',
      '## H2',
      '',
      '### H3',
      '',
      '#### H4',
      '',
      '##### H5',
      '',
      '###### H6',
      '',
      '---',
      '',
      '> Outer quote',
      '>',
      '> > Nested quote with **bold**',
    ].join('\n');

    const doc = markdownToDoc(md);
    const headings = collectNodes(doc, (n) => n.type === 'heading');
    expect(headings.map((h) => h.attrs?.level)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(collectNodes(doc, (n) => n.type === 'horizontalRule')).toHaveLength(1);

    const quotes = collectNodes(doc, (n) => n.type === 'blockquote');
    expect(quotes).toHaveLength(2);
    expect(docToMarkdown(doc)).toBe(md);
  });

  it('preserves consecutive soft line breaks inside blockquotes and paragraphs without collapsing to one line', () => {
    const metadataQuote = [
      '> 文档版本：1.0',
      '> 功能分支：`feature/mqtt-subscriber-v2`',
      '> 涉及仓库：`thingsboard-4.1`',
      '> 编写日期：2026-10-26',
      '> 关联文档：[MQTT 订阅规则节点使用手册](mqtt-subscriber-node-usage.md)',
    ].join('\n');

    const quoteDoc = markdownToDoc(metadataQuote);
    const quoteBreaks = collectNodes(quoteDoc, (n) => n.type === 'hardBreak');
    expect(quoteBreaks).toHaveLength(4);
    expect(quoteBreaks.every((b) => b.attrs?.soft === true)).toBe(true);
    expect(docToMarkdown(quoteDoc)).toBe(metadataQuote);

    // Mixed multi-paragraph blockquote, nested multi-line blockquote, explicit hard breaks, and multi-line paragraphs
    const mixedMd = [
      '> 第一段第一行',
      '> 第一段第二行',
      '>',
      '> 第二段第一行  ',
      '> 第二段第二行',
      '',
      '普通段落第一行',
      '普通段落第二行',
      '',
      '显式硬换行  ',
      '反斜杠硬换行\\',
      '第三行',
      '',
      'HTML换行<br>',
      '下一行',
      '',
      '行内代码`foo',
      'bar`换行转空格',
    ].join('\n');

    const mixedDoc = markdownToDoc(mixedMd);
    const serialized = docToMarkdown(mixedDoc);
    expect(serialized).toContain('> 第一段第一行\n> 第一段第二行\n>\n> 第二段第一行  \n> 第二段第二行');
    expect(serialized).toContain('普通段落第一行\n普通段落第二行');
    expect(serialized).toContain('显式硬换行  \n反斜杠硬换行  \n第三行');
    expect(serialized).toContain('HTML换行  \n下一行');
    expect(serialized).toContain('行内代码`foo bar`换行转空格');
    expect(markdownToDoc(serialized)).toEqual(mixedDoc);
  });

  it('parses and serializes HTML <img> tags (inline & standalone) and angle-bracket image links with spaces', () => {
    const md = [
      '![spaced](<./assets/my image.png> "Demo")',
      '',
      '<img src="./assets/pic.png" alt="Logo" title="App Logo" width="320" height="180" />',
      '',
      'Inline <img src="images/inline pic.png" width="50%" /> inside paragraph.',
    ].join('\n');

    const doc = markdownToDoc(md);
    const images = collectNodes(doc, (n) => n.type === 'image');
    expect(images).toHaveLength(3);
    expect(images[0].attrs).toEqual({
      src: './assets/my image.png',
      alt: 'spaced',
      title: 'Demo',
    });
    expect(images[1].attrs).toEqual({
      src: './assets/pic.png',
      alt: 'Logo',
      title: 'App Logo',
      width: '320',
      height: '180',
    });
    expect(images[2].attrs).toEqual({
      src: 'images/inline pic.png',
      alt: null,
      title: null,
      width: '50%',
    });

    const serialized = docToMarkdown(doc);
    expect(serialized).toBe(md);
    expect(markdownToDoc(serialized)).toEqual(doc);

    // Verify standalone <img> without width round-trips cleanly to valid ProseMirror JSON
    const bareHtmlDoc = markdownToDoc('<img src="./assets/bare.png" alt="Bare" />');
    expect(bareHtmlDoc.content?.[0]?.type).toBe('paragraph');
    expect(docToMarkdown(bareHtmlDoc)).toBe('![Bare](./assets/bare.png)');
  });

  it('parses and serializes bullet lists, ordered lists, task lists, and 3-4 level nested lists', () => {
    const md = [
      '- alpha',
      '  - nested alpha',
      '    - level 3 alpha',
      '      - level 4 alpha',
      '- beta',
      '',
      '3. third',
      '4. fourth',
      '   1. nested ordered 2',
      '      1. nested ordered 3',
      '',
      '- [x] done item',
      '  - [ ] nested task 2',
      '    - [x] nested task 3',
      '      - [ ] nested task 4',
      '- [ ] open item',
    ].join('\n');

    const doc = markdownToDoc(md);
    expect(collectNodes(doc, (n) => n.type === 'bulletList')).toHaveLength(4);
    const ordered = collectNodes(doc, (n) => n.type === 'orderedList');
    expect(ordered).toHaveLength(3);
    expect(ordered[0].attrs?.start).toBe(3);

    const tasks = collectNodes(doc, (n) => n.type === 'taskItem');
    expect(tasks.map((t) => t.attrs?.checked)).toEqual([true, false, true, false, false]);
    expect(collectNodes(doc, (n) => n.type === 'taskList')).toHaveLength(4);
    expect(docToMarkdown(doc)).toBe(md);

    // Mixed list nesting with 2-digit ordered list & 2-space indented subtasks
    const mixed = [
      '10. tenth item',
      '  - nested bullet under 10',
      '    - [ ] nested task under bullet',
      '      1. nested ordered level 4',
    ].join('\n');
    const mixedDoc = markdownToDoc(mixed);
    expect(markdownToDoc(docToMarkdown(mixedDoc))).toEqual(mixedDoc);
  });

  it('parses and serializes GFM tables with alignments, inline math, and escaped pipes', () => {
    const md = [
      '| Name | Align Center | Norm | Code |',
      '| :--- | :---: | ---: | --- |',
      '| Row 1 | mid | $\\|x\\|_2$ | `a | b` |',
      '| Row 2 | **bold** | 100 | plain \\| pipe |',
    ].join('\n');

    const doc = markdownToDoc(md);
    const tables = collectNodes(doc, (n) => n.type === 'table');
    expect(tables).toHaveLength(1);

    const headers = collectNodes(doc, (n) => n.type === 'tableHeader');
    expect(headers.map((h) => h.attrs?.align)).toEqual(['left', 'center', 'right', null]);

    const maths = collectNodes(doc, (n) => n.type === 'inlineMath');
    expect(maths[0]?.attrs?.latex).toBe('\\|x\\|_2');

    const roundTrip = docToMarkdown(doc);
    expect(roundTrip).toBe(md);
  });

  it('routes mermaid/flow/sequence/draw fences to diagramBlock and preserves code verbatim', () => {
    const mermaidCode = 'flowchart LR\n    A["<tag> & $x$ *1*"] --> B[Done \\\\n]';
    const flowCode = 'st=>start: Start\ne=>end: End\nst->e';
    const seqCode = 'Alice->Bob: Hello $100 & `code`';
    const drawCode = '{\n  "version": 1,\n  "elements": [\n    { "id": "1", "text": "$a$ *b* \\\\n" }\n  ]\n}';
    const tsCode = 'const re = /[\\u4e00-\\u9fff]/g;\nconst raw = "`**not bold**` $notMath$";';

    const md = [
      '```mermaid',
      mermaidCode,
      '```',
      '',
      '~~~flow',
      flowCode,
      '~~~',
      '',
      '```sequence',
      seqCode,
      '```',
      '',
      '```draw',
      drawCode,
      '```',
      '',
      '```typescript',
      tsCode,
      '```',
    ].join('\n');

    const doc = markdownToDoc(md);
    const diagrams = collectNodes(doc, (n) => n.type === 'diagramBlock');
    expect(diagrams).toHaveLength(4);
    expect(diagrams.map((d) => d.attrs?.language)).toEqual([
      'mermaid',
      'flow',
      'sequence',
      'draw',
    ]);
    expect(diagrams[0].attrs?.code).toBe(mermaidCode);
    expect(diagrams[1].attrs?.code).toBe(flowCode);
    expect(diagrams[2].attrs?.code).toBe(seqCode);
    expect(diagrams[3].attrs?.code).toBe(drawCode);

    const codeBlocks = collectNodes(doc, (n) => n.type === 'codeBlock');
    expect(codeBlocks).toHaveLength(1);
    expect(codeBlocks[0].attrs?.language).toBe('typescript');
    expect(codeBlocks[0].content?.[0]?.text).toBe(tsCode);

    const reParsed = markdownToDoc(docToMarkdown(doc));
    expect(reParsed).toEqual(doc);
  });

  it('parses and serializes mathBlock (single & multi-line) and inlineMath verbatim', () => {
    const multiLatex = '\\mathcal{L}(\\theta) = \\frac{1}{N} \\sum_{i=1}^{N} \\|x_i\\|_2^2';
    const singleLatex = 'E = mc^2';
    const md = [
      'Inline $\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}$ and $0$ or $1$.',
      '',
      'Currency $5 and $10 stay plain text.',
      '',
      '$$',
      multiLatex,
      '$$',
      '',
      `$$${singleLatex}$$`,
    ].join('\n');

    const doc = markdownToDoc(md);
    const inlineMaths = collectNodes(doc, (n) => n.type === 'inlineMath');
    expect(inlineMaths.map((m) => m.attrs?.latex)).toEqual([
      '\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}',
      '0',
      '1',
    ]);

    const mathBlocks = collectNodes(doc, (n) => n.type === 'mathBlock');
    expect(mathBlocks.map((m) => m.attrs?.latex)).toEqual([multiLatex, singleLatex]);

    const serialized = docToMarkdown(doc);
    expect(markdownToDoc(serialized)).toEqual(doc);
  });

  it('parses and serializes all inline marks, images, links, and footnotes', () => {
    const md = [
      '**bold** *italic* ***both*** ~~strike~~ ==highlight== <u>underline</u> H~2~O x^n+1^ `**raw**` **hello *world***',
      '',
      '测试**加粗**==高亮==~~删除~~*斜体*`a`$x$[链接](https://example.com)',
      '',
      '![Diagram preview](https://example.com/a_(1).png "Preview") and [**bold** link](https://example.com/foo_(bar))[^note-1]',
      '',
      '[^note-1]: Footnote with *emphasis* and `code`.',
    ].join('\n');

    const doc = markdownToDoc(md);
    const images = collectNodes(doc, (n) => n.type === 'image');
    expect(images).toHaveLength(1);
    expect(images[0].attrs).toEqual({
      src: 'https://example.com/a_(1).png',
      alt: 'Diagram preview',
      title: 'Preview',
    });

    const fnRefs = collectNodes(doc, (n) => n.type === 'footnoteRef');
    expect(fnRefs).toHaveLength(1);
    expect(fnRefs[0].attrs?.id).toBe('note-1');

    const fnDefs = collectNodes(doc, (n) => n.type === 'footnoteDefinition');
    expect(fnDefs).toHaveLength(1);
    expect(fnDefs[0].attrs?.id).toBe('note-1');

    expect(docToMarkdown(doc)).toBe(md);
  });

  it('parses and serializes HTML <img> tags (inline & standalone) and angle-bracket image links with spaces', () => {
    const md = [
      '![spaced](<./assets/my image.png> "Demo")',
      '',
      '<img src="./assets/pic.png" alt="Logo" title="App Logo" width="320" height="180" />',
      '',
      'Inline <img src="images/inline pic.png" width="50%" /> inside paragraph.',
    ].join('\n');

    const doc = markdownToDoc(md);
    const images = collectNodes(doc, (n) => n.type === 'image');
    expect(images).toHaveLength(3);
    expect(images[0].attrs).toEqual({
      src: './assets/my image.png',
      alt: 'spaced',
      title: 'Demo',
    });
    expect(images[1].attrs).toEqual({
      src: './assets/pic.png',
      alt: 'Logo',
      title: 'App Logo',
      width: '320',
      height: '180',
    });
    expect(images[2].attrs).toEqual({
      src: 'images/inline pic.png',
      alt: null,
      title: null,
      width: '50%',
    });

    const serialized = docToMarkdown(doc);
    expect(serialized).toBe(md);
    expect(markdownToDoc(serialized)).toEqual(doc);

    // Verify standalone <img> without width round-trips cleanly to valid ProseMirror JSON
    const bareHtmlDoc = markdownToDoc('<img src="./assets/bare.png" alt="Bare" />');
    expect(bareHtmlDoc.content?.[0]?.type).toBe('paragraph');
    expect(docToMarkdown(bareHtmlDoc)).toBe('![Bare](./assets/bare.png)');
  });

  it('performs lossless round-trip across ALL demo documents in src/samples/demoDocs.ts', () => {
    expect(SAMPLE_DOCUMENTS.length).toBeGreaterThanOrEqual(3);

    for (const sample of SAMPLE_DOCUMENTS) {
      const doc1 = markdownToDoc(sample.content);
      const serialized = docToMarkdown(doc1);
      const doc2 = markdownToDoc(serialized);

      // Structural AST round-trip must be completely identical
      expect(doc2, `Round-trip AST mismatch for ${sample.id}`).toEqual(doc1);

      // Verify code inside every diagramBlock, codeBlock, mathBlock, inlineMath is preserved verbatim
      const diagrams1 = collectNodes(doc1, (n) => n.type === 'diagramBlock');
      const diagrams2 = collectNodes(doc2, (n) => n.type === 'diagramBlock');
      expect(diagrams2.length).toBe(diagrams1.length);
      for (let i = 0; i < diagrams1.length; i += 1) {
        expect(diagrams2[i].attrs?.language).toBe(diagrams1[i].attrs?.language);
        expect(diagrams2[i].attrs?.code).toBe(diagrams1[i].attrs?.code);
        expect(serialized).toContain(String(diagrams1[i].attrs?.code));
      }

      const mathBlocks1 = collectNodes(doc1, (n) => n.type === 'mathBlock');
      for (const mb of mathBlocks1) {
        expect(serialized).toContain(String(mb.attrs?.latex));
      }

      const codeBlocks1 = collectNodes(doc1, (n) => n.type === 'codeBlock');
      for (const cb of codeBlocks1) {
        const rawCode = (cb.content ?? []).map((c) => c.text ?? '').join('');
        expect(serialized).toContain(rawCode);
      }
    }
  });

  it('loads parsed demo documents into a TipTap v3 ProseMirror schema without dropping nodes', () => {
    for (const sample of SAMPLE_DOCUMENTS) {
      const parsed = markdownToDoc(sample.content);
      const editor = new Editor({
        extensions: [
          StarterKit.configure({
            codeBlock: false,
            link: false,
            underline: false,
            heading: { levels: [1, 2, 3, 4, 5, 6] },
          }),
          Link,
          Underline,
          Highlight,
          Subscript,
          Superscript,
          ImageNode.configure({ inline: true, allowBase64: true }),
          Table.configure({ resizable: true }),
          TableRow,
          TableHeader,
          TableCell,
          TaskList,
          TaskItem.configure({ nested: true }),
          DiagramNode,
          CodeBlockEnhanced,
          MathBlockNode,
          InlineMathNode,
          FrontmatterNode,
          TocNode,
          FootnoteRefNode,
          FootnoteDefinitionNode,
        ],
        content: parsed,
      });

      const liveJson = editor.getJSON();
      const expectedDiagrams = collectNodes(parsed, (n) => n.type === 'diagramBlock').length;
      const actualDiagrams = collectNodes(liveJson, (n) => n.type === 'diagramBlock').length;
      expect(actualDiagrams).toBe(expectedDiagrams);

      const expectedTables = collectNodes(parsed, (n) => n.type === 'table').length;
      const actualTables = collectNodes(liveJson, (n) => n.type === 'table').length;
      expect(actualTables).toBe(expectedTables);

      const expectedMaths = collectNodes(parsed, (n) => n.type === 'mathBlock').length;
      const actualMaths = collectNodes(liveJson, (n) => n.type === 'mathBlock').length;
      expect(actualMaths).toBe(expectedMaths);

      const expectedFrontmatter = collectNodes(parsed, (n) => n.type === 'frontmatter').length;
      const actualFrontmatter = collectNodes(liveJson, (n) => n.type === 'frontmatter').length;
      expect(actualFrontmatter).toBe(expectedFrontmatter);

      const expectedToc = collectNodes(parsed, (n) => n.type === 'tocBlock').length;
      const actualToc = collectNodes(liveJson, (n) => n.type === 'tocBlock').length;
      expect(actualToc).toBe(expectedToc);

      const reSerialized = docToMarkdown(liveJson);
      expect(markdownToDoc(reSerialized)).toEqual(parsed);
      editor.destroy();
    }
  });

  it('preserves untouched tables, lists, separators, CRLF, and trailing newlines via docToMarkdownPreservingSource and restores original bytes on undo', () => {
    const original = [
      '# 主题规则',
      '* 第一条',
      '* 第二条',
      '',
      '| 规则 | 示例 |',
      '|---|---|',
      '| 按 `/` 分层逐层比较 | `a/b` 匹配 `a/b`，不匹配 `a/c`、`a/b/c` |',
      '| `+` 匹配恰好一层 | `a/+/c` 匹配 `a/b/c`，不匹配 `a/b/d/c`；`a/+` 不匹配 `a` |',
      '| `#` 匹配当前层及其所有子层，包括父层本身 | `a/#` 匹配 `a`、`a/b/c`；`#` 匹配 `a/b` |',
      '| 首层通配符不匹配 `$` 开头的系统主题 | `#`、`+/b` 不匹配 `$SYS/...`；`$SYS/#` 匹配 `$SYS/a` |',
      '',
      '___',
      '',
      '### 5.6 集群单例',
      '原文段落',
      '',
    ].join('\r\n');

    const base0 = parseSourceDocument(original);
    const editedDoc = markdownToDoc(original);
    // Modify only the last paragraph in-place
    const lastIdx = editedDoc.content!.length - 1;
    editedDoc.content![lastIdx] = {
      type: 'paragraph',
      content: [{ type: 'text', text: '修改后的段落' }],
    };

    const savedAfterEdit = docToMarkdownPreservingSource(editedDoc, [base0]);
    expect(savedAfterEdit).toBe(original.replace('原文段落', '修改后的段落'));
    expect(savedAfterEdit).toContain('|---|---|');
    expect(savedAfterEdit).toContain('* 第一条\r\n* 第二条');
    expect(savedAfterEdit).toContain('\r\n___\r\n');

    // Simulate save + undo back to original AST -> byte-for-byte restoration against [savedBaseline, initialBaseline]
    const base1 = parseSourceDocument(savedAfterEdit);
    const undoneDoc = markdownToDoc(original);
    expect(docToMarkdownPreservingSource(undoneDoc, [base1, base0])).toBe(original);

    // Partial undo after editing two blocks (heading + paragraph) restores the undone block's non-canonical syntax
    const twoEditsDoc = markdownToDoc(original);
    twoEditsDoc.content![1] = {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '改过列表' }] }] },
      ],
    };
    twoEditsDoc.content![lastIdx] = {
      type: 'paragraph',
      content: [{ type: 'text', text: '改过末尾' }],
    };
    const savedTwoEdits = docToMarkdownPreservingSource(twoEditsDoc, [base0]);
    const base2 = parseSourceDocument(savedTwoEdits);
    // Undo only the list edit while keeping the paragraph edit
    const partialUndone = markdownToDoc(savedTwoEdits);
    partialUndone.content![1] = base0.blocks[1].node;
    const partialOut = docToMarkdownPreservingSource(partialUndone, [base2, base0]);
    expect(partialOut).toContain('* 第一条\r\n* 第二条');
    expect(partialOut).toContain('改过末尾');

    // Deleting the first block never leaves spurious leading blank lines
    const deletedFirst = markdownToDoc(original);
    deletedFirst.content!.shift();
    const afterDeleteFirst = docToMarkdownPreservingSource(deletedFirst, [base0]);
    expect(afterDeleteFirst.startsWith('* 第一条')).toBe(true);
    expect(afterDeleteFirst).toContain('|---|---|');
  });
});

describe('documentStats & extractOutlineFromMarkdown', () => {
  it('counts CJK characters and Latin words accurately', () => {
    const md = '---\ntitle: Test\n---\n\n# Hello 世界\n\nTypora Studio 支持中英文混排 2026。';
    const stats = computeDocumentStats(md);
    expect(stats.cjkChars).toBe(9); // 世界支持中英文混排
    expect(stats.latinWords).toBe(4); // Hello, Typora, Studio, 2026
    expect(stats.words).toBe(13);
    expect(stats.lines).toBe(7);
    expect(stats.paragraphs).toBe(2);
    expect(stats.readingTimeMinutes).toBe(1);
  });

  it('extracts outline while ignoring headings inside frontmatter, code blocks, and math blocks', () => {
    const md = [
      '---',
      '# yaml comment',
      'title: Demo',
      '---',
      '',
      '# Intro',
      '',
      '```python',
      '# not a heading',
      'print("ok")',
      '```',
      '',
      '$$',
      '# not math heading',
      'x = 1',
      '$$',
      '',
      '## **Section** `One`',
      '',
      '## Section One',
    ].join('\n');

    const outline = extractOutlineFromMarkdown(md);
    expect(outline.map((item) => ({ level: item.level, text: item.text, slug: item.slug }))).toEqual([
      { level: 1, text: 'Intro', slug: 'intro' },
      { level: 2, text: 'Section One', slug: 'section-one' },
      { level: 2, text: 'Section One', slug: 'section-one-1' },
    ]);
  });

  it('matches directory anchor fragments across standard slugs, percent-encoding, and GFM rules', () => {
    const md = [
      '## 1. 背景与需求',
      '## 2. 现状分析：旧订阅节点的问题',
      '### 5.1 配置模型',
      '## Foo & Bar',
      '## mqtt_subscribe',
      '## Section One',
      '## Section One',
    ].join('\n\n');

    const outline = extractOutlineFromMarkdown(md);
    expect(findMatchingOutlineHeading(outline, '#1-背景与需求')?.text).toBe('1. 背景与需求');
    expect(findMatchingOutlineHeading(outline, '#2-现状分析旧订阅节点的问题')?.text).toBe(
      '2. 现状分析：旧订阅节点的问题'
    );
    expect(findMatchingOutlineHeading(outline, '#51-配置模型')?.text).toBe('5.1 配置模型');
    expect(
      findMatchingOutlineHeading(outline, '#1-%E8%83%8C%E6%99%AF%E4%B8%8E%E9%9C%80%E6%B1%82')?.text
    ).toBe('1. 背景与需求');
    expect(slugifyHeadingGfm('Foo & Bar')).toBe('foo--bar');
    expect(findMatchingOutlineHeading(outline, '#foo--bar')?.text).toBe('Foo & Bar');
    expect(findMatchingOutlineHeading(outline, '#mqtt_subscribe')?.text).toBe('mqtt_subscribe');
    expect(findMatchingOutlineHeading(outline, '#section-one-1')?.slug).toBe('section-one-1');
    expect(findMatchingOutlineHeading(outline, '#missing-heading')).toBeUndefined();
  });

  it('parses, round-trips, and preserves all 5 GitHub/Typora alert callout types without affecting normal blockquotes', () => {
    const md = [
      '> [!NOTE]',
      '> Useful information.',
      '',
      '> [!TIP]',
      '>',
      '> Helpful advice.',
      '',
      '> [!IMPORTANT]',
      '',
      '> [!warning]',
      '> Line 1',
      '> Line 2',
      '',
      '> [!CAUTION]',
      '> - Item A',
      '> - Item B',
      '',
      '> [!IMPORTANT] inline text stays normal quote',
      '',
      '> [!UNKNOWN]',
      '> Not an alert.',
    ].join('\n');

    const doc = markdownToDoc(md);
    const quotes = collectNodes(doc, (n) => n.type === 'blockquote');
    expect(quotes).toHaveLength(7);
    expect(quotes.map((q) => q.attrs?.alertType ?? null)).toEqual([
      'note',
      'tip',
      'important',
      'warning',
      'caution',
      null,
      null,
    ]);

    const serialized = docToMarkdown(doc);
    expect(serialized).toContain('> [!NOTE]\n> Useful information.');
    expect(serialized).toContain('> [!TIP]\n> Helpful advice.');
    expect(serialized).toContain('> [!IMPORTANT]\n\n> [!WARNING]\n> Line 1\n> Line 2');
    expect(serialized).toContain('> [!CAUTION]\n> - Item A\n> - Item B');
    expect(serialized).toContain('> [!IMPORTANT] inline text stays normal quote');
    expect(serialized).toContain('> [!UNKNOWN]\n> Not an alert.');
    expect(markdownToDoc(serialized)).toEqual(doc);

    // Byte-for-byte source preservation keeps lowercase [!warning] and blank > separator
    const base = parseSourceDocument(md);
    expect(docToMarkdownPreservingSource(doc, [base])).toBe(md);
  });

  it('maps cursor positions bidirectionally between ProseMirror and Markdown across complex blocks and CRLF', () => {
    const md = [
      '---',
      'title: Cursor Map',
      '---',
      '',
      '## My Heading',
      '',
      'Hello **bold** and [link](https://example.com) world.',
      '',
      '> [!IMPORTANT]',
      '> Alert body line 1',
      '> Alert body line 2',
      '',
      '* alpha',
      '* beta',
      '',
      '| Col 1 | Col 2 |',
      '|---|---|',
      '| CellA | CellB |',
      '',
      '```ts',
      'const value = 42;',
      '```',
      '',
      '> [!CAUTION]',
    ].join('\r\n');

    const editor = new Editor({
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          link: false,
          underline: false,
          heading: { levels: [1, 2, 3, 4, 5, 6] },
        }),
        Link,
        Underline,
        Highlight,
        Subscript,
        Superscript,
        ImageNode.configure({ inline: true, allowBase64: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        TaskList,
        TaskItem.configure({ nested: true }),
        DiagramNode,
        CodeBlockEnhanced,
        MathBlockNode,
        InlineMathNode,
        FrontmatterNode,
        TocNode,
        FootnoteRefNode,
        FootnoteDefinitionNode,
      ],
      content: markdownToDoc(md),
    });

    // Alert blockquotes are covered with createTyporaExtensions in TyporaEditor.test.tsx.
    // Here verify plain paragraphs, headings, bold, links, lists, tables, code blocks, and CRLF.
    try {
      const checks = [
        'Heading',
        'world.',
        'beta',
        'CellB',
        'value = 42',
      ];
      for (const marker of checks) {
        const rawOffset = md.indexOf(marker) + 2;
        const mapped = getPmPosForMarkdownOffset(editor.state.doc, md, rawOffset);
        const roundTripOffset = getMarkdownOffsetForPmPos(
          editor.state.doc,
          mapped.pos,
          md
        );
        expect(roundTripOffset).toBe(rawOffset);
      }

      // Cursor inside link URL snaps cleanly into link text in ProseMirror
      const urlOffset = md.indexOf('example.com');
      const urlMapped = getPmPosForMarkdownOffset(editor.state.doc, md, urlOffset);
      expect(urlMapped.line).toBe(7);
      expect(urlMapped.pos).toBeGreaterThan(0);
    } finally {
      editor.destroy();
    }
  });

  it('does not confuse leading HR + heading + HR with YAML frontmatter', () => {
    const md = '---\n\n# Top Heading\n\n---';
    const doc = markdownToDoc(md);
    expect(doc.content?.map((n) => n.type)).toEqual([
      'horizontalRule',
      'heading',
      'horizontalRule',
    ]);
    const outline = extractOutlineFromMarkdown(md);
    expect(outline).toHaveLength(1);
    expect(outline[0].text).toBe('Top Heading');
  });

  it('preserves escaped literals, spaced/quoted links, currency+math prose, bare URLs, and 1-2 dash GFM tables', () => {
    const escapedMd = 'Literal \\*not italic\\* and \\_not italic\\_ and \\$100\\$ and \\`not code\\` and \\[not link\\](url)';
    const escapedDoc = markdownToDoc(escapedMd);
    const escapedOut = docToMarkdown(escapedDoc);
    expect(markdownToDoc(escapedOut)).toEqual(escapedDoc);

    const linkMd = '[doc](<my file.md> "say \\"hi\\"") and [wiki](https://en.wikipedia.org/wiki/Foo_(bar))';
    const linkDoc = markdownToDoc(linkMd);
    const linkOut = docToMarkdown(linkDoc);
    expect(markdownToDoc(linkOut)).toEqual(linkDoc);

    const urlExprMd = 'Visit https://example.com/~alice/~bob and calc x^2+y^2 and range 10~20~30';
    const urlExprDoc = markdownToDoc(urlExprMd);
    expect(collectNodes(urlExprDoc, (n) => Boolean((n.marks as Array<{ type: string }> | undefined)?.some((m) => m.type === 'subscript' || m.type === 'superscript')))).toHaveLength(0);
    expect(docToMarkdown(urlExprDoc)).toBe(urlExprMd);

    const priceMathMd = 'Price $5 and $10. Var $x$ and $a+b=c$.';
    const priceMathDoc = markdownToDoc(priceMathMd);
    const maths = collectNodes(priceMathDoc, (n) => n.type === 'inlineMath');
    expect(maths.map((m) => m.attrs?.latex)).toEqual(['x', 'a+b=c']);
    expect(docToMarkdown(priceMathDoc)).toBe(priceMathMd);

    const shortDashTable = '| A | B |\n| - | -- |\n| 1 | 2 |';
    const shortDashDoc = markdownToDoc(shortDashTable);
    expect(shortDashDoc.content?.[0]?.type).toBe('table');

    const escapedBackslashTable = '| A | B |\n| --- | --- |\n| x | y\\\\|';
    const ebDoc = markdownToDoc(escapedBackslashTable);
    expect(ebDoc.content?.[0]?.content?.[1]?.content).toHaveLength(2);

    const mixedList = '- [ ] parent\n  - [x] child done\n  - normal child';
    const mixedDoc = markdownToDoc(mixedList);
    expect(docToMarkdown(mixedDoc)).toBe(mixedList);

    // Ensure Setext heading with pipe on previous line is not misread as a table
    const setextWithPipe = 'foo | bar\n--';
    expect(markdownToDoc(setextWithPipe).content?.[0]?.type).toBe('heading');
  });

  it('parses angle-bracket URL/email autolinks and preserves escaped autolinks', () => {
    const md = 'Visit <https://example.com/docs> or email <user@example.com> and literal \\<https://literal.test>.';
    const doc = markdownToDoc(md);
    const links = collectNodes(doc, (n) =>
      Boolean((n.marks as Array<{ type: string }> | undefined)?.some((m) => m.type === 'link'))
    );
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({
      text: 'https://example.com/docs',
      marks: [{ type: 'link', attrs: { href: 'https://example.com/docs' } }],
    });
    expect(links[1]).toMatchObject({
      text: 'user@example.com',
      marks: [{ type: 'link', attrs: { href: 'mailto:user@example.com' } }],
    });

    const serialized = docToMarkdown(doc);
    expect(markdownToDoc(serialized)).toEqual(doc);
  });

  it('excludes draw whiteboard JSON payloads from prose word statistics', () => {
    const md = [
      '# 标题',
      '',
      '两句话。',
      '',
      '```draw',
      '{"version":1,"width":760,"height":340,"elements":[{"id":"box","type":"rect","x":10,"y":20,"width":120,"height":60}]}',
      '```',
      '',
      '```ts',
      'const count = 1;',
      '```',
    ].join('\n');

    const stats = computeDocumentStats(md);
    expect(stats.cjkChars).toBe(5); // 标题两句话
    // Only TypeScript code tokens (const, count, 1) are counted; draw JSON keys/numbers are excluded.
    expect(stats.latinWords).toBe(3);
  });

  it('parses and round-trips HTML comments, reference-style links, and collapsible <details> blocks', () => {
    const md = [
      '<!-- single line note -->',
      '',
      '<!--',
      '# not a heading',
      'multi line note',
      '-->',
      '',
      'Read [Guide][g], [docs][], and [wiki].',
      '',
      '[g]: https://example.com/guide "Guide Title"',
      '[docs]: https://example.com/docs',
      '[wiki]: https://example.com/wiki',
      '',
      '<details>',
      '<summary>Expand logs</summary>',
      '',
      'Log line 1',
      '',
      '```txt',
      'error: boom',
      '```',
      '',
      '</details>',
      '',
      '<details open>',
      '<summary>Opened</summary>',
      '',
      'Visible',
      '',
      '</details>',
    ].join('\n');

    const doc = markdownToDoc(md);
    const types = doc.content?.map((n) => n.type);
    expect(types).toEqual([
      'htmlComment',
      'htmlComment',
      'paragraph',
      'linkDefinition',
      'linkDefinition',
      'linkDefinition',
      'detailsBlock',
      'detailsBlock',
    ]);

    const links = collectNodes(doc, (n) =>
      Boolean((n.marks as Array<{ type: string }> | undefined)?.some((m) => m.type === 'link'))
    );
    expect(links.map((l) => ({ text: l.text, href: (l.marks as Array<{ attrs?: { href?: string } }>)[0].attrs?.href }))).toEqual([
      { text: 'Guide', href: 'https://example.com/guide' },
      { text: 'docs', href: 'https://example.com/docs' },
      { text: 'wiki', href: 'https://example.com/wiki' },
    ]);

    // Outline and stats ignore HTML comments and link definitions
    expect(extractOutlineFromMarkdown(md)).toHaveLength(0);
    const stats = computeDocumentStats('<!-- 忽略这段注释 -->\n\n正文。\n\n[r]: https://example.com/ignored');
    expect(stats.cjkChars).toBe(2); // 正文
    expect(stats.latinWords).toBe(0);

    // Untouched paragraph keeps reference-style syntax byte-for-byte
    const base = parseSourceDocument(md);
    const edited = markdownToDoc(md);
    edited.content![0] = { type: 'htmlComment', attrs: { value: ' updated ' } };
    expect(docToMarkdownPreservingSource(edited, [base])).toContain('Read [Guide][g], [docs][], and [wiki].');

    // Re-serializing preserves comments, link defs, and details blocks losslessly
    const out = docToMarkdown(doc);
    expect(out).toContain('<!-- single line note -->');
    expect(out).toContain('[g]: https://example.com/guide "Guide Title"');
    expect(out).toContain('<details>\n<summary>Expand logs</summary>');
    expect(out).toContain('<details open>\n<summary>Opened</summary>');
    expect(markdownToDoc(out)).toEqual(doc);
  });
});
