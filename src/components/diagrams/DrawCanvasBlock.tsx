import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Circle,
  Code2,
  Copy,
  Diamond,
  Download,
  Eraser,
  Expand,
  Grid,
  Image as ImageIcon,
  Maximize2,
  Minus,
  MousePointer2,
  PenTool,
  Redo2,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DrawElement,
  DrawElementType,
  DrawPoint,
  DrawScene,
  LanguageCode,
} from '../../types/typora';
import { getMessages } from '../../utils/i18n';
import {
  copySvgAsPng,
  downloadSvg,
  downloadSvgAsPng,
  serializeSvgElement,
} from '../../utils/diagramExport';
import { MediaLightbox } from '../common/MediaLightbox';
import { CodeSourceEditor } from '../common/CodeSourceEditor';

export interface DrawCanvasBlockProps {
  code: string;
  isDarkTheme: boolean;
  languageCode: LanguageCode;
  selected?: boolean;
  onChange: (newJsonCode: string) => void;
  onDelete?: () => void;
}

type DrawTool = DrawElementType | 'select' | 'eraser';
type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se' | 'start' | 'end';

const DEFAULT_WIDTH = 760;
const DEFAULT_HEIGHT = 360;
const GRID_SIZE = 12;
const MAX_HISTORY = 50;

const STROKE_PALETTE_LIGHT = [
  '#1e293b',
  '#2563eb',
  '#7c3aed',
  '#059669',
  '#d97706',
  '#dc2626',
  '#ec4899',
];

const STROKE_PALETTE_DARK = [
  '#e2e8f0',
  '#60a5fa',
  '#a78bfa',
  '#34d399',
  '#fbbf24',
  '#f87171',
  '#f472b6',
];

const FILL_PALETTE = [
  'transparent',
  '#eff6ff',
  '#faf5ff',
  '#f0fdfa',
  '#fffbeb',
  '#fef2f2',
  '#f1f5f9',
];

const STROKE_WIDTHS = [1.5, 2, 3, 5];

function createEmptyScene(): DrawScene {
  return {
    version: 1,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    elements: [],
  };
}

function generateElementId(): string {
  return `el-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeElement(raw: unknown, idx: number): DrawElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const validTypes: DrawElementType[] = [
    'rect',
    'roundedRect',
    'diamond',
    'ellipse',
    'line',
    'arrow',
    'freehand',
    'text',
  ];
  const type = validTypes.includes(item.type as DrawElementType)
    ? (item.type as DrawElementType)
    : 'rect';

  const points = Array.isArray(item.points)
    ? item.points
        .filter(
          (p): p is DrawPoint =>
            Boolean(p) &&
            typeof p === 'object' &&
            typeof (p as DrawPoint).x === 'number' &&
            typeof (p as DrawPoint).y === 'number'
        )
        .map((p) => ({ x: p.x, y: p.y }))
    : undefined;

  return {
    id: typeof item.id === 'string' && item.id ? item.id : `el-${idx}`,
    type,
    x: typeof item.x === 'number' && Number.isFinite(item.x) ? item.x : 0,
    y: typeof item.y === 'number' && Number.isFinite(item.y) ? item.y : 0,
    width: typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 100,
    height: typeof item.height === 'number' && Number.isFinite(item.height) ? item.height : 60,
    ...(points ? { points } : {}),
    ...(typeof item.text === 'string' ? { text: item.text } : {}),
    ...(typeof item.fontSize === 'number' ? { fontSize: item.fontSize } : {}),
    stroke: typeof item.stroke === 'string' && item.stroke ? item.stroke : '#1e293b',
    fill: typeof item.fill === 'string' && item.fill ? item.fill : 'transparent',
    strokeWidth:
      typeof item.strokeWidth === 'number' && item.strokeWidth > 0 ? item.strokeWidth : 2,
    roughStyle: typeof item.roughStyle === 'boolean' ? item.roughStyle : true,
    ...(typeof item.opacity === 'number' ? { opacity: item.opacity } : {}),
    ...(typeof item.rotation === 'number' ? { rotation: item.rotation } : {}),
  };
}

function parseDrawScene(raw: string): { scene: DrawScene; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { scene: createEmptyScene(), error: null };
  }
  try {
    const parsed = JSON.parse(trimmed) as Partial<DrawScene>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.elements)) {
      return {
        scene: createEmptyScene(),
        error: 'Invalid DrawScene JSON: expected { version: 1, elements: [...] }.',
      };
    }
    const elements = parsed.elements
      .map((el, i) => sanitizeElement(el, i))
      .filter((el): el is DrawElement => el !== null);
    return {
      scene: {
        version: 1,
        width:
          typeof parsed.width === 'number' && parsed.width > 0 ? parsed.width : DEFAULT_WIDTH,
        height:
          typeof parsed.height === 'number' && parsed.height > 0 ? parsed.height : DEFAULT_HEIGHT,
        ...(typeof parsed.background === 'string' ? { background: parsed.background } : {}),
        elements,
      },
      error: null,
    };
  } catch (err) {
    return {
      scene: createEmptyScene(),
      error: err instanceof Error ? err.message : 'Invalid JSON syntax',
    };
  }
}

// ============================================================================
// Deterministic Rough SVG Path & Geometry Helpers
// ============================================================================

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr: string): () => number {
  let a = hashSeed(seedStr) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roughLineSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rand: () => number,
  roughness = 1.6
): string {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const scale = Math.min(roughness, len * 0.04);
  const mx = (x1 + x2) / 2 + (rand() - 0.5) * scale * 2.2;
  const my = (y1 + y2) / 2 + (rand() - 0.5) * scale * 2.2;
  const jx1 = x1 + (rand() - 0.5) * scale;
  const jy1 = y1 + (rand() - 0.5) * scale;
  const jx2 = x2 + (rand() - 0.5) * scale;
  const jy2 = y2 + (rand() - 0.5) * scale;
  return `M ${jx1.toFixed(1)} ${jy1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${jx2.toFixed(1)} ${jy2.toFixed(1)}`;
}

function buildRoughPolygonOutline(points: DrawPoint[], seedId: string): {
  primary: string;
  secondary: string;
  fillPath: string;
} {
  const rand = createRng(seedId);
  const segs1: string[] = [];
  const segs2: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    segs1.push(roughLineSegment(p1.x, p1.y, p2.x, p2.y, rand, 1.5));
    segs2.push(roughLineSegment(p1.x, p1.y, p2.x, p2.y, rand, 1.1));
  }
  const fillPath =
    points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
    ' Z';
  return {
    primary: segs1.join(' '),
    secondary: segs2.join(' '),
    fillPath,
  };
}

function buildRoughEllipsePaths(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seedId: string
): { primary: string; secondary: string } {
  const rand = createRng(seedId);
  const makePass = (wobble: number): string => {
    const steps = 16;
    const pts: DrawPoint[] = [];
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const rScale = 1 + (rand() - 0.5) * wobble;
      pts.push({
        x: cx + Math.cos(angle) * rx * rScale,
        y: cy + Math.sin(angle) * ry * rScale,
      });
    }
    let d = '';
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      const mx = (p0.x + p1.x) / 2;
      const my = (p0.y + p1.y) / 2;
      if (i === 0) {
        const last = pts[pts.length - 1];
        d += `M ${((last.x + p0.x) / 2).toFixed(1)} ${((last.y + p0.y) / 2).toFixed(1)} `;
      }
      d += `Q ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)} `;
    }
    return d + 'Z';
  };
  return {
    primary: makePass(0.055),
    secondary: makePass(0.035),
  };
}

function buildSmoothFreehandPath(points: DrawPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${(points[0].x + 0.5).toFixed(1)} ${(points[0].y + 0.5).toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function buildArrowHeadPath(x1: number, y1: number, x2: number, y2: number, strokeWidth: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(9, strokeWidth * 4.2);
  const spread = Math.PI / 6;
  const ax = x2 - headLen * Math.cos(angle - spread);
  const ay = y2 - headLen * Math.sin(angle - spread);
  const bx = x2 - headLen * Math.cos(angle + spread);
  const by = y2 - headLen * Math.sin(angle + spread);
  return `M ${ax.toFixed(1)} ${ay.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
}

