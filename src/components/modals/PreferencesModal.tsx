import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Keyboard,
  Palette,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import {
  DEFAULT_PREFERENCES,
  THEME_OPTIONS,
  THEME_SWATCH_PALETTES,
  type AppPreferences,
} from '../../types/typora';
import { getMessages } from '../../utils/i18n';

export const PREFERENCES_STORAGE_KEY = 'rxmd:preferences:v2';
export const LEGACY_RXMD_V1_PREFERENCES_STORAGE_KEY = 'rxmd:preferences:v1';
export const LEGACY_V2_PREFERENCES_STORAGE_KEY = 'typora-studio:preferences:v2';
export const LEGACY_PREFERENCES_STORAGE_KEY = 'typora-studio:preferences:v1';

const LEGACY_PREFERENCE_MIGRATIONS: ReadonlyArray<{
  storageKey: string;
  upgradeNarrowWidth: boolean;
}> = [
  { storageKey: LEGACY_RXMD_V1_PREFERENCES_STORAGE_KEY, upgradeNarrowWidth: false },
  { storageKey: LEGACY_V2_PREFERENCES_STORAGE_KEY, upgradeNarrowWidth: false },
  { storageKey: LEGACY_PREFERENCES_STORAGE_KEY, upgradeNarrowWidth: true },
];

