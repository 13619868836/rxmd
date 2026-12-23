import fs from 'node:fs';
import path from 'node:path';
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import {
  TyporaEditor,
  createTyporaExtensions,
  expandRegexReplacement,
  findMatchesInDoc,
  handleTyporaTextPaste,
  resolveInlineMarkdownInBlock,
  shouldParseAsMarkdownPaste,
  type TyporaEditorRef,
} from './TyporaEditor';
import { buildStandaloneHtml } from '../../services/exportService';
import { resolveImageDisplaySrc } from '../../extensions/ImageNode';
import { DEFAULT_PREFERENCES, type FindState } from '../../types/typora';
import {
  docToMarkdown,
  getMarkdownOffsetForPmPos,
  getPmPosForMarkdownOffset,
  markdownToDoc,
} from '../../utils/markdownCodec';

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

function pressKey(
  editor: Editor,
  key: string,
  opts: { shiftKey?: boolean; ctrlKey?: boolean } = {}
): boolean {
  let handled = false;
  editor.view.someProp('handleKeyDown', (fn) => {
    const res = fn(
      editor.view,
      new KeyboardEvent('keydown', {
        key,
        shiftKey: Boolean(opts.shiftKey),
        ctrlKey: Boolean(opts.ctrlKey),
        bubbles: true,
        cancelable: true,
      })
    );
    if (res) {
      handled = true;
      return true;
    }
    return false;
  });
  return handled;
}

function typeViaTextInput(editor: Editor, text: string) {
  for (const ch of text) {
    if (ch === '\n') {
      if (!pressKey(editor, 'Enter')) {
        editor.commands.splitBlock();
      }
      continue;
    }
    if (ch === '\t') {
      pressKey(editor, 'Tab');
      continue;
    }
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp('handleTextInput', (fn) =>
      fn(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to))
    );
    if (!handled) {
      const tr = editor.state.tr.insertText(ch, from, to);
      editor.view.dispatch(tr);
    }
  }
}

