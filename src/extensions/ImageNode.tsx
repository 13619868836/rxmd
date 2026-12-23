import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InputRule, mergeAttributes } from '@tiptap/core';
import Image, { type ImageOptions } from '@tiptap/extension-image';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { Check, Expand, ImageOff, Pencil, Trash2, X } from 'lucide-react';
import { MediaLightbox } from '../components/common/MediaLightbox';
import type { LanguageCode } from '../types/typora';

export interface ImageNodeOptions extends ImageOptions {
  languageCode: LanguageCode;
  documentPath: string | null;
}

export function isElectronRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as Window & { electronAPI?: unknown }).electronAPI)
  );
}

export function resolveImageDisplaySrc(
  rawSrc: string,
  documentPath?: string | null,
  isElectron = isElectronRuntime()
): string {
  const trimmed = String(rawSrc ?? '').trim();
  if (!trimmed) return '';
  const cleanSrc =
    trimmed.startsWith('<') && trimmed.endsWith('>') && trimmed.length > 2
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  if (!cleanSrc) return '';
  if (/^(?:https?|data|blob|typora-local):/i.test(cleanSrc)) {
    return cleanSrc;
  }
  if (isElectron) {
    const effectiveDocPath =
      documentPath && !documentPath.startsWith('virtual://') ? documentPath : '';
    return `typora-local://local?src=${encodeURIComponent(cleanSrc)}&base=${encodeURIComponent(effectiveDocPath)}`;
  }
  return cleanSrc;
}

function getRuntimeImagePrefs(
  editor: ReactNodeViewProps['editor'],
  fallbackLang: LanguageCode,
  fallbackDocPath: string | null
): { language: LanguageCode; documentPath: string | null } {
  const stored = (editor.storage as unknown as Record<string, unknown>)
    ?.typoraPreferences as
    | { language?: LanguageCode; documentPath?: string | null }
    | undefined;
  return {
    language: stored?.language ?? fallbackLang,
    documentPath:
      stored && 'documentPath' in stored
        ? stored.documentPath ?? null
        : fallbackDocPath,
  };
}

function normalizeCssDimension(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = String(value).trim();
  if (!trimmed) return undefined;
  return /^\d+(?:\.\d+)?$/.test(trimmed) ? `${trimmed}px` : trimmed;
}

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function isInsideUnclosedCodeSpan(text: string, matchIndex: number): boolean {
  let openLen = 0;
  let i = 0;
  while (i < matchIndex) {
    if (text[i] !== '`') {
      i += 1;
      continue;
    }
    if (openLen === 0 && isEscapedAt(text, i)) {
      i += 1;
      continue;
    }
    let run = 0;
    while (i < matchIndex && text[i] === '`') {
      run += 1;
      i += 1;
    }
    if (openLen === 0) openLen = run;
    else if (run === openLen) openLen = 0;
  }
  return openLen > 0;
}

function hasTitleOrParenAhead(text: string, spaceIdx: number): boolean {
  let k = spaceIdx;
  while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k += 1;
  if (k >= text.length) return false;
  if (text[k] === ')') return true;
  if (text[k] === '"' || text[k] === "'") {
    const quote = text[k];
    k += 1;
    while (k < text.length) {
      if (text[k] === '\n' || text[k] === '\r') return false;
      if (text[k] === '\\' && k + 1 < text.length) {
        k += 2;
        continue;
      }
      if (text[k] === quote) {
        k += 1;
        while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k += 1;
        return text[k] === ')';
      }
      k += 1;
    }
  }
  return false;
}