export function loadStoredPreferences(): AppPreferences {
  try {
    const rawCurrent = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (rawCurrent) {
      const parsed = JSON.parse(rawCurrent) as Partial<AppPreferences>;
      return {
        ...DEFAULT_PREFERENCES,
        ...parsed,
      };
    }

    for (const { storageKey, upgradeNarrowWidth } of LEGACY_PREFERENCE_MIGRATIONS) {
      const rawLegacy = window.localStorage.getItem(storageKey);
      if (!rawLegacy) continue;

      const parsed = JSON.parse(rawLegacy) as Partial<AppPreferences>;
      const migrated: AppPreferences = {
        ...DEFAULT_PREFERENCES,
        ...parsed,
        // Force manual Ctrl+S saving on migration from v1/legacy storage keys
        autoSave: false,
      };
      if (
        upgradeNarrowWidth &&
        (typeof migrated.contentWidth !== 'number' ||
          Number.isNaN(migrated.contentWidth) ||
          migrated.contentWidth <= 900)
      ) {
        migrated.contentWidth = DEFAULT_PREFERENCES.contentWidth;
      }
      saveStoredPreferences(migrated);
      return migrated;
    }

    return { ...DEFAULT_PREFERENCES };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function saveStoredPreferences(preferences: AppPreferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Ignore storage quota errors
  }
}

type PrefTab = 'general' | 'editor' | 'diagrams' | 'shortcuts';

export interface PreferencesModalProps {
  isOpen: boolean;
  preferences: AppPreferences;
  onUpdate: (patch: Partial<AppPreferences>) => void;
  onReset: () => void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  isOpen,
  preferences,
  onUpdate,
  onReset,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<PrefTab>('general');
  const contentRef = useRef<HTMLDivElement | null>(null);
  const msg = getMessages(preferences.language);
  const pf = msg.preferences;

  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isZh = preferences.language === 'zh-CN';

  return (
    <div
      className="modal-backdrop"
      data-testid="preferences-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card modal-card--lg modal-card--preferences"
        role="dialog"
        aria-modal="true"
        aria-label={pf.title}
        data-testid="preferences-modal"
      >
        <div className="modal-header">
          <div>
            <h2 className="modal-title">
              <Settings size={17} />
              <span>{pf.title}</span>
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={pf.close}>
            <X size={16} />
          </button>
        </div>

        <div className="preferences-layout">
          <nav className="preferences-nav" aria-label={pf.title}>
            <button
              type="button"
              className={`preferences-nav-item${activeTab === 'general' ? ' active' : ''}`}
              data-testid="pref-tab-general"
              onClick={() => setActiveTab('general')}
            >
              <Settings size={14} />
              <span>{pf.tabs.general}</span>
            </button>

            <button
              type="button"
              className={`preferences-nav-item${activeTab === 'editor' ? ' active' : ''}`}
              data-testid="pref-tab-editor"
              onClick={() => setActiveTab('editor')}
            >
              <Palette size={14} />
              <span>{isZh ? '主题与编辑器' : 'Themes & Editor'}</span>
            </button>

            <button
              type="button"
              className={`preferences-nav-item${activeTab === 'diagrams' ? ' active' : ''}`}
              data-testid="pref-tab-diagrams"
              onClick={() => setActiveTab('diagrams')}
            >
              <ImageIcon size={14} />
              <span>{isZh ? '图表与图片' : 'Diagrams & Images'}</span>
            </button>

            <button
              type="button"
              className={`preferences-nav-item${activeTab === 'shortcuts' ? ' active' : ''}`}
              data-testid="pref-tab-shortcuts"
              onClick={() => setActiveTab('shortcuts')}
            >
              <Keyboard size={14} />
              <span>{pf.tabs.shortcuts}</span>
            </button>
          </nav>

          <div ref={contentRef} className="preferences-content">
            {activeTab === 'general' ? (
              <div className="preferences-section">
                <h3 className="preferences-section-title">{pf.tabs.general}</h3>

                <div className="preferences-row">
                  <div className="preferences-row-info">
                    <label className="preferences-label" htmlFor="pref-language">
                      {pf.fields.language}
                    </label>
                  </div>
                  <div className="preferences-control">
                    <select
                      id="pref-language"
                      className="pref-select"
                      data-testid="pref-language-select"
                      value={preferences.language}
                      onChange={(e) =>
                        onUpdate({ language: e.target.value as AppPreferences['language'] })
                      }
                    >
                      <option value="zh-CN">{pf.fields.languageOptions['zh-CN']}</option>
                      <option value="en-US">{pf.fields.languageOptions['en-US']}</option>
                    </select>
                  </div>
                </div>

                <div className="preferences-row">
                  <div className="preferences-row-info">
                    <span className="preferences-label">{pf.fields.autoSave}</span>
                    <p className="preferences-desc">{pf.fields.autoSaveDesc}</p>
                  </div>
                  <div className="preferences-control">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={preferences.autoSave}
                      className={`toggle-switch${preferences.autoSave ? ' checked' : ''}`}
                      data-testid="pref-autosave-toggle"
                      onClick={() => onUpdate({ autoSave: !preferences.autoSave })}
                    />
                  </div>
                </div>

                <div className="preferences-row">
                  <div className="preferences-row-info">
                    <label className="preferences-label" htmlFor="pref-autosave-interval">
                      {pf.fields.autoSaveIntervalMs}
                    </label>
                  </div>
                  <div className="preferences-control">
                    <input
                      id="pref-autosave-interval"
                      type="number"
                      min={1000}
                      max={60000}
                      step={500}
                      disabled={!preferences.autoSave}
                      className="pref-input"
                      style={{ width: 110 }}
                      value={preferences.autoSaveIntervalMs}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val)) {
                          onUpdate({ autoSaveIntervalMs: Math.max(1000, Math.min(60000, val)) });
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'editor' ? (
              <>
                <div className="preferences-section">
                  <h3 className="preferences-section-title">{pf.fields.theme}</h3>
                  <div className="theme-swatch-grid">
                    {THEME_OPTIONS.map((t) => {
                      const palette = THEME_SWATCH_PALETTES[t.id];
                      const isActive = preferences.theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          className={`theme-swatch-card${isActive ? ' active' : ''}`}
                          data-testid={`pref-theme-swatch-${t.id}`}
                          onClick={() => onUpdate({ theme: t.id })}
                        >
                          <div
                            className="theme-swatch-preview"
                            style={{ backgroundColor: palette.bg }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <span
                                style={{
                                  width: 12,
                                  height: 12,
                                  borderRadius: 3,
                                  backgroundColor: palette.sidebar,
                                  border: '1px solid rgba(128,128,128,0.25)',
                                }}
                              />
                              <span
                                style={{
                                  height: 5,
                                  width: '55%',
                                  borderRadius: 999,
                                  backgroundColor: palette.text,
                                  opacity: 0.85,
                                }}
                              />
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span
                                style={{
                                  height: 4,
                                  width: '40%',
                                  borderRadius: 999,
                                  backgroundColor: palette.accent,
                                }}
                              />
                              <span
                                style={{
                                  height: 4,
                                  width: '35%',
                                  borderRadius: 999,
                                  backgroundColor: palette.text,
                                  opacity: 0.35,
                                }}
                              />
                            </div>
                          </div>
                          <span className="theme-swatch-name">{t.label[preferences.language]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="preferences-section">
                  <h3 className="preferences-section-title">{pf.tabs.editor}</h3>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.fontSize}</span>
                    </div>
                    <div className="preferences-control">
                      <input
                        type="range"
                        min={12}
                        max={24}
                        step={1}
                        className="range-slider"
                        data-testid="pref-fontsize-slider"
                        value={preferences.fontSize}
                        onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })}
                      />
                      <span style={{ minWidth: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {preferences.fontSize}px
                      </span>
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.contentWidth}</span>
                    </div>
                    <div className="preferences-control">
                      <input
                        type="range"
                        min={680}
                        max={1680}
                        step={20}
                        className="range-slider"
                        data-testid="pref-width-slider"
                        value={preferences.contentWidth}
                        onChange={(e) => onUpdate({ contentWidth: Number(e.target.value) })}
                      />
                      <span style={{ minWidth: 48, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {preferences.contentWidth}px
                      </span>
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.lineHeight}</span>
                    </div>
                    <div className="preferences-control">
                      <input
                        type="range"
                        min={1.3}
                        max={2.2}
                        step={0.05}
                        className="range-slider"
                        data-testid="pref-lineheight-slider"
                        value={preferences.lineHeight}
                        onChange={(e) => onUpdate({ lineHeight: Number(e.target.value) })}
                      />
                      <span style={{ minWidth: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {preferences.lineHeight.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.focusMode}</span>
                      <p className="preferences-desc">{pf.fields.focusModeDesc}</p>
                    </div>
                    <div className="preferences-control">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={preferences.focusMode}
                        className={`toggle-switch${preferences.focusMode ? ' checked' : ''}`}
                        onClick={() => onUpdate({ focusMode: !preferences.focusMode })}
                      />
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.typewriterMode}</span>
                      <p className="preferences-desc">{pf.fields.typewriterModeDesc}</p>
                    </div>
                    <div className="preferences-control">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={preferences.typewriterMode}
                        className={`toggle-switch${preferences.typewriterMode ? ' checked' : ''}`}
                        onClick={() => onUpdate({ typewriterMode: !preferences.typewriterMode })}
                      />
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.showLineNumbers}</span>
                    </div>
                    <div className="preferences-control">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={preferences.showLineNumbers}
                        className={`toggle-switch${preferences.showLineNumbers ? ' checked' : ''}`}
                        onClick={() => onUpdate({ showLineNumbers: !preferences.showLineNumbers })}
                      />
                    </div>
                  </div>

                  <div className="preferences-row">
                    <div className="preferences-row-info">
                      <span className="preferences-label">{pf.fields.spellcheck}</span>
                    </div>
                    <div className="preferences-control">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={preferences.spellcheck}
                        className={`toggle-switch${preferences.spellcheck ? ' checked' : ''}`}
                        onClick={() => onUpdate({ spellcheck: !preferences.spellcheck })}
                      />
                    </div>
                  </div>
                </div>
              </>
            ) : null}

            {activeTab === 'diagrams' ? (
              <div className="preferences-section">
                <h3 className="preferences-section-title">
                  {isZh ? '图表、白板与图片资源' : 'Diagrams, Whiteboard & Image Assets'}
                </h3>

                <div className="preferences-row">
                  <div className="preferences-row-info">
                    <span className="preferences-label">{pf.fields.diagramAutoTheme}</span>
                    <p className="preferences-desc">{pf.fields.diagramAutoThemeDesc}</p>
                  </div>
                  <div className="preferences-control">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={preferences.diagramAutoTheme}
                      className={`toggle-switch${preferences.diagramAutoTheme ? ' checked' : ''}`}
                      onClick={() => onUpdate({ diagramAutoTheme: !preferences.diagramAutoTheme })}
                    />
                  </div>
                </div>

                <div className="preferences-row">
                  <div className="preferences-row-info">
                    <label className="preferences-label" htmlFor="pref-image-folder">
                      {pf.fields.defaultImageFolder}
                    </label>
                    <p className="preferences-desc">{pf.fields.defaultImageFolderDesc}</p>
                  </div>
                  <div className="preferences-control">
                    <input
                      id="pref-image-folder"
                      type="text"
                      className="pref-input"
                      style={{ width: 160 }}
                      value={preferences.defaultImageFolder}
                      onChange={(e) => onUpdate({ defaultImageFolder: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === 'shortcuts' ? (
              <div className="preferences-section">
                <h3 className="preferences-section-title">{pf.tabs.shortcuts}</h3>
                {pf.shortcutsList.map((item) => (
                  <div key={item.keys} className="preferences-row">
                    <span className="preferences-label">{item.desc}</span>
                    <kbd className="kbd">{item.keys}</kbd>
                  </div>
                ))}
                <div className="preferences-row">
                  <span className="preferences-label">
                    {isZh ? '打开图表与白板库' : 'Open Diagram & Whiteboard Gallery'}
                  </span>
                  <kbd className="kbd">Ctrl + Shift + D</kbd>
                </div>
                <div className="preferences-row">
                  <span className="preferences-label">
                    {isZh ? '插入表格' : 'Insert Table'}
                  </span>
                  <kbd className="kbd">Ctrl + T</kbd>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn btn-ghost" onClick={onReset}>
            <RotateCcw size={13} />
            <span>{pf.resetDefaults}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="pref-close-btn"
            onClick={onClose}
          >
            {pf.close}
          </button>
        </div>
      </div>
    </div>
  );
};
