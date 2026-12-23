import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { ElectronAPI, MenuAction } from './types/typora';

vi.mock('mermaid', () => ({
  default: {
    registerLayoutLoaders: vi.fn(),
    initialize: vi.fn(),
    parse: vi.fn(async () => ({ diagramType: 'flowchart' })),
    render: vi.fn(async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' })),
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('App unsaved close confirmation, undo dirty reset, and Electron IPC integration', () => {
  let host: HTMLDivElement;
  let root: Root;
  let requestWindowCloseCb: (() => void) | null = null;
  let menuActionCb: ((action: MenuAction, payload?: unknown) => void) | null = null;
  let mockElectronAPI: ElectronAPI;
  const origElectronAPI = window.electronAPI;
  const origMatchMedia = window.matchMedia;
  const origRangeGetClientRects = Range.prototype.getClientRects;
  const origRangeGetBoundingClientRect = Range.prototype.getBoundingClientRect;

  beforeEach(() => {
    window.localStorage.clear();
    requestWindowCloseCb = null;
    menuActionCb = null;

    if (!origRangeGetClientRects) {
      Range.prototype.getClientRects = () =>
        ({
          length: 0,
          item: () => null,
          [Symbol.iterator]: function* () {},
        }) as unknown as DOMRectList;
    }
    if (!origRangeGetBoundingClientRect) {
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
        }) as DOMRect;
    }

    if (!window.matchMedia) {
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    }

    mockElectronAPI = {
      openFile: vi.fn().mockResolvedValue({
        path: 'C:\\docs\\aa.md',
        name: 'aa.md',
        content: '# Title\n* alpha\n* beta\n',
      }),
      openFolder: vi.fn().mockResolvedValue(null),
      openPathFromDisk: vi.fn().mockResolvedValue(null),
      openLinkTarget: vi.fn().mockResolvedValue({
        ok: true,
        kind: 'document',
        file: {
          path: 'C:\\docs\\mqtt-subscriber-node-usage.md',
          name: 'mqtt-subscriber-node-usage.md',
          content: '# 使用手册\n\n## 2. 安装\n\n详细说明\n',
        },
        fragment: '2-安装',
      }),
      consumeLaunchPath: vi.fn().mockResolvedValue(null),
      onOpenPath: vi.fn(() => () => {}),
      setWindowTitle: vi.fn(),
      setDirtyState: vi.fn(),
      onRequestWindowClose: vi.fn((cb) => {
        requestWindowCloseCb = cb;
        return () => {
          requestWindowCloseCb = null;
        };
      }),
      confirmClose: vi.fn(),
      readDir: vi.fn().mockResolvedValue([]),
      readFile: vi.fn().mockResolvedValue(''),
      writeFile: vi.fn(async (filePath: string) => ({
        ok: true,
        path: filePath || 'C:\\docs\\saved-untitled.md',
      })),
      createFile: vi.fn().mockResolvedValue({ ok: true }),
      createFolder: vi.fn().mockResolvedValue({ ok: true }),
      renamePath: vi.fn().mockResolvedValue({ ok: true }),
      deletePath: vi.fn().mockResolvedValue({ ok: true }),
      saveAssetImage: vi.fn().mockResolvedValue({ ok: false }),
      exportHtml: vi.fn().mockResolvedValue({ ok: true }),
      exportPdf: vi.fn().mockResolvedValue({ ok: true }),
      exportMarkdown: vi.fn().mockResolvedValue({ ok: true }),
      showItemInFolder: vi.fn().mockResolvedValue(undefined),
      onMenuAction: vi.fn((cb) => {
        menuActionCb = cb;
        return () => {
          menuActionCb = null;
        };
      }),
      getAppInfo: vi.fn().mockResolvedValue({
        name: 'Rxmd',
        version: '1.0.0',
        platform: 'win32',
        electronVersion: '39.8.10',
        nodeVersion: '22.0.0',
        chromeVersion: '132.0.0',
        isElectron: true,
      }),
    };

    window.electronAPI = mockElectronAPI;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    window.electronAPI = origElectronAPI;
    window.matchMedia = origMatchMedia;
    Range.prototype.getClientRects = origRangeGetClientRects;
    Range.prototype.getBoundingClientRect = origRangeGetBoundingClientRect;
    vi.restoreAllMocks();
  });

  async function flushAsync() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 20));
    });
  }

  function editInSourceMode(nextValue: string) {
    const ta = host.querySelector<HTMLTextAreaElement>('.source-editor-textarea')!;
    expect(ta).not.toBeNull();
    const nativeSetter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value'
    )!.set!;
    act(() => {
      nativeSetter.call(ta, nextValue);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('prompts with themed modal when closing a dirty tab and supports Cancel, Don’t Save, and Save & Close', async () => {
    act(() => {
      root.render(<App />);
    });
    await flushAsync();

    // Create a second tab via Electron menu action
    await act(async () => {
      menuActionCb?.('open-file');
      await Promise.resolve();
    });
    await flushAsync();

    // Switch to source mode and edit aa.md so it becomes dirty
    await act(async () => {
      menuActionCb?.('toggle-source');
      await Promise.resolve();
    });
    editInSourceMode('# Title\n* alpha\n* beta\nmodified line');
    await flushAsync();

    let tabs = host.querySelectorAll<HTMLButtonElement>('.editor-tab');
    expect(tabs.length).toBe(2);
    expect(mockElectronAPI.setDirtyState).toHaveBeenLastCalledWith(
      true,
      ['aa'],
      'zh-CN'
    );

    // Clicking Close on the dirty tab opens UnsavedChangesModal
    const aaTab = Array.from(tabs).find((t) => t.textContent?.includes('aa'))!;
    const closeBtn = aaTab.querySelector<HTMLElement>('[aria-label="Close tab"]')!;
    act(() => {
      closeBtn.click();
    });

    const modal = host.querySelector<HTMLElement>('[data-testid="unsaved-changes-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('是否保存对页签文档的更改？');
    expect(modal?.textContent).toContain('aa');

    // Cancel keeps the tab open and dirty
    act(() => {
      host
        .querySelector<HTMLButtonElement>('[data-testid="unsaved-cancel-btn"]')
        ?.click();
    });
    expect(host.querySelector('[data-testid="unsaved-changes-modal"]')).toBeNull();
    expect(host.querySelectorAll('.editor-tab').length).toBe(2);

    // Trigger Save & Close -> writes file to disk and closes the tab cleanly
    act(() => {
      closeBtn.click();
    });
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-testid="unsaved-save-btn"]')
        ?.click();
      await Promise.resolve();
    });
    await flushAsync();

    expect(mockElectronAPI.writeFile).toHaveBeenCalledWith(
      'C:\\docs\\aa.md',
      '# Title\n* alpha\n* beta\nmodified line'
    );
    expect(host.querySelector('[data-testid="unsaved-changes-modal"]')).toBeNull();
    expect(host.querySelector('.editor-tabs')).toBeNull();

    // Open a new dirty tab and test Don't Save discards & closes tab
    await act(async () => {
      menuActionCb?.('new-file');
      await Promise.resolve();
    });
    editInSourceMode('unsaved draft');
    await flushAsync();

    tabs = host.querySelectorAll<HTMLButtonElement>('.editor-tab');
    expect(tabs.length).toBe(2);
    const activeTabClose = tabs[1].querySelector<HTMLElement>('[aria-label="Close tab"]')!;
    act(() => {
      activeTabClose.click();
    });
    expect(host.querySelector('[data-testid="unsaved-changes-modal"]')).not.toBeNull();

    act(() => {
      host
        .querySelector<HTMLButtonElement>('[data-testid="unsaved-discard-btn"]')
        ?.click();
    });
    await flushAsync();
    expect(host.querySelector('[data-testid="unsaved-changes-modal"]')).toBeNull();
    expect(host.querySelector('.editor-tabs')).toBeNull();
  });

  it('shows themed modal on window close request and confirms Electron close after Discard or Save & Close', async () => {
    act(() => {
      root.render(<App />);
    });
    await flushAsync();

    // Open a fresh untitled tab (not a virtual sample doc), make it dirty, and test Don't Save
    await act(async () => {
      menuActionCb?.('new-file');
      await Promise.resolve();
    });
    await act(async () => {
      menuActionCb?.('toggle-source');
      await Promise.resolve();
    });
    editInSourceMode('# App Close Draft');
    await flushAsync();

    expect(requestWindowCloseCb).not.toBeNull();
    act(() => {
      requestWindowCloseCb?.();
    });

    const modal = host.querySelector<HTMLElement>('[data-testid="unsaved-changes-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('是否保存未保存的更改？');

    act(() => {
      host
        .querySelector<HTMLButtonElement>('[data-testid="unsaved-discard-btn"]')
        ?.click();
    });
    expect(mockElectronAPI.confirmClose).toHaveBeenCalledTimes(1);

    // Trigger window close again and choose Save & Close
    act(() => {
      requestWindowCloseCb?.();
    });
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('[data-testid="unsaved-save-btn"]')
        ?.click();
      await Promise.resolve();
    });
    await flushAsync();

    expect(mockElectronAPI.writeFile).toHaveBeenCalledWith('', '# App Close Draft');
    expect(mockElectronAPI.confirmClose).toHaveBeenCalledTimes(2);
  });

  it('clears dirty state when undoing edits back to original state so closing no longer prompts', async () => {
    act(() => {
      root.render(<App />);
    });
    await flushAsync();

    await act(async () => {
      menuActionCb?.('open-file');
      await Promise.resolve();
    });
    await flushAsync();

    // Edit in source mode -> dirty, then revert back to original raw text -> clean
    await act(async () => {
      menuActionCb?.('toggle-source');
      await Promise.resolve();
    });
    editInSourceMode('# Title\n* alpha\n* beta\nchanged');
    await flushAsync();
    expect(host.textContent).toContain('未保存');

    editInSourceMode('# Title\n* alpha\n* beta\n');
    await flushAsync();
    expect(host.textContent).toContain('已保存');
    expect(mockElectronAPI.setDirtyState).toHaveBeenLastCalledWith(
      false,
      [],
      'zh-CN'
    );

    // Switch back to WYSIWYG, make an edit via undo-able paste, then undo -> clean even with non-canonical raw source
    await act(async () => {
      menuActionCb?.('toggle-source');
      await Promise.resolve();
    });
    await flushAsync();

    const pm = host.querySelector<HTMLElement>('.ProseMirror')!;
    const pasteEv = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEv, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => (type === 'text/plain' ? ' EXTRA' : ''),
      },
    });
    await act(async () => {
      pm.dispatchEvent(pasteEv);
      await Promise.resolve();
    });
    await flushAsync();
    expect(host.textContent).toContain('未保存');

    await act(async () => {
      menuActionCb?.('undo');
      await Promise.resolve();
    });
    await flushAsync();
    expect(host.textContent).toContain('已保存');
    expect(mockElectronAPI.setDirtyState).toHaveBeenLastCalledWith(
      false,
      [],
      'zh-CN'
    );

    // Closing clean tab now closes directly without opening UnsavedChangesModal
    const aaTab = Array.from(host.querySelectorAll<HTMLButtonElement>('.editor-tab')).find(
      (t) => t.textContent?.includes('aa')
    )!;
    act(() => {
      aaTab.querySelector<HTMLElement>('[aria-label="Close tab"]')?.click();
    });
    expect(host.querySelector('[data-testid="unsaved-changes-modal"]')).toBeNull();
  });

  it('opens linked relative Markdown file via Ctrl+Click and jumps to optional #fragment', async () => {
    const origScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;
    (mockElectronAPI.openFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      path: 'C:\\docs\\design.md',
      name: 'design.md',
      content:
        '> 关联文档：[MQTT 订阅规则节点使用手册](mqtt-subscriber-node-usage.md#2-安装)\n',
    });

    try {
      act(() => {
        root.render(<App />);
      });
      await flushAsync();

      await act(async () => {
        menuActionCb?.('open-file');
        await Promise.resolve();
      });
      await flushAsync();

      const fileLink = host.querySelector<HTMLAnchorElement>(
        '.ProseMirror a[href="mqtt-subscriber-node-usage.md#2-安装"]'
      );
      expect(fileLink).not.toBeNull();

      await act(async () => {
        fileLink!.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
        );
        await Promise.resolve();
      });
      await flushAsync();
      await new Promise((r) => setTimeout(r, 40));

      expect(mockElectronAPI.openLinkTarget).toHaveBeenCalledWith({
        href: 'mqtt-subscriber-node-usage.md#2-安装',
        documentPath: 'C:\\docs\\design.md',
      });
      const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('.editor-tab'));
      expect(tabs.some((t) => t.textContent?.includes('mqtt-subscriber-node-usage'))).toBe(true);

      const targetHeading = host.querySelector<HTMLElement>('.ProseMirror [id="2-安装"]');
      expect(targetHeading).not.toBeNull();
      expect(scrollIntoViewMock).toHaveBeenCalled();
      expect(scrollIntoViewMock.mock.instances).toContain(targetHeading);
    } finally {
      HTMLElement.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('preserves untouched tables/lists on save and writes exact original file bytes on undo + save (zero git diff)', async () => {
    const originalContent = [
      '| 规则 | 示例 |',
      '|---|---|',
      '| 按 `/` 分层逐层比较 | `a/b` 匹配 `a/b` |',
      '',
      '* 列表项',
      '',
      '待编辑文本',
      '',
    ].join('\r\n');

    (mockElectronAPI.openFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      path: 'C:\\docs\\spec.md',
      name: 'spec.md',
      content: originalContent,
    });

    act(() => {
      root.render(<App />);
    });
    await flushAsync();

    await act(async () => {
      menuActionCb?.('open-file');
      await Promise.resolve();
    });
    await flushAsync();

    // Edit only the trailing paragraph via Find & Replace in WYSIWYG
    await act(async () => {
      menuActionCb?.('replace');
      await Promise.resolve();
    });
    const findInput = host.querySelector<HTMLInputElement>(
      'input[placeholder*="查找"], input[placeholder*="Find"]'
    )!;
    const replaceInput = host.querySelector<HTMLInputElement>(
      'input[placeholder*="替换"], input[placeholder*="Replace"]'
    )!;
    const setInputValue = (input: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!;
      setter.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    act(() => {
      setInputValue(findInput, '待编辑文本');
      setInputValue(replaceInput, '已修改文本');
    });
    await flushAsync();

    const replaceBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === '替换'
    )!;
    act(() => {
      replaceBtn.click();
    });
    await flushAsync();

    // Save edited document -> untouched |---|---| table and * list and CRLF remain untouched
    await act(async () => {
      menuActionCb?.('save');
      await Promise.resolve();
    });
    await flushAsync();

    expect(mockElectronAPI.writeFile).toHaveBeenLastCalledWith(
      'C:\\docs\\spec.md',
      originalContent.replace('待编辑文本', '已修改文本')
    );
    expect(host.textContent).toContain('已保存');

    // Undo after saving -> marks tab dirty against saved edit, and saving again restores exact original bytes
    await act(async () => {
      menuActionCb?.('undo');
      await Promise.resolve();
    });
    await flushAsync();
    expect(host.textContent).toContain('未保存');

    await act(async () => {
      menuActionCb?.('save');
      await Promise.resolve();
    });
    await flushAsync();

    expect(mockElectronAPI.writeFile).toHaveBeenLastCalledWith(
      'C:\\docs\\spec.md',
      originalContent
    );
    expect(host.textContent).toContain('已保存');
  });

  it('preserves exact cursor position when toggling between WYSIWYG and Source mode (via menu shortcut and status bar button)', async () => {
    const docContent = [
      '---',
      'title: Cursor Sync',
      '---',
      '',
      '## Section One',
      '',
      'Intro with **bold** text and [link](https://example.com) here.',
      '',
      '> [!IMPORTANT]',
      '> Alert message line',
      '',
      '| A | B |',
      '| --- | --- |',
      '| foo | bar |',
      '',
      'Final target paragraph with marker.',
    ].join('\n');

    (mockElectronAPI.openFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      path: 'C:\\docs\\cursor.md',
      name: 'cursor.md',
      content: docContent,
    });

    act(() => {
      root.render(<App />);
    });
    await flushAsync();

    await act(async () => {
      menuActionCb?.('open-file');
      await Promise.resolve();
    });
    await flushAsync();

    // Place selection inside "Final target paragraph with marker." in WYSIWYG
    const pm = host.querySelector<HTMLElement>('.ProseMirror')!;
    const targetP = Array.from(pm.querySelectorAll('p')).find((p) =>
      p.textContent?.includes('marker.')
    )!;
    const textNode = targetP.firstChild!;
    const markerIdxInText = (textNode.textContent ?? '').indexOf('marker.');
    const range = document.createRange();
    range.setStart(textNode, markerIdxInText + 3); // "mar|ker."
    range.collapse(true);
    const sel = window.getSelection()!;
    act(() => {
      pm.focus();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      pm.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await flushAsync();

    // Toggle WYSIWYG -> Source via menu action
    await act(async () => {
      menuActionCb?.('toggle-source');
      await Promise.resolve();
    });
    await flushAsync();

    const ta = host.querySelector<HTMLTextAreaElement>('.source-editor-textarea')!;
    expect(ta).not.toBeNull();
    const expectedOffset = docContent.indexOf('marker.') + 3;
    expect(ta.selectionStart).toBe(expectedOffset);
    expect(ta.selectionEnd).toBe(expectedOffset);
    expect(document.activeElement).toBe(ta);

    // Move cursor to "message" inside > [!IMPORTANT] alert and toggle back to WYSIWYG via StatusBar button
    const alertOffset = docContent.indexOf('message') + 2;
    act(() => {
      ta.setSelectionRange(alertOffset, alertOffset);
      ta.dispatchEvent(new Event('select', { bubbles: true }));
    });
    await flushAsync();

    const statusBarSourceBtn = host.querySelector<HTMLButtonElement>(
      '.app-statusbar button[aria-label*="源代码"], .app-statusbar button[aria-label*="Source"], .app-statusbar button[title*="源代码"], .app-statusbar button[title*="Source"]'
    )!;
    expect(statusBarSourceBtn).not.toBeNull();
    await act(async () => {
      statusBarSourceBtn.click();
      await Promise.resolve();
    });
    await flushAsync();

    // Confirm WYSIWYG DOM selection itself moved inside the > [!IMPORTANT] alert body ("Alert me|ssage line")
    const backSel = window.getSelection();
    expect(backSel?.anchorNode?.textContent).toBe('Alert message line');
    expect(backSel?.anchorOffset).toBe('Alert me'.length);

    // Toggle WYSIWYG -> Source again immediately without moving caret -> still at exact "me|ssage"
    await act(async () => {
      menuActionCb?.('toggle-source');
      await Promise.resolve();
    });
    await flushAsync();

    const ta2 = host.querySelector<HTMLTextAreaElement>('.source-editor-textarea')!;
    expect(ta2.selectionStart).toBe(alertOffset);
    expect(ta2.selectionEnd).toBe(alertOffset);
    expect(document.activeElement).toBe(ta2);
  });
});
