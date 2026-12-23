import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Plus, Search, Sparkles, X } from 'lucide-react';
import type { DiagramCategory, DiagramTemplate, LanguageCode } from '../../types/typora';
import { getMessages } from '../../utils/i18n';
import { DIAGRAM_TEMPLATES } from '../../utils/diagramTemplates';

export interface DiagramGalleryModalProps {
  isOpen: boolean;
  languageCode: LanguageCode;
  isDarkTheme: boolean;
  onClose: () => void;
  onInsertTemplate: (template: DiagramTemplate) => void;
}

type FilterCategory = 'all' | DiagramCategory;

const CATEGORY_ORDER: FilterCategory[] = [
  'all',
  'modern',
  'architecture',
  'data',
  'planning',
  'software',
  'classic',
  'whiteboard',
];

/**
 * Render a clean, recognizable vector thumbnail tailored to each diagram family.
 */
function renderDiagramThumbnail(diagramType: string, isDarkTheme: boolean): React.ReactNode {
  const accent = isDarkTheme ? '#61afef' : '#0969da';
  const accentSoft = isDarkTheme ? 'rgba(97,175,239,0.18)' : 'rgba(9,105,218,0.12)';
  const purple = isDarkTheme ? '#a78bfa' : '#7c3aed';
  const teal = isDarkTheme ? '#34d399' : '#059669';
  const amber = isDarkTheme ? '#fbbf24' : '#d97706';
  const line = isDarkTheme ? '#64748b' : '#94a3b8';

  switch (diagramType) {
    case 'architecture-beta':
    case 'C4Context':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="8" y="10" width="66" height="56" rx="6" fill={accentSoft} stroke={accent} strokeDasharray="3 2" />
          <rect x="106" y="10" width="66" height="56" rx="6" fill="none" stroke={purple} strokeDasharray="3 2" />
          <rect x="18" y="24" width="46" height="28" rx="4" fill="var(--bg-surface)" stroke={accent} strokeWidth="1.5" />
          <rect x="116" y="18" width="46" height="18" rx="4" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.5" />
          <ellipse cx="139" cy="52" rx="18" ry="8" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.5" />
          <path d="M64 38 L115 27 M64 38 L121 52" stroke={line} strokeWidth="1.5" fill="none" />
        </svg>
      );
    case 'packet-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="12" y="10" width="78" height="22" fill={accentSoft} stroke={accent} strokeWidth="1.3" />
          <rect x="90" y="10" width="78" height="22" fill="var(--bg-surface)" stroke={accent} strokeWidth="1.3" />
          <rect x="12" y="32" width="156" height="18" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.3" />
          <rect x="12" y="50" width="48" height="16" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.3" />
          <rect x="60" y="50" width="52" height="16" fill={accentSoft} stroke={teal} strokeWidth="1.3" />
          <rect x="112" y="50" width="56" height="16" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.3" />
        </svg>
      );
    case 'kanban':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          {[0, 1, 2].map((col) => (
            <g key={col} transform={`translate(${12 + col * 54}, 8)`}>
              <rect width="48" height="60" rx="4" fill="var(--bg-surface)" stroke={line} strokeOpacity="0.45" />
              <rect x="5" y="6" width="38" height="6" rx="2" fill={col === 1 ? accent : col === 2 ? teal : purple} />
              <rect x="5" y="18" width="38" height="14" rx="3" fill={accentSoft} stroke={accent} strokeOpacity="0.4" />
              <rect x="5" y="36" width="38" height="14" rx="3" fill="var(--bg-app)" stroke={line} strokeOpacity="0.35" />
            </g>
          ))}
        </svg>
      );
    case 'block-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="14" y="8" width="152" height="16" rx="3" fill={accentSoft} stroke={accent} strokeWidth="1.4" />
          <rect x="14" y="31" width="46" height="16" rx="3" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.4" />
          <rect x="67" y="31" width="46" height="16" rx="3" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.4" />
          <rect x="120" y="31" width="46" height="16" rx="3" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.4" />
          <rect x="14" y="54" width="72" height="14" rx="3" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.4" />
          <rect x="94" y="54" width="72" height="14" rx="3" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.4" />
        </svg>
      );
    case 'radar-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <polygon points="90,8 122,30 110,64 70,64 58,30" fill="none" stroke={line} strokeOpacity="0.45" />
          <polygon points="90,20 110,33 102,54 78,54 70,33" fill="none" stroke={line} strokeOpacity="0.35" />
          <polygon points="90,12 117,32 104,60 73,54 65,28" fill={accentSoft} stroke={accent} strokeWidth="1.6" />
          <polygon points="90,24 106,36 98,52 80,50 75,35" fill="none" stroke={purple} strokeWidth="1.4" strokeDasharray="3 2" />
        </svg>
      );
    case 'treemap-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="12" y="10" width="78" height="56" rx="3" fill={accentSoft} stroke={accent} strokeWidth="1.4" />
          <rect x="94" y="10" width="74" height="30" rx="3" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.4" />
          <rect x="94" y="44" width="38" height="22" rx="3" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.4" />
          <rect x="136" y="44" width="32" height="22" rx="3" fill="var(--bg-surface)" stroke={amber} strokeWidth="1.4" />
        </svg>
      );
    case 'xychart-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <path d="M22 10 V64 H164" fill="none" stroke={line} strokeWidth="1.4" />
          <rect x="34" y="42" width="16" height="22" rx="2" fill={accentSoft} stroke={accent} />
          <rect x="64" y="32" width="16" height="32" rx="2" fill={accentSoft} stroke={accent} />
          <rect x="94" y="24" width="16" height="40" rx="2" fill={accentSoft} stroke={accent} />
          <rect x="124" y="16" width="16" height="48" rx="2" fill={accentSoft} stroke={accent} />
          <polyline points="42,38 72,26 102,20 132,12" fill="none" stroke={purple} strokeWidth="2" />
        </svg>
      );
    case 'sankey-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="16" y="12" width="10" height="24" rx="2" fill={accent} />
          <rect x="16" y="44" width="10" height="20" rx="2" fill={purple} />
          <rect x="84" y="22" width="10" height="34" rx="2" fill={teal} />
          <rect x="152" y="12" width="10" height="22" rx="2" fill={amber} />
          <rect x="152" y="42" width="10" height="22" rx="2" fill={accent} />
          <path d="M26 24 C55 24, 55 34, 84 34" stroke={accent} strokeWidth="10" strokeOpacity="0.3" fill="none" />
          <path d="M26 54 C55 54, 55 46, 84 46" stroke={purple} strokeWidth="8" strokeOpacity="0.3" fill="none" />
          <path d="M94 32 C123 32, 123 22, 152 22" stroke={teal} strokeWidth="9" strokeOpacity="0.35" fill="none" />
          <path d="M94 48 C123 48, 123 53, 152 53" stroke={accent} strokeWidth="9" strokeOpacity="0.3" fill="none" />
        </svg>
      );
    case 'venn-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <circle cx="74" cy="36" r="22" fill={accentSoft} stroke={accent} strokeWidth="1.5" />
          <circle cx="106" cy="36" r="22" fill="rgba(124,58,237,0.14)" stroke={purple} strokeWidth="1.5" />
          <circle cx="90" cy="48" r="18" fill="rgba(5,150,105,0.14)" stroke={teal} strokeWidth="1.5" />
        </svg>
      );
    case 'ishikawa-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <line x1="20" y1="38" x2="146" y2="38" stroke={accent} strokeWidth="2" />
          <polygon points="146,28 168,38 146,48" fill={accentSoft} stroke={accent} strokeWidth="1.5" />
          <line x1="45" y1="14" x2="66" y2="38" stroke={purple} strokeWidth="1.5" />
          <line x1="92" y1="14" x2="113" y2="38" stroke={purple} strokeWidth="1.5" />
          <line x1="45" y1="62" x2="66" y2="38" stroke={teal} strokeWidth="1.5" />
          <line x1="92" y1="62" x2="113" y2="38" stroke={teal} strokeWidth="1.5" />
        </svg>
      );
    case 'mindmap':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <circle cx="90" cy="38" r="14" fill={accentSoft} stroke={accent} strokeWidth="1.6" />
          <path d="M76 34 C56 26, 48 18, 34 18 M76 42 C56 48, 48 58, 34 58" stroke={purple} strokeWidth="1.5" fill="none" />
          <path d="M104 34 C124 26, 132 18, 146 18 M104 42 C124 48, 132 58, 146 58" stroke={teal} strokeWidth="1.5" fill="none" />
          <rect x="14" y="11" width="24" height="13" rx="6" fill="var(--bg-surface)" stroke={purple} />
          <rect x="14" y="51" width="24" height="13" rx="6" fill="var(--bg-surface)" stroke={purple} />
          <rect x="142" y="11" width="24" height="13" rx="6" fill="var(--bg-surface)" stroke={teal} />
          <rect x="142" y="51" width="24" height="13" rx="6" fill="var(--bg-surface)" stroke={teal} />
        </svg>
      );
    case 'quadrantChart':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="34" y="10" width="112" height="56" rx="4" fill="var(--bg-surface)" stroke={line} />
          <line x1="90" y1="10" x2="90" y2="66" stroke={line} strokeDasharray="3 2" />
          <line x1="34" y1="38" x2="146" y2="38" stroke={line} strokeDasharray="3 2" />
          <circle cx="62" cy="22" r="4" fill={teal} />
          <circle cx="122" cy="24" r="4" fill={accent} />
          <circle cx="56" cy="52" r="4" fill={amber} />
          <circle cx="118" cy="50" r="4" fill={purple} />
        </svg>
      );
    case 'pie':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <circle cx="90" cy="38" r="26" fill={accentSoft} stroke={accent} strokeWidth="1.5" />
          <path d="M90 38 L90 12 A26 26 0 0 1 114 48 Z" fill={accent} fillOpacity="0.65" />
          <path d="M90 38 L114 48 A26 26 0 0 1 70 54 Z" fill={purple} fillOpacity="0.55" />
        </svg>
      );
    case 'treeView-beta':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="28" y="10" width="44" height="12" rx="3" fill={accentSoft} stroke={accent} />
          <path d="M40 22 V60 M40 34 H56 M40 54 H56" stroke={line} strokeWidth="1.5" fill="none" />
          <rect x="58" y="28" width="52" height="12" rx="3" fill="var(--bg-surface)" stroke={purple} />
          <rect x="58" y="48" width="66" height="12" rx="3" fill="var(--bg-surface)" stroke={teal} />
        </svg>
      );
    case 'draw':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="16" y="20" width="38" height="28" rx="6" fill={accentSoft} stroke={accent} strokeWidth="1.6" />
          <path d="M56 34 L82 34 M76 29 L82 34 L76 39" stroke={line} strokeWidth="1.6" fill="none" />
          <polygon points="104,16 124,34 104,52 84,34" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.6" />
          <path d="M128 34 L144 34" stroke={line} strokeWidth="1.6" fill="none" />
          <circle cx="156" cy="34" r="12" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.6" />
          <path d="M36 60 Q68 50 96 60 T148 58" stroke={amber} strokeWidth="1.8" fill="none" />
        </svg>
      );
    case 'sequenceDiagram':
    case 'sequence':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          {[32, 90, 148].map((x) => (
            <g key={x}>
              <rect x={x - 18} y="10" width="36" height="14" rx="3" fill={accentSoft} stroke={accent} />
              <line x1={x} y1="24" x2={x} y2="66" stroke={line} strokeDasharray="3 2" />
            </g>
          ))}
          <path d="M32 34 H88 M82 30 L88 34 L82 38" stroke={accent} strokeWidth="1.5" fill="none" />
          <path d="M90 48 H146 M140 44 L146 48 L140 52" stroke={purple} strokeWidth="1.5" fill="none" />
          <path d="M148 58 H34 M40 54 L34 58 L40 62" stroke={teal} strokeWidth="1.4" strokeDasharray="3 2" fill="none" />
        </svg>
      );
    case 'gantt':
    case 'timeline':
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="20" y="14" width="64" height="11" rx="3" fill={accent} fillOpacity="0.75" />
          <rect x="54" y="32" width="76" height="11" rx="3" fill={purple} fillOpacity="0.75" />
          <rect x="92" y="50" width="66" height="11" rx="3" fill={teal} fillOpacity="0.75" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 180 76" width="160" height="68" aria-hidden="true">
          <rect x="16" y="24" width="38" height="26" rx="5" fill={accentSoft} stroke={accent} strokeWidth="1.5" />
          <polygon points="90,14 114,37 90,60 66,37" fill="var(--bg-surface)" stroke={purple} strokeWidth="1.5" />
          <rect x="128" y="24" width="38" height="26" rx="13" fill="var(--bg-surface)" stroke={teal} strokeWidth="1.5" />
          <path d="M54 37 H66 M114 37 H128" stroke={line} strokeWidth="1.6" fill="none" />
        </svg>
      );
  }
}