describe('TyporaEditor live editing', () => {
  it('converts `a` inline code immediately, after CJK, and does not trap subsequent text', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      typeViaTextInput(editor, '`a`');
      expect(editor.getHTML()).toContain('<code>a</code>');

      typeViaTextInput(editor, 'after');
      expect(editor.getHTML()).toContain('<code>a</code>after');

      // Moving cursor to end of code mark must not re-enter code mark
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      typeViaTextInput(editor, '`b`');
      expect(editor.getHTML()).toContain('<code>b</code>');
      expect(docToMarkdown(editor.getJSON())).toBe('`a`after`b`');
    } finally {
      destroy();
    }
  });

  it('flushes inline code and CJK-adjacent rules cleanly after IME compositionend even when view.composing clears after 20ms', async () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      const view = editor.view as any;
      const pm = editor.view.dom;
      const p = pm.querySelector('p')!;

      // Simulate prosemirror-view's scheduleComposeEnd(..., 20) race where composing
      // clears 20ms after compositionend, after TipTap's 0ms callback already aborted
      pm.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      view.input.composing = true;
      p.textContent = '测试**加粗**';
      const range = document.createRange();
      range.setStart(p.firstChild!, p.textContent.length);
      range.collapse(true);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);

      setTimeout(() => {
        view.input.composing = false;
      }, 20);
      pm.dispatchEvent(
        new CompositionEvent('compositionend', {
          bubbles: true,
          data: '测试**加粗**',
        })
      );

      await new Promise((r) => setTimeout(r, 80));
      const html = editor.getHTML();
      expect(html).toContain('测试<strong>加粗</strong>');

      // Also verify `a` alone via delayed compositionend
      editor.commands.setContent(markdownToDoc(''));
      const p2 = pm.querySelector('p')!;
      pm.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      view.input.composing = true;
      p2.textContent = '输入`a`';
      const r2 = document.createRange();
      r2.setStart(p2.firstChild!, p2.textContent.length);
      r2.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r2);
      setTimeout(() => {
        view.input.composing = false;
      }, 20);
      pm.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '输入`a`' }));

      await new Promise((r) => setTimeout(r, 80));
      expect(editor.getHTML()).toContain('输入<code>a</code>');
    } finally {
      destroy();
    }
  });

  it('converts CJK-adjacent **bold**, ==highlight==, ~~strike~~, *italic*, ~sub~, ^sup^, $math$, links, and images without whitespace', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      editor.commands.insertContent('测试');
      typeViaTextInput(
        editor,
        '**加粗**==高亮==~~删除~~*斜体*H~2~Ox^2^y$E=mc^2$[链接](https://example.com)![图](https://example.com/a.png)'
      );
      const html = editor.getHTML();
      expect(html).toContain('测试<strong>加粗</strong>');
      expect(html).toContain('<mark>高亮</mark>');
      expect(html).toContain('<s>删除</s>');
      expect(html).toContain('<em>斜体</em>');
      expect(html).toContain('H<sub>2</sub>Ox<sup>2</sup>y');
      expect(html).toContain('data-latex="E=mc^2"');
      expect(html).toContain('<a');
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain('<img');
      expect(html).toContain('src="https://example.com/a.png"');
    } finally {
      destroy();
    }
  });

  it('does not corrupt code/math with Typography or false-trigger inlineMath on currency', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      typeViaTextInput(editor, '`--port != 1 -> 2`');
      expect(editor.getHTML()).toContain('<code>--port != 1 -&gt; 2</code>');

      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '$x^2 + 2*3$');
      expect(editor.getHTML()).toContain('data-latex="x^2 + 2*3"');

      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, 'Price $100 and $200 or $100-$200');
      expect(editor.getHTML()).not.toContain('inline-math');
    } finally {
      destroy();
    }
  });

  it('converts --- and *** + Enter to horizontalRule cleanly', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      typeViaTextInput(editor, '---');
      expect(editor.getHTML()).toContain('<hr');

      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '***\n');
      expect(editor.getHTML()).toContain('<hr');
    } finally {
      destroy();
    }
  });

  it('supports 3-level nested lists via Tab/Shift-Tab, keeps Tab inside first item, handles indented prefixes & task lists', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      // Tab on first list item must be handled (returns true so focus never leaves editor)
      typeViaTextInput(editor, '- first');
      expect(pressKey(editor, 'Tab')).toBe(true);
      expect(pressKey(editor, 'Tab', { shiftKey: true })).toBe(true);

      // 3-level Tab nesting -> Shift-Tab lifting
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '- L1\nL2\t\nL3\t');
      expect(docToMarkdown(editor.getJSON())).toBe('- L1\n  - L2\n    - L3');
      expect(pressKey(editor, 'Tab', { shiftKey: true })).toBe(true);
      expect(docToMarkdown(editor.getJSON())).toBe('- L1\n  - L2\n  - L3');
      expect(pressKey(editor, 'Tab', { shiftKey: true })).toBe(true);
      expect(docToMarkdown(editor.getJSON())).toBe('- L1\n  - L2\n- L3');

      // Indented prefixes inside listItem ("  - L2\n  - L3")
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '- L1\n  - L2\n  - L3');
      expect(docToMarkdown(editor.getJSON())).toBe('- L1\n  - L2\n    - L3');

      // Indented prefixes after exiting list ("- L1\n\n  - L2\n\n    - L3")
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '- L1\n\n  - L2\n\n    - L3');
      expect(docToMarkdown(editor.getJSON())).toBe('- L1\n  - L2\n    - L3');

      // Nested task list via "- [ ] " and "  - [x] " and "  - [ ] "
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '- [ ] T1\n  - [x] T2\n  - [ ] T3');
      expect(docToMarkdown(editor.getJSON())).toBe(
        '- [ ] T1\n  - [x] T2\n    - [ ] T3'
      );
    } finally {
      destroy();
    }
  });

  it('handles ```ts + Space/Enter, ```mermaid + Enter, and $$ + Enter blocks cleanly', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      typeViaTextInput(editor, '```ts const x = 1;');
      expect(editor.getJSON().content?.[0]?.type).toBe('codeBlock');
      expect(editor.getJSON().content?.[0]?.attrs?.language).toBe('ts');

      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '```mermaid\n');
      expect(editor.getJSON().content?.[0]?.type).toBe('diagramBlock');
      expect(editor.getJSON().content?.[0]?.attrs?.language).toBe('mermaid');

      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '$$\n');
      expect(editor.getJSON().content?.[0]?.type).toBe('mathBlock');
    } finally {
      destroy();
    }
  });

  it('resolves local/relative/file:// image paths via typora-local:// in Electron and supports angle-bracket ![alt](<path>) input rule', () => {
    expect(
      resolveImageDisplaySrc('./assets/pic.png', 'C:\\docs\\note.md', true)
    ).toBe(
      'typora-local://local?src=.%2Fassets%2Fpic.png&base=C%3A%5Cdocs%5Cnote.md'
    );
    expect(
      resolveImageDisplaySrc('file:///C:/docs/pic.png', null, true)
    ).toBe('typora-local://local?src=file%3A%2F%2F%2FC%3A%2Fdocs%2Fpic.png&base=');
    expect(
      resolveImageDisplaySrc('https://example.com/a.png', 'C:\\docs\\note.md', true)
    ).toBe('https://example.com/a.png');
    expect(
      resolveImageDisplaySrc('data:image/png;base64,AAA', 'C:\\docs\\note.md', true)
    ).toBe('data:image/png;base64,AAA');

    const { editor, destroy } = createLiveEditor('');
    try {
      editor.commands.insertContent('截图');
      typeViaTextInput(editor, '![示例](<./assets/my pic.png>)');
      const json: JSONContent = editor.getJSON();
      const img = json.content?.[0]?.content?.find((n) => n.type === 'image');
      expect(img?.attrs?.src).toBe('./assets/my pic.png');
      expect(img?.attrs?.alt).toBe('示例');
      expect(docToMarkdown(json)).toBe('截图![示例](<./assets/my pic.png>)');

      // Also verify unencoded spaces in live input rule
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '![zh raw](中文 空格.png)');
      const jsonSpaces: JSONContent = editor.getJSON();
      const imgSpaces = jsonSpaces.content?.[0]?.content?.find(
        (n) => n.type === 'image'
      );
      expect(imgSpaces?.attrs?.src).toBe('中文 空格.png');
      expect(imgSpaces?.attrs?.alt).toBe('zh raw');
    } finally {
      destroy();
    }
  });

  it('resolves pre-typed `` (inline code) after inserting text inside and pressing Enter, ArrowRight past `, moving to another paragraph, or blurring', () => {
    // 1. Pre-type `` -> move inside -> type `a` -> must NOT collapse yet -> press Enter
    const { editor, destroy } = createLiveEditor('');
    try {
      typeViaTextInput(editor, '``');
      expect(editor.getHTML()).not.toContain('<code>');

      // Move cursor between the two backticks (`|`) -> pos 2
      editor.commands.setTextSelection(2);
      expect(editor.getHTML()).not.toContain('<code>');

      typeViaTextInput(editor, 'a');
      expect(editor.state.doc.textContent).toBe('`a`');
      expect(editor.getHTML()).not.toContain('<code>');

      // Press Enter while cursor is inside `a|`
      if (!pressKey(editor, 'Enter')) {
        editor.commands.splitBlock();
      }
      expect(editor.getHTML()).toContain('<code>a</code>');
      expect(editor.state.doc.childCount).toBe(2);
      typeViaTextInput(editor, 'next');
      expect(docToMarkdown(editor.getJSON())).toBe('`a`\n\nnext');

      // 2. Pre-type `` -> insert `a` -> ArrowRight past closing ` -> resolves & non-trapping
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '``');
      editor.commands.setTextSelection(2);
      typeViaTextInput(editor, 'a');
      expect(editor.getHTML()).not.toContain('<code>');

      // Move cursor past closing ` (offset 3 -> pos 4)
      editor.commands.setTextSelection(4);
      expect(editor.getHTML()).toContain('<code>a</code>');
      typeViaTextInput(editor, 'tail');
      expect(editor.getHTML()).toContain('<code>a</code>tail');

      // Undo #1 reverts 'tail', Undo #2 reverts <code>a</code> back to literal `a` cleanly
      expect(editor.commands.undo()).toBe(true);
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getHTML()).not.toContain('<code>');
      expect(editor.state.doc.textContent).toContain('`a`');

      // 3. Leaving paragraph to another paragraph resolves `a`
      editor.commands.setContent(markdownToDoc('first\n\nsecond'));
      editor.commands.setTextSelection(6); // end of "first"
      typeViaTextInput(editor, ' ``');
      editor.commands.setTextSelection(8); // inside "first `|`"
      typeViaTextInput(editor, 'a');
      expect(editor.getHTML()).not.toContain('<code>');
      // Click/move to second paragraph
      editor.commands.setTextSelection(13);
      expect(editor.getHTML()).toContain('first <code>a</code>');

      // 4. Blur DOM event resolves active `a`
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '``');
      editor.commands.setTextSelection(2);
      typeViaTextInput(editor, 'a');
      expect(editor.getHTML()).not.toContain('<code>');
      editor.view.dom.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
      expect(editor.getHTML()).toContain('<code>a</code>');
    } finally {
      destroy();
    }
  });

  it('resolves pre-typed **** (bold) after inserting aa inside and pressing Enter, ArrowRight past **, leaving paragraph, or blurring', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      // 1. Pre-type **** -> move inside -> type `aa` -> stays literal while typing inside
      typeViaTextInput(editor, '****');
      expect(editor.getHTML()).not.toContain('<strong>');

      editor.commands.setTextSelection(3); // **|**
      expect(editor.getHTML()).not.toContain('<strong>');

      typeViaTextInput(editor, 'a');
      expect(editor.getHTML()).not.toContain('<strong>');
      typeViaTextInput(editor, 'a');
      expect(editor.state.doc.textContent).toBe('**aa**');
      expect(editor.getHTML()).not.toContain('<strong>');

      // Move inside closing `**aa*|*` (pos 6) -> still inside closing delimiter, must NOT collapse yet
      editor.commands.setTextSelection(6);
      expect(editor.getHTML()).not.toContain('<strong>');

      // ArrowRight past closing `**` (`**aa**|` -> pos 7) -> resolves immediately!
      editor.commands.setTextSelection(7);
      expect(editor.getHTML()).toContain('<strong>aa</strong>');

      // Subsequent typing after **aa**| must NOT be trapped inside bold
      typeViaTextInput(editor, ' plain');
      expect(editor.getHTML()).toContain('<strong>aa</strong> plain');

      // Undo reverts back to **aa** cleanly
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '****');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, 'aa');
      editor.commands.setTextSelection(7);
      expect(editor.getHTML()).toContain('<strong>aa</strong>');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getHTML()).not.toContain('<strong>');
      expect(editor.state.doc.textContent).toBe('**aa**');

      // 2. Enter while cursor is inside `**aa|**` resolves bold and splits to next line cleanly
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '****');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, 'aa');
      if (!pressKey(editor, 'Enter')) {
        editor.commands.splitBlock();
      }
      expect(editor.getHTML()).toContain('<strong>aa</strong>');
      expect(editor.state.doc.childCount).toBe(2);
      typeViaTextInput(editor, 'line2');
      expect(docToMarkdown(editor.getJSON())).toBe('**aa**\n\nline2');

      // 3. Leaving paragraph to another paragraph resolves bold
      editor.commands.setContent(markdownToDoc('top\n\nbottom'));
      editor.commands.setTextSelection(4);
      typeViaTextInput(editor, ' ****');
      editor.commands.setTextSelection(7);
      typeViaTextInput(editor, 'aa');
      expect(editor.getHTML()).not.toContain('<strong>');
      editor.commands.setTextSelection(14); // move to "bottom"
      expect(editor.getHTML()).toContain('top <strong>aa</strong>');

      // 4. Blur resolves bold
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '****');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, 'aa');
      editor.view.dom.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
      expect(editor.getHTML()).toContain('<strong>aa</strong>');
    } finally {
      destroy();
    }
  });

  it('resolves pre-typed ====, ~~~~, and $$ on Enter, ArrowRight out, and leaving paragraph while guarding empty pairs', () => {
    const { editor, destroy } = createLiveEditor('');
    try {
      // ==== (highlight) -> insert "hi" -> ArrowRight past ==
      typeViaTextInput(editor, '====');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, 'hi');
      expect(editor.getHTML()).not.toContain('<mark>');
      editor.commands.setTextSelection(7); // ==hi==|
      expect(editor.getHTML()).toContain('<mark>hi</mark>');
      typeViaTextInput(editor, ' end');
      expect(editor.getHTML()).toContain('<mark>hi</mark> end');

      // ~~~~ (strike) -> insert "del" -> Enter
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '~~~~');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, 'del');
      expect(editor.getHTML()).not.toContain('<s>');
      if (!pressKey(editor, 'Enter')) {
        editor.commands.splitBlock();
      }
      expect(editor.getHTML()).toContain('<s>del</s>');
      expect(editor.state.doc.childCount).toBe(2);

      // $$ (inlineMath) -> insert "x^2" -> stays literal while inside -> resolves on ArrowRight & leaving block
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '$$');
      editor.commands.setTextSelection(2); // $|$
      typeViaTextInput(editor, 'x^2');
      expect(editor.getHTML()).not.toContain('inline-math');
      editor.commands.setTextSelection(6); // $x^2$|
      expect(editor.getHTML()).toContain('data-latex="x^2"');

      // $$ in paragraph 1 -> move to paragraph 2
      editor.commands.setContent(markdownToDoc('p1\n\np2'));
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, ' $$');
      editor.commands.setTextSelection(5);
      typeViaTextInput(editor, 'a+b');
      expect(editor.getHTML()).not.toContain('inline-math');
      editor.commands.setTextSelection(11);
      expect(editor.getHTML()).toContain('data-latex="a+b"');

      // Empty delimiter pairs must NEVER collapse prematurely
      editor.commands.setContent(markdownToDoc('**** `` ~~~~ ==== $$\n\nsecond'));
      editor.commands.setTextSelection(24); // leave first paragraph
      expect(editor.state.doc.child(0).textContent).toBe('**** `` ~~~~ ==== $$');
      expect(editor.getHTML()).not.toContain('<strong>');
      expect(editor.getHTML()).not.toContain('<code>');
      expect(editor.getHTML()).not.toContain('<s>');
      expect(editor.getHTML()).not.toContain('<mark>');
      expect(editor.getHTML()).not.toContain('inline-math');
    } finally {
      destroy();
    }
  });

  it('supports all inline tokens, protects existing code marks / codeBlock / composing / fences, and preserves list/task/table Enter behavior', () => {
    // 1. Direct resolveInlineMarkdownInBlock coverage across all token types + snake_case + code mark protection
    const { editor, destroy } = createLiveEditor('');
    try {
      const richLine =
        '***tri*** ___u3___ **b** __b2__ *i* _i2_ foo_bar_baz ~~s~~ ==h== H~2~O x^2^ $E=mc^2$ ![img](https://example.com/a.png) [link](https://example.com/x_y)';
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: '**keep_literal**',
                marks: [{ type: 'code' }],
              },
              {
                type: 'text',
                text: ` ${richLine}`,
              },
            ],
          },
        ],
      });
      const tr = editor.state.tr;
      expect(resolveInlineMarkdownInBlock(tr, 0)).toBe(true);
      editor.view.dispatch(tr);

      const html = editor.getHTML();
      expect(html).toContain('<code>**keep_literal**</code>');
      expect(html).toContain('<strong><em>tri</em></strong>');
      expect(html).toContain('<strong><em>u3</em></strong>');
      expect(html).toContain('<strong>b</strong>');
      expect(html).toContain('<strong>b2</strong>');
      expect(html).toContain('<em>i</em>');
      expect(html).toContain('<em>i2</em>');
      expect(html).toContain('foo_bar_baz');
      expect(html).toContain('<s>s</s>');
      expect(html).toContain('<mark>h</mark>');
      expect(html).toContain('H<sub>2</sub>O');
      expect(html).toContain('x<sup>2</sup>');
      expect(html).toContain('data-latex="E=mc^2"');
      expect(html).toContain('src="https://example.com/a.png"');
      expect(html).toContain('href="https://example.com/x_y"');

      // 2. Never resolves inside codeBlock or while view.composing is true
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { language: 'md' },
            content: [{ type: 'text', text: '**not bold** `not code`' }],
          },
          { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
        ],
      });
      const codeBlockSize = editor.state.doc.child(0).nodeSize;
      editor.commands.setTextSelection(3);
      editor.commands.setTextSelection(codeBlockSize + 2); // leave codeBlock
      expect(editor.getHTML()).not.toContain('<strong>not bold</strong>');

      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '****');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, 'aa');
      (editor.view as any).input.composing = true;
      editor.commands.setTextSelection(7); // move while composing -> must NOT resolve
      expect(editor.getHTML()).not.toContain('<strong>');
      (editor.view as any).input.composing = false;

      // 3. ListItem and TaskItem Enter resolves bold AND splits list item cleanly
      const getFirstParagraphEnd = () => {
        let endPos = -1;
        editor.state.doc.descendants((node, pos) => {
          if (endPos !== -1) return false;
          if (node.type.name === 'paragraph') {
            endPos = pos + 1 + node.content.size;
            return false;
          }
          return true;
        });
        return endPos;
      };

      editor.commands.setContent(markdownToDoc('- item1'));
      editor.commands.setTextSelection(getFirstParagraphEnd());
      typeViaTextInput(editor, ' ****');
      editor.commands.setTextSelection(getFirstParagraphEnd() - 2);
      typeViaTextInput(editor, 'bb');
      expect(pressKey(editor, 'Enter')).toBe(true);
      expect(editor.getHTML()).toContain('<strong>bb</strong>');
      expect(editor.state.doc.child(0).childCount).toBe(2);

      editor.commands.setContent(markdownToDoc('- [ ] task1'));
      editor.commands.setTextSelection(getFirstParagraphEnd());
      typeViaTextInput(editor, ' ``');
      editor.commands.setTextSelection(getFirstParagraphEnd() - 1);
      typeViaTextInput(editor, 'cc');
      expect(pressKey(editor, 'Enter')).toBe(true);
      expect(editor.getHTML()).toContain('<code>cc</code>');
      expect(editor.state.doc.child(0).childCount).toBe(2);

      // 4. Table header & cell leaving resolves inline markdown cleanly
      const getAllParagraphEnds = () => {
        const ends: number[] = [];
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'paragraph') {
            ends.push(pos + 1 + node.content.size);
            return false;
          }
          return true;
        });
        return ends;
      };

      editor.commands.setContent(
        markdownToDoc('| H1 | H2 |\n| --- | --- |\n| c1 | c2 |')
      );
      editor.commands.setTextSelection(getAllParagraphEnds()[0]);
      typeViaTextInput(editor, ' ****');
      editor.commands.setTextSelection(getAllParagraphEnds()[0] - 2);
      typeViaTextInput(editor, 'hh');
      expect(editor.getHTML()).not.toContain('<strong>hh</strong>');
      // Move cursor to H2 header cell -> resolves H1
      editor.commands.setTextSelection(getAllParagraphEnds()[1]);
      expect(editor.getHTML()).toContain('<strong>hh</strong>');

      // Also test table body cell (c1 -> c2)
      editor.commands.setTextSelection(getAllParagraphEnds()[2]);
      typeViaTextInput(editor, ' ``');
      editor.commands.setTextSelection(getAllParagraphEnds()[2] - 1);
      typeViaTextInput(editor, 'tt');
      expect(editor.getHTML()).not.toContain('<code>tt</code>');
      editor.commands.setTextSelection(getAllParagraphEnds()[3]);
      expect(editor.getHTML()).toContain('<code>tt</code>');

      // 5. Heading Enter resolves bold inside <h1> and splits cleanly
      editor.commands.setContent(markdownToDoc('# Title'));
      editor.commands.setTextSelection(1 + editor.state.doc.child(0).content.size);
      typeViaTextInput(editor, ' ****');
      editor.commands.setTextSelection(1 + editor.state.doc.child(0).content.size - 2);
      typeViaTextInput(editor, 'hd');
      expect(pressKey(editor, 'Enter')).toBe(true);
      expect(editor.getHTML()).toContain('<h1>Title <strong>hd</strong></h1>');
      expect(editor.state.doc.child(1).type.name).toBe('paragraph');

      // 6. Nested highlight+bold (`==**aa**==`) resolves cleanly without trapping
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '====');
      editor.commands.setTextSelection(3);
      typeViaTextInput(editor, '****');
      editor.commands.setTextSelection(5);
      typeViaTextInput(editor, 'aa');
      expect(editor.getHTML()).not.toContain('<mark>');
      expect(editor.getHTML()).not.toContain('<strong>');
      editor.commands.setTextSelection(11); // past ==**aa**==|
      expect(editor.getHTML()).toContain('<strong><mark>aa</mark></strong>');
      typeViaTextInput(editor, ' ok');
      expect(editor.getHTML()).toContain('<strong><mark>aa</mark></strong> ok');

      // 7. Escaped delimiters stay literal even on Enter or leaving paragraph
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: '\\**not bold** \\`not code\\` \\$x\\$' }],
          },
          { type: 'paragraph', content: [{ type: 'text', text: 'next' }] },
        ],
      });
      editor.commands.setTextSelection(4);
      editor.commands.setTextSelection(editor.state.doc.content.size - 2);
      expect(editor.getHTML()).not.toContain('<strong>');
      expect(editor.getHTML()).not.toContain('<code>');
      expect(editor.getHTML()).not.toContain('inline-math');

      // 8. Block fences & mathBlock Enter still work untouched
      editor.commands.setContent({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '$$E=mc^2$$' }] }],
      });
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      expect(pressKey(editor, 'Enter')).toBe(true);
      expect(editor.getJSON().content?.[0]?.type).toBe('mathBlock');
    } finally {
      destroy();
    }
  });
});

