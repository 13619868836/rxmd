import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import mermaid from 'mermaid';
import elkLayouts from '@mermaid-js/layout-elk';
import {
  AlertTriangle,
  Check,
  Code2,
  Columns2,
  Copy,
  Download,
  Expand,
  Eye,
  Image as ImageIcon,
  Maximize2,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { LanguageCode } from '../../types/typora';
import { getMessages } from '../../utils/i18n';
import {
  copySvgAsPng,
  downloadSvg,
  downloadSvgAsPng,
  translateFlowchartJsToMermaid,
  translateJsSequenceToMermaid,
} from '../../utils/diagramExport';
import { MediaLightbox, parseSvgNaturalDimensions } from '../common/MediaLightbox';
import { CodeSourceEditor } from '../common/CodeSourceEditor';

export interface MermaidDiagramBlockProps {
  code: string;
  language: string;
  isDarkTheme: boolean;
  languageCode: LanguageCode;
  selected?: boolean;
  onChange: (newCode: string) => void;
  onLanguageChange?: (lang: string) => void;
  onDelete?: () => void;
}

type EditorViewMode = 'preview' | 'split' | 'code';

let elkRegistered = false;
function ensureElkRegistered(): void {
  if (elkRegistered) return;
  elkRegistered = true;
  try {
    mermaid.registerLayoutLoaders(elkLayouts);
  } catch {
    // Layout loader already registered
  }
}

// Serialize mermaid.initialize + mermaid.render calls so concurrent blocks
// never clobber each other's theme configuration.
let mermaidRenderQueue: Promise<unknown> = Promise.resolve();
function enqueueMermaidTask<T>(task: () => Promise<T>): Promise<T> {
  const next = mermaidRenderQueue.then(task, task);
  mermaidRenderQueue = next.catch(() => undefined);
  return next;
}

let renderIdCounter = 0;

function detectMermaidKeyword(code: string, language: string): string {
  const lang = language.toLowerCase();
  if (lang === 'flow') return 'flow';
  if (lang === 'sequence') return 'sequence';

  let body = code.replace(/\r\n/g, '\n').trim();
  // Strip YAML frontmatter if present
  if (body.startsWith('---')) {
    const endIdx = body.indexOf('\n---', 3);
    if (endIdx !== -1) {
      body = body.slice(endIdx + 4).trim();
    }
  }
  // Strip %%{init:...}%% blocks and %% comments
  const lines = body
    .replace(/%%\{[\s\S]*?\}%%/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('%%'));

  const first = lines[0] ?? '';
  const token = first.split(/[\s({:]/)[0];
  return token || 'mermaid';
}

function buildCompiledMermaidSource(code: string, language: string): string {
  const lang = language.toLowerCase();
  if (lang === 'flow') {
    return translateFlowchartJsToMermaid(code);
  }
  if (lang === 'sequence') {
    return translateJsSequenceToMermaid(code);
  }
  return code;
}

const DEFAULT_XYCHART_CONFIG = {
  width: 700,
  height: 500,
  xAxis: {
    labelFontSize: 14,
    labelPadding: 5,
    labelRotation: 0,
  },
};

function stripMermaidPreamble(code: string): string {
  let body = code.replace(/\r\n/g, '\n').trim();
  if (body.startsWith('---')) {
    const endIdx = body.indexOf('\n---', 3);
    if (endIdx !== -1) {
      body = body.slice(endIdx + 4).trim();
    }
  }
  return body.replace(/%%\{[\s\S]*?\}%%/g, '').trim();
}

export function hasCustomXYChartConfig(code: string): boolean {
  if (/%%\{\s*init\s*:[\s\S]*?['"]?xyChart['"]?\s*:/i.test(code)) {
    return true;
  }
  const trimmed = code.trimStart();
  if (trimmed.startsWith('---')) {
    const endIdx = trimmed.indexOf('\n---', 3);
    if (endIdx !== -1 && /\bxyChart\s*:/i.test(trimmed.slice(3, endIdx))) {
      return true;
    }
  }
  return false;
}

function parseBracketItems(bracketContent: string): string[] {
  const items: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < bracketContent.length; i += 1) {
    const ch = bracketContent[i];
    if (quote) {
      if (ch === '\\' && i + 1 < bracketContent.length) {
        current += bracketContent[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ',') {
      const trimmed = current.trim();
      if (trimmed) items.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) items.push(tail);
  return items;
}

function estimateLabelUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x2e7f ? 1.8 : 1;
  }
  return units;
}

export function computeSmartXYChartConfig(source: string) {
  const body = stripMermaidPreamble(source);
  const firstLine =
    body
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !l.startsWith('%%')) ?? '';

  if (
    !/^xychart(?:-beta)?\b/i.test(firstLine) ||
    /^xychart(?:-beta)?\s+horizontal\b/i.test(firstLine)
  ) {
    return DEFAULT_XYCHART_CONFIG;
  }

  const xAxisMatch = body.match(/^\s*x-axis\b[^\n]*\[([\s\S]*?)\]/im);
  if (!xAxisMatch) {
    return DEFAULT_XYCHART_CONFIG;
  }

  const categories = parseBracketItems(xAxisMatch[1]);
  if (categories.length === 0) {
    return DEFAULT_XYCHART_CONFIG;
  }

  const hasLegend = /^\s*(?:line|bar)\s+(?:"[^"]+"|'[^']+'|[^\s\[])/im.test(body);
  const maxLabelUnits = categories.reduce(
    (max, label) => Math.max(max, estimateLabelUnits(label)),
    0
  );

  const width =
    categories.length <= 8 && maxLabelUnits <= 7
      ? 700
      : Math.min(
          1180,
          Math.max(780, Math.round(categories.length * 46 + (hasLegend ? 240 : 90)))
        );

  const estPlotWidth = Math.max(240, width - (hasLegend ? 215 : 35) - 95);
  const estTickPitch = estPlotWidth / categories.length;
  const estLabelWidth14 = maxLabelUnits * 14 * 0.68;
  const estLabelWidth12 = maxLabelUnits * 12 * 0.68;

  if (categories.length <= 8 && estLabelWidth14 + 12 <= estTickPitch) {
    return DEFAULT_XYCHART_CONFIG;
  }

  if (estLabelWidth12 + 12 <= estTickPitch) {
    return {
      width,
      height: 500,
      xAxis: {
        labelFontSize: 12,
        labelPadding: 5,
        labelRotation: 0,
      },
    };
  }

  return {
    width,
    height: maxLabelUnits > 10 ? 570 : 540,
    xAxis: {
      labelFontSize: categories.length > 24 ? 11 : 12,
      labelPadding: 6,
      labelRotation: -45,
    },
  };
}

export function optimizeXYChartSvgLabels(svg: string): string {
  if (!svg || !svg.includes('bottom-axis') || typeof DOMParser === 'undefined') {
    return svg;
  }
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (doc.querySelector('parsererror')) {
    return svg;
  }
  const labelTexts = Array.from(doc.querySelectorAll('g.bottom-axis g.label text'));
  if (labelTexts.length <= 1) {
    return svg;
  }

  const parsedItems = labelTexts.map((el) => {
    const transform = el.getAttribute('transform') ?? '';
    const trMatch = transform.match(/translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/);
    const rotMatch = transform.match(/rotate\(\s*([-\d.]+)\s*\)/);
    const fontSize = Number.parseFloat(el.getAttribute('font-size') || '12') || 12;
    const text = el.textContent ?? '';
    return {
      el,
      x: trMatch ? Number.parseFloat(trMatch[1]) : Number.NaN,
      rotDeg: rotMatch ? Number.parseFloat(rotMatch[1]) : 0,
      fontSize,
      estWidth: estimateLabelUnits(text) * fontSize * 0.65,
    };
  });

  let minStep = Infinity;
  for (let i = 1; i < parsedItems.length; i += 1) {
    const dx = Math.abs(parsedItems[i].x - parsedItems[i - 1].x);
    if (Number.isFinite(dx) && dx > 0) {
      minStep = Math.min(minStep, dx);
    }
  }
  if (!Number.isFinite(minStep) || minStep <= 0) {
    return svg;
  }

  const maxFont = parsedItems.reduce((m, item) => Math.max(m, item.fontSize), 12);
  const maxEstWidth = parsedItems.reduce((m, item) => Math.max(m, item.estWidth), 0);
  const absRot = Math.abs(parsedItems[0].rotDeg);
  const neededSpacing =
    absRot < 15
      ? maxEstWidth + 10
      : (maxFont * 1.45) / Math.max(0.25, Math.sin((absRot * Math.PI) / 180));

  if (minStep >= neededSpacing) {
    return svg;
  }

  const stride = Math.max(2, Math.ceil(neededSpacing / minStep));
  let removedAny = false;
  parsedItems.forEach((item, idx) => {
    if (idx % stride !== 0) {
      item.el.parentNode?.removeChild(item.el);
      removedAny = true;
    }
  });

  if (!removedAny || typeof XMLSerializer === 'undefined') {
    return svg;
  }
  return new XMLSerializer().serializeToString(doc.documentElement);
}

function hasCustomThemeDirective(code: string): boolean {
  if (/%%\{\s*init\s*:[\s\S]*?['"]?theme['"]?\s*:/i.test(code)) {
    return true;
  }
  if (/^---\s*\n[\s\S]*?\btheme\s*:/m.test(code.trimStart())) {
    return true;
  }
  return false;
}

const DARK_THEME_VARIABLES = {
  darkMode: true,
  cScale0: '#61afef',
  cScale1: '#e06c75',
  cScale2: '#98c379',
  cScale3: '#e5c07b',
  cScale4: '#c678dd',
  cScale5: '#56b6c2',
  cScale6: '#d19a66',
  cScale7: '#a78bfa',
  cScale8: '#38bdf8',
  cScale9: '#f472b6',
  cScale10: '#34d399',
  cScale11: '#fbbf24',
  radar: {
    axisColor: '#a2adbf',
    graticuleColor: '#4b5563',
    graticuleOpacity: 0.35,
    curveOpacity: 0.45,
  },
};

const DARK_THEME_CSS = [
  '.radarTitle, .radarAxisLabel, .radarLegendText { fill: #d8dee9 !important; color: #d8dee9 !important; }',
  'text[fill="#444444"], tspan[fill="#444444"] { fill: #d8dee9 !important; }',
  'line[stroke="#444444"], path[stroke="#444444"], rect[stroke="#444444"] { stroke: #94a3b8 !important; }',
  'marker[id$="-arrowhead"] path, marker[id$="-arrowend"] path, marker[id$="-filled-head"] path { fill: #94a3b8 !important; }',
].join('\n');

export const MermaidDiagramBlock: React.FC<MermaidDiagramBlockProps> = ({
  code,
  language,
  isDarkTheme,
  languageCode,
  selected = false,
  onChange,
  onLanguageChange,
  onDelete,
}) => {
  const t = useMemo(() => getMessages(languageCode), [languageCode]);
  const normalizedLang = (language || 'mermaid').toLowerCase();

  const [localCode, setLocalCode] = useState<string>(code);
  const [viewMode, setViewMode] = useState<EditorViewMode>(() =>
    code.trim() ? 'preview' : 'split'
  );
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [detectedType, setDetectedType] = useState<string>(() =>
    detectMermaidKeyword(code, normalizedLang)
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [isActive, setIsActive] = useState<boolean>(false);
  const [stageInnerWidth, setStageInnerWidth] = useState<number>(0);
  const [unzoomedStageHeight, setUnzoomedStageHeight] = useState<number>(0);

  const blockRef = useRef<HTMLDivElement | null>(null);
  const isLightboxOpenRef = useRef<boolean>(false);
  isLightboxOpenRef.current = isLightboxOpen;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef<number>(1);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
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
    up: (e: PointerEvent) => void;
  } | null>(null);
  const processPointerMoveRef = useRef<
    (clientX: number, clientY: number, pointerId?: number, rawEvent?: Event) => void
  >(() => {});
  const processPointerUpRef = useRef<
    (pointerId?: number, rawEvent?: Event) => void
  >(() => {});
  const renderGenerationRef = useRef<number>(0);
  const lastCommittedCodeRef = useRef<string>(code);

  zoomRef.current = zoom;
  panRef.current = pan;

  // Sync external code changes (e.g., switching from Source mode or undo)
  useEffect(() => {
    if (code === lastCommittedCodeRef.current) return;
    lastCommittedCodeRef.current = code;
    setLocalCode((prev) => (prev === code ? prev : code));
  }, [code]);

  const compiledSource = useMemo(
    () => buildCompiledMermaidSource(localCode, normalizedLang),
    [localCode, normalizedLang]
  );

  // Debounced Mermaid parse & render
  useEffect(() => {
    const trimmed = localCode.trim();
    if (!trimmed) {
      setSvgMarkup('');
      setErrorMessage(null);
      setIsRendering(false);
      setDetectedType(detectMermaidKeyword('', normalizedLang));
      return;
    }

    const generation = ++renderGenerationRef.current;
    setIsRendering(true);

    const timer = window.setTimeout(() => {
      void enqueueMermaidTask(async () => {
        if (generation !== renderGenerationRef.current) return;

        ensureElkRegistered();
        const useDarkDefaults = isDarkTheme && !hasCustomThemeDirective(localCode);
        const xyChartConfig = hasCustomXYChartConfig(localCode)
          ? DEFAULT_XYCHART_CONFIG
          : computeSmartXYChartConfig(compiledSource);
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'loose',
          theme: useDarkDefaults ? 'dark' : 'default',
          ...(useDarkDefaults
            ? {
                themeVariables: DARK_THEME_VARIABLES,
                themeCSS: DARK_THEME_CSS,
              }
            : {}),
          xyChart: xyChartConfig,
          suppressErrorRendering: true,
        });

        const uniqueId = `typora-mermaid-${++renderIdCounter}`;
        try {
          const parsed = await mermaid.parse(compiledSource);
          if (generation !== renderGenerationRef.current) return;

          if (parsed && typeof parsed === 'object' && 'diagramType' in parsed) {
            const dtype = String(parsed.diagramType || '');
            if (dtype) {
              setDetectedType(
                normalizedLang === 'flow' || normalizedLang === 'sequence'
                  ? `${normalizedLang} → ${dtype}`
                  : detectMermaidKeyword(localCode, normalizedLang) || dtype
              );
            }
          }

          const { svg } = await mermaid.render(uniqueId, compiledSource);
          if (generation !== renderGenerationRef.current) return;

          setSvgMarkup(optimizeXYChartSvgLabels(svg));
          setErrorMessage(null);
        } catch (err) {
          if (generation !== renderGenerationRef.current) return;
          const rawMsg = err instanceof Error ? err.message : String(err);
          const cleanMsg = rawMsg
            .replace(/^Error:\s*/i, '')
            .split('\n')
            .slice(0, 4)
            .join('\n');
          setErrorMessage(cleanMsg || t.diagram.renderError);
        } finally {
          // Ensure Mermaid never leaves stray temporary render nodes in document.body
          const stray = document.getElementById(uniqueId) ?? document.getElementById(`d${uniqueId}`);
          if (stray && stray.parentNode === document.body) {
            document.body.removeChild(stray);
          }
          if (generation === renderGenerationRef.current) {
            setIsRendering(false);
          }
        }
      });
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [compiledSource, isDarkTheme, localCode, normalizedLang, t.diagram.renderError]);

  const handleCodeChange = useCallback(
    (nextValue: string) => {
      lastCommittedCodeRef.current = nextValue;
      setLocalCode(nextValue);
      onChange(nextValue);
    },
    [onChange]
  );

  const switchViewMode = useCallback((nextMode: EditorViewMode) => {
    setViewMode(nextMode);
    if (nextMode !== 'preview') {
      setFocusTrigger((prev) => prev + 1);
    }
  }, []);

  const getActiveSvgSource = useCallback((): SVGSVGElement | string | null => {
    const svgEl = svgContainerRef.current?.querySelector('svg');
    if (svgEl) return svgEl;
    if (svgMarkup) return svgMarkup;
    return null;
  }, [svgMarkup]);

  const exportFileStem = useMemo(() => {
    const clean = detectedType.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '');
    return clean ? `typora-${clean}` : 'typora-diagram';
  }, [detectedType]);

  const handleExportSvg = useCallback(() => {
    const source = getActiveSvgSource();
    if (!source) return;
    downloadSvg(source, `${exportFileStem}.svg`);
  }, [exportFileStem, getActiveSvgSource]);

  const handleExportPng = useCallback(async () => {
    const source = getActiveSvgSource();
    if (!source) return;
    try {
      await downloadSvgAsPng(source, `${exportFileStem}.png`, {
        scale: 2,
        backgroundColor: isDarkTheme ? '#1e222a' : '#ffffff',
      });
    } catch {
      // Fallback to SVG download if rasterization fails in restricted environments
      downloadSvg(source, `${exportFileStem}.svg`);
    }
  }, [exportFileStem, getActiveSvgSource, isDarkTheme]);

  const handleCopyPng = useCallback(async (): Promise<boolean> => {
    const source = getActiveSvgSource();
    if (!source) return false;
    const res = await copySvgAsPng(source, {
      scale: 2,
      backgroundColor: isDarkTheme ? '#1e222a' : '#ffffff',
    });
    setCopyFeedback(res.ok ? 'copied' : 'failed');
    window.setTimeout(() => setCopyFeedback('idle'), 1800);
    return res.ok;
  }, [getActiveSvgSource, isDarkTheme]);

  const naturalSize = useMemo(() => parseSvgNaturalDimensions(svgMarkup), [svgMarkup]);

  const baseSvgWidth = useMemo(() => {
    if (!naturalSize) return null;
    if (stageInnerWidth > 0) {
      return Math.min(naturalSize.width, stageInnerWidth);
    }
    return naturalSize.width;
  }, [naturalSize, stageInnerWidth]);

  const baseSvgHeight = useMemo(() => {
    if (!naturalSize || !baseSvgWidth) return null;
    return Math.round((baseSvgWidth * naturalSize.height) / naturalSize.width);
  }, [baseSvgWidth, naturalSize]);

  const measureStageMetrics = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const computed = window.getComputedStyle(stage);
    const padX =
      (parseFloat(computed.paddingLeft) || 0) + (parseFloat(computed.paddingRight) || 0);
    const widthBase = stage.clientWidth || stage.getBoundingClientRect().width;
    const innerW = Math.max(0, widthBase - padX);
    setStageInnerWidth((prev) => (Math.abs(prev - innerW) < 1 ? prev : innerW));

    if (zoomRef.current === 1) {
      const heightBase = stage.clientHeight || stage.getBoundingClientRect().height;
      if (heightBase > 0) {
        setUnzoomedStageHeight((prev) =>
          Math.abs(prev - heightBase) < 1 ? prev : heightBase
        );
      }
    }
  }, []);

  useEffect(() => {
    if (viewMode === 'code') return;
    measureStageMetrics();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      measureStageMetrics();
    });
    observer.observe(stage);
    return () => {
      observer.disconnect();
    };
  }, [measureStageMetrics, svgMarkup, viewMode]);

  useEffect(() => {
    if (!svgMarkup) {
      setUnzoomedStageHeight(0);
    }
  }, [svgMarkup]);

  const clampPan = useCallback(
    (rawX: number, rawY: number, targetZoom = zoomRef.current): { x: number; y: number } => {
      const stage = stageRef.current;
      const wrapper = svgContainerRef.current;
      if (!stage || !wrapper) {
        return { x: Math.round(rawX), y: Math.round(rawY) };
      }

      const stageRect = stage.getBoundingClientRect();
      const stageW = stage.clientWidth || stageRect.width;
      const stageH = stage.clientHeight || stageRect.height;

      const svgEl = wrapper.querySelector('svg');
      const unscaledW =
        wrapper.offsetWidth ||
        baseSvgWidth ||
        naturalSize?.width ||
        (svgEl ? svgEl.getBoundingClientRect().width : 0);
      const unscaledH =
        wrapper.offsetHeight ||
        baseSvgHeight ||
        naturalSize?.height ||
        (svgEl ? svgEl.getBoundingClientRect().height : 0);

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
    [baseSvgHeight, baseSvgWidth, naturalSize]
  );

  const applyZoomAndPan = useCallback(
    (nextZoom: number, nextPan: { x: number; y: number }) => {
      const clampedZoom = Math.min(3, Math.max(0.35, Number(nextZoom.toFixed(2))));
      const clampedPan = clampPan(nextPan.x, nextPan.y, clampedZoom);
      zoomRef.current = clampedZoom;
      panRef.current = clampedPan;
      setZoom(clampedZoom);
      setPan(clampedPan);
    },
    [clampPan]
  );

  const handleZoomIn = useCallback(() => {
    const prevZoom = zoomRef.current;
    const nextZoom = Math.min(3, Number((prevZoom + 0.15).toFixed(2)));
    const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
    applyZoomAndPan(nextZoom, {
      x: panRef.current.x * ratio,
      y: panRef.current.y * ratio,
    });
  }, [applyZoomAndPan]);

  const handleZoomOut = useCallback(() => {
    const prevZoom = zoomRef.current;
    const nextZoom = Math.max(0.35, Number((prevZoom - 0.15).toFixed(2)));
    const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
    applyZoomAndPan(nextZoom, {
      x: panRef.current.x * ratio,
      y: panRef.current.y * ratio,
    });
  }, [applyZoomAndPan]);

  const handleResetView = useCallback(() => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Attach native non-passive wheel listener so Ctrl+Wheel prevents document scroll reliably
  useEffect(() => {
    if (viewMode === 'code') return;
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
      const nextZoom = Math.min(3, Math.max(0.35, Number((prevZoom + delta).toFixed(2))));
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

    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stage.removeEventListener('wheel', onWheel);
    };
  }, [applyZoomAndPan, viewMode]);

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
    };
  }, [detachWindowPanListeners]);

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

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.button !== 1) return;
      const target = e.target as Element | null;
      if (target?.closest('a, button, input, select, textarea')) return;

      e.preventDefault();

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
        // Ignore when pointer capture is unavailable in synthetic/test environments
      }

      attachWindowPanListeners();
    },
    [attachWindowPanListeners]
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    processPointerMoveRef.current(
      e.clientX,
      e.clientY,
      typeof e.pointerId === 'number' ? e.pointerId : undefined,
      e.nativeEvent
    );
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    processPointerUpRef.current(
      typeof e.pointerId === 'number' ? e.pointerId : undefined,
      e.nativeEvent
    );
  }, []);

  const stageMinHeight = useMemo(() => {
    if (zoom === 1 || !svgMarkup) return undefined;
    if (zoom > 1) {
      const scaledHeight = (baseSvgHeight ?? 240) * zoom + 36;
      const comfortableHeight = Math.min(520, Math.max(360, Math.round(scaledHeight)));
      return Math.max(unzoomedStageHeight || 0, comfortableHeight);
    }
    return unzoomedStageHeight > 0 ? unzoomedStageHeight : undefined;
  }, [baseSvgHeight, svgMarkup, unzoomedStageHeight, zoom]);

  const engineLabel =
    normalizedLang === 'flow'
      ? t.diagram.engineBadge.flow
      : normalizedLang === 'sequence'
        ? t.diagram.engineBadge.sequence
        : t.diagram.engineBadge.mermaid;

  const badgeText =
    detectedType && detectedType !== 'mermaid'
      ? `${engineLabel} · ${detectedType}`
      : engineLabel;

  const renderStage = (
    <div
      ref={stageRef}
      className="diagram-svg-stage"
      data-zoomed={zoom !== 1 ? 'true' : 'false'}
      onMouseDown={(e) => {
        const target = e.target as Element | null;
        if (!target?.closest('a, button, input, select, textarea')) {
          e.preventDefault();
        }
      }}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={() => {
        if (
          didDragRef.current ||
          (lastDragEndAtRef.current > 0 && Date.now() - lastDragEndAtRef.current < 400)
        ) {
          didDragRef.current = false;
          return;
        }
        if (viewMode === 'preview') switchViewMode('split');
      }}
      style={{
        cursor: isPanning ? 'grabbing' : 'grab',
        ...(stageMinHeight ? { minHeight: `${stageMinHeight}px` } : {}),
      }}
      title={languageCode === 'zh-CN' ? '拖拽平移，Ctrl+滚轮缩放，双击编辑源码' : 'Drag to pan, Ctrl+Wheel to zoom, double-click to edit'}
    >
      {svgMarkup ? (
        <div
          ref={svgContainerRef}
          className="diagram-svg-wrapper"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: isPanning ? 'none' : 'transform 100ms ease-out',
            opacity: errorMessage ? 0.55 : 1,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 'fit-content',
            maxWidth: zoom === 1 ? '100%' : 'none',
            flexShrink: zoom === 1 ? 1 : 0,
            willChange: isPanning ? 'transform' : undefined,
            ...(baseSvgWidth
              ? ({ '--diagram-svg-base-width': `${baseSvgWidth}px` } as React.CSSProperties)
              : {}),
          }}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      ) : (
        <div
          style={{
            fontSize: '12.5px',
            color: 'var(--text-muted)',
            padding: '24px 12px',
            textAlign: 'center',
          }}
        >
          {isRendering
            ? t.diagram.rendering
            : languageCode === 'zh-CN'
              ? '输入图表语法以实时渲染预览'
              : 'Enter diagram syntax to preview'}
        </div>
      )}
    </div>
  );

  const renderCodeEditor = (fullWidth = false) => (
    <div
      className="diagram-code-pane"
      style={fullWidth ? { borderRight: 'none' } : undefined}
    >
      <CodeSourceEditor
        value={localCode}
        onChange={handleCodeChange}
        languageCode={languageCode}
        textareaClassName="diagram-code-textarea"
        ariaLabel={t.diagram.codeLabel}
        placeholder={'flowchart LR\n  A[Start] --> B[End]'}
        minHeight={240}
        maxHeight={460}
        autoFocus={true}
        focusTrigger={focusTrigger}
      />
    </div>
  );

  const actionsVisible =
    isActive || selected || viewMode !== 'preview' || Boolean(errorMessage);
  const actionTabIndex = actionsVisible ? 0 : -1;

  return (
    <div
      ref={blockRef}
      className={`diagram-block${selected ? ' ProseMirror-selectednode' : ''}${
        isActive ? ' is-active' : ''
      }${actionsVisible ? ' is-actions-visible' : ''}`}
      data-diagram-language={normalizedLang}
      data-actions-visible={actionsVisible ? 'true' : 'false'}
      contentEditable={false}
      onPointerDownCapture={() => setIsActive(true)}
      onMouseDownCapture={() => setIsActive(true)}
      onClickCapture={() => setIsActive(true)}
      onFocusCapture={() => setIsActive(true)}
    >
      <div
        className="diagram-toolbar"
        aria-hidden={!actionsVisible}
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (target && !target.closest('select, input')) {
            e.preventDefault();
          }
        }}
      >
        <div className="diagram-toolbar-group">
          <span className="diagram-badge">{badgeText}</span>

          {onLanguageChange && (
            <select
              className="code-lang-select"
              value={normalizedLang}
              tabIndex={actionTabIndex}
              onChange={(e) => onLanguageChange(e.target.value)}
              aria-label="Diagram Language"
              style={{ height: '24px', fontSize: '11px' }}
            >
              <option value="mermaid">mermaid</option>
              <option value="flow">flow</option>
              <option value="sequence">sequence</option>
            </select>
          )}
        </div>

        <div className="diagram-toolbar-group diagram-toolbar-actions">
          <div className="diagram-mode-tabs" role="tablist" aria-label={t.diagram.previewLabel}>
            <button
              type="button"
              className={`diagram-mode-btn${viewMode === 'preview' ? ' active' : ''}`}
              tabIndex={actionTabIndex}
              onClick={() => switchViewMode('preview')}
              title={t.diagram.previewMode}
            >
              <Eye size={13} />
              <span>{t.diagram.previewMode}</span>
            </button>
            <button
              type="button"
              className={`diagram-mode-btn${viewMode === 'split' ? ' active' : ''}`}
              tabIndex={actionTabIndex}
              onClick={() => switchViewMode('split')}
              title={t.diagram.splitMode}
            >
              <Columns2 size={13} />
              <span>{t.diagram.splitMode}</span>
            </button>
            <button
              type="button"
              className={`diagram-mode-btn${viewMode === 'code' ? ' active' : ''}`}
              tabIndex={actionTabIndex}
              onClick={() => switchViewMode('code')}
              title={t.diagram.editMode}
            >
              <Code2 size={13} />
              <span>{t.diagram.editMode}</span>
            </button>
          </div>

          {viewMode !== 'code' && (
            <>
              <button
                type="button"
                className="diagram-mode-btn"
                tabIndex={actionTabIndex}
                onClick={handleZoomOut}
                title={t.diagram.zoomOut}
                aria-label={t.diagram.zoomOut}
              >
                <ZoomOut size={13} />
              </button>
              <button
                type="button"
                className="diagram-mode-btn"
                tabIndex={actionTabIndex}
                onClick={handleResetView}
                title={t.diagram.resetView}
                style={{ minWidth: '42px', fontVariantNumeric: 'tabular-nums' }}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="diagram-mode-btn"
                tabIndex={actionTabIndex}
                onClick={handleZoomIn}
                title={t.diagram.zoomIn}
                aria-label={t.diagram.zoomIn}
              >
                <ZoomIn size={13} />
              </button>
              <button
                type="button"
                className="diagram-mode-btn"
                tabIndex={actionTabIndex}
                onClick={handleResetView}
                title={t.diagram.resetView}
                aria-label={t.diagram.resetView}
              >
                <Maximize2 size={13} />
              </button>
            </>
          )}

          <button
            type="button"
            className="diagram-mode-btn"
            data-testid="diagram-toolbar-zoom-btn"
            tabIndex={actionTabIndex}
            onClick={() => setIsLightboxOpen(true)}
            disabled={!svgMarkup}
            title={languageCode === 'zh-CN' ? '放大查看' : 'Expand View'}
            aria-label={languageCode === 'zh-CN' ? '放大查看' : 'Expand View'}
          >
            <Expand size={13} />
            <span>{languageCode === 'zh-CN' ? '放大查看' : 'Expand'}</span>
          </button>

          <button
            type="button"
            className="diagram-mode-btn"
            tabIndex={actionTabIndex}
            onClick={handleCopyPng}
            disabled={!svgMarkup}
            title={languageCode === 'zh-CN' ? '复制 PNG' : 'Copy PNG'}
          >
            {copyFeedback === 'copied' ? <Check size={13} /> : <Copy size={13} />}
            <span>
              {copyFeedback === 'copied'
                ? languageCode === 'zh-CN'
                  ? '已复制'
                  : 'Copied'
                : languageCode === 'zh-CN'
                  ? '复制 PNG'
                  : 'Copy PNG'}
            </span>
          </button>

          <button
            type="button"
            className="diagram-mode-btn"
            tabIndex={actionTabIndex}
            onClick={handleExportSvg}
            disabled={!svgMarkup}
            title={t.diagram.exportSvg}
          >
            <Download size={13} />
            <span>SVG</span>
          </button>

          <button
            type="button"
            className="diagram-mode-btn"
            tabIndex={actionTabIndex}
            onClick={handleExportPng}
            disabled={!svgMarkup}
            title={t.diagram.exportPng}
          >
            <ImageIcon size={13} />
            <span>PNG</span>
          </button>

          {onDelete && (
            <button
              type="button"
              className="diagram-mode-btn"
              tabIndex={actionTabIndex}
              onClick={onDelete}
              title={languageCode === 'zh-CN' ? '删除图表' : 'Delete Diagram'}
              style={{ color: 'var(--danger-color)' }}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {viewMode === 'split' && (
        <div className="diagram-split-editor">
          {renderCodeEditor(false)}
          {renderStage}
        </div>
      )}

      {viewMode === 'preview' && renderStage}

      {viewMode === 'code' && renderCodeEditor(true)}

      {errorMessage && (
        <div className="diagram-error-banner" role="alert">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          <div>
            <strong>{t.diagram.renderError}: </strong>
            <span>{errorMessage}</span>
          </div>
        </div>
      )}

      <MediaLightbox
        isOpen={isLightboxOpen && Boolean(svgMarkup)}
        kind="svg"
        svgMarkup={svgMarkup}
        title={badgeText}
        fileStem={exportFileStem}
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
