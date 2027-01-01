import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VIRTUAL_WORKSPACE_ROOT,
  createNewFile,
  createNewFolder,
  deleteEntry,
  isElectronEnvironment,
  loadInitialWorkspace,
  openLocalFolder,
  readDocument,
  refreshFolder,
  renameEntry,
  resolveAndOpenLocalLink,
  saveDocument,
  saveDocumentAs,
  saveImageAsset,
} from './fileService';
import {
  buildStandaloneHtml,
  exportDocumentAsHtml,
  exportDocumentAsMarkdown,
  exportDocumentAsPdf,
} from './exportService';
import type { ElectronAPI } from '../types/typora';
import { isMarkdownContentDirty, remapPathForRename } from '../App';

describe('fileService (browser virtual workspace + Electron IPC delegation)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete window.electronAPI;
  });

  it('detects browser vs Electron environment accurately', () => {
    expect(isElectronEnvironment()).toBe(false);
    window.electronAPI = {} as ElectronAPI;
    expect(isElectronEnvironment()).toBe(true);
  });

  it('loads initial workspace seeded from SAMPLE_DOCUMENTS', async () => {
    const ws = await loadInitialWorkspace();
    expect(ws.rootPath).toBe(VIRTUAL_WORKSPACE_ROOT);
    expect(ws.isVirtual).toBe(true);
    expect(ws.tree.length).toBeGreaterThan(0);
    expect(ws.initialDocument.title).toContain('欢迎使用');
    expect(ws.initialDocument.content).toContain('# 欢迎使用 Rxmd');

    const refreshed = await refreshFolder(VIRTUAL_WORKSPACE_ROOT);
    const samplesDir = refreshed.find((n) => n.path === 'samples');
    expect(samplesDir?.isDirectory).toBe(true);
    expect(samplesDir?.children?.length).toBe(3);
  });

  it('supports creating, reading, saving, renaming, and deleting virtual entries', async () => {
    await loadInitialWorkspace();

    const folderRes = await createNewFolder(VIRTUAL_WORKSPACE_ROOT, 'research');
    expect(folderRes.ok).toBe(true);
    expect(folderRes.path).toBe('research');

    const fileRes = await createNewFile('research', 'notes', '# Draft');
    expect(fileRes.ok).toBe(true);
    expect(fileRes.path).toBe('research/notes.md');

    const doc = await readDocument('research/notes.md');
    expect(doc.title).toBe('notes');
    expect(doc.content).toBe('# Draft');

    const saveRes = await saveDocument({
      ...doc,
      content: '# Updated Draft',
      isDirty: true,
    });
    expect(saveRes.ok).toBe(true);
    expect(saveRes.document?.isDirty).toBe(false);

    const reRead = await readDocument('research/notes.md');
    expect(reRead.content).toBe('# Updated Draft');

    const copyRes = await saveDocumentAs(reRead, 'notes-backup');
    expect(copyRes.ok).toBe(true);
    expect(copyRes.path).toBe('research/notes-backup.md');

    const renameRes = await renameEntry('research/notes.md', 'final-notes.md');
    expect(renameRes.ok).toBe(true);
    expect(renameRes.path).toBe('research/final-notes.md');

    const treeAfterRename = await refreshFolder('research');
    expect(treeAfterRename.map((n) => n.name)).toContain('final-notes.md');
    expect(treeAfterRename.map((n) => n.name)).not.toContain('notes.md');

    const deleteRes = await deleteEntry('research');
    expect(deleteRes.ok).toBe(true);

    const rootTree = await refreshFolder(VIRTUAL_WORKSPACE_ROOT);
    expect(rootTree.some((n) => n.path === 'research')).toBe(false);
  });

  it('returns virtual workspace on openLocalFolder in browser mode and delegates in Electron mode', async () => {
    const browserFolder = await openLocalFolder();
    expect(browserFolder?.isVirtual).toBe(true);
    expect(browserFolder?.tree.length).toBeGreaterThan(0);

    const openFolderMock = vi.fn().mockResolvedValue({
      path: 'C:\\docs',
      name: 'docs',
      tree: [{ id: '1', name: 'readme.md', path: 'C:\\docs\\readme.md', isDirectory: false }],
    });
    const saveAssetMock = vi.fn().mockResolvedValue({
      ok: true,
      relativePath: './assets/pic.png',
      absolutePath: 'C:\\docs\\assets\\pic.png',
    });

    window.electronAPI = {
      openFolder: openFolderMock,
      saveAssetImage: saveAssetMock,
    } as unknown as ElectronAPI;

    const electronFolder = await openLocalFolder();
    expect(openFolderMock).toHaveBeenCalledTimes(1);
    expect(electronFolder?.path).toBe('C:\\docs');
    expect(electronFolder?.isVirtual).toBe(false);

    const blob = new Blob(['png-bytes'], { type: 'image/png' });
    const assetRes = await saveImageAsset('C:\\docs\\note.md', './assets', blob);
    expect(saveAssetMock).toHaveBeenCalledTimes(1);
    expect(assetRes.relativePath).toBe('./assets/pic.png');
  });
});

