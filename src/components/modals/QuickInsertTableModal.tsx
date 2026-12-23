import React, { useEffect, useState } from 'react';
import { Table2, X } from 'lucide-react';
import type { LanguageCode } from '../../types/typora';

export interface QuickInsertTableModalProps {
  isOpen: boolean;
  language: LanguageCode;
  onInsert: (rows: number, cols: number) => void;
  onClose: () => void;
}

const GRID_SIZE = 8;

export const QuickInsertTableModal: React.FC<QuickInsertTableModalProps> = ({
  isOpen,
  language,
  onInsert,
  onClose,
}) => {
  const [hoverRows, setHoverRows] = useState(3);
  const [hoverCols, setHoverCols] = useState(3);
  const [customRows, setCustomRows] = useState(3);
  const [customCols, setCustomCols] = useState(3);

  const isZh = language === 'zh-CN';

  useEffect(() => {
    if (!isOpen) return;
    setHoverRows(3);
    setHoverCols(3);
    setCustomRows(3);
    setCustomCols(3);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const commitInsert = (rows: number, cols: number) => {
    const safeRows = Math.max(1, Math.min(30, Math.round(rows)));
    const safeCols = Math.max(1, Math.min(15, Math.round(cols)));
    onInsert(safeRows, safeCols);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      data-testid="insert-table-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card modal-card--sm"
        style={{ maxWidth: 360 }}
        role="dialog"
        aria-modal="true"
        aria-label={isZh ? '插入表格' : 'Insert Table'}
        data-testid="insert-table-modal"
      >
        <div className="modal-header">
          <h2 className="modal-title">
            <Table2 size={17} />
            <span>{isZh ? '插入表格' : 'Insert Table'}</span>
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={isZh ? '关闭' : 'Close'}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {isZh ? '选择行列尺寸' : 'Select dimensions'}
            </span>
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--accent-color)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {hoverRows} × {hoverCols}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)`,
              gap: 5,
              padding: 10,
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-app)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => {
              const r = Math.floor(idx / GRID_SIZE) + 1;
              const c = (idx % GRID_SIZE) + 1;
              const highlighted = r <= hoverRows && c <= hoverCols;
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  aria-label={`${r} x ${c}`}
                  data-testid={`table-grid-cell-${r}-${c}`}
                  onMouseEnter={() => {
                    setHoverRows(r);
                    setHoverCols(c);
                    setCustomRows(r);
                    setCustomCols(c);
                  }}
                  onClick={() => commitInsert(r, c)}
                  style={{
                    height: 24,
                    borderRadius: 'var(--radius-xs)',
                    border: `1.5px solid ${highlighted ? 'var(--accent-color)' : 'var(--border-color)'}`,
                    backgroundColor: highlighted ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    cursor: 'pointer',
                    padding: 0,
                    transition: 'all 80ms ease',
                  }}
                />
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitInsert(customRows, customCols);
            }}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <span>{isZh ? '行数' : 'Rows'}</span>
              <input
                type="number"
                min={1}
                max={30}
                className="pref-input"
                style={{ width: 64 }}
                data-testid="table-rows-input"
                value={customRows}
                onChange={(e) => setCustomRows(Number(e.target.value) || 1)}
              />
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <span>{isZh ? '列数' : 'Cols'}</span>
              <input
                type="number"
                min={1}
                max={15}
                className="pref-input"
                style={{ width: 64 }}
                data-testid="table-cols-input"
                value={customCols}
                onChange={(e) => setCustomCols(Number(e.target.value) || 1)}
              />
            </label>

            <button type="submit" className="btn btn-primary" data-testid="table-insert-confirm">
              {isZh ? '插入' : 'Insert'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
