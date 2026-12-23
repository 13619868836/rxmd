import React, { useEffect } from 'react';
import { Download, FileText, Keyboard, RefreshCw, Sparkles, X } from 'lucide-react';
import type { AppInfo, LanguageCode, UpdateState } from '../../types/typora';
import { formatMessage, getMessages } from '../../utils/i18n';

export interface AboutModalProps {
  isOpen: boolean;
  language: LanguageCode;
  appInfo?: AppInfo | null;
  updateState?: UpdateState | null;
  onCheckForUpdates?: () => void;
  onInstallUpdate?: () => void;
  onDownloadUpdate?: () => void;
  onClose: () => void;
}

const SUPPORTED_MERMAID_DIAGRAMS = [
  'flowchart / flowchart-elk',
  'sequenceDiagram',
  'architecture-beta',
  'packet-beta',
  'kanban',
  'block-beta',
  'radar-beta',
  'treemap-beta',
  'xychart-beta',
  'sankey-beta',
  'venn-beta',
  'ishikawa-beta',
  'mindmap',
  'timeline',
  'quadrantChart',
  'classDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'gantt',
  'pie',
  'journey',
  'gitGraph',
  'C4Context',
  'requirementDiagram',
  'draw (Vector Whiteboard)',
];

export const AboutModal: React.FC<AboutModalProps> = ({
  isOpen,
  language,
  appInfo,
  updateState,
  onCheckForUpdates,
  onInstallUpdate,
  onDownloadUpdate,
  onClose,
}) => {
  const msg = getMessages(language);
  const isZh = language === 'zh-CN';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      data-testid="about-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{ maxWidth: 680 }}
        role="dialog"
        aria-modal="true"
        aria-label={msg.menu.items.about}
        data-testid="about-modal"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-color)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileText size={18} />
            </span>
            <div>
              <h2 className="modal-title">{msg.app.name}</h2>
              <p className="modal-subtitle">
                v{appInfo?.version ?? '1.0.0'} · React 18 · TipTap v3 · KaTeX 0.19 · Mermaid v12.4.1
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={msg.preferences.close}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            {isZh
              ? 'Rxmd 是一款融合极简所见即所得写作体验、纯正 Markdown 源码同步、6 套经典主题、KaTeX 公式、Mermaid v12.4.1 最新图表以及交互式 SVG 矢量手绘白板的桌面编辑器。'
              : 'Rxmd is a modern desktop Markdown editor combining seamless WYSIWYG writing, synced raw source mode, 6 classic themes, KaTeX math, Mermaid v12.4.1 diagrams, and an interactive vector whiteboard.'}
          </p>

          {appInfo?.isElectron ? (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 12,
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-app)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12,
                color: 'var(--text-secondary)',
              }}
            >
              <span>Platform: {appInfo.platform}</span>
              <span>Electron: {appInfo.electronVersion}</span>
              <span>Chromium: {appInfo.chromeVersion}</span>
              <span>Node: {appInfo.nodeVersion}</span>
            </div>
          ) : null}

          {appInfo?.isElectron && onCheckForUpdates ? (
            <div className="update-status-card" data-testid="about-update-card">
              <div className="update-status-info">
                <span className="update-status-title">
                  {updateState?.status === 'checking'
                    ? msg.update.checking
                    : updateState?.status === 'downloading'
                      ? formatMessage(msg.update.downloading, {
                          version: updateState.latestVersion || '',
                          percent: updateState.downloadPercent ?? 0,
                        })
                      : updateState?.status === 'downloaded'
                        ? formatMessage(msg.update.readyTitle, {
                            version: updateState.latestVersion || '',
                          })
                        : updateState?.status === 'available'
                          ? formatMessage(msg.update.available, {
                              version: updateState.latestVersion || '',
                            })
                          : updateState?.status === 'not-available'
                            ? formatMessage(msg.update.upToDate, {
                                version: updateState.currentVersion || appInfo.version,
                              })
                            : updateState?.status === 'unsupported'
                              ? msg.update.unsupportedDev
                              : updateState?.status === 'error'
                                ? formatMessage(msg.update.checkFailed, {
                                    error: updateState.error || 'Unknown error',
                                  })
                                : `Rxmd v${appInfo.version}`}
                </span>
                {updateState?.status === 'available' && updateState.isPortable ? (
                  <span className="update-status-desc">{msg.update.portableHint}</span>
                ) : updateState?.status === 'downloaded' ? (
                  <span className="update-status-desc">{msg.update.readyDesc}</span>
                ) : null}
              </div>

              <div className="update-status-actions">
                {updateState?.status === 'downloaded' && onInstallUpdate ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    data-testid="about-install-update-btn"
                    onClick={onInstallUpdate}
                  >
                    <Download size={13} />
                    <span>{msg.update.restartBtn}</span>
                  </button>
                ) : updateState?.status === 'available' &&
                  updateState.isPortable &&
                  onDownloadUpdate ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    data-testid="about-download-update-btn"
                    onClick={onDownloadUpdate}
                  >
                    <Download size={13} />
                    <span>{msg.update.downloadBtn}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={
                      updateState?.status === 'checking' ||
                      updateState?.status === 'downloading'
                    }
                    data-testid="about-check-update-btn"
                    onClick={onCheckForUpdates}
                  >
                    <RefreshCw size={13} />
                    <span>{msg.update.checkBtn}</span>
                  </button>
                )}
              </div>
            </div>
          ) : null}

          <div>
            <h3
              className="preferences-section-title"
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <Sparkles size={14} style={{ color: 'var(--accent-color)' }} />
              <span>
                {isZh
                  ? 'Mermaid v12.4.1 与支持的最新图表 / 白板引擎'
                  : 'Mermaid v12.4.1 & Supported Diagram / Whiteboard Types'}
              </span>
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SUPPORTED_MERMAID_DIAGRAMS.map((name) => (
                <span key={name} className="diagram-card-badge">
                  {name}
                </span>
              ))}
            </div>
          </div>

          <div>
            <h3
              className="preferences-section-title"
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <Keyboard size={14} style={{ color: 'var(--accent-color)' }} />
              <span>{msg.preferences.tabs.shortcuts}</span>
            </h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))',
                gap: '8px 18px',
              }}
            >
              {msg.preferences.shortcutsList.map((sc) => (
                <div
                  key={sc.keys}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>{sc.desc}</span>
                  <kbd className="kbd">{sc.keys}</kbd>
                </div>
              ))}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 12.5,
                }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  {isZh ? '打开图表库' : 'Diagram Gallery'}
                </span>
                <kbd className="kbd">Ctrl + Shift + D</kbd>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 12.5,
                }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  {isZh ? '插入表格' : 'Insert Table'}
                </span>
                <kbd className="kbd">Ctrl + T</kbd>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {msg.preferences.close}
          </button>
        </div>
      </div>
    </div>
  );
};
