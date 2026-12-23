import React, { useEffect } from 'react';
import { AlertTriangle, FileText, X } from 'lucide-react';
import type { LanguageCode, OpenDocument } from '../../types/typora';
import { getMessages } from '../../utils/i18n';

export interface UnsavedChangesModalProps {
  isOpen: boolean;
  mode: 'tab' | 'app' | 'update';
  language: LanguageCode;
  dirtyDocs: OpenDocument[];
  isSaving?: boolean;
  onSaveAndClose: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  isOpen,
  mode,
  language,
  dirtyDocs,
  isSaving = false,
  onSaveAndClose,
  onDiscard,
  onCancel,
}) => {
  const msg = getMessages(language);
  const isZh = language === 'zh-CN';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isSaving, onCancel]);

  if (!isOpen) return null;

  const isSingleTab = mode === 'tab';
  const isUpdate = mode === 'update';
  const titleText = isSingleTab
    ? isZh
      ? '是否保存对页签文档的更改？'
      : 'Save changes before closing tab?'
    : isUpdate
      ? isZh
        ? '重启更新前是否保存未保存的更改？'
        : 'Save changes before restarting to update?'
      : isZh
        ? '是否保存未保存的更改？'
        : 'Save changes before closing?';

  const subtitleText = isUpdate
    ? isZh
      ? '重启安装新版本前，未保存的修改将会丢失。'
      : 'Your unsaved changes will be lost when restarting to install the update.'
    : isZh
      ? '关闭前未保存的修改将会丢失。'
      : 'Your unsaved changes will be lost if you do not save them.';

  return (
    <div
      className="modal-backdrop"
      data-testid="unsaved-changes-modal-backdrop"
      onMouseDown={(e) => {
        if (!isSaving && e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="modal-card modal-card--sm"
        style={{ maxWidth: 440 }}
        role="dialog"
        aria-modal="true"
        aria-label={titleText}
        data-testid="unsaved-changes-modal"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="unsaved-modal-icon" aria-hidden="true">
              <AlertTriangle size={18} />
            </span>
            <div>
              <h2 className="modal-title">{titleText}</h2>
              <p className="modal-subtitle">{subtitleText}</p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            disabled={isSaving}
            onClick={onCancel}
            aria-label={isZh ? '取消' : 'Cancel'}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 550, color: 'var(--text-secondary)' }}>
            {isZh
              ? `未保存的文档 (${dirtyDocs.length})`
              : `Unsaved document(s) (${dirtyDocs.length})`}
          </div>

          <div className="unsaved-doc-list">
            {dirtyDocs.map((doc) => (
              <div key={doc.id} className="unsaved-doc-item">
                <FileText size={14} className="unsaved-doc-file-icon" />
                <div className="unsaved-doc-meta">
                  <div className="unsaved-doc-title-row">
                    <span className="unsaved-doc-title">
                      {doc.title || msg.app.untitled}
                    </span>
                    <span className="file-tree-dirty" title={msg.app.dirtyIndicator} />
                  </div>
                  <div className="unsaved-doc-path" title={doc.path ?? undefined}>
                    {doc.path || (isZh ? '尚未保存到磁盘' : 'Not yet saved to disk')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn btn-danger"
            disabled={isSaving}
            data-testid="unsaved-discard-btn"
            onClick={onDiscard}
          >
            {isZh ? '不保存' : "Don't Save"}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isSaving}
              data-testid="unsaved-cancel-btn"
              onClick={onCancel}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isSaving}
              autoFocus
              data-testid="unsaved-save-btn"
              onClick={onSaveAndClose}
            >
              {isSaving
                ? isZh
                  ? '保存中...'
                  : 'Saving...'
                : isUpdate
                  ? isZh
                    ? '保存并重启更新'
                    : 'Save & Update'
                  : isZh
                    ? '保存并关闭'
                    : 'Save & Close'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UnsavedChangesModal;
