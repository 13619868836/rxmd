import React, { useCallback, useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns3,
  Rows3,
  Trash2,
} from 'lucide-react';
import type { LanguageCode } from '../../types/typora';
import { getMessages } from '../../utils/i18n';

export interface TableFloatingToolbarProps {
  editor: Editor;
  languageCode: LanguageCode;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

interface ToolbarCoords {
  visible: boolean;
  top: number;
  left: number;
  currentAlign: string | null;
}

export const TableFloatingToolbar: React.FC<TableFloatingToolbarProps> = ({
  editor,
  languageCode,
  scrollContainerRef,
}) => {
  const msg = getMessages(languageCode);
  const ta = msg.toolbar.tableActions;
  const isZh = languageCode === 'zh-CN';

  const [coords, setCoords] = useState<ToolbarCoords>({
    visible: false,
    top: 0,
    left: 0,
    currentAlign: null,
  });

  const updatePosition = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || !editor.isActive('table')) {
      setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    try {
      const { from } = editor.state.selection;
      const domAt = editor.view.domAtPos(from);
      const baseNode =
        domAt.node instanceof HTMLElement
          ? domAt.node
          : domAt.node.parentElement;
      const tableEl = baseNode?.closest('table');
      if (!tableEl) {
        setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }

      const cellEl = baseNode?.closest('td, th');
      const align =
        (cellEl as HTMLElement | null)?.style.textAlign ||
        cellEl?.getAttribute('align') ||
        null;

      const containerRect = container.getBoundingClientRect();
      const tableRect = tableEl.getBoundingClientRect();

      const top = Math.max(
        8,
        tableRect.top - containerRect.top + container.scrollTop - 40
      );
      const maxLeft = Math.max(12, container.clientWidth - 380);
      const left = Math.max(
        12,
        Math.min(tableRect.left - containerRect.left, maxLeft)
      );

      setCoords({
        visible: true,
        top,
        left,
        currentAlign: align,
      });
    } catch {
      setCoords((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    }
  }, [editor, scrollContainerRef]);

  useEffect(() => {
    updatePosition();
    editor.on('selectionUpdate', updatePosition);
    editor.on('transaction', updatePosition);

    const container = scrollContainerRef.current;
    container?.addEventListener('scroll', updatePosition, { passive: true });
    window.addEventListener('resize', updatePosition);

    return () => {
      editor.off('selectionUpdate', updatePosition);
      editor.off('transaction', updatePosition);
      container?.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
    };
  }, [editor, scrollContainerRef, updatePosition]);

  if (!coords.visible) return null;

  return (
    <div
      className="table-toolbar"
      style={{
        position: 'absolute',
        top: coords.top,
        left: coords.left,
      }}
      onMouseDown={(e) => e.preventDefault()}
      role="toolbar"
      aria-label={isZh ? '表格操作工具栏' : 'Table Actions'}
    >
      <button
        type="button"
        title={ta.addRowBefore}
        onClick={() => editor.chain().focus().addRowBefore().run()}
      >
        <ArrowUp size={12} />
        <Rows3 size={12} />
      </button>
      <button
        type="button"
        title={ta.addRowAfter}
        onClick={() => editor.chain().focus().addRowAfter().run()}
      >
        <ArrowDown size={12} />
        <Rows3 size={12} />
      </button>
      <button
        type="button"
        className="danger"
        title={ta.deleteRow}
        onClick={() => editor.chain().focus().deleteRow().run()}
      >
        <span>-</span>
        <Rows3 size={12} />
      </button>

      <span className="table-toolbar-divider" />

      <button
        type="button"
        title={ta.addColBefore}
        onClick={() => editor.chain().focus().addColumnBefore().run()}
      >
        <ArrowLeft size={12} />
        <Columns3 size={12} />
      </button>
      <button
        type="button"
        title={ta.addColAfter}
        onClick={() => editor.chain().focus().addColumnAfter().run()}
      >
        <ArrowRight size={12} />
        <Columns3 size={12} />
      </button>
      <button
        type="button"
        className="danger"
        title={ta.deleteCol}
        onClick={() => editor.chain().focus().deleteColumn().run()}
      >
        <span>-</span>
        <Columns3 size={12} />
      </button>

      <span className="table-toolbar-divider" />

      <button
        type="button"
        title={isZh ? '左对齐' : 'Align Left'}
        style={{
          color: coords.currentAlign === 'left' ? 'var(--accent-color)' : undefined,
          backgroundColor:
            coords.currentAlign === 'left' ? 'var(--accent-soft)' : undefined,
        }}
        onClick={() => editor.chain().focus().setCellAttribute('align', 'left').run()}
      >
        <AlignLeft size={13} />
      </button>
      <button
        type="button"
        title={isZh ? '居中对齐' : 'Align Center'}
        style={{
          color:
            coords.currentAlign === 'center' ? 'var(--accent-color)' : undefined,
          backgroundColor:
            coords.currentAlign === 'center' ? 'var(--accent-soft)' : undefined,
        }}
        onClick={() => editor.chain().focus().setCellAttribute('align', 'center').run()}
      >
        <AlignCenter size={13} />
      </button>
      <button
        type="button"
        title={isZh ? '右对齐' : 'Align Right'}
        style={{
          color:
            coords.currentAlign === 'right' ? 'var(--accent-color)' : undefined,
          backgroundColor:
            coords.currentAlign === 'right' ? 'var(--accent-soft)' : undefined,
        }}
        onClick={() => editor.chain().focus().setCellAttribute('align', 'right').run()}
      >
        <AlignRight size={13} />
      </button>

      <span className="table-toolbar-divider" />

      <button
        type="button"
        className="danger"
        title={ta.deleteTable}
        onClick={() => editor.chain().focus().deleteTable().run()}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
};

export default TableFloatingToolbar;