function createMountedTyporaEditor(initialProps: {
  markdown: string;
  docKey?: string;
  documentPath?: string | null;
  isVisible?: boolean;
  preferences?: Partial<typeof DEFAULT_PREFERENCES>;
  findState?: FindState;
  onChange?: (md: string) => void;
  onOpenLink?: (href: string) => void | Promise<void>;
  onNotify?: (type: 'success' | 'info' | 'warning' | 'error', message: string) => void;
  onFindMatchesChange?: (total: number, current: number) => void;
}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  const editorRef = createRef<TyporaEditorRef>();
  const onChange = initialProps.onChange ?? vi.fn();

  const renderWith = (nextProps: Partial<typeof initialProps> = {}) => {
    const merged = { ...initialProps, ...nextProps };
    act(() => {
      root.render(
        <TyporaEditor
          ref={editorRef}
          markdown={merged.markdown}
          docKey={merged.docKey ?? 'doc-1'}
          documentPath={merged.documentPath ?? null}
          isVisible={merged.isVisible ?? true}
          preferences={{ ...DEFAULT_PREFERENCES, ...merged.preferences }}
          onChange={merged.onChange ?? onChange}
          onOpenLink={merged.onOpenLink}
          onNotify={merged.onNotify}
          findState={merged.findState}
          onFindMatchesChange={merged.onFindMatchesChange}
        />
      );
    });
  };

  renderWith();

  return {
    host,
    editorRef,
    onChange,
    renderWith,
    destroy: () => {
      act(() => {
        root.unmount();
      });
      host.remove();
    },
  };
}