describe('exportService (HTML, PDF, Markdown, SVG & KaTeX preservation)', () => {
  beforeEach(() => {
    delete window.electronAPI;
  });

  it('builds standalone HTML embedding active theme tokens, KaTeX CSS, print CSS, and diagram/draw SVGs', () => {
    const sampleBody = `
      <h1>Architecture &amp; Math</h1>
      <p>Inline formula <span class="math-inline"><span class="katex"><span class="katex-mathml">E=mc^2</span><span class="katex-html">E=mc²</span></span></span></p>
      <div class="diagram-block">
        <div class="diagram-toolbar"><button>Code</button></div>
        <div class="diagram-split-editor">
          <div class="diagram-code-pane"><textarea>flowchart LR; A--&gt;B</textarea></div>
          <div class="diagram-svg-stage">
            <div style="transform: scale(1.5)">
              <svg id="m1" viewBox="0 0 200 100"><g><rect width="80" height="40"></rect><foreignObject width="50" height="20"><div>Node</div></foreignObject></g></svg>
            </div>
          </div>
        </div>
      </div>
      <div class="draw-block">
        <div class="draw-toolbar"><button>Pen</button></div>
        <div class="draw-canvas-stage">
          <svg viewBox="0 0 720 300"><path d="M 10 10 L 90 90" stroke="#2563eb"></path></svg>
        </div>
      </div>
      <ul><li data-type="taskItem" data-checked="true"><label><input type="checkbox"></label><div>Done task</div></li></ul>
    `;

    const html = buildStandaloneHtml({
      title: 'Test & Report',
      bodyHtml: sampleBody,
      theme: 'night',
      includePrintStyles: true,
    });

    expect(html).toContain('data-theme="night"');
    expect(html).toContain('--bg-editor: #1e222a');
    expect(html).toContain('.katex-display');
    expect(html).toContain('@media print');
    expect(html).toContain('<title>Test &amp; Report</title>');

    // Preserves diagram & draw SVGs + foreignObject, cleans interactive toolbars from body
    const bodySection = html.slice(html.indexOf('<body'));
    expect(bodySection).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(bodySection).toContain('viewBox="0 0 200 100"');
    expect(bodySection).toContain('<foreignObject');
    expect(bodySection).toContain('viewBox="0 0 720 300"');
    expect(bodySection).not.toContain('diagram-toolbar');
    expect(bodySection).not.toContain('draw-toolbar');
    expect(bodySection).not.toContain('diagram-code-pane');
    expect(bodySection).not.toContain('scale(1.5)');
    expect(bodySection).toContain('checked="checked"');
  });

  it('delegates HTML/PDF/Markdown export to Electron IPC when available and uses browser fallback otherwise', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    try {
      const htmlRes = await exportDocumentAsHtml({
        title: 'Notes.md',
        bodyHtml: '<p>Hello</p>',
        theme: 'newsprint',
      });
      expect(htmlRes).toEqual({ ok: true, path: 'Notes.html' });
      expect(clickSpy).toHaveBeenCalledTimes(1);

      const pdfRes = await exportDocumentAsPdf({
        title: 'Notes.md',
        bodyHtml: '<p>Hello</p>',
        theme: 'github',
      });
      expect(pdfRes).toEqual({ ok: true, path: 'Notes.pdf' });
      expect(printSpy).toHaveBeenCalledTimes(1);

      const mdRes = await exportDocumentAsMarkdown('Notes.md', '# Hello');
      expect(mdRes).toEqual({ ok: true, path: 'Notes.md' });
      expect(clickSpy).toHaveBeenCalledTimes(2);

      const exportHtmlMock = vi.fn().mockResolvedValue({ ok: true, path: 'E:\\Notes.html' });
      const exportPdfMock = vi.fn().mockResolvedValue({ ok: true, path: 'E:\\Notes.pdf' });
      const exportMarkdownMock = vi.fn().mockResolvedValue({ ok: true, path: 'E:\\Notes.md' });

      window.electronAPI = {
        exportHtml: exportHtmlMock,
        exportPdf: exportPdfMock,
        exportMarkdown: exportMarkdownMock,
      } as unknown as ElectronAPI;

      const eHtml = await exportDocumentAsHtml({
        title: 'Notes',
        bodyHtml: '<p>Hi</p>',
        theme: 'pixyll',
        filePath: 'E:\\Notes.md',
      });
      expect(exportHtmlMock).toHaveBeenCalledTimes(1);
      expect(eHtml.path).toBe('E:\\Notes.html');

      const ePdf = await exportDocumentAsPdf({
        title: 'Notes',
        bodyHtml: '<p>Hi</p>',
        theme: 'gothic',
        filePath: 'E:\\Notes.md',
      });
      expect(exportPdfMock).toHaveBeenCalledTimes(1);
      expect(ePdf.path).toBe('E:\\Notes.pdf');

      const eMd = await exportDocumentAsMarkdown('Notes', '# Hi');
      expect(exportMarkdownMock).toHaveBeenCalledWith({
        title: 'Notes',
        markdown: '# Hi',
        defaultPath: 'Notes.md',
      });
      expect(eMd.path).toBe('E:\\Notes.md');

      const eMdWithPath = await exportDocumentAsMarkdown('Notes', '# Hi', 'E:\\folder\\Notes.md');
      expect(exportMarkdownMock).toHaveBeenLastCalledWith({
        title: 'Notes',
        markdown: '# Hi',
        defaultPath: 'E:\\folder\\Notes.md',
      });
      expect(eMdWithPath.path).toBe('E:\\Notes.md');

      const eMdVirtual = await exportDocumentAsMarkdown('01-welcome', '# Hi', 'samples/01-welcome.md');
      expect(exportMarkdownMock).toHaveBeenLastCalledWith({
        title: '01-welcome',
        markdown: '# Hi',
        defaultPath: '01-welcome.md',
      });
      expect(eMdVirtual.path).toBe('E:\\Notes.md');
    } finally {
      clickSpy.mockRestore();
      printSpy.mockRestore();
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});

describe('App dirty-state normalization & folder rename path remapping', () => {
  it('treats CRLF and trailing blank newline differences as clean', () => {
    expect(isMarkdownContentDirty('# Title\n\n[TOC]', '# Title\r\n\r\n[TOC]\r\n')).toBe(false);
    expect(isMarkdownContentDirty('# Note', '# Note\n\n')).toBe(false);
    expect(isMarkdownContentDirty('# Title\n\nEdited', '# Title\r\n\r\n[TOC]\r\n')).toBe(true);
  });

  it('remaps direct file paths and descendant folder paths without touching sibling prefixes', () => {
    expect(
      remapPathForRename('E:\\ws\\sub\\nested.md', 'E:\\ws\\sub', 'E:\\ws\\sub-renamed', true)
    ).toBe('E:\\ws\\sub-renamed\\nested.md');
    expect(
      remapPathForRename('E:\\ws\\sub\\deep\\a.md', 'E:\\ws\\sub', 'E:\\ws\\sub-renamed', true)
    ).toBe('E:\\ws\\sub-renamed\\deep\\a.md');
    expect(
      remapPathForRename('E:\\ws\\sub2\\other.md', 'E:\\ws\\sub', 'E:\\ws\\sub-renamed', true)
    ).toBeNull();
    expect(
      remapPathForRename('research/notes.md', 'research', 'archive', true)
    ).toBe('archive/notes.md');
    expect(
      remapPathForRename('E:\\ws\\old.md', 'E:\\ws\\old.md', 'E:\\ws\\new.md', false)
    ).toBe('E:\\ws\\new.md');
  });
});

describe('Local file link resolution and exported heading IDs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete window.electronAPI;
  });

  it('delegates relative file links with optional fragments to Electron openLinkTarget', async () => {
    const openLinkTarget = vi.fn().mockResolvedValue({
      ok: true,
      kind: 'document',
      file: {
        path: 'E:\\docs\\mqtt-subscriber-node-usage.md',
        name: 'mqtt-subscriber-node-usage.md',
        content: '# Usage\n\n## 2. Quick Start\n',
      },
      fragment: '2-quick-start',
    });
    window.electronAPI = { openLinkTarget } as unknown as ElectronAPI;

    const res = await resolveAndOpenLocalLink(
      'mqtt-subscriber-node-usage.md#2-quick-start',
      'E:\\docs\\design.md'
    );
    expect(openLinkTarget).toHaveBeenCalledWith({
      href: 'mqtt-subscriber-node-usage.md#2-quick-start',
      documentPath: 'E:\\docs\\design.md',
    });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('document');
    expect(res.document?.path).toBe('E:\\docs\\mqtt-subscriber-node-usage.md');
    expect(res.fragment).toBe('2-quick-start');
  });

  it('resolves relative links within browser virtual workspace and reports unsaved relative links cleanly', async () => {
    const snapshot = await loadInitialWorkspace();
    const res = await resolveAndOpenLocalLink(
      '最新画图功能全览.md#一架构网络与系统拓扑新特性',
      snapshot.initialDocument.path
    );
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('document');
    expect(res.document?.path).toContain('samples/');
    expect(res.fragment).toBe('一架构网络与系统拓扑新特性');

    const unsavedRes = await resolveAndOpenLocalLink('mqtt-subscriber-node-usage.md', null);
    expect(unsavedRes).toEqual({
      ok: false,
      reason: 'unsaved-document',
      targetPath: 'mqtt-subscriber-node-usage.md',
    });
  });

  it('adds deduplicated slug IDs to headings in exported standalone HTML', () => {
    const html = buildStandaloneHtml({
      title: 'TOC Export',
      bodyHtml:
        '<h2>1. 背景与需求</h2><h2>Section One</h2><h2>Section One</h2>',
      theme: 'github',
    });
    expect(html).toContain('id="1-背景与需求"');
    expect(html).toContain('id="section-one"');
    expect(html).toContain('id="section-one-1"');
  });

  it('keeps code-block-surface flex layout and expands Mermaid sequence SVG wrappers cleanly for PDF export', () => {
    const html = buildStandaloneHtml({
      title: 'PDF Layout Test',
      theme: 'github',
      bodyHtml: `
        <div class="code-block-wrapper show-line-numbers is-active" data-line-numbers="true">
          <div class="code-actions"><button>Copy</button></div>
          <div class="code-block-surface">
            <div class="code-line-numbers"><div>1</div><div>2</div><div>3</div></div>
            <pre><code>line1\nline2\nline3</code></pre>
          </div>
          <div class="code-lang-pill"><button>java</button></div>
        </div>
        <div class="diagram-block is-active">
          <div class="diagram-svg-stage" style="min-height: 280px; cursor: grab;">
            <div class="diagram-svg-wrapper" style="transform: translate3d(10px, 5px, 0) scale(1.45); display: inline-flex; width: fit-content; max-width: none; --diagram-svg-base-width: 680px;">
              <svg width="100%" style="max-width: 680px;" viewBox="-50 -10 680 560"><rect width="600" height="500"></rect></svg>
            </div>
          </div>
        </div>
      `,
    });

    // Screen & print CSS keep .code-block-surface horizontal flex layout and aligned gutter padding
    expect(html).toContain('.code-block-surface');
    expect(html).toContain('display: flex; align-items: stretch; flex: 1 1 auto; width: 100%');
    expect(html).toContain('.code-line-numbers { padding: 12px 10px 12px 12px !important; }');

    const bodySection = html.slice(html.indexOf('<body'));
    expect(bodySection).not.toContain('code-actions');
    expect(bodySection).not.toContain('code-lang-pill');
    expect(bodySection).not.toContain('is-active');
    expect(bodySection).not.toContain('fit-content');
    expect(bodySection).not.toContain('scale(1.45)');
    expect(bodySection).not.toContain('--diagram-svg-base-width');
    expect(bodySection).toContain('--print-svg-max-w');
    expect(bodySection).toContain('width: 100%');
    expect(bodySection).toContain('aspect-ratio: 680 / 560');
  });

  it('includes alert icon and color tokens in :root for all 6 exported themes', () => {
    const themes = ['github', 'newsprint', 'night', 'pixyll', 'whitey', 'gothic'] as const;
    for (const theme of themes) {
      const html = buildStandaloneHtml({
        title: `Alert ${theme}`,
        theme,
        bodyHtml: '<blockquote data-alert-type="note" class="md-alert md-alert-note"><p>Hi</p></blockquote>',
      });
      const rootBlock = html.match(/:root\s*\{[\s\S]*?\}/)?.[0] ?? '';
      expect(rootBlock, `${theme} missing --alert-note-color`).toContain('--alert-note-color:');
      expect(rootBlock, `${theme} missing --alert-note-icon`).toContain('--alert-note-icon:');
      expect(rootBlock, `${theme} missing --alert-caution-icon`).toContain('--alert-caution-icon:');
    }
  });

  it('hides HTML comments and link definitions, converts details blocks to native HTML, and embeds KaTeX fonts only when math exists', async () => {
    const html = buildStandaloneHtml({
      title: 'Reader Compat Export',
      theme: 'github',
      bodyHtml: `
        <div data-type="html-comment" class="html-comment-block" data-value=" secret "></div>
        <div data-type="link-definition" class="link-def-block" data-link-def-id="g"></div>
        <div class="details-block is-open" data-details-summary="Logs" data-details-open="true">
          <div class="details-block-summary"><span class="details-block-summary-text">Logs</span></div>
          <div class="details-block-body"><div class="details-block-content"><p>Inside details</p></div></div>
        </div>
      `,
      embeddedKatexFontsCss: '@font-face{font-family:"KaTeX_Main";src:url("data:font/woff2;base64,AAAA") format("woff2");}',
    });
    const bodySection = html.slice(html.indexOf('<body'));
    expect(bodySection).not.toContain('html-comment-block');
    expect(bodySection).not.toContain('link-def-block');
    expect(bodySection).toContain('<details class="md-details" open="">');
    expect(bodySection).toContain('<summary>Logs</summary>');
    expect(bodySection).toContain('<p>Inside details</p>');
    expect(html).toContain('data:font/woff2;base64,AAAA');

    const fontMod = await import('./katexFontEmbed');
    const embeddedCss = fontMod.getEmbeddedKatexFontFaceCss();
    expect(embeddedCss).toContain('KaTeX_Main');
    expect(embeddedCss).toContain('data:font/woff2;base64,');
  });
});
