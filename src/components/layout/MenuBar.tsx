import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  PenTool,
  Sparkles,
} from 'lucide-react';
import {
  THEME_OPTIONS,
  type AppPreferences,
  type LanguageCode,
  type MenuAction,
  type RecentFileEntry,
  type ViewMode,
} from '../../types/typora';
import { getMessages } from '../../utils/i18n';

export interface MenuBarProps {
  language: LanguageCode;
  docTitle: string;
  isDirty: boolean;
  isSample?: boolean;
  viewMode: ViewMode;
  sidebarOpen: boolean;
  recentFiles: RecentFileEntry[];
  activeFilePath?: string | null;
  preferences: AppPreferences;
  onAction: (action: MenuAction, payload?: unknown) => void;
}

type DropdownEntry =
  | { kind: 'separator'; key: string }
  | { kind: 'label'; key: string; label: string }
  | { kind: 'submenu'; key: 'recent-files'; label: string }
  | {
      kind: 'item';
      key: string;
      label: string;
      action: MenuAction;
      payload?: unknown;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      danger?: boolean;
    };

interface TopMenuDef {
  id: string;
  label: string;
  alignRight?: boolean;
  entries: DropdownEntry[];
}

const DIAGRAM_PRESET_ITEMS: Array<{
  id: string;
  label: Record<LanguageCode, string>;
  badge?: string;
}> = [
  { id: 'architecture-beta', label: { 'zh-CN': '云架构图 (architecture-beta)', 'en-US': 'Architecture (beta)' }, badge: 'NEW' },
  { id: 'kanban', label: { 'zh-CN': '敏捷看板 (kanban)', 'en-US': 'Kanban Board' }, badge: 'NEW' },
  { id: 'mindmap', label: { 'zh-CN': '思维导图 (mindmap)', 'en-US': 'Mindmap' } },
  { id: 'radar-beta', label: { 'zh-CN': '雷达图 (radar-beta)', 'en-US': 'Radar Chart (beta)' }, badge: 'NEW' },
  { id: 'xychart-beta', label: { 'zh-CN': '柱状/折线图 (xychart-beta)', 'en-US': 'XY Chart (beta)' }, badge: 'NEW' },
  { id: 'ishikawa-beta', label: { 'zh-CN': '鱼骨因果图 (ishikawa-beta)', 'en-US': 'Ishikawa Fishbone' }, badge: 'NEW' },
  { id: 'packet-beta', label: { 'zh-CN': '网络包结构 (packet-beta)', 'en-US': 'Packet Diagram' }, badge: 'NEW' },
  { id: 'flowchart', label: { 'zh-CN': '流程图 (flowchart)', 'en-US': 'Flowchart' } },
  { id: 'sequenceDiagram', label: { 'zh-CN': '时序图 (sequenceDiagram)', 'en-US': 'Sequence Diagram' } },
];

function getRecentPathHint(filePath: string): string {
  const normalized = String(filePath || '').replace(/[\\/]+$/, '');
  const sepIdx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (sepIdx < 0) return '';
  if (sepIdx === 0) return normalized.slice(0, 1);
  return normalized.slice(0, sepIdx);
}