function getPreviewSnippet(template: DiagramTemplate): string {
  if (template.engine === 'draw') {
    return '{\n  "version": 1,\n  "elements": [ ...shapes, arrows, text ]\n}';
  }
  const lines = template.code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .slice(0, 4);
  return lines.join('\n');
}

export const DiagramGalleryModal: React.FC<DiagramGalleryModalProps> = ({
  isOpen,
  languageCode,
  isDarkTheme,
  onClose,
  onInsertTemplate,
}) => {
  const t = useMemo(() => getMessages(languageCode), [languageCode]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<FilterCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DIAGRAM_TEMPLATES.filter((item) => {
      if (selectedCategory !== 'all') {
        if (selectedCategory === 'modern') {
          if (item.category !== 'modern' && item.badge !== 'NEW') return false;
        } else if (selectedCategory === 'classic') {
          if (
            item.category !== 'classic' &&
            (item.badge === 'NEW' || item.engine === 'draw')
          ) {
            return false;
          }
        } else if (item.category !== selectedCategory) {
          return false;
        }
      }

      if (!q) return true;
      const haystack = [
        item.id,
        item.diagramType,
        item.engine,
        item.title['zh-CN'],
        item.title['en-US'],
        item.description['zh-CN'],
        item.description['en-US'],
        item.badge ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, selectedCategory]);

  const handleInsert = useCallback(
    (template: DiagramTemplate) => {
      onInsertTemplate(template);
      onClose();
    },
    [onClose, onInsertTemplate]
  );

  const handleCopyCode = useCallback(
    async (e: React.MouseEvent, template: DiagramTemplate) => {
      e.stopPropagation();
      try {
        await navigator.clipboard?.writeText(template.code);
        setCopiedId(template.id);
        window.setTimeout(() => setCopiedId((prev) => (prev === template.id ? null : prev)), 1600);
      } catch {
        // Ignore clipboard errors in headless mode
      }
    },
    []
  );

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.diagram.galleryTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card--lg">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">
              <Sparkles size={17} style={{ color: 'var(--accent-color)' }} />
              <span>{t.diagram.galleryTitle}</span>
            </h2>
            <p className="modal-subtitle">{t.diagram.gallerySubtitle}</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t.preferences.close}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="diagram-gallery-toolbar">
            <div className="find-input-wrap" style={{ maxWidth: '290px' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: '9px',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                className="find-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.diagram.searchPlaceholder}
                style={{ paddingLeft: '28px', paddingRight: '26px' }}
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setSearchQuery('')}
                  style={{ position: 'absolute', right: '2px', width: '22px', height: '22px' }}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="diagram-gallery-filters">
              {CATEGORY_ORDER.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`diagram-filter-pill${selectedCategory === cat ? ' active' : ''}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {t.diagram.categories[cat]}
                </button>
              ))}
            </div>
          </div>

          {filteredTemplates.length === 0 ? (
            <div className="sidebar-empty">
              {languageCode === 'zh-CN'
                ? '没有找到匹配的图表模板，请尝试其他关键词。'
                : 'No matching diagram templates found.'}
            </div>
          ) : (
            <div className="diagram-gallery-grid">
              {filteredTemplates.map((template) => {
                const isNew = template.badge === 'NEW';
                const badgeLabel =
                  template.badge ??
                  (template.engine === 'draw' ? 'CANVAS' : undefined);

                return (
                  <div
                    key={template.id}
                    className="diagram-gallery-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => handleInsert(template)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleInsert(template);
                      }
                    }}
                  >
                    <div className="diagram-card-preview">
                      {renderDiagramThumbnail(template.diagramType, isDarkTheme)}
                    </div>

                    <div className="diagram-card-header">
                      <span className="diagram-card-title">{template.title[languageCode]}</span>
                      {badgeLabel && (
                        <span className={`diagram-card-badge${isNew ? ' is-new' : ''}`}>
                          {badgeLabel}
                        </span>
                      )}
                    </div>

                    <p className="diagram-card-desc">{template.description[languageCode]}</p>

                    <pre
                      style={{
                        margin: '8px 0 10px',
                        padding: '6px 8px',
                        borderRadius: 'var(--radius-xs)',
                        backgroundColor: 'var(--doc-code-bg)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-secondary)',
                        fontFamily: 'var(--doc-mono-font)',
                        fontSize: '10.5px',
                        lineHeight: 1.4,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'pre',
                        maxHeight: '64px',
                      }}
                    >
                      {getPreviewSnippet(template)}
                    </pre>

                    <div
                      style={{
                        marginTop: 'auto',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ height: '26px', padding: '0 10px', fontSize: '11.5px', flex: '1 1 auto' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleInsert(template);
                        }}
                      >
                        <Plus size={13} />
                        <span>{t.diagram.insertBtn}</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: '26px', padding: '0 8px', fontSize: '11.5px' }}
                        onClick={(e) => void handleCopyCode(e, template)}
                        title={t.diagram.copyCodeBtn}
                      >
                        {copiedId === template.id ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            {languageCode === 'zh-CN'
              ? `共 ${filteredTemplates.length} 个图表模板（支持 Mermaid v12.4.1、Typora 兼容语法与矢量白板）`
              : `${filteredTemplates.length} templates (Mermaid v12.4.1, Typora compat & Vector Whiteboard)`}
          </span>
          <button type="button" className="btn" onClick={onClose}>
            {t.preferences.close}
          </button>
        </div>
      </div>
    </div>
  );
};
