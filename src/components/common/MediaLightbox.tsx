import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  ImageOff,
  Maximize2,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  THEME_OPTIONS,
  type LanguageCode,
  type MediaPreviewPayload,
  type ThemeId,
} from '../../types/typora';

export type MediaLightboxContent =
  | {
      kind: 'svg';
      svgMarkup: string;
      title?: string;
      fileStem?: string;
      onCopyPng?: () => Promise<boolean | void> | boolean | void;
      onExportSvg?: () => void;
      onExportPng?: () => Promise<void> | void;
    }
  | {
      kind: 'image';
      src: string;
      alt?: string;
      rawSrc?: string;
      title?: string;
    };

export type MediaLightboxProps = MediaLightboxContent & {
  isOpen: boolean;
  standalone?: boolean;
  languageCode?: LanguageCode;
  isDarkTheme?: boolean;
  onClose: () => void;
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const FIT_MAX_ZOOM = 2.2;
const BUTTON_ZOOM_STEP = 0.15;
const WHEEL_ZOOM_STEP = 0.1;
const STAGE_FIT_PADDING = 48;

export function parseSvgNaturalDimensions(
  markup: string
): { width: number; height: number } | null {
  if (!markup) return null;
  const tagEnd = markup.indexOf('>');
  const openTag = tagEnd !== -1 ? markup.slice(0, tagEnd + 1) : markup;

  const vbMatch = openTag.match(
    /\bviewBox\s*=\s*["']\s*[-+\d.eE]+[\s,]+[-+\d.eE]+[\s,]+([\d.eE+-]+)[\s,]+([\d.eE+-]+)\s*["']/i
  );
  if (vbMatch) {
    const vbW = parseFloat(vbMatch[1]);
    const vbH = parseFloat(vbMatch[2]);
    if (Number.isFinite(vbW) && Number.isFinite(vbH) && vbW > 0 && vbH > 0) {
      return { width: vbW, height: vbH };
    }
  }

  const wMatch = openTag.match(/\bwidth\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
  const hMatch = openTag.match(/\bheight\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
  const maxWMatch = openTag.match(/\bmax-width\s*:\s*([\d.]+)px/i);

  const attrW = wMatch ? parseFloat(wMatch[1]) : NaN;
  const attrH = hMatch ? parseFloat(hMatch[1]) : NaN;
  const styleMaxW = maxWMatch ? parseFloat(maxWMatch[1]) : NaN;

  const width =
    Number.isFinite(attrW) && attrW > 0
      ? attrW
      : Number.isFinite(styleMaxW) && styleMaxW > 0
        ? styleMaxW
        : NaN;

  if (Number.isFinite(width) && width > 0) {
    const height =
      Number.isFinite(attrH) && attrH > 0 ? attrH : Math.round(width * 0.65);
    return { width, height };
  }

  return null;
}

function clampZoomValue(raw: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(raw.toFixed(2))));
}

function computeAutoFitZoom(
  stageW: number,
  stageH: number,
  mediaW: number,
  mediaH: number
): number {
  if (stageW <= 0 || stageH <= 0 || mediaW <= 0 || mediaH <= 0) {
    return 1;
  }
  const availW = Math.max(80, stageW - STAGE_FIT_PADDING);
  const availH = Math.max(80, stageH - STAGE_FIT_PADDING);
  const ratio = Math.min(availW / mediaW, availH / mediaH);
  return Math.min(FIT_MAX_ZOOM, Math.max(MIN_ZOOM, Number(ratio.toFixed(2))));
}

export const MediaLightbox: React.FC<MediaLightboxProps> = (props) => {
  const {
    isOpen,
    standalone = false,
    languageCode = 'zh-CN',
    isDarkTheme,
    onClose,
  } = props;
  const isZh = languageCode === 'zh-CN';

  const svgMarkup = props.kind === 'svg' ? props.svgMarkup : '';
  const fileStem = props.kind === 'svg' ? props.fileStem : undefined;
  const imageSrc = props.kind === 'image' ? props.src : '';
  const imageAlt = props.kind === 'image' ? props.alt ?? '' : '';
  const imageRawSrc = props.kind === 'image' ? props.rawSrc ?? '' : '';
  const onCopyPng = props.kind === 'svg' ? props.onCopyPng : undefined;
  const onExportSvg = props.kind === 'svg' ? props.onExportSvg : undefined;
  const onExportPng = props.kind === 'svg' ? props.onExportPng : undefined;

  const openMediaPreview =
    !standalone &&
    typeof window !== 'undefined' &&
    typeof window.electronAPI?.openMediaPreview === 'function'
      ? window.electronAPI.openMediaPreview
      : null;

  const [fallbackToPortal, setFallbackToPortal] = useState<boolean>(false);
  const shouldRenderPortal = isOpen && (standalone || !openMediaPreview || fallbackToPortal);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const resolvedTitle = useMemo(() => {
    if (props.title?.trim()) return props.title.trim();
    if (props.kind === 'image') {
      return imageAlt.trim() || imageRawSrc.trim() || (isZh ? '图片预览' : 'Image Preview');
    }
    return isZh ? '图表预览' : 'Diagram Preview';
  }, [imageAlt, imageRawSrc, isZh, props.kind, props.title]);

  const parsedSvgSize = useMemo(
    () => (props.kind === 'svg' ? parseSvgNaturalDimensions(svgMarkup) : null),
    [props.kind, svgMarkup]
  );

  const [zoom, setZoom] = useState<number>(1);
  const [fitZoom, setFitZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [domSvgSize, setDomSvgSize] = useState<{ width: number; height: number } | null>(
    null
  );
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(
    null
  );
  const [imageError, setImageError] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied'>('idle');

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const zoomRef = useRef<number>(1);
  const fitZoomRef = useRef<number>(1);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const hasUserInteractedRef = useRef<boolean>(false);

  const panStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    originX: number;
    originY: number;
  } | null>(null);
  const didDragRef = useRef<boolean>(false);
  const lastDragEndAtRef = useRef<number>(0);
  const lastHandledPointerEventRef = useRef<Event | null>(null);
  const windowPanListenersRef = useRef<{
    move: (e: PointerEvent) => void;
    up: (e: Event) => void;
  } | null>(null);
  const processPointerMoveRef = useRef<
    (clientX: number, clientY: number, pointerId?: number, rawEvent?: Event) => void
  >(() => {});
  const processPointerUpRef = useRef<
    (pointerId?: number, rawEvent?: Event) => void
  >(() => {});
  const copyTimerRef = useRef<number | null>(null);
  const wasOpenRef = useRef<boolean>(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  zoomRef.current = zoom;
  fitZoomRef.current = fitZoom;
  panRef.current = pan;

  const naturalMediaSize =
    props.kind === 'svg' ? parsedSvgSize ?? domSvgSize : imageSize;

  // In Electron, open media preview in an independent window sized to the display work area
  useEffect(() => {
    if (!isOpen) {
      setFallbackToPortal(false);
      return;
    }
    if (!openMediaPreview || fallbackToPortal) return;

    const rawTheme =
      typeof document !== 'undefined'
        ? document.documentElement.getAttribute('data-theme')
        : null;
    const matchedTheme = THEME_OPTIONS.find((opt) => opt.id === rawTheme);
    const resolvedTheme: ThemeId | undefined = matchedTheme?.id;
    const resolvedIsDarkTheme = isDarkTheme ?? matchedTheme?.isDark ?? false;

    const payload: MediaPreviewPayload =
      props.kind === 'svg'
        ? {
            kind: 'svg',
            svgMarkup,
            title: resolvedTitle,
            ...(fileStem ? { fileStem } : {}),
            languageCode,
            isDarkTheme: resolvedIsDarkTheme,
            ...(resolvedTheme ? { theme: resolvedTheme } : {}),
          }
        : {
            kind: 'image',
            src: imageSrc,
            ...(imageAlt ? { alt: imageAlt } : {}),
            ...(imageRawSrc ? { rawSrc: imageRawSrc } : {}),
            title: resolvedTitle,
            languageCode,
            isDarkTheme: resolvedIsDarkTheme,
            ...(resolvedTheme ? { theme: resolvedTheme } : {}),
          };

    let cancelled = false;
    Promise.resolve()
      .then(() => openMediaPreview(payload))
      .then((res) => {
        if (cancelled) return;
        if (res && res.ok === false) {
          setFallbackToPortal(true);
          return;
        }
        onCloseRef.current();
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackToPortal(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    fallbackToPortal,
    fileStem,
    imageAlt,
    imageRawSrc,
    imageSrc,
    isDarkTheme,
    isOpen,
    languageCode,
    openMediaPreview,
    props.kind,
    resolvedTitle,
    svgMarkup,
  ]);

  // Reset transient state whenever lightbox opens or switches media source
  useEffect(() => {
    if (!shouldRenderPortal) return;
    hasUserInteractedRef.current = false;
    didDragRef.current = false;
    lastDragEndAtRef.current = 0;
    panStartRef.current = null;
    setIsPanning(false);
    setDomSvgSize(null);
    setImageSize(null);
    setImageError(false);
    setCopyFeedback('idle');
    zoomRef.current = 1;
    fitZoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setFitZoom(1);
    setPan({ x: 0, y: 0 });

    window.requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true });
    });
  }, [imageSrc, shouldRenderPortal, props.kind, svgMarkup]);

  const restorePreviousFocus = useCallback(() => {
    if (standalone) return;
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    window.requestAnimationFrame(() => {
      if (prev && prev.isConnected) {
        prev.focus({ preventScroll: true });
      } else {
        document
          .querySelector<HTMLElement>('.source-editor-textarea, .ProseMirror')
          ?.focus({ preventScroll: true });
      }
    });
  }, [standalone]);

  useEffect(() => {
    if (standalone) return;
    if (shouldRenderPortal) {
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        const active = document.activeElement;
        previousFocusRef.current =
          active instanceof HTMLElement &&
          active !== dialogRef.current &&
          active !== document.body &&
          active !== document.documentElement
            ? active
            : null;
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      restorePreviousFocus();
    }
  }, [shouldRenderPortal, restorePreviousFocus, standalone]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        restorePreviousFocus();
      }
    };
  }, [restorePreviousFocus]);

  // Measure cached image synchronously if browser already has natural dimensions
  useEffect(() => {
    if (!shouldRenderPortal || props.kind !== 'image') return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setImageSize({ width: img.naturalWidth, height: img.naturalHeight });
    }
  }, [imageSrc, shouldRenderPortal, props.kind]);

  // Fallback SVG measurement when markup lacks explicit viewBox / width / height
  useEffect(() => {
    if (!shouldRenderPortal || props.kind !== 'svg' || parsedSvgSize) return;
    const svgEl = contentRef.current?.querySelector('svg');
    if (!svgEl) return;
    const vb = svgEl.viewBox?.baseVal;
    if (vb && vb.width > 0 && vb.height > 0) {
      setDomSvgSize({ width: vb.width, height: vb.height });
      return;
    }
    const rect = svgEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setDomSvgSize({ width: rect.width, height: rect.height });
    }
  }, [shouldRenderPortal, parsedSvgSize, props.kind, svgMarkup]);

  const measureStage = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const width = stage.clientWidth || rect.width;
    const height = stage.clientHeight || rect.height;
    setStageSize((prev) =>
      Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
        ? prev
        : { width, height }
    );
  }, []);

  useEffect(() => {
    if (!shouldRenderPortal) return;
    measureStage();
    const stage = stageRef.current;
    if (!stage) return;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureStage();
      });
      observer.observe(stage);
    }
    window.addEventListener('resize', measureStage);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measureStage);
    };
  }, [shouldRenderPortal, measureStage]);

  // Compute and apply auto-fit initial zoom before manual user interaction
  useEffect(() => {
    if (!shouldRenderPortal) return;
    const nextFit = naturalMediaSize
      ? computeAutoFitZoom(
          stageSize.width,
          stageSize.height,
          naturalMediaSize.width,
          naturalMediaSize.height
        )
      : 1;
    fitZoomRef.current = nextFit;
    setFitZoom(nextFit);

    if (!hasUserInteractedRef.current) {
      zoomRef.current = nextFit;
      panRef.current = { x: 0, y: 0 };
      setZoom(nextFit);
      setPan({ x: 0, y: 0 });
    }
  }, [shouldRenderPortal, naturalMediaSize, stageSize.height, stageSize.width]);

  const clampPan = useCallback(
    (rawX: number, rawY: number, targetZoom = zoomRef.current): { x: number; y: number } => {
      const stage = stageRef.current;
      const content = contentRef.current;
      if (!stage || !content) {
        return { x: Math.round(rawX), y: Math.round(rawY) };
      }

      const stageRect = stage.getBoundingClientRect();
      const stageW = stage.clientWidth || stageRect.width;
      const stageH = stage.clientHeight || stageRect.height;

      const unscaledW =
        content.offsetWidth ||
        naturalMediaSize?.width ||
        content.getBoundingClientRect().width;
      const unscaledH =
        content.offsetHeight ||
        naturalMediaSize?.height ||
        content.getBoundingClientRect().height;

      if (stageW <= 0 || stageH <= 0 || unscaledW <= 0 || unscaledH <= 0) {
        return { x: Math.round(rawX), y: Math.round(rawY) };
      }

      const scaledW = unscaledW * targetZoom;
      const scaledH = unscaledH * targetZoom;

      const minVisibleX = Math.min(80, scaledW * 0.5, stageW * 0.5);
      const minVisibleY = Math.min(80, scaledH * 0.5, stageH * 0.5);

      const maxPanX = Math.max(0, (stageW + scaledW) / 2 - minVisibleX);
      const maxPanY = Math.max(0, (stageH + scaledH) / 2 - minVisibleY);

      return {
        x: Math.round(Math.max(-maxPanX, Math.min(maxPanX, rawX))),
        y: Math.round(Math.max(-maxPanY, Math.min(maxPanY, rawY))),
      };
    },
    [naturalMediaSize]
  );

  const applyZoomAndPan = useCallback(
    (nextZoomRaw: number, nextPan: { x: number; y: number }) => {
      hasUserInteractedRef.current = true;
      const clampedZoom = clampZoomValue(nextZoomRaw);
      const clampedPan = clampPan(nextPan.x, nextPan.y, clampedZoom);
      zoomRef.current = clampedZoom;
      panRef.current = clampedPan;
      setZoom(clampedZoom);
      setPan(clampedPan);
    },
    [clampPan]
  );

  const stepZoom = useCallback(
    (delta: number) => {
      const prevZoom = zoomRef.current;
      const nextZoom = clampZoomValue(prevZoom + delta);
      const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
      applyZoomAndPan(nextZoom, {
        x: panRef.current.x * ratio,
        y: panRef.current.y * ratio,
      });
    },
    [applyZoomAndPan]
  );

  const handleZoomIn = useCallback(() => {
    stepZoom(BUTTON_ZOOM_STEP);
  }, [stepZoom]);

  const handleZoomOut = useCallback(() => {
    stepZoom(-BUTTON_ZOOM_STEP);
  }, [stepZoom]);

  const handleResetFit = useCallback(() => {
    hasUserInteractedRef.current = true;
    const target = fitZoomRef.current || 1;
    zoomRef.current = target;
    panRef.current = { x: 0, y: 0 };
    setZoom(target);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleActualSize = useCallback(() => {
    hasUserInteractedRef.current = true;
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Direct native { passive: false } wheel zoom centered at the cursor
  useEffect(() => {
    if (!shouldRenderPortal) return;
    const backdrop = backdropRef.current;
    const stage = stageRef.current;
    if (!backdrop || !stage) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (!stage.contains(e.target as Node)) return;
      if (e.deltaY === 0) return;

      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;
      const delta = e.deltaY < 0 ? WHEEL_ZOOM_STEP : -WHEEL_ZOOM_STEP;
      const nextZoom = clampZoomValue(prevZoom + delta);
      if (nextZoom === prevZoom) return;

      const rect = stage.getBoundingClientRect();
      let nextPanX = prevPan.x;
      let nextPanY = prevPan.y;

      if (rect.width > 0 && rect.height > 0) {
        const dxFromCenter = e.clientX - (rect.left + rect.width / 2);
        const dyFromCenter = e.clientY - (rect.top + rect.height / 2);
        const ratio = nextZoom / prevZoom;
        nextPanX = dxFromCenter - ratio * (dxFromCenter - prevPan.x);
        nextPanY = dyFromCenter - ratio * (dyFromCenter - prevPan.y);
      }

      applyZoomAndPan(nextZoom, { x: nextPanX, y: nextPanY });
    };

    backdrop.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      backdrop.removeEventListener('wheel', onWheel);
    };
  }, [applyZoomAndPan, shouldRenderPortal]);

  const detachWindowPanListeners = useCallback(() => {
    const active = windowPanListenersRef.current;
    if (!active) return;
    window.removeEventListener('pointermove', active.move);
    window.removeEventListener('pointerup', active.up);
    window.removeEventListener('pointercancel', active.up);
    window.removeEventListener('blur', active.up as unknown as EventListener);
    windowPanListenersRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      detachWindowPanListeners();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [detachWindowPanListeners]);

  // Escape to close & keyboard zoom shortcuts
  useEffect(() => {
    if (!shouldRenderPortal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        e.stopPropagation();
        handleZoomIn();
      } else if (e.key === '-') {
        e.preventDefault();
        e.stopPropagation();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        handleResetFit();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [handleResetFit, handleZoomIn, handleZoomOut, shouldRenderPortal, onClose]);

  const processPointerMove = useCallback(
    (clientX: number, clientY: number, pointerId?: number, rawEvent?: Event) => {
      if (rawEvent && lastHandledPointerEventRef.current === rawEvent) return;
      if (rawEvent) lastHandledPointerEventRef.current = rawEvent;

      const start = panStartRef.current;
      if (!start) return;
      if (typeof pointerId === 'number' && start.pointerId !== pointerId) return;

      const dx = clientX - start.x;
      const dy = clientY - start.y;
      if (Math.hypot(dx, dy) > 4) {
        didDragRef.current = true;
      }

      hasUserInteractedRef.current = true;
      const nextPan = clampPan(start.originX + dx, start.originY + dy);
      panRef.current = nextPan;
      setPan(nextPan);
    },
    [clampPan]
  );

  const processPointerUp = useCallback(
    (pointerId?: number, rawEvent?: Event) => {
      if (rawEvent && lastHandledPointerEventRef.current === rawEvent) return;
      if (rawEvent) lastHandledPointerEventRef.current = rawEvent;

      const start = panStartRef.current;
      if (!start) return;
      if (typeof pointerId === 'number' && start.pointerId !== pointerId) return;

      if (didDragRef.current) {
        lastDragEndAtRef.current = Date.now();
      }
      panStartRef.current = null;
      setIsPanning(false);
      detachWindowPanListeners();

      const stage = stageRef.current;
      if (stage) {
        try {
          if (
            typeof stage.hasPointerCapture === 'function' &&
            stage.hasPointerCapture(start.pointerId)
          ) {
            stage.releasePointerCapture(start.pointerId);
          }
        } catch {
          // Ignore unsupported pointer capture release
        }
      }
    },
    [detachWindowPanListeners]
  );

  processPointerMoveRef.current = processPointerMove;
  processPointerUpRef.current = processPointerUp;

  const attachWindowPanListeners = useCallback(() => {
    detachWindowPanListeners();
    const onMove = (e: PointerEvent) => {
      processPointerMoveRef.current(
        e.clientX,
        e.clientY,
        typeof e.pointerId === 'number' ? e.pointerId : undefined,
        e
      );
    };
    const onUp = (e: Event) => {
      const pe = e as Partial<PointerEvent>;
      processPointerUpRef.current(
        typeof pe.pointerId === 'number' ? pe.pointerId : undefined,
        e
      );
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    windowPanListenersRef.current = { move: onMove, up: onUp };
  }, [detachWindowPanListeners]);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.button !== 1) return;
      const target = e.target as Element | null;
      if (target?.closest('a, button, input, select, textarea')) return;

      e.preventDefault();
      e.stopPropagation();

      const pid = typeof e.pointerId === 'number' ? e.pointerId : 0;
      panStartRef.current = {
        pointerId: pid,
        x: e.clientX,
        y: e.clientY,
        originX: panRef.current.x,
        originY: panRef.current.y,
      };
      didDragRef.current = false;
      setIsPanning(true);

      try {
        e.currentTarget.setPointerCapture?.(pid);
      } catch {
        // Ignore when pointer capture is unavailable
      }

      attachWindowPanListeners();
    },
    [attachWindowPanListeners]
  );

  const handleStagePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    processPointerMoveRef.current(
      e.clientX,
      e.clientY,
      typeof e.pointerId === 'number' ? e.pointerId : undefined,
      e.nativeEvent
    );
  }, []);

  const handleStagePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    processPointerUpRef.current(
      typeof e.pointerId === 'number' ? e.pointerId : undefined,
      e.nativeEvent
    );
  }, []);

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (
        didDragRef.current ||
        (lastDragEndAtRef.current > 0 && Date.now() - lastDragEndAtRef.current < 400)
      ) {
        didDragRef.current = false;
        return;
      }
      const baseFit = fitZoomRef.current || 1;
      if (Math.abs(zoomRef.current - baseFit) < 0.05) {
        const targetZoom = clampZoomValue(Math.max(1.5, baseFit * 1.6));
        applyZoomAndPan(targetZoom, { x: 0, y: 0 });
      } else {
        handleResetFit();
      }
    },
    [applyZoomAndPan, handleResetFit]
  );

  const handleCopyPngClick = useCallback(async () => {
    if (!onCopyPng) return;
    const res = await onCopyPng();
    if (res !== false) {
      setCopyFeedback('copied');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopyFeedback('idle');
      }, 1800);
    }
  }, [onCopyPng]);

  if (!shouldRenderPortal || typeof document === 'undefined') {
    return null;
  }

  const zoomPercent = Math.round(zoom * 100);
  const isAtFit = Math.abs(zoom - fitZoom) < 0.01 && pan.x === 0 && pan.y === 0;
  const isAtActual = Math.abs(zoom - 1) < 0.01 && pan.x === 0 && pan.y === 0;

  return createPortal(
    <div
      ref={backdropRef}
      className={`media-lightbox-backdrop${standalone ? ' media-lightbox-backdrop--standalone' : ''}`}
      data-testid="media-lightbox-backdrop"
      data-lightbox-theme={isDarkTheme ? 'dark' : 'light'}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!standalone && e.target === e.currentTarget) {
          onClose();
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        ref={dialogRef}
        className={`media-lightbox-dialog${standalone ? ' media-lightbox-dialog--standalone' : ''}`}
        role="dialog"
        aria-modal={standalone ? undefined : 'true'}
        aria-label={resolvedTitle}
        data-testid="media-lightbox"
        tabIndex={-1}
      >
        <div className="media-lightbox-header">
          <div className="media-lightbox-title-group">
            <span className="media-lightbox-badge" aria-hidden="true">
              {props.kind === 'svg' ? <Sparkles size={14} /> : <ImageIcon size={14} />}
            </span>
            <h2 className="media-lightbox-title" title={resolvedTitle}>
              {resolvedTitle}
            </h2>
            {naturalMediaSize && (
              <span className="media-lightbox-dims">
                {Math.round(naturalMediaSize.width)} × {Math.round(naturalMediaSize.height)}
              </span>
            )}
          </div>

          <div className="media-lightbox-controls">
            <button
              type="button"
              className="media-lightbox-btn"
              data-testid="lightbox-zoom-out"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              title={isZh ? '缩小' : 'Zoom Out'}
              aria-label={isZh ? '缩小' : 'Zoom Out'}
            >
              <ZoomOut size={14} />
            </button>

            <span
              className="media-lightbox-zoom-readout"
              data-testid="lightbox-zoom-readout"
            >
              {zoomPercent}%
            </span>

            <button
              type="button"
              className="media-lightbox-btn"
              data-testid="lightbox-zoom-in"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              title={isZh ? '放大' : 'Zoom In'}
              aria-label={isZh ? '放大' : 'Zoom In'}
            >
              <ZoomIn size={14} />
            </button>

            <button
              type="button"
              className={`media-lightbox-btn${isAtActual ? ' active' : ''}`}
              data-testid="lightbox-zoom-100"
              onClick={handleActualSize}
              title={isZh ? '实际大小 (100%)' : 'Actual Size (100%)'}
              aria-label={isZh ? '实际大小 100%' : 'Actual Size 100%'}
            >
              <span>100%</span>
            </button>

            <button
              type="button"
              className={`media-lightbox-btn${isAtFit ? ' active' : ''}`}
              data-testid="lightbox-zoom-fit"
              onClick={handleResetFit}
              title={isZh ? '自适应窗口 (0)' : 'Fit to Window (0)'}
              aria-label={isZh ? '自适应窗口' : 'Fit to Window'}
            >
              <Maximize2 size={13} />
              <span>{isZh ? '自适应' : 'Fit'}</span>
            </button>

            {(onCopyPng || onExportSvg || onExportPng) && (
              <span className="media-lightbox-divider" />
            )}

            {onCopyPng && (
              <button
                type="button"
                className="media-lightbox-btn"
                data-testid="lightbox-copy-png"
                onClick={() => void handleCopyPngClick()}
                title={isZh ? '复制 PNG' : 'Copy PNG'}
              >
                {copyFeedback === 'copied' ? <Check size={13} /> : <Copy size={13} />}
                <span>
                  {copyFeedback === 'copied'
                    ? isZh
                      ? '已复制'
                      : 'Copied'
                    : isZh
                      ? '复制 PNG'
                      : 'Copy PNG'}
                </span>
              </button>
            )}

            {onExportSvg && (
              <button
                type="button"
                className="media-lightbox-btn"
                data-testid="lightbox-export-svg"
                onClick={onExportSvg}
                title={isZh ? '导出 SVG' : 'Save SVG'}
              >
                <Download size={13} />
                <span>SVG</span>
              </button>
            )}

            {onExportPng && (
              <button
                type="button"
                className="media-lightbox-btn"
                data-testid="lightbox-export-png"
                onClick={() => void onExportPng()}
                title={isZh ? '导出 PNG' : 'Save PNG'}
              >
                <ImageIcon size={13} />
                <span>PNG</span>
              </button>
            )}

            <span className="media-lightbox-divider" />

            <button
              type="button"
              className="media-lightbox-btn media-lightbox-close-btn"
              data-testid="lightbox-close-btn"
              onClick={onClose}
              title={isZh ? '关闭 (Esc)' : 'Close (Esc)'}
              aria-label={isZh ? '关闭预览' : 'Close preview'}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className="media-lightbox-stage"
          data-testid="media-lightbox-stage"
          data-kind={props.kind}
          onMouseDown={(e) => {
            const target = e.target as Element | null;
            if (!target?.closest('a, button, input, select, textarea')) {
              e.preventDefault();
            }
          }}
          onDragStart={(e) => e.preventDefault()}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          onDoubleClick={handleStageDoubleClick}
          style={{
            cursor: isPanning ? 'grabbing' : 'grab',
          }}
        >
          <div
            ref={contentRef}
            className="media-lightbox-content"
            data-testid="media-lightbox-content"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: isPanning ? 'none' : 'transform 100ms ease-out',
              willChange: isPanning ? 'transform' : undefined,
            }}
          >
            {props.kind === 'svg' ? (
              <div
                className="media-lightbox-svg-wrapper"
                data-sized={naturalMediaSize ? 'true' : 'false'}
                style={
                  naturalMediaSize
                    ? {
                        width: `${naturalMediaSize.width}px`,
                        height: `${naturalMediaSize.height}px`,
                      }
                    : undefined
                }
                dangerouslySetInnerHTML={{ __html: svgMarkup }}
              />
            ) : imageError || !imageSrc ? (
              <div className="media-lightbox-error">
                <ImageOff size={24} />
                <span>
                  {imageRawSrc || imageSrc || (isZh ? '无法加载图片' : 'Failed to load image')}
                </span>
              </div>
            ) : (
              <img
                ref={imgRef}
                className="media-lightbox-image"
                src={imageSrc}
                alt={imageAlt}
                draggable={false}
                onLoad={(e) => {
                  setImageError(false);
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setImageSize({ width: img.naturalWidth, height: img.naturalHeight });
                  }
                }}
                onError={() => setImageError(true)}
              />
            )}
          </div>

          <div className="media-lightbox-hint" aria-hidden="true">
            {isZh
              ? '拖拽四向平移 · 滚轮以光标为中心缩放 · 双击切换自适应 · Esc 关闭'
              : 'Drag to pan · Scroll wheel to zoom at cursor · Double-click to toggle fit · Esc to close'}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