function getElementBounds(el: DrawElement): { x: number; y: number; width: number; height: number } {
  if ((el.type === 'line' || el.type === 'arrow' || el.type === 'freehand') && el.points?.length) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of el.points) {
      const px = el.x + pt.x;
      const py = el.y + pt.y;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return {
      x: minX,
      y: minY,
      width: Math.max(8, maxX - minX),
      height: Math.max(8, maxY - minY),
    };
  }
  return {
    x: el.width < 0 ? el.x + el.width : el.x,
    y: el.height < 0 ? el.y + el.height : el.y,
    width: Math.max(12, Math.abs(el.width)),
    height: Math.max(12, Math.abs(el.height)),
  };
}

function resolveDisplayColors(
  el: DrawElement,
  isDarkTheme: boolean
): { stroke: string; fill: string; textColor: string } {
  if (!isDarkTheme) {
    return {
      stroke: el.stroke,
      fill: el.fill,
      textColor: el.stroke,
    };
  }

  const darkInkSet = new Set(['#000000', '#0f172a', '#1e293b', '#334155', '#475569']);
  const lowerStroke = el.stroke.toLowerCase();
  const hasVisibleFill = el.fill && el.fill !== 'transparent';
  const stroke = darkInkSet.has(lowerStroke) ? '#e2e8f0' : el.stroke;
  // When a pastel fill is drawn in dark mode, text inside the box stays dark/contrasty against that light fill
  const textColor = hasVisibleFill
    ? darkInkSet.has(lowerStroke)
      ? '#1e293b'
      : el.stroke
    : stroke;

  return {
    stroke,
    fill: el.fill,
    textColor,
  };
}

