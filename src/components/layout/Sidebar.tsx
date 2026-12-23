import React, { useEffect, useState } from 'react';
import { PanelLeftClose } from 'lucide-react';
import type { LanguageCode, OutlineItem } from '../../types/typora';
import { getMessages } from '../../utils/i18n';

export interface SidebarProps {
  isOpen: boolean;
  language: LanguageCode;
  outline: OutlineItem[];
  activeHeadingId?: string | null;
  onCollapse: () => void;
  onSelectHeading: (item: OutlineItem) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  language,
  outline,
  activeHeadingId,
  onCollapse,
  onSelectHeading,
}) => {
  const msg = getMessages(language);
  const [sidebarWidth, setSidebarWidth] = useState<number>(268);
  const [isResizing, setIsResizing] = useState(false);

  // Sidebar drag resizing
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const clamped = Math.max(200, Math.min(460, e.clientX));
      setSidebarWidth(clamped);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  return (
    <aside
      className={`app-sidebar${isOpen ? '' : ' collapsed'}`}
      data-collapsed={!isOpen}
      data-testid="app-sidebar"
      style={isOpen ? { width: `${sidebarWidth}px`, minWidth: `${sidebarWidth}px` } : undefined}
    >
      <div className="sidebar-toolbar">
        <span className="sidebar-folder-label" data-testid="sidebar-outline-title">
          {msg.outline.title}
        </span>
        <div className="sidebar-actions">
          <button
            type="button"
            className="icon-btn"
            title={msg.sidebar.collapseBtn}
            aria-label={msg.sidebar.collapseBtn}
            data-testid="sidebar-collapse"
            onClick={onCollapse}
          >
            <PanelLeftClose size={14} />
          </button>
        </div>
      </div>

      <div className="sidebar-body">
        {outline.length > 0 ? (
          <div className="outline-tree" data-testid="outline-tree">
            {outline.map((item) => {
              const isActive = activeHeadingId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`outline-item outline-level-${item.level}${isActive ? ' active' : ''}`}
                  title={item.text}
                  onClick={() => onSelectHeading(item)}
                >
                  <span className="outline-item-text">{item.text}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="sidebar-empty" data-testid="sidebar-outline-empty">
            {msg.outline.empty}
          </div>
        )}
      </div>

      <div
        className={`sidebar-resize-handle${isResizing ? ' dragging' : ''}`}
        onMouseDown={(e) => {
          e.preventDefault();
          setIsResizing(true);
        }}
      />
    </aside>
  );
};