function isSameRecentPath(entryPath: string, activeFilePath?: string | null): boolean {
  if (!activeFilePath) return false;
  if (entryPath === activeFilePath) return true;
  if (/^[A-Za-z]:[\\/]/.test(entryPath) && /^[A-Za-z]:[\\/]/.test(activeFilePath)) {
    return (
      entryPath.replace(/\//g, '\\').toLowerCase() ===
      activeFilePath.replace(/\//g, '\\').toLowerCase()
    );
  }
  return false;
}

export const MenuBar: React.FC<MenuBarProps> = ({
  language,
  docTitle,
  isDirty,
  isSample = false,
  viewMode,
  sidebarOpen,
  recentFiles = [],
  activeFilePath = null,
  preferences,
  onAction,
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [openSubmenuKey, setOpenSubmenuKey] = useState<string | null>(null);
  const menubarRef = useRef<HTMLDivElement | null>(null);
  const hoverOpenedMenuIdRef = useRef<string | null>(null);
  const msg = getMessages(language);

  useEffect(() => {
    setOpenSubmenuKey(null);
  }, [openMenuId]);

  useEffect(() => {
    if (!openMenuId) {
      hoverOpenedMenuIdRef.current = null;
      return;
    }

    const handleMouseDown = (e: MouseEvent) => {
      if (menubarRef.current && !menubarRef.current.contains(e.target as Node)) {
        hoverOpenedMenuIdRef.current = null;
        setOpenMenuId(null);
        setOpenSubmenuKey(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
        setOpenSubmenuKey(null);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuId]);

  const menus: TopMenuDef[] = useMemo(() => {
    const m = msg.menu;
    const mi = m.items;
    const isSource = viewMode === 'source';

    return [
      {
        id: 'file',
        label: m.file,
        entries: [
          { kind: 'item', key: 'new', label: mi.newFile, action: 'new-file', shortcut: 'Ctrl+N' },
          { kind: 'item', key: 'open', label: mi.openFile, action: 'open-file', shortcut: 'Ctrl+O' },
          { kind: 'item', key: 'open-folder', label: mi.openFolder, action: 'open-folder', shortcut: 'Ctrl+Shift+O' },
          { kind: 'submenu', key: 'recent-files', label: mi.recentFiles },
          { kind: 'separator', key: 'sep-f1' },
          { kind: 'item', key: 'save', label: mi.save, action: 'save', shortcut: 'Ctrl+S' },
          { kind: 'item', key: 'save-as', label: mi.saveAs, action: 'save-as', shortcut: 'Ctrl+Shift+S' },
          { kind: 'separator', key: 'sep-f2' },
          { kind: 'item', key: 'export-html', label: mi.exportHtml, action: 'export-html' },
          { kind: 'item', key: 'export-pdf', label: mi.exportPdf, action: 'export-pdf' },
          { kind: 'item', key: 'export-md', label: mi.exportMarkdown, action: 'export-markdown' },
          { kind: 'separator', key: 'sep-f3' },
          { kind: 'item', key: 'prefs', label: mi.preferences, action: 'preferences', shortcut: 'Ctrl+,' },
        ],
      },
      {
        id: 'edit',
        label: m.edit,
        entries: [
          { kind: 'item', key: 'undo', label: mi.undo, action: 'undo', shortcut: 'Ctrl+Z' },
          { kind: 'item', key: 'redo', label: mi.redo, action: 'redo', shortcut: 'Ctrl+Y' },
          { kind: 'separator', key: 'sep-e1' },
          { kind: 'item', key: 'copy-md', label: mi.copyAsMarkdown, action: 'copy-as-markdown' },
          { kind: 'item', key: 'paste-plain', label: mi.pasteAsPlainText, action: 'paste-as-plain-text' },
          { kind: 'separator', key: 'sep-e2' },
          { kind: 'item', key: 'find', label: mi.find, action: 'find', shortcut: 'Ctrl+F' },
          { kind: 'item', key: 'replace', label: mi.replace, action: 'replace', shortcut: 'Ctrl+H' },
        ],
      },
      {
        id: 'paragraph',
        label: m.paragraph,
        entries: [
          { kind: 'item', key: 'h1', label: mi.heading1, action: 'heading-1', shortcut: 'Ctrl+1', disabled: isSource },
          { kind: 'item', key: 'h2', label: mi.heading2, action: 'heading-2', shortcut: 'Ctrl+2', disabled: isSource },
          { kind: 'item', key: 'h3', label: mi.heading3, action: 'heading-3', shortcut: 'Ctrl+3', disabled: isSource },
          { kind: 'item', key: 'h4', label: mi.heading4, action: 'heading-4', shortcut: 'Ctrl+4', disabled: isSource },
          { kind: 'item', key: 'h5', label: mi.heading5, action: 'heading-5', shortcut: 'Ctrl+5', disabled: isSource },
          { kind: 'item', key: 'h6', label: mi.heading6, action: 'heading-6', shortcut: 'Ctrl+6', disabled: isSource },
          { kind: 'item', key: 'p', label: mi.paragraph, action: 'paragraph', shortcut: 'Ctrl+0', disabled: isSource },
          { kind: 'separator', key: 'sep-p1' },
          { kind: 'item', key: 'quote', label: mi.quote, action: 'blockquote', disabled: isSource },
          { kind: 'separator', key: 'sep-p-alert' },
          { kind: 'label', key: 'lbl-alerts', label: mi.alertsGroup },
          { kind: 'item', key: 'alert-note', label: mi.alertNote, action: 'insert-alert', payload: 'note' },
          { kind: 'item', key: 'alert-tip', label: mi.alertTip, action: 'insert-alert', payload: 'tip' },
          { kind: 'item', key: 'alert-important', label: mi.alertImportant, action: 'insert-alert', payload: 'important' },
          { kind: 'item', key: 'alert-warning', label: mi.alertWarning, action: 'insert-alert', payload: 'warning' },
          { kind: 'item', key: 'alert-caution', label: mi.alertCaution, action: 'insert-alert', payload: 'caution' },
          { kind: 'separator', key: 'sep-p-after-alert' },
          { kind: 'item', key: 'code-fence', label: mi.codeFence, action: 'insert-code-block', shortcut: 'Ctrl+Shift+K' },
          { kind: 'item', key: 'math-block', label: mi.mathBlock, action: 'insert-math-block', shortcut: 'Ctrl+Shift+M' },
          { kind: 'item', key: 'table', label: mi.table, action: 'insert-table', shortcut: 'Ctrl+T' },
          { kind: 'item', key: 'hr', label: mi.horizontalRule, action: 'horizontal-rule' },
          { kind: 'separator', key: 'sep-p2' },
          { kind: 'item', key: 'ol', label: mi.orderedList, action: 'ordered-list', disabled: isSource },
          { kind: 'item', key: 'ul', label: mi.bulletList, action: 'bullet-list', disabled: isSource },
          { kind: 'item', key: 'task', label: mi.taskList, action: 'task-list', disabled: isSource },
          { kind: 'separator', key: 'sep-p3' },
          { kind: 'item', key: 'toc', label: mi.toc, action: 'insert-toc' },
          { kind: 'item', key: 'frontmatter', label: mi.frontmatter, action: 'insert-frontmatter' },
        ],
      },
      {
        id: 'format',
        label: m.format,
        entries: [
          { kind: 'item', key: 'bold', label: mi.bold, action: 'bold', shortcut: 'Ctrl+B', disabled: isSource },
          { kind: 'item', key: 'italic', label: mi.italic, action: 'italic', shortcut: 'Ctrl+I', disabled: isSource },
          { kind: 'item', key: 'underline', label: mi.underline, action: 'underline', shortcut: 'Ctrl+U', disabled: isSource },
          { kind: 'item', key: 'strike', label: mi.strike, action: 'strike', disabled: isSource },
          { kind: 'item', key: 'highlight', label: mi.highlight, action: 'highlight', disabled: isSource },
          { kind: 'separator', key: 'sep-fm1' },
          { kind: 'item', key: 'inline-code', label: mi.inlineCode, action: 'inline-code', disabled: isSource },
          { kind: 'item', key: 'inline-math', label: mi.inlineMath, action: 'inline-math', disabled: isSource },
          { kind: 'item', key: 'sub', label: mi.subscript, action: 'subscript', disabled: isSource },
          { kind: 'item', key: 'sup', label: mi.superscript, action: 'superscript', disabled: isSource },
          { kind: 'separator', key: 'sep-fm2' },
          { kind: 'item', key: 'link', label: mi.link, action: 'link', shortcut: 'Ctrl+K', disabled: isSource },
          { kind: 'item', key: 'image', label: mi.image, action: 'image', disabled: isSource },
          { kind: 'separator', key: 'sep-fm3' },
          { kind: 'item', key: 'clear', label: mi.clearFormat, action: 'clear-format', shortcut: 'Ctrl+\\', disabled: isSource },
        ],
      },
      {
        id: 'view',
        label: m.view,
        entries: [
          {
            kind: 'item',
            key: 'sidebar',
            label: mi.toggleSidebar,
            action: 'toggle-sidebar',
            shortcut: 'Ctrl+Shift+L',
            checked: sidebarOpen,
          },
          { kind: 'separator', key: 'sep-v1' },
          {
            kind: 'item',
            key: 'source',
            label: mi.toggleSource,
            action: 'toggle-source',
            shortcut: 'Ctrl+/',
            checked: isSource,
          },
          {
            kind: 'item',
            key: 'focus',
            label: mi.focusMode,
            action: 'toggle-focus-mode',
            shortcut: 'F8',
            checked: preferences.focusMode,
          },
          {
            kind: 'item',
            key: 'typewriter',
            label: mi.typewriterMode,
            action: 'toggle-typewriter-mode',
            shortcut: 'F9',
            checked: preferences.typewriterMode,
          },
          { kind: 'separator', key: 'sep-v2' },
          { kind: 'item', key: 'zoom-in', label: mi.zoomIn, action: 'zoom-in', shortcut: 'Ctrl+=' },
          { kind: 'item', key: 'zoom-out', label: mi.zoomOut, action: 'zoom-out', shortcut: 'Ctrl+-' },
          { kind: 'item', key: 'zoom-reset', label: mi.zoomReset, action: 'zoom-reset', shortcut: 'Ctrl+Shift+0' },
        ],
      },
      {
        id: 'themes',
        label: m.themes,
        entries: THEME_OPTIONS.map((t) => ({
          kind: 'item' as const,
          key: `theme-${t.id}`,
          label: t.label[language],
          action: `theme:${t.id}` as MenuAction,
          checked: preferences.theme === t.id,
        })),
      },
      {
        id: 'diagrams',
        label: language === 'zh-CN' ? '图表' : 'Diagrams',
        entries: [
          {
            kind: 'item',
            key: 'gallery',
            label: mi.diagramGallery,
            action: 'diagram-gallery',
            shortcut: 'Ctrl+Shift+D',
          },
          { kind: 'separator', key: 'sep-d1' },
          {
            kind: 'item',
            key: 'insert-mermaid',
            label: mi.insertMermaid,
            action: 'insert-diagram',
          },
          {
            kind: 'item',
            key: 'insert-draw',
            label: mi.insertDraw,
            action: 'insert-draw',
          },
          { kind: 'separator', key: 'sep-d2' },
          {
            kind: 'label',
            key: 'lbl-presets',
            label: language === 'zh-CN' ? 'Mermaid v12 快速插入' : 'Mermaid v12 Quick Insert',
          },
          ...DIAGRAM_PRESET_ITEMS.map((preset) => ({
            kind: 'item' as const,
            key: `preset-${preset.id}`,
            label: preset.label[language],
            action: 'insert-diagram-preset' as MenuAction,
            payload: preset.id,
            shortcut: preset.badge,
          })),
        ],
      },
      {
        id: 'help',
        label: m.help,
        entries: [
          { kind: 'item', key: 'about', label: mi.about, action: 'about' },
          { kind: 'item', key: 'check-updates', label: mi.checkUpdates, action: 'check-updates' },
          { kind: 'separator', key: 'sep-h1' },
          {
            kind: 'item',
            key: 'open-export',
            label: language === 'zh-CN' ? '导出文档...' : 'Export Document...',
            action: 'open-export',
          },
          { kind: 'item', key: 'help-prefs', label: mi.preferences, action: 'preferences', shortcut: 'Ctrl+,' },
        ],
      },
    ];
  }, [language, msg, preferences.focusMode, preferences.theme, preferences.typewriterMode, sidebarOpen, viewMode]);

  const handleSelectItem = (entry: Extract<DropdownEntry, { kind: 'item' }>) => {
    if (entry.disabled) return;
    hoverOpenedMenuIdRef.current = null;
    setOpenSubmenuKey(null);
    setOpenMenuId(null);
    onAction(entry.action, entry.payload);
  };

  return (
    <header className="app-menubar" ref={menubarRef} role="menubar" data-testid="app-menubar">
      <div className="menubar-left">
        <nav className="menubar-menus" aria-label="Main Menu">
          {menus.map((menu) => {
            const isOpen = openMenuId === menu.id;
            const hasSubmenu = menu.entries.some((entry) => entry.kind === 'submenu');
            return (
              <div key={menu.id} className="menu-item-wrapper">
                <button
                  type="button"
                  className={`menu-trigger${isOpen ? ' active' : ''}`}
                  aria-expanded={isOpen}
                  aria-haspopup="menu"
                  data-testid={`menu-trigger-${menu.id}`}
                  onClick={() => {
                    if (hoverOpenedMenuIdRef.current === menu.id && openMenuId === menu.id) {
                      hoverOpenedMenuIdRef.current = null;
                      return;
                    }
                    hoverOpenedMenuIdRef.current = null;
                    setOpenMenuId((prev) => (prev === menu.id ? null : menu.id));
                  }}
                  onMouseEnter={() => {
                    if (openMenuId && openMenuId !== menu.id) {
                      hoverOpenedMenuIdRef.current = menu.id;
                      setOpenMenuId(menu.id);
                    }
                  }}
                >
                  {menu.label}
                </button>

                {isOpen && (
                  <div
                    className={`menu-dropdown${menu.alignRight ? ' menu-dropdown--right' : ''}${hasSubmenu ? '' : ' menu-dropdown--scrollable'}`}
                    role="menu"
                    data-testid={`menu-dropdown-${menu.id}`}
                    onMouseEnter={() => {
                      hoverOpenedMenuIdRef.current = null;
                    }}
                  >
                    {menu.entries.map((entry) => {
                      if (entry.kind === 'separator') {
                        return <div key={entry.key} className="menu-dropdown-divider" role="separator" />;
                      }
                      if (entry.kind === 'label') {
                        return (
                          <div key={entry.key} className="menu-dropdown-label">
                            {entry.label}
                          </div>
                        );
                      }
                      if (entry.kind === 'submenu') {
                        const isSubmenuOpen = openSubmenuKey === entry.key;
                        return (
                          <div
                            key={entry.key}
                            className="menu-submenu-wrapper"
                            onMouseEnter={() => setOpenSubmenuKey(entry.key)}
                            onMouseLeave={() =>
                              setOpenSubmenuKey((prev) => (prev === entry.key ? null : prev))
                            }
                          >
                            <button
                              type="button"
                              role="menuitem"
                              aria-haspopup="menu"
                              aria-expanded={isSubmenuOpen}
                              data-testid="menu-item-recent-files"
                              className={`menu-dropdown-item menu-dropdown-item--submenu${isSubmenuOpen ? ' active' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenSubmenuKey(entry.key);
                              }}
                            >
                              <span className="menu-dropdown-item-left">
                                <span className="menu-dropdown-check" />
                                <span>{entry.label}</span>
                              </span>
                              <span className="menu-dropdown-chevron">
                                <ChevronRight size={13} />
                              </span>
                            </button>

                            {isSubmenuOpen ? (
                              <div
                                className="menu-submenu"
                                role="menu"
                                data-testid="menu-submenu-recent-files"
                              >
                                {recentFiles.length === 0 ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled
                                    data-testid="recent-files-empty"
                                    className="menu-dropdown-item"
                                  >
                                    <span className="menu-dropdown-item-left">
                                      <span className="menu-dropdown-check" />
                                      <span>{msg.menu.items.emptyRecentFiles}</span>
                                    </span>
                                  </button>
                                ) : (
                                  <>
                                    <div className="menu-submenu-list">
                                      {recentFiles.map((fileEntry, index) => {
                                        const isActive = isSameRecentPath(
                                          fileEntry.path,
                                          activeFilePath
                                        );
                                        const pathHint = fileEntry.isSample
                                          ? ''
                                          : getRecentPathHint(fileEntry.path);
                                        return (
                                          <button
                                            key={fileEntry.id || `${fileEntry.path}-${index}`}
                                            type="button"
                                            role="menuitem"
                                            data-testid={`recent-file-item-${index}`}
                                            title={fileEntry.path}
                                            className={`menu-dropdown-item menu-submenu-entry${isActive ? ' active' : ''}`}
                                            onClick={() => {
                                              setOpenSubmenuKey(null);
                                              setOpenMenuId(null);
                                              onAction('open-recent-file', fileEntry);
                                            }}
                                          >
                                            <span className="menu-dropdown-item-left menu-submenu-entry-left">
                                              <span className="menu-dropdown-check">
                                                {isActive ? (
                                                  <Check size={13} strokeWidth={2.4} />
                                                ) : null}
                                              </span>
                                              <span className="menu-submenu-entry-text">
                                                <span className="menu-submenu-entry-name">
                                                  {fileEntry.name}
                                                </span>
                                                {!fileEntry.isSample && pathHint ? (
                                                  <span className="menu-submenu-entry-path">
                                                    {pathHint}
                                                  </span>
                                                ) : null}
                                              </span>
                                            </span>
                                            {fileEntry.isSample ? (
                                              <span className="menu-submenu-badge">
                                                {msg.app.sampleBadge}
                                              </span>
                                            ) : null}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    <div className="menu-dropdown-divider" role="separator" />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      data-testid="recent-files-clear"
                                      className="menu-dropdown-item danger"
                                      onClick={() => {
                                        setOpenSubmenuKey(null);
                                        setOpenMenuId(null);
                                        onAction('clear-recent-files');
                                      }}
                                    >
                                      <span className="menu-dropdown-item-left">
                                        <span className="menu-dropdown-check" />
                                        <span>{msg.menu.items.clearRecentFiles}</span>
                                      </span>
                                    </button>
                                  </>
                                )}
                              </div>
                            ) : null}
                          </div>
                        );
                      }
                      return (
                        <button
                          key={entry.key}
                          type="button"
                          role="menuitem"
                          disabled={entry.disabled}
                          className={`menu-dropdown-item${entry.danger ? ' danger' : ''}`}
                          onMouseEnter={() => {
                            if (openSubmenuKey) setOpenSubmenuKey(null);
                          }}
                          onClick={() => handleSelectItem(entry)}
                        >
                          <span className="menu-dropdown-item-left">
                            <span className="menu-dropdown-check">
                              {entry.checked ? <Check size={13} strokeWidth={2.4} /> : null}
                            </span>
                            <span>{entry.label}</span>
                          </span>
                          {entry.shortcut ? (
                            <span className="menu-dropdown-shortcut">{entry.shortcut}</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="menubar-center">
        <span className="menubar-doc-title" title={docTitle} data-testid="menubar-doc-title">
          {docTitle}
        </span>
        {isSample ? <span className="status-pill">{msg.app.sampleBadge}</span> : null}
        {isDirty ? (
          <span
            className="menubar-dirty-dot"
            title={msg.app.dirtyIndicator}
            aria-label={msg.app.dirtyIndicator}
            data-testid="menubar-dirty-dot"
          />
        ) : null}
      </div>

      <div className="menubar-right">
        <button
          type="button"
          className="menubar-pill-btn"
          data-testid="quick-diagram-gallery"
          title={`${msg.menu.items.diagramGallery} (Ctrl+Shift+D)`}
          onClick={() => onAction('diagram-gallery')}
        >
          <Sparkles size={13} />
          <span>{language === 'zh-CN' ? '图表库' : 'Diagrams'}</span>
        </button>

        <button
          type="button"
          className="menubar-pill-btn"
          data-testid="quick-insert-draw"
          title={msg.toolbar.draw}
          onClick={() => onAction('insert-draw')}
        >
          <PenTool size={13} />
          <span>{language === 'zh-CN' ? '手绘白板' : 'Sketch'}</span>
        </button>
      </div>
    </header>
  );
};