export const DrawCanvasBlock: React.FC<DrawCanvasBlockProps> = ({
  code,
  isDarkTheme,
  languageCode,
  selected = false,
  onChange,
  onDelete,
}) => {
  const t = useMemo(() => getMessages(languageCode), [languageCode]);
  const strokePalette = isDarkTheme ? STROKE_PALETTE_DARK : STROKE_PALETTE_LIGHT;

  const initialParsed = useMemo(() => parseDrawScene(code), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [scene, setScene] = useState<DrawScene>(initialParsed.scene);
  const [parseError, setParseError] = useState<string | null>(initialParsed.error);

  const [history, setHistory] = useState<DrawScene[]>([initialParsed.scene]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);

  const [activeTool, setActiveTool] = useState<DrawTool>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [strokeColor, setStrokeColor] = useState<string>(strokePalette[0]);
  const [fillColor, setFillColor] = useState<string>('transparent');
  const [strokeWidth, setStrokeWidth] = useState<number>(2);
  const [roughStyle, setRoughStyle] = useState<boolean>(true);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(false);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<DrawPoint>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [isSpacePanning, setIsSpacePanning] = useState<boolean>(false);
  const [showJson, setShowJson] = useState<boolean>(Boolean(initialParsed.error));
  const [jsonFocusTrigger, setJsonFocusTrigger] = useState<number>(0);
  const [jsonDraft, setJsonDraft] = useState<string>(code);
  const [copyFeedback, setCopyFeedback] = useState<boolean>(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [lightboxSvgMarkup, setLightboxSvgMarkup] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(false);

  // Live drawing / dragging preview element
  const [draftElement, setDraftElement] = useState<DrawElement | null>(null);

  // Inline text editing overlay state
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingTextValue, setEditingTextValue] = useState<string>('');

  const blockRef = useRef<HTMLDivElement | null>(null);
  const isLightboxOpenRef = useRef<boolean>(false);
  isLightboxOpenRef.current = isLightboxOpen;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const worldGroupRef = useRef<SVGGElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingNewTextIdRef = useRef<string | null>(null);
  const textEditCanceledRef = useRef<boolean>(false);
  const lastEmittedJsonRef = useRef<string>(code);
  const sceneRef = useRef<DrawScene>(scene);
  sceneRef.current = scene;
  const zoomRef = useRef<number>(1);
  zoomRef.current = zoom;
  const panRef = useRef<DrawPoint>({ x: 0, y: 0 });
  panRef.current = pan;
  const spacePressedRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastHandledPointerEventRef = useRef<Event | null>(null);
  const windowPointerHandlersRef = useRef<{
    move: (e: PointerEvent) => void;
    up: (e: Event) => void;
  } | null>(null);
  const processPointerMoveRef = useRef<
    (clientX: number, clientY: number, pointerId?: number, rawEvent?: Event) => void
  >(() => {});
  const processPointerUpRef = useRef<
    (pointerId?: number, rawEvent?: Event) => void
  >(() => {});

  const interactionRef = useRef<
    | { kind: 'none' }
    | { kind: 'pan'; startClient: DrawPoint; originPan: DrawPoint }
    | { kind: 'draw'; startPt: DrawPoint; tool: DrawElementType; element: DrawElement }
    | { kind: 'move'; startPt: DrawPoint; initialEl: DrawElement; latestEl: DrawElement }
    | { kind: 'resize'; handle: ResizeHandle; startPt: DrawPoint; initialEl: DrawElement; latestEl: DrawElement }
  >({ kind: 'none' });

  // Sync external `code` changes (e.g. from Source mode or external undo)
  useEffect(() => {
    if (code === lastEmittedJsonRef.current) return;
    lastEmittedJsonRef.current = code;
    setJsonDraft(code);
    const parsed = parseDrawScene(code);
    setParseError(parsed.error);
    if (!parsed.error) {
      setScene(parsed.scene);
      setHistory([parsed.scene]);
      setHistoryIndex(0);
      setSelectedId(null);
    }
  }, [code]);

  // Keep default stroke synced with theme switch if user hasn't picked a custom color
  useEffect(() => {
    setStrokeColor((prev) => {
      if (isDarkTheme && prev === STROKE_PALETTE_LIGHT[0]) return STROKE_PALETTE_DARK[0];
      if (!isDarkTheme && prev === STROKE_PALETTE_DARK[0]) return STROKE_PALETTE_LIGHT[0];
      return prev;
    });
  }, [isDarkTheme]);

  const sceneWidth = scene.width ?? DEFAULT_WIDTH;
  const sceneHeight = scene.height ?? DEFAULT_HEIGHT;

  const commitScene = useCallback(
    (nextScene: DrawScene, recordHistory = true) => {
      setScene(nextScene);
      const serialized = JSON.stringify(nextScene, null, 2);
      lastEmittedJsonRef.current = serialized;
      setJsonDraft(serialized);
      setParseError(null);
      onChange(serialized);

      if (recordHistory) {
        setHistory((prev) => {
          const sliced = prev.slice(0, historyIndex + 1);
          const updated = [...sliced, nextScene].slice(-MAX_HISTORY);
          setHistoryIndex(updated.length - 1);
          return updated;
        });
      }
    },
    [historyIndex, onChange]
  );

  const handleUndo = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    const target = history[nextIdx];
    setHistoryIndex(nextIdx);
    setScene(target);
    const serialized = JSON.stringify(target, null, 2);
    lastEmittedJsonRef.current = serialized;
    setJsonDraft(serialized);
    setParseError(null);
    onChange(serialized);
  }, [history, historyIndex, onChange]);

  const handleRedo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const target = history[nextIdx];
    setHistoryIndex(nextIdx);
    setScene(target);
    const serialized = JSON.stringify(target, null, 2);
    lastEmittedJsonRef.current = serialized;
    setJsonDraft(serialized);
    setParseError(null);
    onChange(serialized);
  }, [history, historyIndex, onChange]);

  const snapValue = useCallback(
    (val: number): number => {
      if (!snapToGrid) return Math.round(val);
      return Math.round(val / GRID_SIZE) * GRID_SIZE;
    },
    [snapToGrid]
  );

  const clientToScenePoint = useCallback(
    (clientX: number, clientY: number): DrawPoint => {
      const svgEl = svgRef.current;
      const worldEl = worldGroupRef.current;
      if (svgEl && worldEl && typeof svgEl.createSVGPoint === 'function') {
        const ctm = worldEl.getScreenCTM();
        if (ctm) {
          const pt = svgEl.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          const transformed = pt.matrixTransform(ctm.inverse());
          return { x: transformed.x, y: transformed.y };
        }
      }
      if (svgEl) {
        const rect = svgEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const rawX = ((clientX - rect.left) / rect.width) * sceneWidth;
          const rawY = ((clientY - rect.top) / rect.height) * sceneHeight;
          return {
            x: (rawX - pan.x) / zoom,
            y: (rawY - pan.y) / zoom,
          };
        }
      }
      return { x: 0, y: 0 };
    },
    [pan.x, pan.y, sceneHeight, sceneWidth, zoom]
  );

  const openTextEditor = useCallback((el: DrawElement) => {
    textEditCanceledRef.current = false;
    setEditingTextId(el.id);
    setEditingTextValue(el.text ?? '');
    setSelectedId(el.id);
    window.requestAnimationFrame(() => {
      textInputRef.current?.focus();
      textInputRef.current?.select();
    });
  }, []);

  const commitTextEdit = useCallback(() => {
    if (!editingTextId || textEditCanceledRef.current) return;
    const targetId = editingTextId;
    const nextText = editingTextValue;
    setEditingTextId(null);

    const isPendingNew = pendingNewTextIdRef.current === targetId;
    if (isPendingNew) {
      pendingNewTextIdRef.current = null;
    }

    const existing = scene.elements.find((e) => e.id === targetId);
    if (!existing) return;

    // Remove empty standalone text labels cleanly
    if (existing.type === 'text' && !nextText.trim()) {
      commitScene(
        {
          ...scene,
          elements: scene.elements.filter((e) => e.id !== targetId),
        },
        !isPendingNew
      );
      setSelectedId(null);
      return;
    }

    if (existing.text === nextText) {
      if (isPendingNew) {
        commitScene(scene, true);
      }
      return;
    }
    const lineCount = Math.max(1, nextText.split('\n').length);
    const updatedElements = scene.elements.map((el) =>
      el.id === targetId
        ? {
            ...el,
            text: nextText,
            ...(el.type === 'text'
              ? {
                  width: Math.max(100, Math.min(420, nextText.length * 9 + 24)),
                  height: Math.max(28, lineCount * 22 + 8),
                }
              : {}),
          }
        : el
    );
    commitScene({ ...scene, elements: updatedElements });
  }, [commitScene, editingTextId, editingTextValue, scene]);

  const deleteSelectedElement = useCallback(() => {
    if (!selectedId) return;
    if (!scene.elements.some((el) => el.id === selectedId)) return;
    commitScene({
      ...scene,
      elements: scene.elements.filter((el) => el.id !== selectedId),
    });
    setSelectedId(null);
  }, [commitScene, scene, selectedId]);

  const handleClearCanvas = useCallback(() => {
    if (scene.elements.length === 0) return;
    commitScene({ ...scene, elements: [] });
    setSelectedId(null);
    setEditingTextId(null);
  }, [commitScene, scene]);

  const updateSelectedElementStyle = useCallback(
    (patch: Partial<DrawElement>) => {
      if (!selectedId) return;
      const updated = scene.elements.map((el) =>
        el.id === selectedId ? { ...el, ...patch } : el
      );
      commitScene({ ...scene, elements: updated });
    },
    [commitScene, scene, selectedId]
  );

  const detachWindowPointerListeners = useCallback(() => {
    const active = windowPointerHandlersRef.current;
    if (!active) return;
    window.removeEventListener('pointermove', active.move);
    window.removeEventListener('pointerup', active.up);
    window.removeEventListener('pointercancel', active.up);
    window.removeEventListener('blur', active.up);
    windowPointerHandlersRef.current = null;
  }, []);

  useEffect(() => {
    const resetSpace = () => {
      if (spacePressedRef.current) {
        spacePressedRef.current = false;
        setIsSpacePanning(false);
      }
    };
    const onWindowKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        resetSpace();
      }
    };
    window.addEventListener('keyup', onWindowKeyUp);
    window.addEventListener('blur', resetSpace);
    return () => {
      window.removeEventListener('keyup', onWindowKeyUp);
      window.removeEventListener('blur', resetSpace);
      detachWindowPointerListeners();
    };
  }, [detachWindowPointerListeners]);

  useEffect(() => {
    if (!isActive) return;

    const handleOutsideInteract = (e: Event) => {
      if (isLightboxOpenRef.current) return;
      const target = e.target as Node | null;
      if (!target || !target.isConnected) return;
      if (blockRef.current && !blockRef.current.contains(target)) {
        setIsActive(false);
      }
    };

    document.addEventListener('pointerdown', handleOutsideInteract, true);
    document.addEventListener('mousedown', handleOutsideInteract, true);
    document.addEventListener('click', handleOutsideInteract, true);
    document.addEventListener('focusin', handleOutsideInteract, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideInteract, true);
      document.removeEventListener('mousedown', handleOutsideInteract, true);
      document.removeEventListener('click', handleOutsideInteract, true);
      document.removeEventListener('focusin', handleOutsideInteract, true);
    };
  }, [isActive]);

  const attachWindowPointerListeners = useCallback(() => {
    detachWindowPointerListeners();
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
    windowPointerHandlersRef.current = { move: onMove, up: onUp };
  }, [detachWindowPointerListeners]);

  const captureCanvasPointer = useCallback(
    (svgEl: SVGSVGElement, pointerId: number) => {
      activePointerIdRef.current = pointerId;
      try {
        svgEl.setPointerCapture?.(pointerId);
      } catch {
        // Pointer capture may fail in synthetic/test environments
      }
      attachWindowPointerListeners();
    },
    [attachWindowPointerListeners]
  );

  // Pointer handlers on SVG canvas
  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!editingTextId) {
        e.preventDefault();
        if (activeTool !== 'text') {
          blockRef.current?.focus({ preventScroll: true });
        }
      } else {
        commitTextEdit();
      }

      const pid = typeof e.pointerId === 'number' ? e.pointerId : 0;

      // Middle click, Alt+click, or Space+click pans the whiteboard viewport
      if (e.button === 1 || (e.button === 0 && (e.altKey || spacePressedRef.current))) {
        e.preventDefault();
        interactionRef.current = {
          kind: 'pan',
          startClient: { x: e.clientX, y: e.clientY },
          originPan: { ...panRef.current },
        };
        setIsPanning(true);
        captureCanvasPointer(e.currentTarget, pid);
        return;
      }

      if (e.button !== 0) return;

      const target = e.target as SVGElement;
      const handleAttr = target.getAttribute('data-resize-handle') as ResizeHandle | null;
      const elementIdAttr = target.closest('[data-element-id]')?.getAttribute('data-element-id') ?? null;

      const scenePt = clientToScenePoint(e.clientX, e.clientY);
      const snappedPt = { x: snapValue(scenePt.x), y: snapValue(scenePt.y) };

      if (activeTool === 'eraser') {
        if (elementIdAttr) {
          commitScene({
            ...sceneRef.current,
            elements: sceneRef.current.elements.filter((el) => el.id !== elementIdAttr),
          });
          if (selectedId === elementIdAttr) setSelectedId(null);
        }
        return;
      }

      if (activeTool === 'select') {
        if (handleAttr && selectedId) {
          const targetEl = sceneRef.current.elements.find((el) => el.id === selectedId);
          if (targetEl) {
            interactionRef.current = {
              kind: 'resize',
              handle: handleAttr,
              startPt: snappedPt,
              initialEl: { ...targetEl, points: targetEl.points?.map((p) => ({ ...p })) },
              latestEl: { ...targetEl, points: targetEl.points?.map((p) => ({ ...p })) },
            };
            captureCanvasPointer(e.currentTarget, pid);
            return;
          }
        }

        if (elementIdAttr) {
          const targetEl = sceneRef.current.elements.find((el) => el.id === elementIdAttr);
          setSelectedId(elementIdAttr);
          if (targetEl) {
            interactionRef.current = {
              kind: 'move',
              startPt: snappedPt,
              initialEl: { ...targetEl, points: targetEl.points?.map((p) => ({ ...p })) },
              latestEl: { ...targetEl, points: targetEl.points?.map((p) => ({ ...p })) },
            };
            captureCanvasPointer(e.currentTarget, pid);
          }
          return;
        }

        setSelectedId(null);
        return;
      }

      if (activeTool === 'text') {
        const newTextEl: DrawElement = {
          id: generateElementId(),
          type: 'text',
          x: snappedPt.x,
          y: snappedPt.y,
          width: 150,
          height: 28,
          text: languageCode === 'zh-CN' ? '双击编辑文字' : 'Label Text',
          fontSize: 14,
          stroke: strokeColor,
          fill: 'transparent',
          strokeWidth: 1,
          roughStyle: false,
        };
        pendingNewTextIdRef.current = newTextEl.id;
        commitScene(
          {
            ...sceneRef.current,
            elements: [...sceneRef.current.elements, newTextEl],
          },
          false
        );
        setActiveTool('select');
        openTextEditor(newTextEl);
        return;
      }

      // Drawing tools: rect, roundedRect, diamond, ellipse, line, arrow, freehand
      const basePt = activeTool === 'freehand' ? scenePt : snappedPt;
      const newEl: DrawElement = {
        id: generateElementId(),
        type: activeTool,
        x: basePt.x,
        y: basePt.y,
        width: 0,
        height: 0,
        ...(activeTool === 'line' || activeTool === 'arrow' || activeTool === 'freehand'
          ? { points: [{ x: 0, y: 0 }] }
          : {}),
        stroke: strokeColor,
        fill: activeTool === 'line' || activeTool === 'arrow' || activeTool === 'freehand' ? 'transparent' : fillColor,
        strokeWidth,
        roughStyle: activeTool === 'freehand' ? false : roughStyle,
      };
      setDraftElement(newEl);
      interactionRef.current = {
        kind: 'draw',
        startPt: basePt,
        tool: activeTool,
        element: newEl,
      };
      captureCanvasPointer(e.currentTarget, pid);
    },
    [
      activeTool,
      captureCanvasPointer,
      clientToScenePoint,
      commitScene,
      commitTextEdit,
      editingTextId,
      fillColor,
      languageCode,
      openTextEditor,
      roughStyle,
      selectedId,
      snapValue,
      strokeColor,
      strokeWidth,
    ]
  );

  const processCanvasPointerMove = useCallback(
    (clientX: number, clientY: number, pointerId?: number, rawEvent?: Event) => {
      if (rawEvent && lastHandledPointerEventRef.current === rawEvent) return;
      if (rawEvent) lastHandledPointerEventRef.current = rawEvent;

      const state = interactionRef.current;
      if (state.kind === 'none') return;
      if (
        typeof pointerId === 'number' &&
        activePointerIdRef.current !== null &&
        activePointerIdRef.current !== pointerId
      ) {
        return;
      }

      if (state.kind === 'pan') {
        const svgEl = svgRef.current;
        const rect = svgEl?.getBoundingClientRect();
        const scale =
          rect && rect.width > 0 && rect.height > 0
            ? Math.min(rect.width / sceneWidth, rect.height / sceneHeight) || 1
            : 1;
        const nextPan = {
          x: state.originPan.x + (clientX - state.startClient.x) / scale,
          y: state.originPan.y + (clientY - state.startClient.y) / scale,
        };
        panRef.current = nextPan;
        setPan(nextPan);
        return;
      }

      const rawPt = clientToScenePoint(clientX, clientY);
      const pt =
        state.kind === 'draw' && state.tool === 'freehand'
          ? rawPt
          : { x: snapValue(rawPt.x), y: snapValue(rawPt.y) };

      if (state.kind === 'draw') {
        const el = state.element;
        if (state.tool === 'freehand') {
          const relX = pt.x - state.startPt.x;
          const relY = pt.y - state.startPt.y;
          const pts = el.points ?? [{ x: 0, y: 0 }];
          const last = pts[pts.length - 1];
          if (Math.hypot(relX - last.x, relY - last.y) >= 3) {
            const nextPts = [...pts, { x: Math.round(relX), y: Math.round(relY) }];
            let maxX = 0;
            let maxY = 0;
            let minX = 0;
            let minY = 0;
            for (const p of nextPts) {
              if (p.x < minX) minX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.x > maxX) maxX = p.x;
              if (p.y > maxY) maxY = p.y;
            }
            const nextEl: DrawElement = {
              ...el,
              points: nextPts,
              width: maxX - minX,
              height: maxY - minY,
            };
            state.element = nextEl;
            setDraftElement(nextEl);
          }
          return;
        }

        if (state.tool === 'line' || state.tool === 'arrow') {
          const dx = pt.x - state.startPt.x;
          const dy = pt.y - state.startPt.y;
          const nextEl: DrawElement = {
            ...el,
            width: dx,
            height: dy,
            points: [
              { x: 0, y: 0 },
              { x: dx, y: dy },
            ],
          };
          state.element = nextEl;
          setDraftElement(nextEl);
          return;
        }

        const x = Math.min(state.startPt.x, pt.x);
        const y = Math.min(state.startPt.y, pt.y);
        const width = Math.abs(pt.x - state.startPt.x);
        const height = Math.abs(pt.y - state.startPt.y);
        const nextEl: DrawElement = { ...el, x, y, width, height };
        state.element = nextEl;
        setDraftElement(nextEl);
        return;
      }

      if (state.kind === 'move') {
        const dx = pt.x - state.startPt.x;
        const dy = pt.y - state.startPt.y;
        const moved: DrawElement = {
          ...state.initialEl,
          x: state.initialEl.x + dx,
          y: state.initialEl.y + dy,
        };
        state.latestEl = moved;
        setScene((prev) => ({
          ...prev,
          elements: prev.elements.map((item) => (item.id === moved.id ? moved : item)),
        }));
        return;
      }

      if (state.kind === 'resize') {
        const init = state.initialEl;
        let updated: DrawElement = { ...init };

        if ((init.type === 'line' || init.type === 'arrow') && init.points && init.points.length >= 2) {
          const p0 = { x: init.x + init.points[0].x, y: init.y + init.points[0].y };
          const p1 = {
            x: init.x + init.points[init.points.length - 1].x,
            y: init.y + init.points[init.points.length - 1].y,
          };
          if (state.handle === 'start') {
            updated = {
              ...init,
              x: pt.x,
              y: pt.y,
              width: p1.x - pt.x,
              height: p1.y - pt.y,
              points: [
                { x: 0, y: 0 },
                { x: p1.x - pt.x, y: p1.y - pt.y },
              ],
            };
          } else if (state.handle === 'end') {
            updated = {
              ...init,
              width: pt.x - p0.x,
              height: pt.y - p0.y,
              points: [
                { x: 0, y: 0 },
                { x: pt.x - p0.x, y: pt.y - p0.y },
              ],
            };
          }
        } else {
          let x1 = init.x;
          let y1 = init.y;
          let x2 = init.x + init.width;
          let y2 = init.y + init.height;

          if (state.handle === 'nw') {
            x1 = Math.min(pt.x, x2 - 16);
            y1 = Math.min(pt.y, y2 - 16);
          } else if (state.handle === 'ne') {
            x2 = Math.max(pt.x, x1 + 16);
            y1 = Math.min(pt.y, y2 - 16);
          } else if (state.handle === 'sw') {
            x1 = Math.min(pt.x, x2 - 16);
            y2 = Math.max(pt.y, y1 + 16);
          } else if (state.handle === 'se') {
            x2 = Math.max(pt.x, x1 + 16);
            y2 = Math.max(pt.y, y1 + 16);
          }
          updated = { ...init, x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
        }

        state.latestEl = updated;
        setScene((prev) => ({
          ...prev,
          elements: prev.elements.map((item) => (item.id === updated.id ? updated : item)),
        }));
      }
    },
    [clientToScenePoint, sceneHeight, sceneWidth, snapValue]
  );

  const processCanvasPointerUp = useCallback(
    (pointerId?: number, rawEvent?: Event) => {
      if (rawEvent && lastHandledPointerEventRef.current === rawEvent) return;
      if (rawEvent) lastHandledPointerEventRef.current = rawEvent;

      const state = interactionRef.current;
      if (state.kind === 'none') return;
      if (
        typeof pointerId === 'number' &&
        activePointerIdRef.current !== null &&
        activePointerIdRef.current !== pointerId
      ) {
        return;
      }

      const capturedId = activePointerIdRef.current;
      activePointerIdRef.current = null;
      interactionRef.current = { kind: 'none' };
      setIsPanning(false);
      detachWindowPointerListeners();

      const svgEl = svgRef.current;
      if (svgEl && capturedId !== null) {
        try {
          if (
            typeof svgEl.hasPointerCapture === 'function' &&
            svgEl.hasPointerCapture(capturedId)
          ) {
            svgEl.releasePointerCapture(capturedId);
          }
        } catch {
          // Ignore unsupported pointer capture release
        }
      }

      const currentScene = sceneRef.current;

      if (state.kind === 'draw') {
        const el = state.element;
        setDraftElement(null);
        const tooSmall =
          state.tool === 'freehand'
            ? (el.points?.length ?? 0) < 2
            : state.tool === 'line' || state.tool === 'arrow'
              ? Math.hypot(el.width, el.height) < 6
              : el.width < 8 && el.height < 8;

        // If user just clicked with a shape tool, create a clean default-sized shape
        if (tooSmall && state.tool !== 'freehand' && state.tool !== 'line' && state.tool !== 'arrow') {
          const defaultShape: DrawElement = {
            ...el,
            width: 132,
            height: 72,
          };
          commitScene({
            ...currentScene,
            elements: [...currentScene.elements, defaultShape],
          });
          setSelectedId(defaultShape.id);
          setActiveTool('select');
          return;
        }

        if (!tooSmall) {
          commitScene({
            ...currentScene,
            elements: [...currentScene.elements, el],
          });
          setSelectedId(el.id);
          if (state.tool !== 'freehand') {
            setActiveTool('select');
          }
        }
        return;
      }

      if (state.kind === 'move' || state.kind === 'resize') {
        if (JSON.stringify(state.latestEl) !== JSON.stringify(state.initialEl)) {
          commitScene({
            ...currentScene,
            elements: currentScene.elements.map((item) =>
              item.id === state.latestEl.id ? state.latestEl : item
            ),
          });
        }
      }
    },
    [commitScene, detachWindowPointerListeners]
  );

  processPointerMoveRef.current = processCanvasPointerMove;
  processPointerUpRef.current = processCanvasPointerUp;

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    processPointerMoveRef.current(
      e.clientX,
      e.clientY,
      typeof e.pointerId === 'number' ? e.pointerId : undefined,
      e.nativeEvent
    );
  }, []);

  const handleCanvasPointerUp = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    processPointerUpRef.current(
      typeof e.pointerId === 'number' ? e.pointerId : undefined,
      e.nativeEvent
    );
  }, []);

  const handleBlockKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const activeTag = (e.target as HTMLElement)?.tagName;
      if (activeTag === 'TEXTAREA' || activeTag === 'INPUT' || activeTag === 'SELECT') {
        e.stopPropagation();
        return;
      }

      if ((e.code === 'Space' || e.key === ' ') && activeTag !== 'BUTTON' && !showJson && !editingTextId) {
        e.preventDefault();
        e.stopPropagation();
        if (!spacePressedRef.current) {
          spacePressedRef.current = true;
          setIsSpacePanning(true);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        e.stopPropagation();
        deleteSelectedElement();
      }
    },
    [deleteSelectedElement, editingTextId, handleRedo, handleUndo, selectedId, showJson]
  );

  useEffect(() => {
    if (showJson) return;
    const stage = stageRef.current;
    if (!stage) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY === 0) return;

      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      const nextZoom = Math.min(2.5, Math.max(0.45, Number((prevZoom + delta).toFixed(2))));
      if (nextZoom === prevZoom) return;

      const svgEl = svgRef.current;
      const rect = svgEl?.getBoundingClientRect();
      let nextPan = prevPan;
      if (rect && rect.width > 0 && rect.height > 0) {
        const worldPt = clientToScenePoint(e.clientX, e.clientY);
        nextPan = {
          x: prevPan.x + (prevZoom - nextZoom) * worldPt.x,
          y: prevPan.y + (prevZoom - nextZoom) * worldPt.y,
        };
      }

      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stage.removeEventListener('wheel', onWheel);
    };
  }, [clientToScenePoint, showJson]);

  const buildCleanExportSvg = useCallback((): SVGSVGElement | null => {
    const svgEl = svgRef.current;
    if (!svgEl) return null;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.querySelectorAll('[data-editor-chrome="true"]').forEach((n) => n.remove());
    clone.setAttribute('width', String(sceneWidth));
    clone.setAttribute('height', String(sceneHeight));
    clone.setAttribute('viewBox', `0 0 ${sceneWidth} ${sceneHeight}`);
    const innerGroup = clone.querySelector('[data-world-group="true"]');
    if (innerGroup) {
      innerGroup.setAttribute('transform', 'translate(0, 0) scale(1)');
    }
    return clone;
  }, [sceneHeight, sceneWidth]);

  const handleExportSvg = useCallback(() => {
    const clean = buildCleanExportSvg();
    if (!clean) return;
    downloadSvg(clean, 'typora-whiteboard.svg');
  }, [buildCleanExportSvg]);

  const handleExportPng = useCallback(async () => {
    const clean = buildCleanExportSvg();
    if (!clean) return;
    try {
      await downloadSvgAsPng(clean, 'typora-whiteboard.png', {
        scale: 2,
        backgroundColor: isDarkTheme ? '#1e222a' : '#ffffff',
      });
    } catch {
      downloadSvg(clean, 'typora-whiteboard.svg');
    }
  }, [buildCleanExportSvg, isDarkTheme]);

  const handleCopyPng = useCallback(async (): Promise<boolean> => {
    const clean = buildCleanExportSvg();
    if (!clean) return false;
    const res = await copySvgAsPng(clean, {
      scale: 2,
      backgroundColor: isDarkTheme ? '#1e222a' : '#ffffff',
    });
    if (res.ok) {
      setCopyFeedback(true);
      window.setTimeout(() => setCopyFeedback(false), 1800);
    }
    return res.ok;
  }, [buildCleanExportSvg, isDarkTheme]);

  const handleOpenLightbox = useCallback(() => {
    const clean = buildCleanExportSvg();
    if (!clean) return;
    setLightboxSvgMarkup(serializeSvgElement(clean));
    setIsLightboxOpen(true);
  }, [buildCleanExportSvg]);

  const handleJsonDraftChange = useCallback(
    (nextRaw: string) => {
      setJsonDraft(nextRaw);
      const parsed = parseDrawScene(nextRaw);
      setParseError(parsed.error);
      if (!parsed.error) {
        lastEmittedJsonRef.current = nextRaw;
        setScene(parsed.scene);
        onChange(nextRaw);
      }
    },
    [onChange]
  );

  const renderElementSvg = useCallback(
    (el: DrawElement, isDraft = false) => {
      const { stroke, fill, textColor } = resolveDisplayColors(el, isDarkTheme);
      const opacity = el.opacity ?? (isDraft ? 0.8 : 1);
      const rough = Boolean(el.roughStyle);
      const commonProps = {
        'data-element-id': el.id,
        onDoubleClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          if (
            el.type === 'rect' ||
            el.type === 'roundedRect' ||
            el.type === 'diamond' ||
            el.type === 'ellipse' ||
            el.type === 'text'
          ) {
            openTextEditor(el);
          }
        },
        style: {
          cursor: activeTool === 'select' ? 'move' : activeTool === 'eraser' ? 'crosshair' : 'inherit',
        },
      };

      const renderCenteredLabel = (cx: number, cy: number) => {
        if (!el.text) return null;
        const lines = el.text.split('\n');
        const fontSize = el.fontSize ?? 14;
        const lineHeight = fontSize * 1.3;
        const startY = cy - ((lines.length - 1) * lineHeight) / 2;
        return (
          <text
            x={cx}
            y={startY}
            textAnchor="middle"
            dominantBaseline="central"
            fill={textColor}
            fontSize={fontSize}
            fontFamily="var(--doc-font-family, sans-serif)"
            fontWeight={500}
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          >
            {lines.map((line, i) => (
              <tspan key={i} x={cx} dy={i === 0 ? 0 : lineHeight}>
                {line}
              </tspan>
            ))}
          </text>
        );
      };

      if (el.type === 'rect' || el.type === 'roundedRect') {
        const w = Math.abs(el.width);
        const h = Math.abs(el.height);
        const rx = el.type === 'roundedRect' ? Math.min(14, w / 4, h / 4) : 0;

        if (rough && w > 4 && h > 4) {
          const pts: DrawPoint[] = [
            { x: el.x, y: el.y },
            { x: el.x + w, y: el.y },
            { x: el.x + w, y: el.y + h },
            { x: el.x, y: el.y + h },
          ];
          const roughPaths = buildRoughPolygonOutline(pts, el.id);
          return (
            <g key={el.id} opacity={opacity} {...commonProps}>
              {el.type === 'roundedRect' ? (
                <rect
                  x={el.x}
                  y={el.y}
                  width={w}
                  height={h}
                  rx={rx}
                  fill={fill}
                  stroke="none"
                />
              ) : (
                <path d={roughPaths.fillPath} fill={fill} stroke="none" />
              )}
              <path
                d={roughPaths.primary}
                fill="none"
                stroke={stroke}
                strokeWidth={el.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={roughPaths.secondary}
                fill="none"
                stroke={stroke}
                strokeWidth={Math.max(1, el.strokeWidth * 0.6)}
                strokeOpacity={0.45}
                strokeLinecap="round"
              />
              {renderCenteredLabel(el.x + w / 2, el.y + h / 2)}
            </g>
          );
        }

        return (
          <g key={el.id} opacity={opacity} {...commonProps}>
            <rect
              x={el.x}
              y={el.y}
              width={w}
              height={h}
              rx={rx}
              fill={fill}
              stroke={stroke}
              strokeWidth={el.strokeWidth}
            />
            {renderCenteredLabel(el.x + w / 2, el.y + h / 2)}
          </g>
        );
      }

      if (el.type === 'diamond') {
        const w = Math.abs(el.width);
        const h = Math.abs(el.height);
        const pts: DrawPoint[] = [
          { x: el.x + w / 2, y: el.y },
          { x: el.x + w, y: el.y + h / 2 },
          { x: el.x + w / 2, y: el.y + h },
          { x: el.x, y: el.y + h / 2 },
        ];
        if (rough && w > 4 && h > 4) {
          const roughPaths = buildRoughPolygonOutline(pts, el.id);
          return (
            <g key={el.id} opacity={opacity} {...commonProps}>
              <path d={roughPaths.fillPath} fill={fill} stroke="none" />
              <path
                d={roughPaths.primary}
                fill="none"
                stroke={stroke}
                strokeWidth={el.strokeWidth}
                strokeLinecap="round"
              />
              <path
                d={roughPaths.secondary}
                fill="none"
                stroke={stroke}
                strokeWidth={Math.max(1, el.strokeWidth * 0.6)}
                strokeOpacity={0.45}
                strokeLinecap="round"
              />
              {renderCenteredLabel(el.x + w / 2, el.y + h / 2)}
            </g>
          );
        }
        return (
          <g key={el.id} opacity={opacity} {...commonProps}>
            <polygon
              points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={fill}
              stroke={stroke}
              strokeWidth={el.strokeWidth}
              strokeLinejoin="round"
            />
            {renderCenteredLabel(el.x + w / 2, el.y + h / 2)}
          </g>
        );
      }

      if (el.type === 'ellipse') {
        const w = Math.abs(el.width);
        const h = Math.abs(el.height);
        const cx = el.x + w / 2;
        const cy = el.y + h / 2;
        const rx = w / 2;
        const ry = h / 2;
        if (rough && rx > 3 && ry > 3) {
          const paths = buildRoughEllipsePaths(cx, cy, rx, ry, el.id);
          return (
            <g key={el.id} opacity={opacity} {...commonProps}>
              <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} stroke="none" />
              <path
                d={paths.primary}
                fill="none"
                stroke={stroke}
                strokeWidth={el.strokeWidth}
                strokeLinecap="round"
              />
              <path
                d={paths.secondary}
                fill="none"
                stroke={stroke}
                strokeWidth={Math.max(1, el.strokeWidth * 0.6)}
                strokeOpacity={0.45}
                strokeLinecap="round"
              />
              {renderCenteredLabel(cx, cy)}
            </g>
          );
        }
        return (
          <g key={el.id} opacity={opacity} {...commonProps}>
            <ellipse
              cx={cx}
              cy={cy}
              rx={rx}
              ry={ry}
              fill={fill}
              stroke={stroke}
              strokeWidth={el.strokeWidth}
            />
            {renderCenteredLabel(cx, cy)}
          </g>
        );
      }

      if (el.type === 'line' || el.type === 'arrow') {
        const pts = el.points && el.points.length >= 2
          ? el.points
          : [
              { x: 0, y: 0 },
              { x: el.width, y: el.height },
            ];
        const x1 = el.x + pts[0].x;
        const y1 = el.y + pts[0].y;
        const x2 = el.x + pts[pts.length - 1].x;
        const y2 = el.y + pts[pts.length - 1].y;
        const rand = createRng(el.id);
        const linePath = rough
          ? roughLineSegment(x1, y1, x2, y2, rand, 1.5)
          : `M ${x1} ${y1} L ${x2} ${y2}`;
        const headPath = el.type === 'arrow' ? buildArrowHeadPath(x1, y1, x2, y2, el.strokeWidth) : null;

        return (
          <g key={el.id} opacity={opacity} {...commonProps}>
            {/* Invisible wider hit-target for effortless selection */}
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="transparent"
              strokeWidth={14}
            />
            <path
              d={linePath}
              fill="none"
              stroke={stroke}
              strokeWidth={el.strokeWidth}
              strokeLinecap="round"
            />
            {headPath && (
              <path
                d={headPath}
                fill="none"
                stroke={stroke}
                strokeWidth={el.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </g>
        );
      }

      if (el.type === 'freehand') {
        const absPts = (el.points ?? []).map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
        const pathData = buildSmoothFreehandPath(absPts);
        return (
          <g key={el.id} opacity={opacity} {...commonProps}>
            <path
              d={pathData}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              strokeLinecap="round"
            />
            <path
              d={pathData}
              fill="none"
              stroke={stroke}
              strokeWidth={el.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      }

      // Text element
      const textLines = (el.text ?? '').split('\n');
      const fontSize = el.fontSize ?? 14;
      const lineHeight = fontSize * 1.35;
      return (
        <g key={el.id} opacity={opacity} {...commonProps}>
          <rect
            x={el.x - 4}
            y={el.y - 2}
            width={Math.max(40, el.width + 8)}
            height={Math.max(24, el.height + 4)}
            fill="transparent"
            stroke="none"
          />
          <text
            x={el.x}
            y={el.y + fontSize}
            fill={textColor}
            fontSize={fontSize}
            fontFamily="var(--doc-font-family, sans-serif)"
            fontWeight={500}
            style={{ userSelect: 'none' }}
          >
            {textLines.map((line, i) => (
              <tspan key={i} x={el.x} dy={i === 0 ? 0 : lineHeight}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      );
    },
    [activeTool, isDarkTheme, openTextEditor]
  );

  const selectedElement = useMemo(
    () => (selectedId ? scene.elements.find((el) => el.id === selectedId) ?? null : null),
    [scene.elements, selectedId]
  );

  const editingTextEl = useMemo(
    () => (editingTextId ? scene.elements.find((el) => el.id === editingTextId) ?? null : null),
    [editingTextId, scene.elements]
  );

  const editingOverlayPos = useMemo(() => {
    if (!editingTextEl || !svgRef.current) {
      return { left: 24, top: 24, width: 160 };
    }
    const bounds = getElementBounds(editingTextEl);
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = rect.width > 0 ? rect.width / sceneWidth : 1;
    const scaleY = rect.height > 0 ? rect.height / sceneHeight : 1;
    const sx = (bounds.x * zoom + pan.x) * scaleX;
    const sy = (bounds.y * zoom + pan.y) * scaleY;
    return {
      left: Math.max(8, Math.min(rect.width - 170, sx)),
      top: Math.max(8, Math.min(rect.height - 54, sy)),
      width: Math.max(130, bounds.width * zoom * scaleX),
    };
  }, [editingTextEl, pan.x, pan.y, sceneHeight, sceneWidth, zoom]);

  const toolsList: Array<{ id: DrawTool; icon: React.ReactNode; label: string }> = [
    { id: 'select', icon: <MousePointer2 size={14} />, label: t.draw.tools.select },
    { id: 'freehand', icon: <PenTool size={14} />, label: t.draw.tools.freehand },
    { id: 'rect', icon: <Square size={14} />, label: t.draw.tools.rect },
    { id: 'roundedRect', icon: <Square size={14} style={{ rx: 4 }} />, label: t.draw.tools.roundedRect },
    { id: 'diamond', icon: <Diamond size={14} />, label: t.draw.tools.diamond },
    { id: 'ellipse', icon: <Circle size={14} />, label: t.draw.tools.ellipse },
    { id: 'line', icon: <Minus size={14} />, label: t.draw.tools.line },
    { id: 'arrow', icon: <ArrowRight size={14} />, label: t.draw.tools.arrow },
    { id: 'text', icon: <Type size={14} />, label: t.draw.tools.text },
    { id: 'eraser', icon: <Eraser size={14} />, label: t.draw.tools.eraser },
  ];

  const activeStrokeDisplay = selectedElement?.stroke ?? strokeColor;
  const activeFillDisplay = selectedElement?.fill ?? fillColor;
  const activeWidthDisplay = selectedElement?.strokeWidth ?? strokeWidth;
  const activeRoughDisplay = selectedElement?.roughStyle ?? roughStyle;

  const actionsVisible =
    isActive || selected || showJson || Boolean(parseError);
  const actionTabIndex = actionsVisible ? 0 : -1;

  return (
    <div
      ref={blockRef}
      className={`draw-block${selected ? ' ProseMirror-selectednode' : ''}${
        isActive ? ' is-active' : ''
      }${actionsVisible ? ' is-actions-visible' : ''}`}
      data-actions-visible={actionsVisible ? 'true' : 'false'}
      tabIndex={0}
      onPointerDownCapture={() => setIsActive(true)}
      onMouseDownCapture={() => setIsActive(true)}
      onClickCapture={() => setIsActive(true)}
      onFocusCapture={() => setIsActive(true)}
      onKeyDown={handleBlockKeyDown}
      contentEditable={false}
    >
      <div
        className="draw-toolbar"
        aria-hidden={!actionsVisible}
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (target && !target.closest('select, input')) {
            e.preventDefault();
          }
        }}
      >
        <div className="draw-toolbar-group">
          <span className="diagram-badge">{t.diagram.engineBadge.draw}</span>
        </div>

        <div className="draw-toolbar-actions">
          {/* Drawing Tools */}
          <div className="draw-toolbar-group">
            {toolsList.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className={`draw-tool-btn${activeTool === tool.id && !showJson ? ' active' : ''}`}
                tabIndex={actionTabIndex}
                onClick={() => {
                  setShowJson(false);
                  setActiveTool(tool.id);
                }}
                title={tool.label}
                aria-label={tool.label}
              >
                {tool.icon}
              </button>
            ))}
          </div>

          {/* Stroke, Fill, Width, Rough, Grid, History, Export, JSON */}
          <div className="draw-toolbar-group">
            {/* Stroke Swatches */}
            <div
              className="draw-toolbar-group"
              title={t.draw.properties.stroke}
              style={{ gap: '3px', paddingRight: '4px' }}
            >
              {strokePalette.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`draw-color-swatch${activeStrokeDisplay.toLowerCase() === color.toLowerCase() ? ' active' : ''}`}
                  tabIndex={actionTabIndex}
                  style={{ backgroundColor: color }}
                  onClick={() => {
                    setStrokeColor(color);
                    if (selectedId) updateSelectedElementStyle({ stroke: color });
                  }}
                  aria-label={`${t.draw.properties.stroke} ${color}`}
                />
              ))}
            </div>

            {/* Fill Swatches */}
            <div
              className="draw-toolbar-group"
              title={t.draw.properties.fill}
              style={{ gap: '3px', paddingRight: '4px' }}
            >
              {FILL_PALETTE.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`draw-color-swatch${activeFillDisplay.toLowerCase() === color.toLowerCase() ? ' active' : ''}`}
                  tabIndex={actionTabIndex}
                  style={{
                    backgroundColor: color === 'transparent' ? 'var(--bg-surface)' : color,
                    backgroundImage:
                      color === 'transparent'
                        ? 'linear-gradient(135deg, transparent 45%, var(--danger-color) 48%, var(--danger-color) 52%, transparent 55%)'
                        : undefined,
                  }}
                  onClick={() => {
                    setFillColor(color);
                    if (selectedId) updateSelectedElementStyle({ fill: color });
                  }}
                  aria-label={
                    color === 'transparent'
                      ? t.draw.properties.transparent
                      : `${t.draw.properties.fill} ${color}`
                  }
                />
              ))}
            </div>

            {/* Stroke Width */}
            <select
              className="code-lang-select"
              value={String(activeWidthDisplay)}
              tabIndex={actionTabIndex}
              onChange={(e) => {
                const nextW = Number(e.target.value);
                setStrokeWidth(nextW);
                if (selectedId) updateSelectedElementStyle({ strokeWidth: nextW });
              }}
              title={t.draw.properties.strokeWidth}
              aria-label={t.draw.properties.strokeWidth}
              style={{ height: '24px', fontSize: '11px' }}
            >
              {STROKE_WIDTHS.map((w) => (
                <option key={w} value={w}>
                  {w}px
                </option>
              ))}
            </select>

            {/* Hand-drawn Rough Toggle */}
            <button
              type="button"
              className={`draw-tool-btn${activeRoughDisplay ? ' active' : ''}`}
              tabIndex={actionTabIndex}
              onClick={() => {
                const nextRough = !activeRoughDisplay;
                setRoughStyle(nextRough);
                if (selectedId) updateSelectedElementStyle({ roughStyle: nextRough });
              }}
              title={t.draw.properties.roughStyle}
            >
              <Sparkles size={13} />
              <span>{t.draw.properties.roughStyle}</span>
            </button>

            {/* Grid Snap Toggle */}
            <button
              type="button"
              className={`draw-tool-btn${snapToGrid ? ' active' : ''}`}
              tabIndex={actionTabIndex}
              onClick={() => setSnapToGrid((s) => !s)}
              title={languageCode === 'zh-CN' ? '网格吸附' : 'Snap to Grid'}
            >
              <Grid size={13} />
            </button>

            {/* Undo / Redo */}
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              title={t.draw.actions.undo}
              aria-label={t.draw.actions.undo}
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={handleRedo}
              disabled={historyIndex >= history.length - 1}
              title={t.draw.actions.redo}
              aria-label={t.draw.actions.redo}
            >
              <Redo2 size={13} />
            </button>

            {selectedId && (
              <button
                type="button"
                className="draw-tool-btn"
                tabIndex={actionTabIndex}
                onClick={deleteSelectedElement}
                title={t.draw.actions.deleteSelected}
                style={{ color: 'var(--danger-color)' }}
              >
                <Trash2 size={13} />
              </button>
            )}

            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={handleClearCanvas}
              disabled={scene.elements.length === 0}
              title={t.draw.actions.clearAll}
            >
              <span>{t.draw.actions.clearAll}</span>
            </button>

            {/* Zoom Controls */}
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
              title={t.draw.actions.zoomOut}
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title={t.draw.actions.resetZoom}
            >
              <Maximize2 size={12} />
            </button>
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              title={t.draw.actions.zoomIn}
            >
              <ZoomIn size={13} />
            </button>

            {/* Expand to Lightbox, Copy PNG, Export SVG, Export PNG */}
            <button
              type="button"
              className="draw-tool-btn"
              data-testid="draw-toolbar-zoom-btn"
              tabIndex={actionTabIndex}
              onClick={handleOpenLightbox}
              disabled={showJson}
              title={languageCode === 'zh-CN' ? '放大查看' : 'Expand View'}
              aria-label={languageCode === 'zh-CN' ? '放大查看' : 'Expand View'}
            >
              <Expand size={13} />
              <span>{languageCode === 'zh-CN' ? '放大查看' : 'Expand'}</span>
            </button>

            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={handleCopyPng}
              title={languageCode === 'zh-CN' ? '复制 PNG' : 'Copy PNG'}
            >
              {copyFeedback ? <Check size={13} /> : <Copy size={13} />}
            </button>
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={handleExportSvg}
              title={t.draw.actions.exportSvg}
            >
              <Download size={13} />
              <span>SVG</span>
            </button>
            <button
              type="button"
              className="draw-tool-btn"
              tabIndex={actionTabIndex}
              onClick={handleExportPng}
              title={t.draw.actions.exportPng}
            >
              <ImageIcon size={13} />
              <span>PNG</span>
            </button>

            {/* Toggle JSON View */}
            <button
              type="button"
              className={`draw-tool-btn${showJson ? ' active' : ''}`}
              tabIndex={actionTabIndex}
              onClick={() =>
                setShowJson((prev) => {
                  const next = !prev;
                  if (next) {
                    setJsonFocusTrigger((c) => c + 1);
                  }
                  return next;
                })
              }
              title={showJson ? t.draw.actions.closeJson : t.draw.actions.toggleJson}
            >
              <Code2 size={13} />
              <span>{showJson ? t.draw.actions.closeJson : 'JSON'}</span>
            </button>

            {onDelete && (
              <button
                type="button"
                className="draw-tool-btn"
                tabIndex={actionTabIndex}
                onClick={onDelete}
                title={languageCode === 'zh-CN' ? '删除白板' : 'Delete Whiteboard'}
                style={{ color: 'var(--danger-color)' }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {showJson ? (
        <div className="diagram-code-pane" style={{ borderRight: 'none' }}>
          <CodeSourceEditor
            value={jsonDraft}
            onChange={handleJsonDraftChange}
            languageCode={languageCode}
            textareaClassName="diagram-code-textarea"
            ariaLabel="DrawScene JSON"
            minHeight={240}
            maxHeight={460}
            autoFocus={true}
            focusTrigger={jsonFocusTrigger}
          />
        </div>
      ) : (
        <div
          ref={stageRef}
          className="draw-canvas-stage"
          onMouseDown={(e) => {
            if (
              !editingTextId &&
              !(e.target as Element | null)?.closest('textarea, input, button, select')
            ) {
              e.preventDefault();
            }
          }}
          onDragStart={(e) => e.preventDefault()}
          style={{
            cursor: isPanning
              ? 'grabbing'
              : isSpacePanning
                ? 'grab'
                : activeTool === 'select'
                  ? 'default'
                  : activeTool === 'text'
                    ? 'text'
                    : 'crosshair',
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${sceneWidth} ${sceneHeight}`}
            preserveAspectRatio="xMidYMid meet"
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
          >
            <g
              ref={worldGroupRef}
              data-world-group="true"
              transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
            >
              {scene.elements.map((el) => renderElementSvg(el, false))}
              {draftElement && renderElementSvg(draftElement, true)}

              {/* Selection Box & Resize Handles (excluded from SVG/PNG exports) */}
              {selectedElement && !editingTextId && (
                <g data-editor-chrome="true">
                  {selectedElement.type === 'line' || selectedElement.type === 'arrow' ? (
                    (() => {
                      const pts = selectedElement.points ?? [
                        { x: 0, y: 0 },
                        { x: selectedElement.width, y: selectedElement.height },
                      ];
                      const p0 = {
                        x: selectedElement.x + pts[0].x,
                        y: selectedElement.y + pts[0].y,
                      };
                      const p1 = {
                        x: selectedElement.x + pts[pts.length - 1].x,
                        y: selectedElement.y + pts[pts.length - 1].y,
                      };
                      return (
                        <>
                          <circle
                            cx={p0.x}
                            cy={p0.y}
                            r={5}
                            fill="#ffffff"
                            stroke="var(--accent-color)"
                            strokeWidth={2}
                            data-resize-handle="start"
                            style={{ cursor: 'grab' }}
                          />
                          <circle
                            cx={p1.x}
                            cy={p1.y}
                            r={5}
                            fill="#ffffff"
                            stroke="var(--accent-color)"
                            strokeWidth={2}
                            data-resize-handle="end"
                            style={{ cursor: 'grab' }}
                          />
                        </>
                      );
                    })()
                  ) : (
                    (() => {
                      const b = getElementBounds(selectedElement);
                      const pad = 5;
                      const x = b.x - pad;
                      const y = b.y - pad;
                      const w = b.width + pad * 2;
                      const h = b.height + pad * 2;
                      const handles: Array<{ id: ResizeHandle; hx: number; hy: number; cursor: string }> =
                        selectedElement.type === 'freehand'
                          ? []
                          : [
                              { id: 'nw', hx: x, hy: y, cursor: 'nwse-resize' },
                              { id: 'ne', hx: x + w, hy: y, cursor: 'nesw-resize' },
                              { id: 'sw', hx: x, hy: y + h, cursor: 'nesw-resize' },
                              { id: 'se', hx: x + w, hy: y + h, cursor: 'nwse-resize' },
                            ];
                      return (
                        <>
                          <rect
                            x={x}
                            y={y}
                            width={w}
                            height={h}
                            fill="none"
                            stroke="var(--accent-color)"
                            strokeWidth={1.2}
                            strokeDasharray="4 3"
                            style={{ pointerEvents: 'none' }}
                          />
                          {handles.map((handle) => (
                            <rect
                              key={handle.id}
                              x={handle.hx - 4}
                              y={handle.hy - 4}
                              width={8}
                              height={8}
                              rx={2}
                              fill="#ffffff"
                              stroke="var(--accent-color)"
                              strokeWidth={1.5}
                              data-resize-handle={handle.id}
                              style={{ cursor: handle.cursor }}
                            />
                          ))}
                        </>
                      );
                    })()
                  )}
                </g>
              )}
            </g>
          </svg>

          {editingTextId && (
            <textarea
              ref={textInputRef}
              className="draw-text-overlay"
              value={editingTextValue}
              onChange={(e) => setEditingTextValue(e.target.value)}
              onBlur={commitTextEdit}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  commitTextEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  textEditCanceledRef.current = true;
                  const targetId = editingTextId;
                  if (targetId && pendingNewTextIdRef.current === targetId) {
                    pendingNewTextIdRef.current = null;
                    commitScene(
                      {
                        ...sceneRef.current,
                        elements: sceneRef.current.elements.filter((el) => el.id !== targetId),
                      },
                      false
                    );
                    setSelectedId(null);
                  }
                  setEditingTextId(null);
                }
              }}
              rows={Math.max(1, Math.min(4, editingTextValue.split('\n').length))}
              style={{
                left: `${editingOverlayPos.left}px`,
                top: `${editingOverlayPos.top}px`,
                width: `${editingOverlayPos.width}px`,
                resize: 'none',
              }}
              placeholder={t.draw.actions.textPrompt}
            />
          )}
        </div>
      )}

      {parseError && (
        <div className="diagram-error-banner" role="alert">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{parseError}</span>
        </div>
      )}

      <MediaLightbox
        isOpen={isLightboxOpen && Boolean(lightboxSvgMarkup)}
        kind="svg"
        svgMarkup={lightboxSvgMarkup}
        title={t.draw.title}
        fileStem="typora-whiteboard"
        languageCode={languageCode}
        isDarkTheme={isDarkTheme}
        onCopyPng={handleCopyPng}
        onExportSvg={handleExportSvg}
        onExportPng={handleExportPng}
        onClose={() => setIsLightboxOpen(false)}
      />
    </div>
  );
};