function matchImageInputSyntax(text: string): {
  index: number;
  text: string;
  data: { alt: string | null; src: string; title: string | null };
} | null {
  if (!text.endsWith(')')) return null;

  for (let idx = text.lastIndexOf('!['); idx !== -1; idx = text.lastIndexOf('![', idx - 1)) {
    if (isEscapedAt(text, idx)) continue;
    if (isInsideUnclosedCodeSpan(text, idx)) continue;

    // Find matching ']'
    let bracketDepth = 0;
    let closeBracket = -1;
    for (let j = idx + 1; j < text.length; j += 1) {
      if (text[j] === '\n' || text[j] === '\r') break;
      if (text[j] === '\\' && j + 1 < text.length) {
        j += 1;
        continue;
      }
      if (text[j] === '[') bracketDepth += 1;
      else if (text[j] === ']') {
        bracketDepth -= 1;
        if (bracketDepth === 0) {
          closeBracket = j;
          break;
        }
      }
    }
    if (closeBracket === -1 || text[closeBracket + 1] !== '(') continue;

    let i = closeBracket + 2;
    while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1;

    let src = '';
    if (text[i] === '<') {
      const closeAngle = text.indexOf('>', i + 1);
      if (closeAngle === -1) continue;
      src = text.slice(i + 1, closeAngle);
      i = closeAngle + 1;
    } else {
      let depth = 0;
      const hrefStart = i;
      let aborted = false;
      while (i < text.length) {
        const ch = text[i];
        if (ch === '\n' || ch === '\r') {
          aborted = true;
          break;
        }
        if (ch === '\\' && i + 1 < text.length) {
          i += 2;
          continue;
        }
        if (ch === '(') {
          depth += 1;
        } else if (ch === ')') {
          if (depth === 0) break;
          depth -= 1;
        } else if (ch === ' ' || ch === '\t') {
          if (depth === 0 && hasTitleOrParenAhead(text, i)) {
            break;
          }
        } else if (/\s/.test(ch)) {
          aborted = true;
          break;
        }
        i += 1;
      }
      if (aborted) continue;
      src = text.slice(hrefStart, i).replace(/\\([()])/g, '$1');
    }

    while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1;
    let title: string | null = null;
    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      i += 1;
      const titleStart = i;
      while (i < text.length) {
        if (text[i] === '\\' && i + 1 < text.length) {
          i += 2;
          continue;
        }
        if (text[i] === quote) break;
        i += 1;
      }
      if (i >= text.length) continue;
      title = text.slice(titleStart, i).replace(/\\(["'\\])/g, '$1');
      i += 1;
      while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i += 1;
    }

    if (text[i] !== ')' || i + 1 !== text.length) continue;
    const cleanSrc = src.trim();
    if (!cleanSrc) continue;

    return {
      index: idx,
      text: text.slice(idx),
      data: {
        alt: text.slice(idx + 2, closeBracket) || null,
        src: cleanSrc,
        title: title || null,
      },
    };
  }

  return null;
}

const WIDTH_PRESETS = ['25%', '50%', '75%', '100%'] as const;

const ImageNodeView: React.FC<ReactNodeViewProps> = ({
  node,
  editor,
  getPos,
  selected,
  updateAttributes,
  deleteNode,
  extension,
}) => {
  const options = extension.options as ImageNodeOptions;
  const [prefs, setPrefs] = useState(() =>
    getRuntimeImagePrefs(
      editor,
      options.languageCode ?? 'zh-CN',
      options.documentPath ?? null
    )
  );

  useEffect(() => {
    const sync = () => {
      const next = getRuntimeImagePrefs(
        editor,
        options.languageCode ?? 'zh-CN',
        options.documentPath ?? null
      );
      setPrefs((prev) =>
        prev.language === next.language && prev.documentPath === next.documentPath
          ? prev
          : next
      );
    };
    const onTransaction = ({
      transaction,
    }: {
      transaction: { getMeta: (k: string) => unknown };
    }) => {
      if (transaction.getMeta('typoraPrefsUpdated')) {
        sync();
      }
    };
    sync();
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
    };
  }, [editor, options.documentPath, options.languageCode]);

  const rawSrc = String(node.attrs.src ?? '');
  const alt = node.attrs.alt ? String(node.attrs.alt) : '';
  const title = node.attrs.title ? String(node.attrs.title) : undefined;
  const widthCss = normalizeCssDimension(node.attrs.width);
  const heightCss = normalizeCssDimension(node.attrs.height);

  const resolvedSrc = useMemo(
    () => resolveImageDisplaySrc(rawSrc, prefs.documentPath),
    [prefs.documentPath, rawSrc]
  );

  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const srcInputRef = useRef<HTMLInputElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const [loadError, setLoadError] = useState(false);
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [draftSrc, setDraftSrc] = useState(rawSrc);
  const [draftAlt, setDraftAlt] = useState(alt);
  const [isResizing, setIsResizing] = useState(false);
  const [previewWidthPx, setPreviewWidthPx] = useState<number | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  useEffect(() => {
    setLoadError(false);
  }, [resolvedSrc]);

  useEffect(() => {
    if (!isEditingMeta) {
      setDraftSrc(rawSrc);
      setDraftAlt(alt);
    }
  }, [alt, isEditingMeta, rawSrc]);

  useEffect(() => {
    if (!isEditingMeta) return;
    requestAnimationFrame(() => {
      srcInputRef.current?.focus();
    });
    const handleOutside = (e: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as globalThis.Node)
      ) {
        setIsEditingMeta(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isEditingMeta]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const selectImageNode = useCallback(() => {
    if (selected || typeof getPos !== 'function') return;
    const pos = getPos();
    if (typeof pos === 'number') {
      editor.chain().focus().setNodeSelection(pos).run();
    }
  }, [editor, getPos, selected]);

  const updateImageAttrs = useCallback(
    (attrs: Record<string, unknown>, keepSelection = true) => {
      const pos = typeof getPos === 'function' ? getPos() : undefined;
      if (typeof pos === 'number') {
        editor
          .chain()
          .command(({ tr }) => {
            const curNode = tr.doc.nodeAt(pos);
            if (!curNode) return false;
            tr.setNodeMarkup(pos, undefined, {
              ...curNode.attrs,
              ...attrs,
            });
            if (keepSelection) {
              tr.setSelection(NodeSelection.create(tr.doc, pos));
            }
            return true;
          })
          .run();
        return;
      }
      updateAttributes(attrs);
    },
    [editor, getPos, updateAttributes]
  );

  const commitMetaEdit = useCallback(() => {
    const nextSrc = draftSrc.trim();
    const nextAlt = draftAlt.trim();
    if (nextSrc) {
      updateImageAttrs({
        src: nextSrc,
        alt: nextAlt || null,
      });
    }
    setIsEditingMeta(false);
  }, [draftAlt, draftSrc, updateImageAttrs]);

  const handleResizeMouseDown = useCallback(
    (e: React.MouseEvent<HTMLSpanElement>) => {
      e.preventDefault();
      e.stopPropagation();

      const imgEl = imgRef.current;
      const measuredWidth = imgEl?.getBoundingClientRect().width ?? 0;
      const fallbackAttrWidth = Number.parseFloat(
        String(node.attrs.width ?? '')
      );
      const startWidth =
        measuredWidth > 0
          ? measuredWidth
          : imgEl?.naturalWidth ||
            (Number.isFinite(fallbackAttrWidth) && fallbackAttrWidth > 0
              ? fallbackAttrWidth
              : 320);

      const startX = e.clientX;
      let latestWidth = Math.round(startWidth);
      setIsResizing(true);
      setPreviewWidthPx(latestWidth);

      const onMouseMove = (moveEvent: MouseEvent) => {
        const delta = moveEvent.clientX - startX;
        latestWidth = Math.max(40, Math.min(1600, Math.round(startWidth + delta)));
        setPreviewWidthPx(latestWidth);
      };

      const onMouseUp = (upEvent: MouseEvent) => {
        cleanup();
        setIsResizing(false);
        setPreviewWidthPx(null);
        if (Math.abs(upEvent.clientX - startX) >= 3) {
          updateImageAttrs({
            width: `${latestWidth}px`,
            height: null,
          });
        }
      };

      const cleanup = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        dragCleanupRef.current = null;
      };

      dragCleanupRef.current?.();
      dragCleanupRef.current = cleanup;
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [node.attrs.width, updateImageAttrs]
  );

  const isZh = prefs.language === 'zh-CN';
  const isImageRendered = !loadError && Boolean(resolvedSrc);
  const activeWidthCss =
    isImageRendered && previewWidthPx !== null
      ? `${previewWidthPx}px`
      : isImageRendered
      ? widthCss
      : undefined;
  const showControls = selected || isEditingMeta || isResizing;

  return (
    <NodeViewWrapper
      as="span"
      ref={wrapperRef}
      className={`typora-image-wrapper${selected ? ' ProseMirror-selectednode' : ''}`}
      style={activeWidthCss ? { width: activeWidthCss } : undefined}
      contentEditable={false}
    >
      {showControls ? (
        <div
          className="typora-image-toolbar"
          role="toolbar"
          aria-label={isZh ? '图片工具栏' : 'Image Toolbar'}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {WIDTH_PRESETS.map((preset) => {
            const isActive =
              previewWidthPx === null &&
              String(node.attrs.width ?? '').trim() === preset;
            return (
              <button
                key={preset}
                type="button"
                className={`typora-image-toolbar-btn${isActive ? ' active' : ''}`}
                data-width-preset={preset}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  updateImageAttrs({ width: preset, height: null });
                }}
              >
                {preset}
              </button>
            );
          })}

          <span className="typora-image-toolbar-divider" />

          <button
            type="button"
            className="typora-image-toolbar-btn"
            data-testid="image-toolbar-zoom-btn"
            disabled={!isImageRendered}
            title={isZh ? '放大查看' : 'Expand'}
            aria-label={isZh ? '放大查看' : 'Expand'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setIsLightboxOpen(true);
            }}
          >
            <Expand size={12} />
            <span style={{ marginLeft: 3 }}>{isZh ? '放大查看' : 'Expand'}</span>
          </button>

          <button
            type="button"
            className={`typora-image-toolbar-btn${isEditingMeta ? ' active' : ''}`}
            title={isZh ? '编辑图片地址和描述' : 'Edit alt & src'}
            aria-label={isZh ? '编辑图片地址和描述' : 'Edit alt & src'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              setIsEditingMeta((prev) => {
                const next = !prev;
                if (next) {
                  setDraftSrc(rawSrc);
                  setDraftAlt(alt);
                }
                return next;
              });
            }}
          >
            <Pencil size={12} />
          </button>

          <button
            type="button"
            className="typora-image-toolbar-btn danger"
            title={isZh ? '删除图片' : 'Delete image'}
            aria-label={isZh ? '删除图片' : 'Delete image'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              deleteNode();
              editor.commands.focus();
            }}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ) : null}

      {isEditingMeta ? (
        <div
          className="typora-image-edit-popover"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            ref={srcInputRef}
            type="text"
            className="pref-input"
            data-testid="image-src-input"
            value={draftSrc}
            placeholder={isZh ? '图片路径或 URL' : 'Image path or URL'}
            aria-label={isZh ? '图片地址' : 'Image source'}
            onChange={(e) => setDraftSrc(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitMetaEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setIsEditingMeta(false);
              }
            }}
          />
          <input
            type="text"
            className="pref-input"
            data-testid="image-alt-input"
            value={draftAlt}
            placeholder={isZh ? '图片描述 (Alt 文本)' : 'Image alt text'}
            aria-label={isZh ? '替代文本' : 'Alt text'}
            onChange={(e) => setDraftAlt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitMetaEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setIsEditingMeta(false);
              }
            }}
          />
          <div className="typora-image-edit-actions">
            <button
              type="button"
              className="btn"
              style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
              onClick={() => setIsEditingMeta(false)}
            >
              <X size={12} />
              <span>{isZh ? '取消' : 'Cancel'}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
              onClick={commitMetaEdit}
            >
              <Check size={12} />
              <span>{isZh ? '应用' : 'Apply'}</span>
            </button>
          </div>
        </div>
      ) : null}

      {!isImageRendered ? (
        <span
          className={`typora-image-fallback${selected ? ' ProseMirror-selectednode' : ''}`}
          title={rawSrc}
          onClick={selectImageNode}
        >
          <ImageOff size={15} />
          <span className="typora-image-fallback-text">
            {alt ? `${alt} · ` : ''}
            {rawSrc || (isZh ? '图片路径为空' : 'Empty image source')}
          </span>
        </span>
      ) : (
        <>
          <img
            ref={imgRef}
            src={resolvedSrc}
            alt={alt}
            title={title}
            data-raw-src={rawSrc}
            className={`typora-image${selected ? ' ProseMirror-selectednode' : ''}`}
            style={
              activeWidthCss || heightCss
                ? {
                    ...(activeWidthCss ? { width: '100%' } : {}),
                    ...(heightCss ? { height: heightCss } : {}),
                  }
                : undefined
            }
            draggable={false}
            onClick={selectImageNode}
            onDoubleClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsLightboxOpen(true);
            }}
            onLoad={() => setLoadError(false)}
            onError={() => setLoadError(true)}
          />
          <button
            type="button"
            className="typora-image-zoom-btn"
            data-testid="image-hover-zoom-btn"
            data-export-ignore="true"
            title={isZh ? '放大查看' : 'Expand image'}
            aria-label={isZh ? '放大查看' : 'Expand image'}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              setIsLightboxOpen(true);
            }}
          >
            <Expand size={13} />
          </button>
          {showControls ? (
            <span
              className="typora-image-resize-handle"
              data-testid="image-resize-handle"
              role="slider"
              aria-label={isZh ? '拖拽调整图片宽度' : 'Drag to resize image'}
              aria-valuenow={previewWidthPx ?? undefined}
              onMouseDown={handleResizeMouseDown}
              onClick={(e) => e.stopPropagation()}
            />
          ) : null}
          {isResizing && previewWidthPx !== null ? (
            <span className="typora-image-size-badge">{previewWidthPx}px</span>
          ) : null}
        </>
      )}

      {isImageRendered ? (
        <MediaLightbox
          isOpen={isLightboxOpen}
          kind="image"
          src={resolvedSrc}
          alt={alt}
          rawSrc={rawSrc}
          title={alt || title || rawSrc}
          languageCode={prefs.language}
          onClose={() => setIsLightboxOpen(false)}
        />
      ) : null}
    </NodeViewWrapper>
  );
};

