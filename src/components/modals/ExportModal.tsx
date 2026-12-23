import React, { useEffect } from 'react';
import {
  Download,
  FileCode2,
  FileText,
  Info,
  Printer,
  X,
} from 'lucide-react';
import {
  THEME_OPTIONS,
  type DocumentStats,
  type LanguageCode,
  type ThemeId,
} from '../../types/typora';
import { formatMessage, getMessages } from '../../utils/i18n';

export interface ExportModalProps {
  isOpen: boolean;
  language: LanguageCode;
  docTitle: string;
  theme: ThemeId;
  stats: DocumentStats;
  isElectron: boolean;
  isExporting: boolean;
  onExportHtml: () => Promise<void> | void;
  onExportPdf: () => Promise<void> | void;
  onExportMarkdown: () => Promise<void> | void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  language,
  docTitle,
  theme,
  stats,
  isElectron,
  isExporting,
  onExportHtml,
  onExportPdf,
  onExportMarkdown,
  onClose,
}) => {
  const msg = getMessages(language);
  const em = msg.exportModal;
  const isZh = language === 'zh-CN';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExporting, isOpen, onClose]);

  if (!isOpen) return null;

  const themeLabel = THEME_OPTIONS.find((t) => t.id === theme)?.label[language] ?? theme;

  return (
    <div
      className="modal-backdrop"
      data-testid="export-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isExporting) onClose();
      }}
    >
      <div
        className="modal-card modal-card--sm"
        style={{ maxWidth: 540 }}
        role="dialog"
        aria-modal="true"
        aria-label={em.title}
        data-testid="export-modal"
      >
        <div className="modal-header">
          <div>
            <h2 className="modal-title">
              <Download size={17} />
              <span>{em.title}</span>
            </h2>
            <p className="modal-subtitle">
              {docTitle} · {formatMessage(msg.statusBar.words, { count: stats.words })} ·{' '}
              {isZh ? '主题' : 'Theme'}: {themeLabel}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={isExporting}
            onClick={onClose}
            aria-label={msg.preferences.close}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            disabled={isExporting}
            className="diagram-gallery-card"
            data-testid="export-html-btn"
            onClick={() => void onExportHtml()}
          >
            <div className="diagram-card-header">
              <span className="diagram-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <FileCode2 size={15} style={{ color: 'var(--accent-color)' }} />
                {em.htmlTitle}
              </span>
              <span className="diagram-card-badge">.html</span>
            </div>
            <p className="diagram-card-desc">{em.htmlDesc}</p>
          </button>

          <button
            type="button"
            disabled={isExporting}
            className="diagram-gallery-card"
            data-testid="export-pdf-btn"
            onClick={() => void onExportPdf()}
          >
            <div className="diagram-card-header">
              <span className="diagram-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Printer size={15} style={{ color: 'var(--accent-color)' }} />
                {em.pdfTitle}
              </span>
              <span className="diagram-card-badge">.pdf</span>
            </div>
            <p className="diagram-card-desc">{em.pdfDesc}</p>
          </button>

          <button
            type="button"
            disabled={isExporting}
            className="diagram-gallery-card"
            data-testid="export-markdown-btn"
            onClick={() => void onExportMarkdown()}
          >
            <div className="diagram-card-header">
              <span className="diagram-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <FileText size={15} style={{ color: 'var(--accent-color)' }} />
                {em.markdownTitle}
              </span>
              <span className="diagram-card-badge">.md</span>
            </div>
            <p className="diagram-card-desc">{em.markdownDesc}</p>
          </button>

          {!isElectron ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 11px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--text-secondary)',
                fontSize: 12,
              }}
            >
              <Info size={14} style={{ color: 'var(--accent-color)', flexShrink: 0 }} />
              <span>{em.printFallbackNotice}</span>
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn"
            disabled={isExporting}
            onClick={onClose}
          >
            {isExporting ? em.exporting : msg.preferences.close}
          </button>
        </div>
      </div>
    </div>
  );
};
