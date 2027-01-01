import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MenuBar } from './MenuBar';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';
import { FindReplaceBar } from '../editor/FindReplaceBar';
import { AboutModal } from '../modals/AboutModal';
import {
  LEGACY_PREFERENCES_STORAGE_KEY,
  LEGACY_RXMD_V1_PREFERENCES_STORAGE_KEY,
  LEGACY_V2_PREFERENCES_STORAGE_KEY,
  PREFERENCES_STORAGE_KEY,
  PreferencesModal,
  loadStoredPreferences,
} from '../modals/PreferencesModal';
import { buildStandaloneHtml } from '../../services/exportService';
import { getMessages } from '../../utils/i18n';
import {
  DEFAULT_PREFERENCES,
  THEME_OPTIONS,
  type AppPreferences,
  type DocumentStats,
  type OutlineItem,
  type RecentFileEntry,
} from '../../types/typora';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_STATS: DocumentStats = {
  words: 120,
  characters: 360,
  charactersNoSpaces: 320,
  cjkChars: 100,
  latinWords: 20,
  lines: 12,
  paragraphs: 4,
  readingTimeMinutes: 1,
};

describe('UI layout & control consolidation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('keeps diagram/draw quick buttons and removes file-list toggle from View menu in MenuBar', () => {
    const onAction = vi.fn();
    act(() => {
      root.render(
        <MenuBar
          language="zh-CN"
          docTitle="测试文档"
          isDirty={false}
          viewMode="wysiwyg"
          sidebarOpen={true}
          recentFiles={[]}
          activeFilePath={null}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onAction={onAction}
        />
      );
    });

    expect(container.querySelector('.menubar-brand')).toBeNull();
    expect(container.querySelector('[data-testid="quick-theme-toggle"]')).toBeNull();
    expect(container.querySelector('[data-testid="quick-source-toggle"]')).toBeNull();

    const firstMenu = container.querySelector('.menubar-menus .menu-trigger');
    expect(firstMenu?.textContent).toBe('文件');

    const galleryBtn = container.querySelector<HTMLButtonElement>('[data-testid="quick-diagram-gallery"]');
    const drawBtn = container.querySelector<HTMLButtonElement>('[data-testid="quick-insert-draw"]');
    expect(galleryBtn?.textContent).toContain('图表库');
    expect(drawBtn?.textContent).toContain('手绘白板');

    act(() => {
      galleryBtn?.click();
      drawBtn?.click();
    });
    expect(onAction).toHaveBeenNthCalledWith(1, 'diagram-gallery');
    expect(onAction).toHaveBeenNthCalledWith(2, 'insert-draw');

    // Open View menu: toggle-files removed, toggle-sidebar (Ctrl+Shift+L) retained
    const viewTrigger = container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-view"]');
    act(() => {
      viewTrigger?.click();
    });
    const viewDropdown = container.querySelector('[data-testid="menu-dropdown-view"]');
    expect(viewDropdown).not.toBeNull();
    expect(viewDropdown?.textContent).not.toContain('文件列表');
    expect(viewDropdown?.textContent).toContain('切换侧边栏');
    expect(viewDropdown?.textContent).toContain('Ctrl+Shift+L');

    const sidebarItem = Array.from(
      viewDropdown?.querySelectorAll<HTMLButtonElement>('.menu-dropdown-item') ?? []
    ).find((el) => el.textContent?.includes('切换侧边栏'));
    expect(sidebarItem).toBeDefined();
    act(() => {
      sidebarItem?.click();
    });
    expect(onAction).toHaveBeenLastCalledWith('toggle-sidebar', undefined);
  });

  it('renders Outline-only Sidebar without file-tree tabs or file tree UI', () => {
    const onCollapse = vi.fn();
    const onSelectHeading = vi.fn();
    const outline: OutlineItem[] = [
      { id: 'h1-intro', level: 1, text: 'Rxmd 简介', slug: 'rxmd-intro' },
      { id: 'h2-sub', level: 2, text: '快速开始', slug: 'quick-start' },
    ];

    act(() => {
      root.render(
        <Sidebar
          isOpen={true}
          language="zh-CN"
          outline={outline}
          activeHeadingId="h2-sub"
          onCollapse={onCollapse}
          onSelectHeading={onSelectHeading}
        />
      );
    });

    expect(container.querySelector('.sidebar-tabs')).toBeNull();
    expect(container.querySelector('[data-testid="sidebar-tab-files"]')).toBeNull();
    expect(container.querySelector('.file-tree')).toBeNull();
    expect(container.querySelector('[data-testid="sidebar-outline-title"]')?.textContent).toBe('文档大纲');
    expect(container.querySelector('.sidebar-resize-handle')).not.toBeNull();

    const outlineItems = container.querySelectorAll<HTMLButtonElement>('.outline-item');
    expect(outlineItems.length).toBe(2);
    expect(outlineItems[1]?.classList.contains('active')).toBe(true);
    expect(container.querySelector('.outline-level-badge')).toBeNull();
    expect(outlineItems[0]?.textContent).toBe('Rxmd 简介');
    expect(outlineItems[1]?.textContent).toBe('快速开始');

    act(() => {
      outlineItems[0]?.click();
    });
    expect(onSelectHeading).toHaveBeenCalledWith(outline[0]);

    const collapseBtn = container.querySelector<HTMLButtonElement>('[data-testid="sidebar-collapse"]');
    act(() => {
      collapseBtn?.click();
    });
    expect(onCollapse).toHaveBeenCalledTimes(1);

    // Empty outline state
    act(() => {
      root.render(
        <Sidebar
          isOpen={true}
          language="zh-CN"
          outline={[]}
          activeHeadingId={null}
          onCollapse={onCollapse}
          onSelectHeading={onSelectHeading}
        />
      );
    });
    expect(container.querySelector('[data-testid="sidebar-outline-empty"]')?.textContent).toContain('暂无标题');
  });

  it('renders Recent Files submenu in File menu for empty and non-empty lists', () => {
    const onAction = vi.fn();

    // 1. Empty recent files list
    act(() => {
      root.render(
        <MenuBar
          language="zh-CN"
          docTitle="测试文档"
          isDirty={false}
          viewMode="wysiwyg"
          sidebarOpen={true}
          recentFiles={[]}
          activeFilePath={null}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onAction={onAction}
        />
      );
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-file"]')?.click();
    });

    const fileDropdown = container.querySelector('[data-testid="menu-dropdown-file"]');
    const itemsText = Array.from(fileDropdown?.querySelectorAll('.menu-dropdown-item') ?? []).map(
      (el) => el.textContent
    );
    const openFolderIdx = itemsText.findIndex((t) => t?.includes('打开文件夹'));
    const recentIdx = itemsText.findIndex((t) => t?.includes('历史文件'));
    expect(openFolderIdx).toBeGreaterThanOrEqual(0);
    expect(recentIdx).toBe(openFolderIdx + 1);

    const recentTrigger = container.querySelector<HTMLButtonElement>('[data-testid="menu-item-recent-files"]');
    act(() => {
      recentTrigger?.click();
    });

    const emptyBtn = container.querySelector<HTMLButtonElement>('[data-testid="recent-files-empty"]');
    expect(emptyBtn?.disabled).toBe(true);
    expect(emptyBtn?.textContent).toContain('暂无历史文件');
    expect(container.querySelector('[data-testid="recent-files-clear"]')).toBeNull();

    // Close menu with Escape before rendering non-empty state
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="menu-dropdown-file"]')).toBeNull();

    // 2. Non-empty recent files list with sample + disk entries
    const entries: RecentFileEntry[] = [
      {
        id: 'sample-welcome',
        name: '欢迎使用 & 功能指南.md',
        path: 'samples/欢迎使用 & 功能指南.md',
        isSample: true,
        openedAt: 2000,
      },
      {
        id: 'disk-notes',
        name: 'notes.md',
        path: 'E:\\Docs\\Work\\notes.md',
        openedAt: 1000,
      },
    ];

    act(() => {
      root.render(
        <MenuBar
          language="zh-CN"
          docTitle="notes"
          isDirty={false}
          viewMode="wysiwyg"
          sidebarOpen={true}
          recentFiles={entries}
          activeFilePath={'E:\\Docs\\Work\\notes.md'}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onAction={onAction}
        />
      );
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-file"]')?.click();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-item-recent-files"]')?.click();
    });

    const submenu = container.querySelector('[data-testid="menu-submenu-recent-files"]');
    expect(submenu).not.toBeNull();

    const firstRecent = submenu?.querySelector<HTMLButtonElement>('[data-testid="recent-file-item-0"]');
    const secondRecent = submenu?.querySelector<HTMLButtonElement>('[data-testid="recent-file-item-1"]');
    expect(firstRecent?.textContent).toContain('欢迎使用 & 功能指南.md');
    expect(firstRecent?.textContent).toContain('示例');
    expect(secondRecent?.textContent).toContain('notes.md');
    expect(secondRecent?.textContent).toContain('E:\\Docs\\Work');
    expect(secondRecent?.classList.contains('active')).toBe(true);
    expect(secondRecent?.querySelector('svg')).not.toBeNull();

    act(() => {
      firstRecent?.click();
    });
    expect(onAction).toHaveBeenCalledWith('open-recent-file', entries[0]);
    expect(container.querySelector('[data-testid="menu-dropdown-file"]')).toBeNull();

    // Re-open and click Clear Recent Files
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-file"]')?.click();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-item-recent-files"]')?.click();
    });
    const clearBtn = container.querySelector<HTMLButtonElement>('[data-testid="recent-files-clear"]');
    expect(clearBtn?.textContent).toContain('清空历史记录');
    act(() => {
      clearBtn?.click();
    });
    expect(onAction).toHaveBeenLastCalledWith('clear-recent-files');
    expect(container.querySelector('[data-testid="menu-dropdown-file"]')).toBeNull();
  });

  it('keeps single-icon source toggle in StatusBar left and removes diagram/draw shortcuts', () => {
    const onToggleSourceMode = vi.fn();
    act(() => {
      root.render(
        <StatusBar
          language="zh-CN"
          sidebarOpen={true}
          viewMode="wysiwyg"
          preferences={{ ...DEFAULT_PREFERENCES }}
          stats={SAMPLE_STATS}
          isDirty={false}
          cursorLine={1}
          cursorColumn={1}
          onToggleSidebar={vi.fn()}
          onToggleSourceMode={onToggleSourceMode}
          onToggleFocusMode={vi.fn()}
          onToggleTypewriterMode={vi.fn()}
          onSelectTheme={vi.fn()}
        />
      );
    });

    expect(container.querySelector('[data-testid="status-insert-diagram"]')).toBeNull();
    expect(container.querySelector('[data-testid="status-insert-draw"]')).toBeNull();

    const sourceBtn = container.querySelector<HTMLButtonElement>('[data-testid="status-toggle-source"]');
    expect(sourceBtn).not.toBeNull();
    expect(sourceBtn?.querySelector('span')).toBeNull();
    expect(sourceBtn?.querySelector('svg')).not.toBeNull();
    expect(sourceBtn?.getAttribute('title')).toBeTruthy();
    expect(sourceBtn?.getAttribute('aria-label')).toBeTruthy();

    act(() => {
      sourceBtn?.click();
    });
    expect(onToggleSourceMode).toHaveBeenCalledTimes(1);
  });

  it('provides StatusBar theme popover with all 6 themes and without day/night toggle', () => {
    const onSelectTheme = vi.fn();

    const renderBar = (theme: AppPreferences['theme']) => {
      act(() => {
        root.render(
          <StatusBar
            language="zh-CN"
            sidebarOpen={true}
            viewMode="wysiwyg"
            preferences={{ ...DEFAULT_PREFERENCES, theme }}
            stats={SAMPLE_STATS}
            isDirty={false}
            cursorLine={3}
            cursorColumn={7}
            onToggleSidebar={vi.fn()}
            onToggleSourceMode={vi.fn()}
            onToggleFocusMode={vi.fn()}
            onToggleTypewriterMode={vi.fn()}
            onSelectTheme={onSelectTheme}
          />
        );
      });
    };

    renderBar('github');

    const themePill = container.querySelector<HTMLButtonElement>('[data-testid="status-theme-pill"]');
    expect(themePill?.textContent).toContain('GitHub 清新');
    expect(container.querySelector('[data-testid="status-day-night-toggle"]')).toBeNull();

    // Open theme popover
    act(() => {
      themePill?.click();
    });

    const popover = container.querySelector('[data-testid="status-theme-popover"]');
    expect(popover).not.toBeNull();
    const themeOptions = popover?.querySelectorAll('.status-theme-option');
    expect(themeOptions?.length).toBe(THEME_OPTIONS.length);

    // Select night theme from popover
    const nightOption = popover?.querySelector<HTMLButtonElement>('[data-testid="status-theme-option-night"]');
    expect(nightOption).not.toBeNull();
    act(() => {
      nightOption?.click();
    });
    expect(onSelectTheme).toHaveBeenCalledWith('night');
    expect(container.querySelector('[data-testid="status-theme-popover"]')).toBeNull();

    // Re-open and close with Escape
    act(() => {
      themePill?.click();
    });
    expect(container.querySelector('[data-testid="status-theme-popover"]')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="status-theme-popover"]')).toBeNull();

    // Re-open and close on outside click
    act(() => {
      themePill?.click();
    });
    expect(container.querySelector('[data-testid="status-theme-popover"]')).not.toBeNull();
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="status-theme-popover"]')).toBeNull();

    // Ensure day/night toggle stays absent on dark themes as well
    renderBar('night');
    expect(container.querySelector('[data-testid="status-day-night-toggle"]')).toBeNull();
  });

  it('disables autoSave by default, migrates v1/legacy preferences to rxmd:preferences:v2 with autoSave reset to false, and widens slider', () => {
    expect(PREFERENCES_STORAGE_KEY).toBe('rxmd:preferences:v2');
    expect(DEFAULT_PREFERENCES.autoSave).toBe(false);
    expect(DEFAULT_PREFERENCES.contentWidth).toBe(1200);
    const fresh = loadStoredPreferences();
    expect(fresh.autoSave).toBe(false);
    expect(fresh.contentWidth).toBe(1200);

    // rxmd:preferences:v1 migrates to rxmd:preferences:v2, preserves theme/width/language, and resets autoSave to false
    window.localStorage.setItem(
      LEGACY_RXMD_V1_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        autoSave: true,
        theme: 'night',
        language: 'en-US',
        contentWidth: 960,
      })
    );
    const migratedFromRxmdV1 = loadStoredPreferences();
    expect(migratedFromRxmdV1.autoSave).toBe(false);
    expect(migratedFromRxmdV1.theme).toBe('night');
    expect(migratedFromRxmdV1.language).toBe('en-US');
    expect(migratedFromRxmdV1.contentWidth).toBe(960);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"autoSave":false');
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"theme":"night"');

    // Legacy v1 <= 900 upgrades to 1200, resets autoSave to false, and writes rxmd:preferences:v2
    window.localStorage.clear();
    window.localStorage.setItem(
      LEGACY_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ autoSave: true, theme: 'newsprint', contentWidth: 860 })
    );
    const migratedNarrow = loadStoredPreferences();
    expect(migratedNarrow.autoSave).toBe(false);
    expect(migratedNarrow.theme).toBe('newsprint');
    expect(migratedNarrow.contentWidth).toBe(1200);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"contentWidth":1200');
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"autoSave":false');

    // Legacy v1 > 900 keeps custom width on migration and resets autoSave to false
    window.localStorage.clear();
    window.localStorage.setItem(
      LEGACY_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ autoSave: true, theme: 'night', contentWidth: 1080 })
    );
    const migratedWide = loadStoredPreferences();
    expect(migratedWide.autoSave).toBe(false);
    expect(migratedWide.contentWidth).toBe(1080);

    // Legacy typora-studio v2 migrates seamlessly to rxmd:preferences:v2 keeping user settings with autoSave reset to false
    window.localStorage.clear();
    window.localStorage.setItem(
      LEGACY_V2_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ autoSave: true, theme: 'gothic', language: 'en-US', contentWidth: 780 })
    );
    const migratedFromV2 = loadStoredPreferences();
    expect(migratedFromV2.autoSave).toBe(false);
    expect(migratedFromV2.theme).toBe('gothic');
    expect(migratedFromV2.language).toBe('en-US');
    expect(migratedFromV2.contentWidth).toBe(780);
    expect(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)).toContain('"theme":"gothic"');

    // Existing rxmd:preferences:v2 keeps user-chosen width and explicit opt-in autoSave
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ contentWidth: 760, autoSave: true })
    );
    const existingV2 = loadStoredPreferences();
    expect(existingV2.contentWidth).toBe(760);
    expect(existingV2.autoSave).toBe(true);

    // PreferencesModal renders Auto Save toggle off by default and preserves slider bounds
    act(() => {
      root.render(
        <PreferencesModal
          isOpen={true}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onUpdate={vi.fn()}
          onReset={vi.fn()}
          onClose={vi.fn()}
        />
      );
    });
    const autoSaveToggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="pref-autosave-toggle"]'
    );
    expect(autoSaveToggle?.getAttribute('aria-checked')).toBe('false');

    const editorTab = container.querySelector<HTMLButtonElement>('[data-testid="pref-tab-editor"]');
    act(() => {
      editorTab?.click();
    });
    const widthSlider = container.querySelector<HTMLInputElement>('[data-testid="pref-width-slider"]');
    expect(widthSlider?.min).toBe('680');
    expect(widthSlider?.max).toBe('1680');
    expect(widthSlider?.step).toBe('20');
    expect(widthSlider?.value).toBe('1200');
  });

  it('uses Rxmd branding across i18n and AboutModal without Typora Studio strings', () => {
    const zh = getMessages('zh-CN');
    const en = getMessages('en-US');
    expect(zh.app.name).toBe('Rxmd');
    expect(en.app.name).toBe('Rxmd');
    expect(zh.menu.items.about).toBe('关于 Rxmd');
    expect(en.menu.items.about).toBe('About Rxmd');
    expect(zh.menu.items.recentFiles).toBe('历史文件');
    expect(en.menu.items.recentFiles).toBe('Recent Files');
    expect(zh.menu.items.clearRecentFiles).toBe('清空历史记录');
    expect(en.menu.items.clearRecentFiles).toBe('Clear Recent Files');
    expect(zh.menu.items.emptyRecentFiles).toBe('暂无历史文件');
    expect(en.menu.items.emptyRecentFiles).toBe('No Recent Files');

    act(() => {
      root.render(
        <AboutModal
          isOpen={true}
          language="zh-CN"
          appInfo={{
            name: 'Rxmd',
            version: '1.0.0',
            platform: 'win32',
            electronVersion: '39.0.0',
            nodeVersion: '22.0.0',
            chromeVersion: '132.0.0',
            isElectron: true,
          }}
          onClose={vi.fn()}
        />
      );
    });

    const modalText = container.querySelector('[data-testid="about-modal"]')?.textContent ?? '';
    expect(modalText).toContain('Rxmd');
    expect(modalText).not.toContain('Typora Studio');
  });

  it('uses 1200px default width fallback in standalone HTML export', () => {
    const html = buildStandaloneHtml({
      title: 'Width Check',
      bodyHtml: '<p>Hello</p>',
      theme: 'github',
    });
    expect(html).toContain('--editor-max-width: 1200px;');
    expect(html).toContain('max-width: var(--editor-max-width, 1200px);');
  });

  it('constrains PreferencesModal grid rows, resets tab scrollTop, and keeps shared modals/menus scrollable when non-fullscreen', () => {
    act(() => {
      root.render(
        <PreferencesModal
          isOpen={true}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onUpdate={vi.fn()}
          onReset={vi.fn()}
          onClose={vi.fn()}
        />
      );
    });

    const modalCard = container.querySelector<HTMLElement>('[data-testid="preferences-modal"]');
    expect(modalCard?.classList.contains('modal-card--preferences')).toBe(true);

    const prefContent = container.querySelector<HTMLElement>('.preferences-content');
    expect(prefContent).not.toBeNull();
    if (prefContent) {
      prefContent.scrollTop = 180;
    }

    // Switching tabs resets scrollTop to top and renders full shortcuts list
    const shortcutsTab = container.querySelector<HTMLButtonElement>('[data-testid="pref-tab-shortcuts"]');
    act(() => {
      shortcutsTab?.click();
    });
    expect(prefContent?.scrollTop).toBe(0);
    const shortcutLabels = Array.from(
      container.querySelectorAll('.preferences-content .preferences-row .preferences-label')
    ).map((el) => el.textContent);
    expect(shortcutLabels).toContain('打开图表与白板库');
    expect(shortcutLabels).toContain('插入表格');
    expect(shortcutLabels.length).toBe(getMessages('zh-CN').preferences.shortcutsList.length + 2);

    // MenuBar marks non-submenu dropdowns (like Paragraph) scrollable while leaving File submenu dropdown unclipped
    act(() => {
      root.render(
        <MenuBar
          language="zh-CN"
          docTitle="测试文档"
          isDirty={false}
          viewMode="wysiwyg"
          sidebarOpen={true}
          recentFiles={[]}
          activeFilePath={null}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onAction={vi.fn()}
        />
      );
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-paragraph"]')?.click();
    });
    const paragraphDropdown = container.querySelector('[data-testid="menu-dropdown-paragraph"]');
    expect(paragraphDropdown?.classList.contains('menu-dropdown--scrollable')).toBe(true);

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-file"]')?.click();
    });
    const fileDropdown = container.querySelector('[data-testid="menu-dropdown-file"]');
    expect(fileDropdown?.classList.contains('menu-dropdown--scrollable')).toBe(false);

    // CSS regression guards for Preferences, shared modals, toolbars, and lightbox
    const appCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/app.css'), 'utf8').replace(/\r\n/g, '\n');
    const editorCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/editor.css'), 'utf8').replace(/\r\n/g, '\n');

    expect(appCss).toContain('.modal-card--preferences {\n  height: min(632px, 86vh, calc(100vh - 40px));\n}');
    expect(appCss).toContain('grid-template-rows: minmax(0, 1fr);\n  overflow: hidden;');
    expect(appCss).toContain('grid-template-rows: auto minmax(0, 1fr);');
    expect(appCss).not.toContain('min-height: 430px;');
    expect(appCss).toContain('.modal-body > * {\n  flex-shrink: 0;\n}');
    expect(appCss).toContain('.menu-dropdown--scrollable {\n  max-height: calc(100vh - var(--menubar-height) - 16px);\n  overflow-y: auto;');
    expect(appCss).toContain('.media-lightbox-controls {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  flex-wrap: wrap;\n  flex: 0 1 auto;');
    expect(editorCss).toContain('grid-template-columns: minmax(220px, 42%) minmax(0, 1fr);');
    expect(editorCss).toContain('.table-toolbar {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  max-width: calc(100% - 24px);');
  });

  it('keeps hovered neighbor menu open when clicked instead of toggling it shut', () => {
    act(() => {
      root.render(
        <MenuBar
          language="zh-CN"
          docTitle="测试文档"
          isDirty={false}
          viewMode="wysiwyg"
          sidebarOpen={true}
          recentFiles={[]}
          activeFilePath={null}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onAction={vi.fn()}
        />
      );
    });

    const fileTrigger = container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-file"]')!;
    const diagramsTrigger = container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-diagrams"]')!;

    act(() => {
      fileTrigger.click();
    });
    expect(container.querySelector('[data-testid="menu-dropdown-file"]')).not.toBeNull();

    // Hovering neighbor switches open menu, and immediate click keeps it open instead of closing
    act(() => {
      diagramsTrigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="menu-dropdown-diagrams"]')).not.toBeNull();

    act(() => {
      diagramsTrigger.click();
    });
    expect(container.querySelector('[data-testid="menu-dropdown-diagrams"]')).not.toBeNull();

    // Second deliberate click on already-open trigger closes it
    act(() => {
      diagramsTrigger.click();
    });
    expect(container.querySelector('[data-testid="menu-dropdown-diagrams"]')).toBeNull();
  });

  it('closes FindReplaceBar on Escape from toolbar buttons and re-focuses find input when focusTrigger increments', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const baseFind = {
      isOpen: true,
      showReplace: true,
      query: 'hello',
      replaceText: 'world',
      caseSensitive: false,
      wholeWord: false,
      useRegex: false,
      currentMatch: 1,
      totalMatches: 2,
    };

    try {
      act(() => {
        root.render(
          <FindReplaceBar
            findState={baseFind}
            language="zh-CN"
            focusTrigger={1}
            onChange={vi.fn()}
            onNext={vi.fn()}
            onPrevious={vi.fn()}
            onReplace={vi.fn()}
            onReplaceAll={vi.fn()}
            onClose={onClose}
          />
        );
      });
      act(() => {
        vi.runAllTimers();
      });

      const findInput = container.querySelector<HTMLInputElement>('.find-input')!;
      const toggleBtn = container.querySelector<HTMLButtonElement>('.find-toggle-btn')!;
      expect(document.activeElement).toBe(findInput);

      // Focus toggle button then increment focusTrigger (simulates pressing Ctrl+F while already open)
      toggleBtn.focus();
      expect(document.activeElement).toBe(toggleBtn);

      act(() => {
        root.render(
          <FindReplaceBar
            findState={baseFind}
            language="zh-CN"
            focusTrigger={2}
            onChange={vi.fn()}
            onNext={vi.fn()}
            onPrevious={vi.fn()}
            onReplace={vi.fn()}
            onReplaceAll={vi.fn()}
            onClose={onClose}
          />
        );
      });
      act(() => {
        vi.runAllTimers();
      });
      expect(document.activeElement).toBe(findInput);

      // Pressing Escape while focus is on a bar button still closes the Find/Replace bar
      toggleBtn.focus();
      act(() => {
        toggleBtn.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exposes GitHub Alert quick-insert items inside the Paragraph menu', () => {
    const onAction = vi.fn();
    act(() => {
      root.render(
        <MenuBar
          language="zh-CN"
          docTitle="测试文档"
          isDirty={false}
          viewMode="wysiwyg"
          sidebarOpen={true}
          recentFiles={[]}
          activeFilePath={null}
          preferences={{ ...DEFAULT_PREFERENCES }}
          onAction={onAction}
        />
      );
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="menu-trigger-paragraph"]')?.click();
    });
    const dropdown = container.querySelector('[data-testid="menu-dropdown-paragraph"]');
    expect(dropdown?.classList.contains('menu-dropdown--scrollable')).toBe(true);

    const items = Array.from(dropdown?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? []);
    const noteItem = items.find((btn) => btn.textContent?.includes('Note 说明'));
    const cautionItem = items.find((btn) => btn.textContent?.includes('Caution 注意'));
    expect(noteItem).toBeDefined();
    expect(cautionItem).toBeDefined();

    act(() => {
      noteItem?.click();
    });
    expect(onAction).toHaveBeenCalledWith('insert-alert', 'note');
  });
});