export const ImageNode = Image.extend<ImageNodeOptions>({
  addOptions() {
    const parentOpts = this.parent?.();
    return {
      inline: parentOpts?.inline ?? true,
      allowBase64: parentOpts?.allowBase64 ?? true,
      HTMLAttributes: parentOpts?.HTMLAttributes ?? {},
      resize: parentOpts?.resize ?? false,
      languageCode: 'zh-CN' as LanguageCode,
      documentPath: null,
    };
  },

  addAttributes() {
    const parentAttrs = this.parent?.();
    return {
      ...parentAttrs,
      src: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute('data-raw-src') || element.getAttribute('src'),
      },
      width: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const raw =
            element.getAttribute('width') || element.style.width || '';
          const trimmed = raw.trim();
          if (
            !trimmed ||
            /^(?:auto|inherit|initial|unset|none)$/i.test(trimmed)
          ) {
            return null;
          }
          return trimmed;
        },
      },
      height: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const raw =
            element.getAttribute('height') || element.style.height || '';
          const trimmed = raw.trim();
          if (
            !trimmed ||
            /^(?:auto|inherit|initial|unset|none)$/i.test(trimmed)
          ) {
            return null;
          }
          return trimmed;
        },
      },
    };
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes)];
  },

  addInputRules() {
    return [
      new InputRule({
        find: (text) => matchImageInputSyntax(text),
        handler: ({ state, range, match }) => {
          const data = (
            match as RegExpMatchArray & {
              data?: { alt?: string | null; src?: string; title?: string | null };
            }
          ).data;
          if (!data?.src) return null;
          const node = this.type.create({
            src: data.src,
            alt: data.alt ?? null,
            title: data.title ?? null,
          });
          state.tr.replaceWith(range.from, range.to, node);
          const afterPos = Math.min(
            range.from + node.nodeSize,
            state.tr.doc.content.size
          );
          state.tr.setSelection(TextSelection.create(state.tr.doc, afterPos));
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        if (event.type === 'dblclick' && target?.closest('.typora-image')) {
          return true;
        }
        return Boolean(
          target?.closest(
            '.typora-image-toolbar, .typora-image-edit-popover, .typora-image-resize-handle, .typora-image-zoom-btn'
          )
        );
      },
      ignoreMutation: () => true,
    });
  },
});

export default ImageNode;