function createClipboardPasteEvent(textPlain: string, textHtml = ''): ClipboardEvent {
  const ev = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(ev, 'clipboardData', {
    value: {
      files: [],
      getData: (type: string) => {
        if (type === 'text/plain') return textPlain;
        if (type === 'text/html') return textHtml;
        return '';
      },
    },
  });
  return ev;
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

describe('TyporaEditor QA audit fixes & optimizations', () => {
  it('never emits false onChange/isDirty on mount, docKey switches, or isVisible toggles even for docs ending in TOC/table/list/diagram/math', () => {
    const onChange = vi.fn();
    const docs = [
      '# Title\n\n[TOC]\n',
      '| A | B |\n| --- | --- |\n| 1 | 2 |\n',
      '- item 1\n  - nested\n',
      '```mermaid\nflowchart TD\nA --> B\n```\n',
      '$$\nE = mc^2\n$$\n',
    ];

    const mounted = createMountedTyporaEditor({
      markdown: docs[0],
      docKey: 'doc-0',
      onChange,
    });

    try {
      expect(onChange).not.toHaveBeenCalled();

      for (let i = 1; i < docs.length; i += 1) {
        mounted.renderWith({ markdown: docs[i], docKey: `doc-${i}` });
      }
      expect(onChange).not.toHaveBeenCalled();

      // Toggle isVisible false -> true
      mounted.renderWith({
        markdown: docs[0],
        docKey: 'doc-0',
        isVisible: false,
      });
      mounted.renderWith({
        markdown: docs[0],
        docKey: 'doc-0',
        isVisible: true,
      });
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      mounted.destroy();
    }
  });

  it('resets undo history when switching docKey so Ctrl+Z never undoes into a previous document across Ctrl+/ toggles', async () => {
    let latestMd = '# Doc One\n\nContent One';
    const mounted = createMountedTyporaEditor({
      markdown: latestMd,
      docKey: 'doc-1',
      isVisible: true,
      onChange: (md) => {
        latestMd = md;
      },
    });

    try {
      // Switch to doc-2 (docChangedExternally = true)
      latestMd = 'Clean Document Two';
      mounted.renderWith({
        markdown: latestMd,
        docKey: 'doc-2',
        isVisible: true,
      });

      const pm = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      expect(pm.textContent).toBe('Clean Document Two');

      await withRangeRectPolyfill(async () => {
        // Edit immediately (within ProseMirror's 500ms newGroupDelay)
        await act(async () => {
          pm.dispatchEvent(createClipboardPasteEvent('- UNDO_TEST'));
          await Promise.resolve();
        });
        expect(latestMd).toContain('UNDO_TEST');

        // Toggle isVisible false -> true (Ctrl+/ -> Ctrl+/)
        mounted.renderWith({
          markdown: latestMd,
          docKey: 'doc-2',
          isVisible: false,
        });
        mounted.renderWith({
          markdown: latestMd,
          docKey: 'doc-2',
          isVisible: true,
        });

        // Undo must revert ONLY the doc-2 edit and never revert doc-2 back to doc-1 or ""
        await act(async () => {
          mounted.editorRef.current?.applyMenuAction('undo');
          await Promise.resolve();
        });
        expect(pm.textContent).toBe('Clean Document Two');

        // Second undo must stay at Clean Document Two (empty history boundary)
        await act(async () => {
          mounted.editorRef.current?.applyMenuAction('undo');
          await Promise.resolve();
        });
        expect(pm.textContent).toBe('Clean Document Two');
      });
    } finally {
      mounted.destroy();
    }
  });

  it('preserves per-docKey scrollTop across docKey switches and isVisible transitions via requestAnimationFrame', async () => {
    const mounted = createMountedTyporaEditor({
      markdown: '# Doc 1\n\nParagraph 1',
      docKey: 'doc-1',
      isVisible: true,
    });

    try {
      const scrollEl = mounted.host.querySelector<HTMLDivElement>(
        '.typora-editor-scroll'
      )!;
      expect(scrollEl).not.toBeNull();

      // Scroll doc-1 to 350
      act(() => {
        scrollEl.scrollTop = 350;
        scrollEl.dispatchEvent(new Event('scroll'));
      });

      // Switch to untouched doc-2 -> resets scrollTop to 0
      mounted.renderWith({
        markdown: '# Doc 2\n\nParagraph 2',
        docKey: 'doc-2',
        isVisible: true,
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(scrollEl.scrollTop).toBe(0);

      // Scroll doc-2 to 120
      act(() => {
        scrollEl.scrollTop = 120;
        scrollEl.dispatchEvent(new Event('scroll'));
      });

      // Switch back to doc-1 -> restores 350
      mounted.renderWith({
        markdown: '# Doc 1\n\nParagraph 1',
        docKey: 'doc-1',
        isVisible: true,
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(scrollEl.scrollTop).toBe(350);

      // Hide (Source mode) and show again (WYSIWYG) -> restores 350
      mounted.renderWith({
        markdown: '# Doc 1\n\nParagraph 1',
        docKey: 'doc-1',
        isVisible: false,
      });
      act(() => {
        scrollEl.scrollTop = 0;
      });
      mounted.renderWith({
        markdown: '# Doc 1\n\nParagraph 1',
        docKey: 'doc-1',
        isVisible: true,
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(scrollEl.scrollTop).toBe(350);
    } finally {
      mounted.destroy();
    }
  });

  it('pastes raw Markdown as rich blocks while leaving single-line plain text and codeBlock pastes natural', async () => {
    expect(shouldParseAsMarkdownPaste('plain text')).toBe(false);
    expect(shouldParseAsMarkdownPaste('**bold**')).toBe(false);
    expect(shouldParseAsMarkdownPaste('# Heading')).toBe(true);
    expect(shouldParseAsMarkdownPaste('```mermaid\nflowchart TD\n```')).toBe(true);
    expect(shouldParseAsMarkdownPaste('$$E=mc^2$$')).toBe(true);
    expect(shouldParseAsMarkdownPaste('| A | B |\n| --- | --- |')).toBe(true);
    expect(shouldParseAsMarkdownPaste('> Quote')).toBe(true);
    expect(shouldParseAsMarkdownPaste('- Item')).toBe(true);
    expect(shouldParseAsMarkdownPaste('1. Item')).toBe(true);
    expect(shouldParseAsMarkdownPaste('[TOC]')).toBe(true);
    expect(shouldParseAsMarkdownPaste('---')).toBe(true);
    expect(shouldParseAsMarkdownPaste('Line 1\nLine 2 **bold**')).toBe(true);

    const onChange = vi.fn();
    const mounted = createMountedTyporaEditor({
      markdown: '',
      docKey: 'paste-doc',
      onChange,
    });

    try {
      const pm = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      const mdPayload = [
        '# Pasted Heading',
        '',
        '- List A',
        '- List B',
        '',
        '| Col1 | Col2 |',
        '| --- | --- |',
        '| V1 | V2 |',
        '',
        '```mermaid',
        'flowchart TD',
        '  A --> B',
        '```',
        '',
        '$$E=mc^2$$',
      ].join('\n');

      await act(async () => {
        pm.dispatchEvent(createClipboardPasteEvent(mdPayload));
        await Promise.resolve();
      });

      expect(pm.querySelector('h1')?.textContent).toBe('Pasted Heading');
      expect(pm.querySelectorAll('ul li')).toHaveLength(2);
      expect(pm.querySelector('table')).not.toBeNull();
      expect(pm.querySelector('.diagram-block')).not.toBeNull();
      expect(pm.querySelector('.math-block')).not.toBeNull();
      expect(onChange).toHaveBeenCalled();

      // Pasting ProseMirror HTML (data-pm-slice) must NOT be intercepted
      await withRangeRectPolyfill(async () => {
        const pmSliceEvent = createClipboardPasteEvent(
          '# Not Intercepted',
          '<div data-pm-slice="1 1 []"><p>Rich</p></div>'
        );
        await act(async () => {
          pm.dispatchEvent(pmSliceEvent);
          await Promise.resolve();
        });
        // ProseMirror parsed the HTML <p>Rich</p> instead of Markdown heading
        expect(pm.querySelectorAll('h1')).toHaveLength(1);
        expect(pm.textContent).toContain('Rich');
      });
    } finally {
      mounted.destroy();
    }

    // Pasting inside codeBlock must NOT parse Markdown as rich blocks
    const { editor, el, destroy } = createLiveEditor('```ts\nconst a = 1;\n```');
    try {
      editor.commands.setTextSelection(editor.state.doc.content.size - 2);
      const pasteIntoCode = createClipboardPasteEvent('# Literal Heading\n- item');
      const handled = handleTyporaTextPaste(editor, editor.view, pasteIntoCode);
      expect(handled).toBe(false);
      expect(el.querySelector('h1')).toBeNull();
    } finally {
      destroy();
    }
  });

  it('exits tables cleanly with Mod-Enter to a paragraph right below the table', () => {
    const { editor, destroy } = createLiveEditor(
      '| Name | Value |\n| --- | --- |\n| flag | true |\n\n# Next Heading'
    );
    try {
      // Place cursor inside first table cell ("Name")
      editor.commands.setTextSelection(4);
      expect(editor.isActive('table')).toBe(true);

      const handled = pressKey(editor, 'Enter', { ctrlKey: true });
      expect(handled).toBe(true);
      expect(editor.isActive('table')).toBe(false);
      expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');

      const docJson = editor.getJSON();
      expect(docJson.content?.slice(0, 3).map((n) => n.type)).toEqual([
        'table',
        'paragraph',
        'heading',
      ]);
      // Cursor must be in the paragraph immediately following the table (child index 1)
      expect(editor.state.selection.$from.before(1)).toBe(
        editor.state.doc.child(0).nodeSize
      );

      // Also works when table is at the very end of the document
      editor.commands.setContent(
        markdownToDoc('| A | B |\n| --- | --- |\n| 1 | 2 |')
      );
      editor.commands.setTextSelection(4);
      expect(pressKey(editor, 'Enter', { ctrlKey: true })).toBe(true);
      expect(editor.isActive('table')).toBe(false);
      expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    } finally {
      destroy();
    }
  });

  it('finds matches inside atom blocks and expands $1..$9 and $$ regex replacements in replaceCurrent and replaceAll', () => {
    expect(
      expandRegexReplacement('bar-$1-$$', /foo-(\d+)/.exec('foo-42')!)
    ).toBe('bar-42-$');

    const richDoc = markdownToDoc(
      [
        '---',
        'title: Demo Spec',
        '---',
        '',
        'Inline $E = mc^2$ formula and item-10 and item-20.',
        '',
        '```mermaid',
        'flowchart TD',
        '  A --> B',
        '```',
        '',
        '$$',
        'x^2 + y^2',
        '$$',
      ].join('\n')
    );

    const { editor, destroy } = createLiveEditor('');
    try {
      editor.commands.setContent(richDoc);

      const mermaidMatches = findMatchesInDoc(editor.state.doc, {
        isOpen: true,
        showReplace: false,
        query: 'flowchart',
        replaceText: '',
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
        currentMatch: 0,
        totalMatches: 0,
      });
      expect(mermaidMatches).toHaveLength(1);
      expect(mermaidMatches[0].kind).toBe('atom');
      expect(mermaidMatches[0].attrName).toBe('code');

      const inlineMathMatches = findMatchesInDoc(editor.state.doc, {
        isOpen: true,
        showReplace: false,
        query: 'mc^2',
        replaceText: '',
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
        currentMatch: 0,
        totalMatches: 0,
      });
      expect(inlineMathMatches).toHaveLength(1);
      expect(inlineMathMatches[0].attrName).toBe('latex');

      const blockMathMatches = findMatchesInDoc(editor.state.doc, {
        isOpen: true,
        showReplace: false,
        query: 'y^2',
        replaceText: '',
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
        currentMatch: 0,
        totalMatches: 0,
      });
      expect(blockMathMatches).toHaveLength(1);

      const fmMatches = findMatchesInDoc(editor.state.doc, {
        isOpen: true,
        showReplace: false,
        query: 'Demo',
        replaceText: '',
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
        currentMatch: 0,
        totalMatches: 0,
      });
      expect(fmMatches).toHaveLength(1);
      expect(fmMatches[0].attrName).toBe('value');
    } finally {
      destroy();
    }

    // Full component Find & Replace (regex $1/$$ + atom highlight)
    let latestMd = 'item-10 and item-20 and item-30\n\n```mermaid\nflowchart TD\n  A --> B\n```';
    const onFindMatchesChange = vi.fn();
    const mounted = createMountedTyporaEditor({
      markdown: latestMd,
      docKey: 'find-doc',
      onChange: (md) => {
        latestMd = md;
      },
      onFindMatchesChange,
      findState: {
        isOpen: true,
        showReplace: true,
        query: 'item-(\\d+)',
        replaceText: 'ref-$1-$$',
        caseSensitive: false,
        wholeWord: false,
        useRegex: true,
        currentMatch: 0,
        totalMatches: 0,
      },
    });

    try {
      expect(onFindMatchesChange).toHaveBeenCalledWith(3, 1);

      act(() => {
        mounted.editorRef.current?.replaceCurrent?.();
      });
      expect(latestMd).toContain('ref-10-$ and item-20 and item-30');

      // Re-render with updated markdown and replaceAll
      mounted.renderWith({ markdown: latestMd });
      act(() => {
        mounted.editorRef.current?.replaceAll?.();
      });
      expect(latestMd).toContain('ref-10-$ and ref-20-$ and ref-30-$');

      // Search atom block "flowchart"
      mounted.renderWith({
        markdown: latestMd,
        findState: {
          isOpen: true,
          showReplace: false,
          query: 'flowchart',
          replaceText: '',
          caseSensitive: false,
          wholeWord: false,
          useRegex: false,
          currentMatch: 0,
          totalMatches: 0,
        },
      });
      expect(onFindMatchesChange).toHaveBeenLastCalledWith(1, 1);

      act(() => {
        mounted.editorRef.current?.findNext?.();
      });
      expect(
        mounted.host.querySelector('.typora-find-node-match-active')
      ).not.toBeNull();
    } finally {
      mounted.destroy();
    }
  });

  it('supports clicking image to resize presets, inline alt/src edit, drag-to-resize, and delete', async () => {
    let latestMd = '![old alt](https://example.com/pic.png)';
    const mounted = createMountedTyporaEditor({
      markdown: latestMd,
      docKey: 'img-ux-doc',
      onChange: (md) => {
        latestMd = md;
      },
    });

    try {
      await act(async () => {
        await Promise.resolve();
      });
      const img = mounted.host.querySelector<HTMLImageElement>('img.typora-image')!;
      expect(img).not.toBeNull();

      // Click image to reveal floating action bar & resize handle
      await act(async () => {
        img.click();
        await Promise.resolve();
      });

      const toolbar = mounted.host.querySelector('.typora-image-toolbar');
      expect(toolbar).not.toBeNull();
      const resizeHandle = mounted.host.querySelector<HTMLElement>(
        '[data-testid="image-resize-handle"]'
      )!;
      expect(resizeHandle).not.toBeNull();

      // Click 50% width preset
      const preset50 = mounted.host.querySelector<HTMLButtonElement>(
        '[data-width-preset="50%"]'
      )!;
      await act(async () => {
        preset50.click();
        await Promise.resolve();
      });
      expect(latestMd).toContain('width="50%"');

      // Drag resize handle +100px
      await act(async () => {
        Object.defineProperty(img, 'getBoundingClientRect', {
          value: () => ({ width: 200, height: 100, top: 0, left: 0, right: 200, bottom: 100 }),
          configurable: true,
        });
        resizeHandle.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, clientX: 200 })
        );
        window.dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, clientX: 300 })
        );
        window.dispatchEvent(
          new MouseEvent('mouseup', { bubbles: true, clientX: 300 })
        );
        await Promise.resolve();
      });
      expect(latestMd).toContain('width="300px"');

      // Open inline alt/src edit popover and update
      const editBtn = mounted.host.querySelector<HTMLButtonElement>(
        '.typora-image-toolbar button[aria-label*="Edit"], .typora-image-toolbar button[aria-label*="编辑"]'
      )!;
      await act(async () => {
        editBtn.click();
        await Promise.resolve();
      });
      const srcInput = mounted.host.querySelector<HTMLInputElement>(
        '[data-testid="image-src-input"]'
      )!;
      const altInput = mounted.host.querySelector<HTMLInputElement>(
        '[data-testid="image-alt-input"]'
      )!;
      expect(srcInput).not.toBeNull();
      expect(altInput).not.toBeNull();

      const setNativeValue = (input: HTMLInputElement, val: string) => {
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value'
        )?.set;
        setter?.call(input, val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };

      await act(async () => {
        setNativeValue(srcInput, 'https://example.com/updated.png');
        setNativeValue(altInput, 'new alt');
        await Promise.resolve();
      });
      await act(async () => {
        srcInput.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
        await Promise.resolve();
      });
      expect(latestMd).toContain('src="https://example.com/updated.png"');
      expect(latestMd).toContain('alt="new alt"');

      // Delete image via toolbar button
      const deleteBtn = mounted.host.querySelector<HTMLButtonElement>(
        '.typora-image-toolbar button.danger'
      )!;
      await act(async () => {
        deleteBtn.click();
        await Promise.resolve();
      });
      expect(mounted.host.querySelector('img.typora-image')).toBeNull();
    } finally {
      mounted.destroy();
    }
  });

  it('focuses or appends a trailing paragraph when clicking empty bottom padding below a trailing DiagramBlock', () => {
    const onChange = vi.fn();
    const mounted = createMountedTyporaEditor({
      markdown: '```mermaid\nflowchart TD\nA --> B\n```',
      docKey: 'bottom-click-doc',
      onChange,
    });

    try {
      const contentEl = mounted.host.querySelector<HTMLElement>('.typora-content')!;
      const pmEl = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      const diagramEl = pmEl.firstElementChild as HTMLElement;
      expect(diagramEl).not.toBeNull();

      Object.defineProperty(diagramEl, 'getBoundingClientRect', {
        value: () => ({ top: 20, bottom: 260, height: 240, left: 0, right: 600, width: 600 }),
        configurable: true,
      });

      act(() => {
        contentEl.dispatchEvent(
          new MouseEvent('click', { bubbles: true, clientY: 290 })
        );
      });

      // Clicking bottom padding on a clean doc must NOT mark dirty
      expect(onChange).not.toHaveBeenCalled();

      // Trailing paragraph exists and is focused / ready for typing
      const paragraphs = pmEl.querySelectorAll('p');
      expect(paragraphs.length).toBeGreaterThanOrEqual(1);
    } finally {
      mounted.destroy();
    }
  });

  it('ensures table-layout: auto and WCAG AA >= 4.5:1 contrast for code comments and line numbers across all 6 themes', () => {
    const themesCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/themes.css'),
      'utf8'
    );
    const editorCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/editor.css'),
      'utf8'
    );

    expect(editorCss).toContain('table-layout: auto;');
    expect(editorCss).toContain('min-width: 64px;');
    expect(editorCss).toContain('max-width: 560px;');
    expect(editorCss).toContain('opacity: 0.88;');

    const hexToRgb = (hex: string): [number, number, number] => {
      const clean = hex.replace('#', '');
      return [
        Number.parseInt(clean.slice(0, 2), 16),
        Number.parseInt(clean.slice(2, 4), 16),
        Number.parseInt(clean.slice(4, 6), 16),
      ];
    };
    const relLum = (rgb: [number, number, number]) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (c1: [number, number, number], c2: [number, number, number]) => {
      const l1 = relLum(c1);
      const l2 = relLum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const blend = (
      fg: [number, number, number],
      bg: [number, number, number],
      alpha: number
    ): [number, number, number] => [
      fg[0] * alpha + bg[0] * (1 - alpha),
      fg[1] * alpha + bg[1] * (1 - alpha),
      fg[2] * alpha + bg[2] * (1 - alpha),
    ];

    for (const theme of ['github', 'newsprint', 'night', 'pixyll', 'whitey', 'gothic']) {
      const blockMatch = themesCss.match(
        new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`)
      );
      expect(blockMatch, `Theme block missing for ${theme}`).not.toBeNull();
      const body = blockMatch![1];
      const codeBgHex = body.match(/--doc-code-bg:\s*(#[0-9a-fA-F]{6})/)?.[1];
      const commentHex = body.match(/--hljs-comment:\s*(#[0-9a-fA-F]{6})/)?.[1];
      expect(codeBgHex).toBeTruthy();
      expect(commentHex).toBeTruthy();

      const bgRgb = hexToRgb(codeBgHex!);
      const commentRgb = hexToRgb(commentHex!);
      const commentRatio = contrast(commentRgb, bgRgb);
      const lineNumRatio = contrast(blend(commentRgb, bgRgb, 0.88), bgRgb);

      expect(commentRatio, `${theme} --hljs-comment contrast`).toBeGreaterThanOrEqual(4.5);
      expect(lineNumRatio, `${theme} .code-line-numbers contrast`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('renders .code-actions and .code-lang-pill inside the code block box and shows them only after click', async () => {
    let latestMd = 'Intro paragraph\n\n```shell\necho "hello"\n```';
    const onNotify = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const mounted = createMountedTyporaEditor({
      markdown: latestMd,
      docKey: 'codeblock-layout-doc',
      onChange: (md) => {
        latestMd = md;
      },
      onNotify,
    });

    try {
      await act(async () => {
        await Promise.resolve();
      });

      const wrapper = mounted.host.querySelector<HTMLElement>('.code-block-wrapper')!;
      expect(wrapper).not.toBeNull();
      expect(wrapper.classList.contains('is-active')).toBe(false);
      expect(wrapper.classList.contains('is-picker-open')).toBe(false);

      const surface = wrapper.querySelector<HTMLElement>(':scope > .code-block-surface')!;
      expect(surface).not.toBeNull();
      expect(surface.querySelector('.code-line-numbers')).not.toBeNull();
      expect(surface.querySelector('pre > code')).not.toBeNull();

      // .code-actions and .code-lang-pill sit visually inside the box while staying outside .code-block-surface DOM so overflow:hidden never clips the language dropdown
      const codeActions = wrapper.querySelector<HTMLElement>(':scope > .code-actions')!;
      expect(codeActions).not.toBeNull();
      expect(surface.querySelector('.code-actions')).toBeNull();
      expect(codeActions.getAttribute('aria-hidden')).toBe('true');

      const lineToggleBtn = codeActions.querySelector<HTMLButtonElement>('.code-line-toggle-btn')!;
      const copyBtn = codeActions.querySelector<HTMLButtonElement>('.code-copy-btn')!;
      expect(lineToggleBtn).not.toBeNull();
      expect(copyBtn).not.toBeNull();
      expect(lineToggleBtn.textContent?.trim()).toBe('行号');
      expect(copyBtn.textContent?.trim()).toBe('复制');
      expect(lineToggleBtn.getAttribute('tabindex')).toBe('-1');
      expect(copyBtn.getAttribute('tabindex')).toBe('-1');

      const langPill = wrapper.querySelector<HTMLElement>(':scope > .code-lang-pill')!;
      expect(langPill).not.toBeNull();
      expect(surface.querySelector('.code-lang-pill')).toBeNull();

      const langBtn = langPill.querySelector<HTMLButtonElement>('button.code-lang-select')!;
      expect(langBtn).not.toBeNull();
      expect(langBtn.textContent?.trim()).toBe('shell');
      expect(langBtn.getAttribute('aria-expanded')).toBe('false');
      expect(langBtn.getAttribute('tabindex')).toBe('-1');

      // Moving mouse over the code block must NOT activate .code-actions or .code-lang-pill
      await act(async () => {
        wrapper.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        wrapper.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-active')).toBe(false);
      expect(wrapper.classList.contains('is-picker-open')).toBe(false);
      expect(codeActions.getAttribute('aria-hidden')).toBe('true');

      // Clicking inside the code block activates it -> .code-actions and .code-lang-pill become active
      await act(async () => {
        surface.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-active')).toBe(true);
      expect(codeActions.getAttribute('aria-hidden')).toBe('false');
      expect(lineToggleBtn.getAttribute('tabindex')).toBe('0');
      expect(copyBtn.getAttribute('tabindex')).toBe('0');
      expect(langBtn.getAttribute('tabindex')).toBe('0');

      // Top-right line-number button toggles line numbers and keeps code block active
      expect(wrapper.getAttribute('data-line-numbers')).toBe('true');
      await act(async () => {
        lineToggleBtn.click();
        await Promise.resolve();
      });
      expect(wrapper.getAttribute('data-line-numbers')).toBe('false');
      expect(surface.querySelector('.code-line-numbers')).toBeNull();
      expect(wrapper.classList.contains('is-active')).toBe(true);

      await act(async () => {
        lineToggleBtn.click();
        await Promise.resolve();
      });
      expect(wrapper.getAttribute('data-line-numbers')).toBe('true');
      expect(surface.querySelector('.code-line-numbers')).not.toBeNull();

      // Top-right copy button copies code content and keeps code block active
      await act(async () => {
        copyBtn.click();
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledWith('echo "hello"');
      expect(onNotify).toHaveBeenCalledWith('success', '已复制到剪贴板');
      expect(copyBtn.textContent?.trim()).toBe('已复制');
      expect(wrapper.classList.contains('is-active')).toBe(true);

      // Export strips .code-actions, .code-copy-btn, and .code-lang-pill
      const exportedHtml = mounted.editorRef.current!.getExportBodyHtml();
      expect(exportedHtml).not.toContain('code-actions');
      expect(exportedHtml).not.toContain('code-copy-btn');
      expect(exportedHtml).not.toContain('code-lang-pill');

      // Open language picker -> adds .is-picker-open on wrapper and opens .menu-dropdown
      await act(async () => {
        langBtn.click();
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-picker-open')).toBe(true);
      expect(langBtn.getAttribute('aria-expanded')).toBe('true');

      const dropdown = langPill.querySelector<HTMLElement>('.menu-dropdown')!;
      expect(dropdown).not.toBeNull();
      expect(dropdown.getAttribute('data-placement')).toBe('down');
      expect(dropdown.style.top).toBe('calc(100% + 4px)');

      // Close and simulate bottom-edge viewport constraint -> opens upward cleanly
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-picker-open')).toBe(false);

      const scrollEl = mounted.host.querySelector<HTMLElement>('.typora-editor-scroll')!;
      Object.defineProperty(scrollEl, 'getBoundingClientRect', {
        value: () => ({ top: 40, bottom: 800, height: 760, left: 0, right: 1200, width: 1200 }),
        configurable: true,
      });
      Object.defineProperty(langPill, 'getBoundingClientRect', {
        value: () => ({ top: 740, bottom: 762, height: 22, left: 800, right: 880, width: 80 }),
        configurable: true,
      });

      await act(async () => {
        langBtn.click();
        await Promise.resolve();
      });
      const upwardDropdown = langPill.querySelector<HTMLElement>('.menu-dropdown')!;
      expect(upwardDropdown.getAttribute('data-placement')).toBe('up');
      expect(upwardDropdown.style.bottom).toBe('calc(100% + 4px)');

      // Select python from dropdown -> updates code block language and clears .is-picker-open
      const pythonBtn = Array.from(
        upwardDropdown.querySelectorAll<HTMLButtonElement>('.menu-dropdown-item')
      ).find((el) => el.textContent?.trim() === 'python')!;
      expect(pythonBtn).toBeDefined();

      await act(async () => {
        pythonBtn.click();
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-picker-open')).toBe(false);
      expect(langBtn.textContent?.trim()).toBe('python');
      expect(latestMd).toContain('```python');

      // Blurring editor hides both .code-actions and .code-lang-pill
      const pmEl = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      await act(async () => {
        pmEl.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-active')).toBe(false);
      expect(codeActions.getAttribute('aria-hidden')).toBe('true');

      // Verify CSS layout, padding, inside-box click-only visibility for .code-actions & .code-lang-pill, and print rules
      const editorCss = fs
        .readFileSync(path.resolve(process.cwd(), 'src/styles/editor.css'), 'utf8')
        .replace(/\r\n/g, '\n');
      const printCss = fs
        .readFileSync(path.resolve(process.cwd(), 'src/styles/print.css'), 'utf8')
        .replace(/\r\n/g, '\n');

      expect(editorCss).toContain('.code-block-surface {');
      expect(editorCss).toContain('padding: 12px 16px;');
      expect(editorCss).toContain('padding: 12px 10px 12px 12px;');
      expect(editorCss).not.toContain('14px 16px 34px');
      expect(editorCss).not.toContain('14px 10px 34px 12px');
      expect(editorCss).toContain(
        '.code-actions {\n  position: absolute;\n  top: 8px;\n  right: 10px;'
      );
      expect(editorCss).toContain(
        '.code-lang-pill,\n.code-block-lang {\n  position: absolute;\n  right: 10px;\n  bottom: 10px;'
      );
      expect(editorCss).toContain(
        '.code-block-wrapper.is-picker-open .code-lang-pill {\n  z-index: 20;\n}'
      );
      expect(editorCss).toContain('padding-bottom: 40px;');
      expect(editorCss).not.toContain('.code-actions::before');
      expect(editorCss).not.toContain('.code-lang-pill::before');
      expect(editorCss).not.toContain('.code-block-wrapper:hover .code-actions');
      expect(editorCss).not.toContain('.code-block-wrapper:hover .code-lang-pill');
      expect(editorCss).toContain(
        '.code-block-wrapper.is-active .code-actions,\n.code-block-wrapper.is-picker-open .code-actions,\n.code-block-wrapper.ProseMirror-selectednode .code-actions {\n  opacity: 1;\n  pointer-events: auto;\n}'
      );
      expect(editorCss).toContain(
        '.code-block-wrapper.is-active .code-lang-pill,\n.code-block-wrapper.is-picker-open .code-lang-pill,\n.code-block-wrapper.ProseMirror-selectednode .code-lang-pill {\n  opacity: 1;\n  pointer-events: auto;\n}'
      );
      expect(printCss).toContain('.code-block-surface {');
      expect(printCss).toContain('.code-actions,');
      expect(printCss).toContain('.code-lang-pill,');
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        configurable: true,
      });
      mounted.destroy();
    }
  });

  it('switches active state cleanly between CodeBlock, DiagramBlock, and paragraphs on click', async () => {
    const mounted = createMountedTyporaEditor({
      markdown: 'Intro paragraph\n\n```ts\nconst x = 1;\n```\n\n```mermaid\nflowchart TD\nA --> B\n```',
      docKey: 'code-diagram-focus-doc',
    });

    try {
      await act(async () => {
        await Promise.resolve();
      });

      const codeWrapper = mounted.host.querySelector<HTMLElement>('.code-block-wrapper')!;
      const codeSurface = codeWrapper.querySelector<HTMLElement>(':scope > .code-block-surface')!;
      const diagramBlock = mounted.host.querySelector<HTMLElement>('.diagram-block')!;
      const diagramStage = diagramBlock.querySelector<HTMLElement>('.diagram-svg-stage')!;
      const firstPara = mounted.host.querySelector<HTMLElement>('.ProseMirror > p')!;

      expect(codeWrapper.classList.contains('is-active')).toBe(false);
      expect(diagramBlock.getAttribute('data-actions-visible')).toBe('false');

      // Click code block -> code actions visible, diagram actions hidden
      await act(async () => {
        codeSurface.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
        await Promise.resolve();
      });
      expect(codeWrapper.classList.contains('is-active')).toBe(true);
      expect(diagramBlock.getAttribute('data-actions-visible')).toBe('false');

      // Click diagram stage -> code block blurs/deactivates, diagram actions become visible
      await act(async () => {
        diagramStage.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        diagramStage.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        await Promise.resolve();
      });
      expect(codeWrapper.classList.contains('is-active')).toBe(false);
      expect(diagramBlock.getAttribute('data-actions-visible')).toBe('true');

      // Click outside paragraph -> diagram actions hide again
      await act(async () => {
        firstPara.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
        firstPara.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        await Promise.resolve();
      });
      expect(diagramBlock.getAttribute('data-actions-visible')).toBe('false');
    } finally {
      mounted.destroy();
    }
  });

  it('opens Typora-style right-click context menu on code block for copy, line numbers, indent, language, and delete', async () => {
    let latestMd = '```shell\necho "hello"\necho "world"\n```';
    const onNotify = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const readText = vi.fn().mockResolvedValue('# pasted');
    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText },
      configurable: true,
    });

    const mounted = createMountedTyporaEditor({
      markdown: latestMd,
      docKey: 'codeblock-context-menu-doc',
      onChange: (md) => {
        latestMd = md;
      },
      onNotify,
    });

    try {
      await act(async () => {
        await Promise.resolve();
      });

      const wrapper = mounted.host.querySelector<HTMLElement>('.code-block-wrapper')!;
      const surface = wrapper.querySelector<HTMLElement>(':scope > .code-block-surface')!;

      const openContextMenu = async () => {
        await act(async () => {
          surface.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              clientX: 180,
              clientY: 160,
            })
          );
          await Promise.resolve();
        });
        return document.body.querySelector<HTMLElement>('.code-context-menu')!;
      };

      // 1. Copy code block content
      let menu = await openContextMenu();
      expect(menu).not.toBeNull();
      const copyContentBtn = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((b) => b.textContent?.includes('复制代码块内容'))!;
      expect(copyContentBtn).toBeDefined();

      await act(async () => {
        copyContentBtn.click();
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledWith('echo "hello"\necho "world"');
      expect(onNotify).toHaveBeenCalledWith('success', '已复制到剪贴板');
      expect(document.body.querySelector('.code-context-menu')).toBeNull();

      // 2. Copy as Markdown
      menu = await openContextMenu();
      const copyMdBtn = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((b) => b.textContent?.includes('复制为 Markdown'))!;
      await act(async () => {
        copyMdBtn.click();
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenLastCalledWith('```shell\necho "hello"\necho "world"\n```');

      // 3. Toggle line numbers via right-click menu
      menu = await openContextMenu();
      const lineNumItem = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')
      ).find((b) => b.textContent?.includes('显示行号'))!;
      expect(lineNumItem.getAttribute('aria-checked')).toBe('true');

      await act(async () => {
        lineNumItem.click();
        await Promise.resolve();
      });
      expect(wrapper.getAttribute('data-line-numbers')).toBe('false');
      expect(surface.querySelector('.code-line-numbers')).toBeNull();

      // Toggle line numbers back on
      menu = await openContextMenu();
      const lineNumItem2 = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')
      ).find((b) => b.textContent?.includes('显示行号'))!;
      expect(lineNumItem2.getAttribute('aria-checked')).toBe('false');
      await act(async () => {
        lineNumItem2.click();
        await Promise.resolve();
      });
      expect(wrapper.getAttribute('data-line-numbers')).toBe('true');
      expect(surface.querySelector('.code-line-numbers')).not.toBeNull();

      // 4. Indent and Outdent current line via context menu
      menu = await openContextMenu();
      const indentBtn = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((b) => b.textContent?.includes('增加缩进'))!;
      await act(async () => {
        indentBtn.click();
        await Promise.resolve();
      });
      expect(latestMd).toContain('  echo "hello"');

      menu = await openContextMenu();
      const outdentBtn = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((b) => b.textContent?.includes('减少缩进'))!;
      await act(async () => {
        outdentBtn.click();
        await Promise.resolve();
      });
      expect(latestMd).toContain('echo "hello"');
      expect(latestMd).not.toContain('  echo "hello"');

      // 5. Open language picker from context menu
      menu = await openContextMenu();
      const langItem = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((b) => b.textContent?.includes('切换代码语言'))!;
      await act(async () => {
        langItem.click();
        await Promise.resolve();
      });
      expect(wrapper.classList.contains('is-picker-open')).toBe(true);
      expect(wrapper.querySelector('.code-lang-pill .menu-dropdown')).not.toBeNull();

      // 6. Escape closes context menu cleanly
      menu = await openContextMenu();
      expect(menu).not.toBeNull();
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await Promise.resolve();
      });
      expect(document.body.querySelector('.code-context-menu')).toBeNull();

      // 7. Delete code block via context menu
      menu = await openContextMenu();
      const deleteBlockBtn = Array.from(
        menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((b) => b.textContent?.includes('删除代码块'))!;
      await act(async () => {
        deleteBlockBtn.click();
        await Promise.resolve();
      });
      expect(mounted.host.querySelector('.code-block-wrapper')).toBeNull();
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        configurable: true,
      });
      mounted.destroy();
    }
  });

  it('keeps math blocks in preview on click, collapses toolbar on outside click only in preview, keeps split/code open on outside click, and omits footer delete/done buttons', async () => {
    const mounted = createMountedTyporaEditor({
      markdown: 'Intro paragraph\n\n$$a^2 + b^2 = c^2$$',
      docKey: 'math-modes-doc',
    });

    try {
      await act(async () => {
        await Promise.resolve();
      });

      const mathBlock = mounted.host.querySelector<HTMLElement>('.math-block')!;
      const firstPara = mounted.host.querySelector<HTMLElement>('.ProseMirror > p')!;
      expect(mathBlock).not.toBeNull();
      expect(mathBlock.getAttribute('data-mode')).toBe('preview');
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('false');
      expect(
        mathBlock.querySelector('.math-toolbar')?.classList.contains('math-toolbar--floating')
      ).toBe(false);
      expect(mathBlock.querySelector('.math-toolbar')?.getAttribute('aria-hidden')).toBe('true');
      expect(mathBlock.querySelector('.math-edit-textarea')).toBeNull();

      const tabButtons = Array.from(
        mathBlock.querySelectorAll<HTMLButtonElement>('.diagram-mode-tabs .diagram-mode-btn')
      );
      expect(tabButtons.map((b) => b.textContent?.trim())).toEqual([
        '仅预览',
        '分栏编辑',
        '编辑源码',
      ]);
      expect(tabButtons[0].getAttribute('tabindex')).toBe('-1');

      // Hovering does NOT show math toolbar
      await act(async () => {
        mathBlock.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        mathBlock.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('false');

      // Single-click stays in preview mode and reveals toolbar
      await act(async () => {
        mathBlock.click();
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('preview');
      expect(mathBlock.getAttribute('data-editing')).toBe('false');
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('true');
      expect(mathBlock.classList.contains('is-active')).toBe(true);
      expect(mathBlock.querySelector('.math-toolbar')?.getAttribute('aria-hidden')).toBe('false');
      expect(tabButtons[0].getAttribute('tabindex')).toBe('0');
      expect(mathBlock.querySelector('.math-edit-textarea')).toBeNull();

      // Clicking outside in preview mode hides toolbar cleanly
      await act(async () => {
        firstPara.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
        firstPara.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('preview');
      expect(mathBlock.classList.contains('is-active')).toBe(false);
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('false');

      // Double-clicking math block enters split mode without separate footer Delete/Done buttons
      await act(async () => {
        mathBlock.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('split');
      expect(mathBlock.getAttribute('data-editing')).toBe('true');
      expect(mathBlock.classList.contains('is-active')).toBe(true);
      expect(mathBlock.querySelector('.code-source-footer-right')).toBeNull();

      const textarea = mathBlock.querySelector<HTMLTextAreaElement>('.math-edit-textarea')!;
      expect(textarea).not.toBeNull();
      expect(document.activeElement).toBe(textarea);
      expect(mathBlock.querySelector('.code-source-cursor-readout')?.textContent).toContain(
        '第 1 行'
      );

      // Clicking formula preview in split mode must preserve editing state & textarea focus
      const renderPane = mathBlock.querySelector<HTMLElement>('.math-block-render')!;
      await act(async () => {
        renderPane.click();
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('split');
      expect(document.activeElement).toBe(textarea);

      // Clicking outside in split mode clears active focus highlight but keeps split editor & toolbar open
      await act(async () => {
        firstPara.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
        firstPara.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('split');
      expect(mathBlock.getAttribute('data-editing')).toBe('true');
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('true');
      expect(mathBlock.classList.contains('is-active')).toBe(false);
      expect(mathBlock.querySelector('.math-edit-textarea')).not.toBeNull();

      // Switch to code-only mode via tab
      const codeTabBtn = tabButtons.find((b) => b.textContent?.includes('编辑源码'))!;
      await act(async () => {
        codeTabBtn.click();
        await new Promise((r) => setTimeout(r, 30));
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('code');
      expect(mathBlock.classList.contains('is-active')).toBe(true);
      expect(mathBlock.querySelector('.math-block-render')).not.toBeNull();
      expect(document.activeElement).toBe(
        mathBlock.querySelector<HTMLTextAreaElement>('.math-edit-textarea')
      );

      // Clicking outside in code mode keeps code mode & toolbar open while clearing .is-active
      await act(async () => {
        firstPara.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
        firstPara.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('code');
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('true');
      expect(mathBlock.classList.contains('is-active')).toBe(false);
      expect(mathBlock.querySelector('.math-edit-textarea')).not.toBeNull();

      // HTML export strips math toolbar & footer and resets code mode back to visible formula
      const exportedHtml = mounted.editorRef.current!.getExportBodyHtml();
      expect(exportedHtml).not.toContain('math-toolbar');
      expect(exportedHtml).not.toContain('math-edit-drawer');
      expect(exportedHtml).not.toContain('code-source-footer');
      expect(exportedHtml).not.toContain('data-mode="code"');
      expect(exportedHtml).toContain('math-block-render');

      // Return to preview mode via tab, then clicking outside hides toolbar
      const previewTabBtn = tabButtons.find((b) => b.textContent?.includes('仅预览'))!;
      await act(async () => {
        previewTabBtn.click();
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('preview');
      expect(mathBlock.querySelector('.math-edit-textarea')).toBeNull();

      await act(async () => {
        firstPara.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
        firstPara.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await Promise.resolve();
      });
      expect(mathBlock.getAttribute('data-mode')).toBe('preview');
      expect(mathBlock.getAttribute('data-toolbar-visible')).toBe('false');

      // Verify CSS inside-box click-only visibility for .math-toolbar and neutral unfocused editing border
      const editorCss = fs
        .readFileSync(path.resolve(process.cwd(), 'src/styles/editor.css'), 'utf8')
        .replace(/\r\n/g, '\n');
      expect(editorCss).not.toContain('.math-toolbar--floating');
      expect(editorCss).not.toContain('.math-block:hover .math-toolbar');
      expect(editorCss).toContain(
        '.math-block[data-toolbar-visible="false"] .math-toolbar {\n  display: none;\n}'
      );
      expect(editorCss).toContain(
        '.math-block.editing {\n  cursor: default;\n  border-color: var(--border-color);'
      );
    } finally {
      mounted.destroy();
    }
  });

  it('does not let focusMode steal focus away from active block source textareas', async () => {
    const mounted = createMountedTyporaEditor({
      markdown: '$$x = 1$$',
      docKey: 'focus-mode-caret-doc',
      preferences: { focusMode: true },
    });

    try {
      await act(async () => {
        await Promise.resolve();
      });

      const mathBlock = mounted.host.querySelector<HTMLElement>('.math-block')!;
      const splitTabBtn = Array.from(
        mathBlock.querySelectorAll<HTMLButtonElement>('.diagram-mode-tabs .diagram-mode-btn')
      ).find((b) => b.textContent?.includes('分栏编辑'))!;
      await act(async () => {
        splitTabBtn.click();
        await new Promise((r) => setTimeout(r, 30));
      });

      const textarea = mathBlock.querySelector<HTMLTextAreaElement>('.math-edit-textarea')!;
      expect(document.activeElement).toBe(textarea);

      // Re-run preferences sync effect while source textarea is actively focused
      mounted.renderWith({ preferences: { focusMode: true, spellcheck: false } });
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.activeElement).toBe(textarea);
    } finally {
      mounted.destroy();
    }
  });

  it('clears dirty state after undoing edits even when opened markdown used non-canonical syntax', async () => {
    const nonCanonicalRaw = '# Title\n* item 1\n* item 2\n\n$$E=mc^2$$';
    let latestMd = nonCanonicalRaw;
    const mounted = createMountedTyporaEditor({
      markdown: nonCanonicalRaw,
      docKey: 'undo-canonical-dirty-doc',
      onChange: (md) => {
        latestMd = md;
      },
    });

    try {
      const { isMarkdownContentDirty } = await import('../../App');
      expect(isMarkdownContentDirty(latestMd, nonCanonicalRaw, { allowCanonicalMatch: true })).toBe(
        false
      );

      const pm = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      await withRangeRectPolyfill(async () => {
        await act(async () => {
          pm.dispatchEvent(createClipboardPasteEvent(' EXTRA'));
          await Promise.resolve();
        });
        expect(latestMd).toContain('EXTRA');
        expect(
          isMarkdownContentDirty(latestMd, nonCanonicalRaw, { allowCanonicalMatch: true })
        ).toBe(true);

        await act(async () => {
          mounted.editorRef.current?.applyMenuAction('undo');
          await Promise.resolve();
        });
        expect(latestMd).not.toContain('EXTRA');
        expect(
          isMarkdownContentDirty(latestMd, nonCanonicalRaw, { allowCanonicalMatch: true })
        ).toBe(false);
      });
    } finally {
      mounted.destroy();
    }
  });

  it('renders heading slug IDs and requires Ctrl/Cmd + Click to jump to #anchors or open local file links', async () => {
    const md = [
      '## 目录',
      '',
      '1. [背景与需求](#1-背景与需求)',
      '2. [现状分析：旧订阅节点的问题](#2-现状分析旧订阅节点的问题)',
      '3. [配置模型](#51-配置模型)',
      '4. [MQTT 订阅规则节点使用手册](mqtt-subscriber-node-usage.md)',
      '5. [外部文档](https://example.com/docs)',
      '6. [不存在章节](#missing-section)',
      '',
      '## 1. 背景与需求',
      '',
      '## 2. 现状分析：旧订阅节点的问题',
      '',
      '### 5.1 配置模型',
    ].join('\n');

    const onOpenLink = vi.fn();
    const onNotify = vi.fn();
    const onChange = vi.fn();
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const origWindowOpen = window.open;
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;
    const windowOpenMock = vi.fn();
    window.open = windowOpenMock;

    const mounted = createMountedTyporaEditor({
      markdown: md,
      docKey: 'toc-anchor-doc',
      onChange,
      onOpenLink,
      onNotify,
    });

    try {
      const pm = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      const scrollContainer = mounted.host.querySelector<HTMLElement>('[data-testid="typora-editor"]')!;

      // Heading DOM nodes carry deduplicated slug IDs without dirtying markdown
      expect(pm.querySelector('#\\31 -背景与需求') || pm.querySelector('[id="1-背景与需求"]')).not.toBeNull();
      const targetH2 = pm.querySelector<HTMLElement>('[id="1-背景与需求"]')!;
      const targetH2Second = pm.querySelector<HTMLElement>('[id="2-现状分析旧订阅节点的问题"]')!;
      const targetH3 = pm.querySelector<HTMLElement>('[id="51-配置模型"]')!;
      expect(targetH2.tagName).toBe('H2');
      expect(targetH2Second.tagName).toBe('H2');
      expect(targetH3.tagName).toBe('H3');

      const anchorLink1 = pm.querySelector<HTMLAnchorElement>('a[href="#1-背景与需求"]')!;
      const anchorLink51 = pm.querySelector<HTMLAnchorElement>('a[href="#51-配置模型"]')!;
      const fileLink = pm.querySelector<HTMLAnchorElement>(
        'a[href="mqtt-subscriber-node-usage.md"]'
      )!;
      const extLink = pm.querySelector<HTMLAnchorElement>(
        'a[href="https://example.com/docs"]'
      )!;
      const missingLink = pm.querySelector<HTMLAnchorElement>('a[href="#missing-section"]')!;

      // Single-click keeps editing mode (does NOT jump or open file/external URL)
      act(() => {
        anchorLink1.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        fileLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        extLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
      expect(scrollIntoViewMock).not.toHaveBeenCalled();
      expect(onOpenLink).not.toHaveBeenCalled();
      expect(windowOpenMock).not.toHaveBeenCalled();

      // Ctrl key updates modifier class for pointer hover styling
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
      });
      expect(scrollContainer.classList.contains('typora-mod-key')).toBe(true);
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
      });
      expect(scrollContainer.classList.contains('typora-mod-key')).toBe(false);

      // Ctrl + Click jumps to #anchor headings without marking doc dirty
      act(() => {
        anchorLink1.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
        );
      });
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      expect(scrollIntoViewMock.mock.instances[0]).toBe(targetH2);

      // Cmd + Click (metaKey) also works for #51-配置模型
      act(() => {
        anchorLink51.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })
        );
      });
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(2);
      expect(scrollIntoViewMock.mock.instances[1]).toBe(targetH3);

      // Ctrl + Click on relative file link calls onOpenLink
      act(() => {
        fileLink.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
        );
      });
      expect(onOpenLink).toHaveBeenCalledWith('mqtt-subscriber-node-usage.md');

      // Ctrl + Click on external URL calls window.open
      act(() => {
        extLink.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
        );
      });
      expect(windowOpenMock).toHaveBeenCalledWith(
        'https://example.com/docs',
        '_blank',
        'noopener,noreferrer'
      );

      // Ctrl + Click on missing anchor notifies info toast cleanly
      act(() => {
        missingLink.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
        );
      });
      expect(onNotify).toHaveBeenCalledWith(
        'info',
        expect.stringContaining('#missing-section')
      );
      expect(onChange).not.toHaveBeenCalled();

      // Export body HTML preserves heading id attributes
      const exportHtml = mounted.editorRef.current!.getExportBodyHtml();
      expect(exportHtml).toContain('id="1-背景与需求"');
      expect(exportHtml).toContain('id="51-配置模型"');
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
      window.open = origWindowOpen;
      mounted.destroy();
    }
  });

  it('converts typed relative filename markdown links on line leave', () => {
    const { editor, destroy } = createLiveEditor(
      '关联文档：[MQTT 订阅规则节点使用手册](mqtt-subscriber-node-usage.md)'
    );
    try {
      const html = editor.getHTML();
      expect(html).toContain('href="mqtt-subscriber-node-usage.md"');

      editor.commands.setContent(markdownToDoc(''));
      editor.commands.insertContent('参考：[手册](docs/usage.md#2-install)');
      const tr = editor.state.tr;
      resolveInlineMarkdownInBlock(tr, 0);
      editor.view.dispatch(tr);
      expect(editor.getHTML()).toContain('href="docs/usage.md#2-install"');
    } finally {
      destroy();
    }
  });

  it('preserves multi-line blockquote line breaks in TyporaEditor when editing elsewhere, undoing, pasting, or pressing Shift-Enter', async () => {
    const metadataQuote = [
      '> 文档版本：1.0',
      '> 功能分支：`feature/mqtt-subscriber-v2`',
      '> 涉及仓库：`thingsboard-4.1`',
      '> 编写日期：2026-10-26',
      '> 关联文档：[MQTT 订阅规则节点使用手册](mqtt-subscriber-node-usage.md)',
    ].join('\n');
    const initialMd = `${metadataQuote}\n\n## 1. 概述\n\n原始内容`;
    let latestMd = initialMd;

    const mounted = createMountedTyporaEditor({
      markdown: initialMd,
      docKey: 'multiline-blockquote-doc',
      onChange: (md) => {
        latestMd = md;
      },
      findState: {
        isOpen: true,
        showReplace: true,
        query: '原始内容',
        replaceText: '原始内容 追加修改',
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
        currentMatch: 0,
        totalMatches: 0,
      },
    });

    try {
      const pm = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      const quoteBrElements = pm.querySelectorAll('blockquote p br');
      expect(quoteBrElements).toHaveLength(4);
      expect(
        Array.from(quoteBrElements).every(
          (el) => el.getAttribute('data-soft-break') === 'true'
        )
      ).toBe(true);

      // Edit a completely different paragraph below without touching the blockquote
      await withRangeRectPolyfill(async () => {
        act(() => {
          mounted.editorRef.current?.replaceCurrent?.();
        });

        expect(latestMd).toContain('原始内容 追加修改');
        expect(latestMd.startsWith(metadataQuote)).toBe(true);
        expect(pm.querySelectorAll('blockquote p br')).toHaveLength(4);

        // Undo clears dirty state cleanly against initialMd
        const { isMarkdownContentDirty } = await import('../../App');
        expect(
          isMarkdownContentDirty(latestMd, initialMd, { allowCanonicalMatch: true })
        ).toBe(true);
        await act(async () => {
          mounted.editorRef.current?.applyMenuAction('undo');
          await Promise.resolve();
        });
        expect(latestMd).toBe(initialMd);
        expect(
          isMarkdownContentDirty(latestMd, initialMd, { allowCanonicalMatch: true })
        ).toBe(false);
      });

      // Also verify direct typing at the end of a document keeps an untouched blockquote intact
      const live = createLiveEditor(initialMd);
      try {
        live.editor.commands.setTextSelection(live.editor.state.doc.content.size - 1);
        typeViaTextInput(live.editor, ' 尾注');
        const outMd = docToMarkdown(live.editor.getJSON());
        expect(outMd).toBe(`${metadataQuote}\n\n## 1. 概述\n\n原始内容 尾注`);
      } finally {
        live.destroy();
      }

      // Pasting multi-line blockquote raw markdown preserves all 5 lines
      const pasteLive = createLiveEditor('');
      try {
        pasteLive.editor.view.dom.dispatchEvent(createClipboardPasteEvent(metadataQuote));
        expect(docToMarkdown(pasteLive.editor.getJSON())).toBe(metadataQuote);
        expect(pasteLive.el.querySelectorAll('blockquote p br')).toHaveLength(4);
      } finally {
        pasteLive.destroy();
      }

      // Shift+Enter inside a blockquote inserts an explicit hard break
      const shiftLive = createLiveEditor('> 第一行');
      try {
        shiftLive.editor.commands.setTextSelection(
          shiftLive.editor.state.doc.content.size - 2
        );
        expect(pressKey(shiftLive.editor, 'Enter', { shiftKey: true })).toBe(true);
        typeViaTextInput(shiftLive.editor, '第二行');
        expect(docToMarkdown(shiftLive.editor.getJSON())).toBe('> 第一行  \n> 第二行');
      } finally {
        shiftLive.destroy();
      }
    } finally {
      mounted.destroy();
    }
  });

  it('keeps untouched compact tables (|---|---|) and CRLF formatting unchanged on edit elsewhere, and restores byte-for-byte original markdown on undo after save', async () => {
    const initialMd = [
      '| 规则 | 示例 |',
      '|---|---|',
      '| 按 `/` 分层逐层比较 | `a/b` 匹配 `a/b`，不匹配 `a/c`、`a/b/c` |',
      '| 首层通配符不匹配 `$` 开头的系统主题 | `#`、`+/b` 不匹配 `$SYS/...`；`$SYS/#` 匹配 `$SYS/a` |',
      '',
      '* 条目一',
      '* 条目二',
      '',
      '### 5.6 集群单例',
      '原文内容',
      '',
    ].join('\r\n');

    let latestMd = initialMd;
    const mounted = createMountedTyporaEditor({
      markdown: initialMd,
      docKey: 'source-preserve-table-doc',
      onChange: (md) => {
        latestMd = md;
      },
      findState: {
        isOpen: true,
        showReplace: true,
        query: '原文内容',
        replaceText: '修改后内容',
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
        currentMatch: 0,
        totalMatches: 0,
      },
    });

    try {
      await withRangeRectPolyfill(async () => {
        act(() => {
          mounted.editorRef.current?.replaceCurrent?.();
        });

        // Untouched table separator |---|---|, * list, single newline after heading, CRLF, and trailing newline remain exact
        expect(latestMd).toBe(initialMd.replace('原文内容', '修改后内容'));

        // Simulate Ctrl+S save (parent updates markdown prop to latestMd while staying on same docKey)
        mounted.renderWith({ markdown: latestMd });

        // Undo after save restores exact original bytes so git diff becomes empty after saving again
        await act(async () => {
          mounted.editorRef.current?.applyMenuAction('undo');
          await Promise.resolve();
        });
        expect(latestMd).toBe(initialMd);
      });
    } finally {
      mounted.destroy();
    }
  });

  it('refreshes [TOC] headings immediately when switching documents via docKey updateState', () => {
    const mounted = createMountedTyporaEditor({
      markdown: '[TOC]\n\n# Alpha Heading\n\n## Beta Subheading',
      docKey: 'toc-doc-a',
    });

    try {
      const readTocTexts = () =>
        Array.from(
          mounted.host.querySelectorAll<HTMLElement>('.toc-block .toc-block-link')
        ).map((el) => el.textContent?.trim());

      expect(readTocTexts()).toEqual(['Alpha Heading', 'Beta Subheading']);

      mounted.renderWith({
        docKey: 'toc-doc-b',
        markdown: '[TOC]\n\n# Gamma Section\n\n### Delta Detail',
      });

      expect(readTocTexts()).toEqual(['Gamma Section', 'Delta Detail']);
    } finally {
      mounted.destroy();
    }
  });

  it('clears heading and inline marks when pressing Ctrl+\\ in the editor', () => {
    let latestMd = '## **加粗标题**';
    const mounted = createMountedTyporaEditor({
      markdown: latestMd,
      docKey: 'clear-format-shortcut-doc',
      onChange: (md) => {
        latestMd = md;
      },
    });

    try {
      const pm = mounted.host.querySelector<HTMLElement>('.ProseMirror')!;
      mounted.editorRef.current?.focus();

      // Ctrl+Shift+\ should not trigger clear-format
      act(() => {
        pm.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: '|',
            code: 'Backslash',
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(latestMd).toBe('## **加粗标题**');

      // Select all via Mod-a then press Ctrl+\
      act(() => {
        pm.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'a',
            code: 'KeyA',
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
        pm.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: '\\',
            code: 'Backslash',
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          })
        );
      });

      expect(latestMd).toBe('加粗标题');
    } finally {
      mounted.destroy();
    }
  });

  it('renders GitHub/Typora alerts, converts > [!TYPE] live on Enter or leaving, reverts on Backspace, and exports styled HTML', () => {
    const md = [
      '> [!IMPORTANT]',
      '',
      '> [!NOTE]',
      '> Alert body line 1',
      '> Alert body line 2',
    ].join('\n');

    const { editor, el, destroy } = createLiveEditor(md);
    try {
      const importantBq = el.querySelector('blockquote[data-alert-type="important"]');
      expect(importantBq).not.toBeNull();
      expect(importantBq?.classList.contains('md-alert')).toBe(true);
      expect(importantBq?.classList.contains('md-alert-important')).toBe(true);

      const noteBq = el.querySelector('blockquote[data-alert-type="note"]');
      expect(noteBq).not.toBeNull();
      expect(noteBq?.textContent).toContain('Alert body line 1');

      // Cursor mapping across alert callouts round-trips exactly
      const bodyOffset = md.indexOf('line 2') + 2;
      const mapped = getPmPosForMarkdownOffset(editor.state.doc, md, bodyOffset);
      expect(getMarkdownOffsetForPmPos(editor.state.doc, mapped.pos, md)).toBe(bodyOffset);

      // Exported standalone HTML preserves data-alert-type & Typora alert CSS
      const html = buildStandaloneHtml({
        title: 'Alerts Test',
        bodyHtml: editor.getHTML(),
        theme: 'github',
      });
      expect(html).toContain('data-alert-type="important"');
      expect(html).toContain('blockquote[data-alert-type="important"]');
      expect(html).toContain('content: "Important"');
      expect(html).toContain('#8250df');

      // Live Enter conversion: "> [!TIP]" -> Enter turns into tip alert
      editor.commands.setContent(markdownToDoc(''));
      typeViaTextInput(editor, '> [!TIP]');
      expect(el.querySelector('blockquote[data-alert-type="tip"]')).toBeNull();
      expect(pressKey(editor, 'Enter')).toBe(true);
      expect(el.querySelector('blockquote[data-alert-type="tip"]')).not.toBeNull();
      expect(docToMarkdown(editor.getJSON())).toBe('> [!TIP]');

      // Backspace at offset 0 of alert reverts to plain blockquote with [!TIP]
      expect(pressKey(editor, 'Backspace')).toBe(true);
      expect(el.querySelector('blockquote[data-alert-type="tip"]')).toBeNull();
      expect(editor.state.doc.textContent).toBe('[!TIP]');

      // Leaving the paragraph converts [!TIP] back to alert
      editor.commands.setContent(markdownToDoc('> [!NOTE]\n\nnext'));
      const secondBq = markdownToDoc('> [!WARNING]\n\noutside');
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'blockquote',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: '[!WARNING]' }] },
            ],
          },
          secondBq.content![1],
        ],
      });
      editor.commands.setTextSelection(4); // inside [!WARNING]
      expect(el.querySelector('blockquote[data-alert-type="warning"]')).toBeNull();
      editor.commands.setTextSelection(editor.state.doc.content.size - 1); // move to "outside"
      expect(el.querySelector('blockquote[data-alert-type="warning"]')).not.toBeNull();
    } finally {
      destroy();
    }
  });

  it('normalizes pasted GitHub and Typora alert HTML callouts cleanly', () => {
    const githubAlertHtml =
      '<div class="markdown-alert markdown-alert-important"><p class="markdown-alert-title"><svg></svg>Important</p><p>Must read this.</p></div>';
    const typoraAlertHtml =
      '<div class="md-alert md-alert-warning"><p class="md-alert-text">Warning</p><p>Be careful.</p></div>';

    const { editor, destroy } = createLiveEditor('');
    try {
      const ev = createClipboardPasteEvent(
        '> [!IMPORTANT]\n> Must read this.',
        `${githubAlertHtml}${typoraAlertHtml}`
      );
      editor.view.dom.dispatchEvent(ev);
      const md = docToMarkdown(editor.getJSON());
      expect(md).toContain('> [!IMPORTANT]\n> Must read this.');
      expect(md).toContain('> [!WARNING]\n> Be careful.');
    } finally {
      destroy();
    }
  });
});
