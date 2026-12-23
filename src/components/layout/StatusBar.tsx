import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  Focus,
  Palette,
  PanelLeft,
} from 'lucide-react';
import {
  THEME_OPTIONS,
  THEME_SWATCH_PALETTES,
  type AppPreferences,
  type DocumentStats,
  type LanguageCode,
  type ThemeId,
  type ViewMode,
} from '../../types/typora';
import { formatMessage, getMessages } from '../../utils/i18n';

export interface StatusBarProps {
  language: LanguageCode;
  sidebarOpen: boolean;
  viewMode: ViewMode;
  preferences: AppPreferences;
  stats: DocumentStats;
  isDirty: boolean;
  cursorLine: number;
  cursorColumn: number;
  onToggleSidebar: () => void;
  onToggleSourceMode: () => void;
  onToggleFocusMode: () => void;
  onToggleTypewriterMode: () => void;
  onSelectTheme: (theme: ThemeId) => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  language,
  sidebarOpen,
  viewMode,
  preferences,
  stats,
  isDirty,
  cursorLine,
  cursorColumn,
  onToggleSidebar,
  onToggleSourceMode,
  onToggleFocusMode,
  onToggleTypewriterMode,
  onSelectTheme,
}) => {
  const [statsOpen, setStatsOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const popoverAnchorRef = useRef<HTMLDivElement | null>(null);
  const themeAnchorRef = useRef<HTMLDivElement | null>(null);
  const msg = getMessages(language);
  const isZh = language === 'zh-CN';

  useEffect(() => {
    if (!statsOpen && !themeMenuOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (statsOpen && popoverAnchorRef.current && !popoverAnchorRef.current.contains(target)) {
        setStatsOpen(false);
      }
      if (themeMenuOpen && themeAnchorRef.current && !themeAnchorRef.current.contains(target)) {
        setThemeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatsOpen(false);
        setThemeMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [statsOpen, themeMenuOpen]);

  const activeThemeMeta = useMemo(
    () => THEME_OPTIONS.find((t) => t.id === preferences.theme) ?? THEME_OPTIONS[0],
    [preferences.theme]
  );

  return (
    <footer className="app-statusbar" data-testid="app-statusbar">
      <div className="statusbar-left">
        <button
          type="button"
          className={`status-btn${sidebarOpen ? ' active' : ''}`}
          title={msg.statusBar.toggleSidebarTooltip}
          aria-label={msg.statusBar.toggleSidebarTooltip}
          data-testid="status-toggle-sidebar"
          onClick={onToggleSidebar}
        >
          <PanelLeft size={13} />
        </button>

        <button
          type="button"
          className={`status-btn${viewMode === 'source' ? ' active' : ''}`}
          title={msg.statusBar.toggleSourceTooltip}
          aria-label={msg.statusBar.toggleSourceTooltip}
          data-testid="status-toggle-source"
          onClick={onToggleSourceMode}
        >
          <Code2 size={13} />
        </button>

        <span className="status-divider" />

        <button
          type="button"
          className={`status-btn${preferences.focusMode ? ' active' : ''}`}
          title={`${msg.menu.items.focusMode} (F8)`}
          data-testid="status-toggle-focus"
          onClick={onToggleFocusMode}
        >
          <Focus size={13} />
          <span>{msg.menu.items.focusMode}</span>
        </button>

        <button
          type="button"
          className={`status-btn${preferences.typewriterMode ? ' active' : ''}`}
          title={`${msg.menu.items.typewriterMode} (F9)`}
          data-testid="status-toggle-typewriter"
          onClick={onToggleTypewriterMode}
        >
          <AlignCenter size={13} />
          <span>{msg.menu.items.typewriterMode}</span>
        </button>
      </div>

      <div className="statusbar-right">
        <span
          className={`status-pill ${isDirty ? 'dirty' : 'saved'}`}
          data-testid="status-save-indicator"
        >
          <CheckCircle2 size={11} />
          <span>{isDirty ? msg.app.dirtyIndicator : msg.app.savedIndicator}</span>
        </span>

        <span className="status-pill" data-testid="status-cursor-pos">
          Ln {cursorLine}, Col {cursorColumn}
        </span>

        <div className="word-count-anchor" ref={popoverAnchorRef}>
          <button
            type="button"
            className={`status-btn${statsOpen ? ' active' : ''}`}
            data-testid="status-word-count"
            onClick={() => {
              setStatsOpen((prev) => !prev);
              setThemeMenuOpen(false);
            }}
          >
            <BarChart3 size={13} />
            <span>{formatMessage(msg.statusBar.words, { count: stats.words })}</span>
          </button>

          {statsOpen ? (
            <div className="word-count-popover" data-testid="word-count-popover">
              <h4 className="word-count-title">{msg.statusBar.statsPopover.title}</h4>
              <div className="word-count-grid">
                <span className="word-count-label">{msg.statusBar.statsPopover.words}</span>
                <span className="word-count-value">{stats.words}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.cjkChars}</span>
                <span className="word-count-value">{stats.cjkChars}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.latinWords}</span>
                <span className="word-count-value">{stats.latinWords}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.characters}</span>
                <span className="word-count-value">{stats.characters}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.charactersNoSpaces}</span>
                <span className="word-count-value">{stats.charactersNoSpaces}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.lines}</span>
                <span className="word-count-value">{stats.lines}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.paragraphs}</span>
                <span className="word-count-value">{stats.paragraphs}</span>

                <span className="word-count-label">{msg.statusBar.statsPopover.readingTime}</span>
                <span className="word-count-value">
                  {formatMessage(msg.statusBar.statsPopover.minutesUnit, {
                    minutes: stats.readingTimeMinutes,
                  })}
                </span>
              </div>
            </div>
          ) : null}
        </div>

        <span className="status-divider" />

        <div className="status-theme-anchor" ref={themeAnchorRef}>
          <button
            type="button"
            className={`status-btn${themeMenuOpen ? ' active' : ''}`}
            title={isZh ? '切换外观主题' : 'Switch Theme'}
            aria-label={isZh ? '切换外观主题' : 'Switch Theme'}
            aria-haspopup="menu"
            aria-expanded={themeMenuOpen}
            data-testid="status-theme-pill"
            onClick={() => {
              setThemeMenuOpen((prev) => !prev);
              setStatsOpen(false);
            }}
          >
            <Palette size={13} />
            <span>{activeThemeMeta.label[language]}</span>
          </button>

          {themeMenuOpen ? (
            <div
              className="status-theme-popover"
              role="menu"
              data-testid="status-theme-popover"
            >
              <div className="status-theme-popover-title">{msg.menu.themes}</div>
              <div className="status-theme-list">
                {THEME_OPTIONS.map((t) => {
                  const palette = THEME_SWATCH_PALETTES[t.id];
                  const isActive = preferences.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      className={`status-theme-option${isActive ? ' active' : ''}`}
                      data-testid={`status-theme-option-${t.id}`}
                      onClick={() => {
                        onSelectTheme(t.id);
                        setThemeMenuOpen(false);
                      }}
                    >
                      <span className="status-theme-option-left">
                        <span
                          className="status-theme-swatch"
                          style={{
                            background: `linear-gradient(135deg, ${palette.bg} 55%, ${palette.accent} 55%)`,
                            borderColor: t.isDark
                              ? 'rgba(255, 255, 255, 0.28)'
                              : 'rgba(15, 23, 42, 0.22)',
                          }}
                        />
                        <span>{t.label[language]}</span>
                      </span>
                      {isActive ? (
                        <Check size={13} strokeWidth={2.4} className="status-theme-check" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </footer>
  );
};
