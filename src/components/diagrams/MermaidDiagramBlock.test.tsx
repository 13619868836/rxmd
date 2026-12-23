import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  MermaidDiagramBlock,
  computeSmartXYChartConfig,
  hasCustomXYChartConfig,
  optimizeXYChartSvgLabels,
} from './MermaidDiagramBlock';
import { DrawCanvasBlock } from './DrawCanvasBlock';
import { MediaLightbox } from '../common/MediaLightbox';
import { MediaPreviewWindow } from '../common/MediaPreviewWindow';
import { ImageNode } from '../../extensions/ImageNode';
import { buildStandaloneHtml } from '../../services/exportService';
import { getMessages } from '../../utils/i18n';
import type {
  ElectronAPI,
  LanguageCode,
  MediaPreviewPayload,
} from '../../types/typora';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const SAMPLE_XYCHART_SVG =
  '<svg id="mermaid-xy" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 700px;" viewBox="0 0 700 500"><rect x="0" y="0" width="700" height="500" fill="#ffffff"/><text x="350" y="30">Monthly Active Docs &amp; Writing Velocity</text><a href="#demo"><text x="60" y="460">Link</text></a></svg>';

const SAMPLE_FLOW_SVG =
  '<svg id="mermaid-flow" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 552px;" viewBox="4 4 552 61"><rect x="4" y="4" width="552" height="61"/><text x="80" y="34">Start</text></svg>';

const { mockParse, mockRender } = vi.hoisted(() => ({
  mockParse: vi.fn(async () => ({ diagramType: 'xychart' })),
  mockRender: vi.fn(async () => ({ svg: SAMPLE_XYCHART_SVG })),
}));

vi.mock('mermaid', () => ({
  default: {
    registerLayoutLoaders: vi.fn(),
    initialize: vi.fn(),
    parse: mockParse,
    render: mockRender,
  },
}));

vi.mock('@mermaid-js/layout-elk', () => ({
  default: {},
}));

function dispatchPointer(
  target: EventTarget,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: {
    clientX?: number;
    clientY?: number;
    button?: number;
    pointerId?: number;
    altKey?: boolean;
    bubbles?: boolean;
  } = {}
): MouseEvent {
  const ev = new MouseEvent(type, {
    bubbles: init.bubbles ?? true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
    altKey: init.altKey ?? false,
  });
  Object.defineProperty(ev, 'pointerId', {
    value: init.pointerId ?? 1,
    configurable: true,
  });
  target.dispatchEvent(ev);
  return ev;
}

function mockStageLayout(
  stage: HTMLElement,
  wrapper: HTMLElement,
  dims: {
    stageW: number;
    stageH: number;
    wrapperW: number;
    wrapperH: number;
    stageLeft?: number;
    stageTop?: number;
  }
): void {
  const left = dims.stageLeft ?? 0;
  const top = dims.stageTop ?? 0;
  Object.defineProperty(stage, 'clientWidth', {
    value: dims.stageW,
    configurable: true,
  });
  Object.defineProperty(stage, 'clientHeight', {
    value: dims.stageH,
    configurable: true,
  });
  stage.getBoundingClientRect = () =>
    ({
      left,
      top,
      right: left + dims.stageW,
      bottom: top + dims.stageH,
      width: dims.stageW,
      height: dims.stageH,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;

  Object.defineProperty(wrapper, 'offsetWidth', {
    value: dims.wrapperW,
    configurable: true,
  });
  Object.defineProperty(wrapper, 'offsetHeight', {
    value: dims.wrapperH,
    configurable: true,
  });
}

async function flushMermaidRender(): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(220);
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('MermaidDiagramBlock zoom, pan, and drag regressions', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    mockParse.mockResolvedValue({ diagramType: 'xychart' });
    mockRender.mockResolvedValue({ svg: SAMPLE_XYCHART_SVG });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('defines non-scrolling touch/selection-safe stage rules in editor.css', () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/editor.css'),
      'utf8'
    );
    expect(css).toContain('overflow: hidden;');
    expect(css).toContain('touch-action: none;');
    expect(css).toContain('user-select: none;');
    expect(css).toContain('.diagram-svg-stage svg *');
    expect(css).toContain('.diagram-svg-stage[data-zoomed="true"] svg');
  });

  it('prevents native selection/drag on SVG text and allows anchor clicks', async () => {
    act(() => {
      root.render(
        <MermaidDiagramBlock
          code={'xychart-beta\n  bar [10, 20]'}
          language="mermaid"
          isDarkTheme={false}
          languageCode="zh-CN"
          onChange={vi.fn()}
        />
      );
    });
    await flushMermaidRender();

    const stage = container.querySelector<HTMLDivElement>('.diagram-svg-stage')!;
    const wrapper = container.querySelector<HTMLDivElement>('.diagram-svg-wrapper')!;
    const textEl = stage.querySelector('svg text')!;
    const anchorTextEl = stage.querySelector('svg a text')!;

    expect(stage.getAttribute('data-zoomed')).toBe('false');
    expect(wrapper.style.display).toBe('inline-flex');
    expect(wrapper.style.width).toBe('fit-content');

    let pointerDownEv!: MouseEvent;
    act(() => {
      pointerDownEv = dispatchPointer(textEl, 'pointerdown', {
        clientX: 120,
        clientY: 80,
        button: 0,
      });
    });
    expect(pointerDownEv.defaultPrevented).toBe(true);

    const mouseDownEv = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    textEl.dispatchEvent(mouseDownEv);
    expect(mouseDownEv.defaultPrevented).toBe(true);

    const dragStartEv = new Event('dragstart', {
      bubbles: true,
      cancelable: true,
    });
    textEl.dispatchEvent(dragStartEv);
    expect(dragStartEv.defaultPrevented).toBe(true);

    // Finish drag cleanly on window (fallback when pointer capture is unavailable)
    act(() => {
      dispatchPointer(window, 'pointerup', { clientX: 120, clientY: 80 });
    });

    // Anchor inside SVG must not be swallowed
    let linkDownEv!: MouseEvent;
    act(() => {
      linkDownEv = dispatchPointer(anchorTextEl, 'pointerdown', {
        clientX: 60,
        clientY: 460,
        button: 0,
      });
    });
    expect(linkDownEv.defaultPrevented).toBe(false);
  });

  it('pans freely in all 4 directions at 160% zoom, clamps safely, avoids accidental dblclick, and resets on 100%', async () => {
    act(() => {
      root.render(
        <MermaidDiagramBlock
          code={'xychart-beta\n  bar [42, 56, 68]'}
          language="mermaid"
          isDarkTheme={false}
          languageCode="zh-CN"
          onChange={vi.fn()}
        />
      );
    });
    await flushMermaidRender();

    const stage = container.querySelector<HTMLDivElement>('.diagram-svg-stage')!;
    const wrapper = container.querySelector<HTMLDivElement>('.diagram-svg-wrapper')!;
    mockStageLayout(stage, wrapper, {
      stageW: 740,
      stageH: 536,
      wrapperW: 700,
      wrapperH: 500,
    });

    const zoomInBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="放大视图"]'
    )!;
    // Zoom from 100% -> 115% -> 130% -> 145% -> 160%
    for (let i = 0; i < 4; i++) {
      act(() => {
        zoomInBtn.click();
      });
    }

    expect(stage.getAttribute('data-zoomed')).toBe('true');
    const resetPctBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.diagram-mode-btn')
    ).find((b) => b.textContent?.includes('160%'));
    expect(resetPctBtn).toBeDefined();

    // Simulate setPointerCapture throwing so window pointermove/pointerup fallback is exercised
    stage.setPointerCapture = () => {
      throw new Error('unsupported');
    };

    const dragDelta = (dx: number, dy: number) => {
      act(() => {
        dispatchPointer(stage.querySelector('svg text')!, 'pointerdown', {
          clientX: 300,
          clientY: 250,
          button: 0,
          pointerId: 7,
        });
      });
      act(() => {
        dispatchPointer(window, 'pointermove', {
          clientX: 300 + dx,
          clientY: 250 + dy,
          pointerId: 7,
        });
      });
      act(() => {
        dispatchPointer(window, 'pointerup', {
          clientX: 300 + dx,
          clientY: 250 + dy,
          pointerId: 7,
        });
      });
    };

    // +x (right)
    dragDelta(180, 0);
    expect(wrapper.style.transform).toBe('translate3d(180px, 0px, 0) scale(1.6)');

    // -x (left, from origin +180 - 360 = -180)
    dragDelta(-360, 0);
    expect(wrapper.style.transform).toBe('translate3d(-180px, 0px, 0) scale(1.6)');

    // +y (down)
    dragDelta(180, 140);
    expect(wrapper.style.transform).toBe('translate3d(0px, 140px, 0) scale(1.6)');

    // -y (up, from +140 - 280 = -140)
    dragDelta(0, -280);
    expect(wrapper.style.transform).toBe('translate3d(0px, -140px, 0) scale(1.6)');

    // Clamping bounds:
    // stageW=740, scaledW=700*1.6=1120 => maxPanX = (740+1120)/2 - 80 = 850
    // stageH=536, scaledH=500*1.6=800 => maxPanY = (536+800)/2 - 80 = 588
    dragDelta(3000, 3000);
    expect(wrapper.style.transform).toBe('translate3d(850px, 588px, 0) scale(1.6)');

    dragDelta(-5000, -5000);
    expect(wrapper.style.transform).toBe('translate3d(-850px, -588px, 0) scale(1.6)');

    // Double-click immediately after drag must NOT toggle split mode
    act(() => {
      stage.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true })
      );
    });
    expect(container.querySelector('.diagram-code-textarea')).toBeNull();

    // Clicking 100% / reset restores zoom=1, pan=(0,0), data-zoomed="false"
    act(() => {
      resetPctBtn!.click();
    });
    expect(stage.getAttribute('data-zoomed')).toBe('false');
    expect(wrapper.style.transform).toBe('translate3d(0px, 0px, 0) scale(1)');
    expect(stage.style.minHeight).toBe('');

    // Genuine double-click after cooldown toggles split mode
    act(() => {
      vi.advanceTimersByTime(500);
      dispatchPointer(stage, 'pointerdown', { clientX: 200, clientY: 200 });
      dispatchPointer(window, 'pointerup', { clientX: 200, clientY: 200 });
      stage.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true })
      );
    });
    expect(container.querySelector('.diagram-code-textarea')).not.toBeNull();
  });

  it('maintains comfortable zoomed minHeight for short diagrams and resets on Reset click', async () => {
    mockRender.mockResolvedValue({ svg: SAMPLE_FLOW_SVG });
    act(() => {
      root.render(
        <MermaidDiagramBlock
          code={'flowchart LR\n  A --> B'}
          language="mermaid"
          isDarkTheme={false}
          languageCode="en-US"
          onChange={vi.fn()}
        />
      );
    });
    await flushMermaidRender();

    const stage = container.querySelector<HTMLDivElement>('.diagram-svg-stage')!;
    const wrapper = container.querySelector<HTMLDivElement>('.diagram-svg-wrapper')!;
    mockStageLayout(stage, wrapper, {
      stageW: 740,
      stageH: 240,
      wrapperW: 552,
      wrapperH: 61,
    });

    const zoomInBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Zoom In"]'
    )!;
    for (let i = 0; i < 4; i++) {
      act(() => {
        zoomInBtn.click();
      });
    }

    const minH = parseInt(stage.style.minHeight, 10);
    expect(minH).toBeGreaterThanOrEqual(320);
    expect(minH).toBeLessThanOrEqual(520);

    const resetBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset View"]'
    )!;
    act(() => {
      resetBtn.click();
    });
    expect(stage.style.minHeight).toBe('');
  });

  it('uses non-passive wheel listener for Ctrl+Wheel zoom toward cursor without blocking normal scroll', async () => {
    act(() => {
      root.render(
        <MermaidDiagramBlock
          code={'xychart-beta\n  bar [10, 20]'}
          language="mermaid"
          isDarkTheme={false}
          languageCode="en-US"
          onChange={vi.fn()}
        />
      );
    });
    await flushMermaidRender();

    const stage = container.querySelector<HTMLDivElement>('.diagram-svg-stage')!;
    const wrapper = container.querySelector<HTMLDivElement>('.diagram-svg-wrapper')!;
    mockStageLayout(stage, wrapper, {
      stageW: 740,
      stageH: 536,
      wrapperW: 700,
      wrapperH: 500,
      stageLeft: 0,
      stageTop: 0,
    });

    // Normal wheel without Ctrl/Meta must NOT call preventDefault
    const normalWheel = new WheelEvent('wheel', {
      deltaY: -120,
      ctrlKey: false,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      stage.dispatchEvent(normalWheel);
    });
    expect(normalWheel.defaultPrevented).toBe(false);
    expect(wrapper.style.transform).toBe('translate3d(0px, 0px, 0) scale(1)');

    // Ctrl+Wheel zooms toward cursor at (170, 118) — left-top of stage center (370, 268)
    // dxFromCenter = 170 - 370 = -200, dyFromCenter = 118 - 268 = -150
    // nextZoom = 1.1 => nextPanX = -200 - 1.1*(-200) = +20, nextPanY = -150 - 1.1*(-150) = +15
    const ctrlWheel = new WheelEvent('wheel', {
      deltaY: -120,
      ctrlKey: true,
      clientX: 170,
      clientY: 118,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      stage.dispatchEvent(ctrlWheel);
    });
    expect(ctrlWheel.defaultPrevented).toBe(true);
    expect(wrapper.style.transform).toBe('translate3d(20px, 15px, 0) scale(1.1)');
  });
});

describe('DrawCanvasBlock drag, panning, and wheel zoom safety', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('prevents native selection/drag and supports Alt+drag, middle-click, Space+drag, and non-passive Ctrl+Wheel', () => {
    const initialJson = JSON.stringify({
      version: 1,
      width: 760,
      height: 360,
      elements: [
        {
          id: 'rect-1',
          type: 'rect',
          x: 80,
          y: 80,
          width: 120,
          height: 60,
          text: 'Box',
          stroke: '#1e293b',
          fill: '#eff6ff',
          strokeWidth: 2,
          roughStyle: false,
        },
      ],
    });

    act(() => {
      root.render(
        <DrawCanvasBlock
          code={initialJson}
          isDarkTheme={false}
          languageCode="en-US"
          onChange={vi.fn()}
        />
      );
    });

    const stage = container.querySelector<HTMLDivElement>('.draw-canvas-stage')!;
    const svg = stage.querySelector<SVGSVGElement>('svg')!;
    const worldGroup = svg.querySelector<SVGGElement>('[data-world-group="true"]')!;
    const block = container.querySelector<HTMLDivElement>('.draw-block')!;

    const dragEv = new Event('dragstart', { bubbles: true, cancelable: true });
    svg.dispatchEvent(dragEv);
    expect(dragEv.defaultPrevented).toBe(true);

    // Alt+drag panning
    let altDown!: MouseEvent;
    act(() => {
      altDown = dispatchPointer(svg, 'pointerdown', {
        clientX: 100,
        clientY: 100,
        button: 0,
        altKey: true,
      });
    });
    expect(altDown.defaultPrevented).toBe(true);
    act(() => {
      dispatchPointer(window, 'pointermove', { clientX: 160, clientY: 130 });
      dispatchPointer(window, 'pointerup', { clientX: 160, clientY: 130 });
    });
    expect(worldGroup.getAttribute('transform')).toBe('translate(60, 30) scale(1)');

    // Space+drag panning
    act(() => {
      block.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })
      );
    });
    act(() => {
      dispatchPointer(svg, 'pointerdown', { clientX: 200, clientY: 200, button: 0 });
    });
    act(() => {
      dispatchPointer(window, 'pointermove', { clientX: 240, clientY: 180 });
      dispatchPointer(window, 'pointerup', { clientX: 240, clientY: 180 });
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
    });
    expect(worldGroup.getAttribute('transform')).toBe('translate(100, 10) scale(1)');

    // Non-passive Ctrl+Wheel zoom
    const ctrlWheel = new WheelEvent('wheel', {
      deltaY: -120,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      stage.dispatchEvent(ctrlWheel);
    });
    expect(ctrlWheel.defaultPrevented).toBe(true);
    expect(worldGroup.getAttribute('transform')).toBe('translate(100, 10) scale(1.1)');
  });
});

function TestImageEditorHarness({
  src,
  alt = 'Architecture photo',
  languageCode = 'zh-CN',
  documentPath = null,
}: {
  src: string;
  alt?: string;
  languageCode?: LanguageCode;
  documentPath?: string | null;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      ImageNode.configure({
        languageCode,
        documentPath,
      }),
    ],
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'image',
              attrs: {
                src,
                alt,
              },
            },
          ],
        },
      ],
    },
  });

  return <EditorContent editor={editor} />;
}

describe('Floating MediaLightbox integration for Mermaid, DrawCanvas, and ImageNode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    mockParse.mockResolvedValue({ diagramType: 'xychart' });
    mockRender.mockResolvedValue({ svg: SAMPLE_XYCHART_SVG });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete (window as { electronAPI?: unknown }).electronAPI;
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('defines portal lightbox and image hover zoom CSS rules in app.css', () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/app.css'),
      'utf8'
    );
    expect(css).toContain('.media-lightbox-backdrop');
    expect(css).toContain('.media-lightbox-stage');
    expect(css).toContain('overflow: hidden;');
    expect(css).toContain('touch-action: none;');
    expect(css).toContain('user-select: none;');
    expect(css).not.toContain('.diagram-hover-zoom-btn');
    expect(css).toContain('.typora-image-zoom-btn');
  });

  it('opens MediaLightbox from MermaidDiagramBlock top toolbar button (without bottom-right hover button), auto-fits, pans 4 ways, wheel-zooms, and closes on Escape / close button', async () => {
    act(() => {
      root.render(
        <MermaidDiagramBlock
          code={'xychart-beta\n  bar [10, 20, 30]'}
          language="mermaid"
          isDarkTheme={false}
          languageCode="zh-CN"
          onChange={vi.fn()}
        />
      );
    });
    await flushMermaidRender();

    expect(
      container.querySelector('[data-testid="diagram-hover-zoom-btn"]')
    ).toBeNull();

    const toolbarBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="diagram-toolbar-zoom-btn"]'
    )!;
    expect(toolbarBtn).not.toBeNull();

    act(() => {
      toolbarBtn.click();
    });

    const backdrop = document.body.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-backdrop"]'
    )!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.parentElement).toBe(document.body);
    expect(backdrop.querySelector('svg text')?.textContent).toContain(
      'Monthly Active Docs'
    );
    expect(backdrop.querySelector('[data-testid="lightbox-copy-png"]')).not.toBeNull();
    expect(backdrop.querySelector('[data-testid="lightbox-export-svg"]')).not.toBeNull();
    expect(backdrop.querySelector('[data-testid="lightbox-export-png"]')).not.toBeNull();

    const lbStage = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-stage"]'
    )!;
    const lbContent = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-content"]'
    )!;

    // Mock generous 88vw x 80vh stage layout to verify auto-fit scaling (700x500 -> 1.2x in 1100x648)
    mockStageLayout(lbStage, lbContent, {
      stageW: 1100,
      stageH: 648,
      wrapperW: 700,
      wrapperH: 500,
      stageLeft: 0,
      stageTop: 0,
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    const readout = backdrop.querySelector<HTMLSpanElement>(
      '[data-testid="lightbox-zoom-readout"]'
    )!;
    expect(readout.textContent).toBe('120%');
    expect(lbContent.style.transform).toBe('translate3d(0px, 0px, 0) scale(1.2)');

    // Zoom In (+15% -> 135%) and Zoom Out (-15% -> 120%)
    const zoomInBtn = backdrop.querySelector<HTMLButtonElement>(
      '[data-testid="lightbox-zoom-in"]'
    )!;
    const zoomOutBtn = backdrop.querySelector<HTMLButtonElement>(
      '[data-testid="lightbox-zoom-out"]'
    )!;
    act(() => {
      zoomInBtn.click();
    });
    expect(readout.textContent).toBe('135%');
    act(() => {
      zoomOutBtn.click();
    });
    expect(readout.textContent).toBe('120%');

    // Switch to 100% actual size and zoom up to 160% for panning test
    const actualBtn = backdrop.querySelector<HTMLButtonElement>(
      '[data-testid="lightbox-zoom-100"]'
    )!;
    act(() => {
      actualBtn.click();
    });
    expect(readout.textContent).toBe('100%');

    for (let i = 0; i < 4; i++) {
      act(() => {
        zoomInBtn.click();
      });
    }
    expect(readout.textContent).toBe('160%');

    // Drag to pan in all 4 directions
    const dragLb = (dx: number, dy: number) => {
      act(() => {
        dispatchPointer(lbStage.querySelector('svg text')!, 'pointerdown', {
          clientX: 400,
          clientY: 300,
          button: 0,
          pointerId: 11,
        });
      });
      act(() => {
        dispatchPointer(window, 'pointermove', {
          clientX: 400 + dx,
          clientY: 300 + dy,
          pointerId: 11,
        });
      });
      act(() => {
        dispatchPointer(window, 'pointerup', {
          clientX: 400 + dx,
          clientY: 300 + dy,
          pointerId: 11,
        });
      });
    };

    dragLb(150, 0);
    expect(lbContent.style.transform).toBe('translate3d(150px, 0px, 0) scale(1.6)');
    dragLb(-300, 0);
    expect(lbContent.style.transform).toBe('translate3d(-150px, 0px, 0) scale(1.6)');
    dragLb(150, 120);
    expect(lbContent.style.transform).toBe('translate3d(0px, 120px, 0) scale(1.6)');
    dragLb(0, -240);
    expect(lbContent.style.transform).toBe('translate3d(0px, -120px, 0) scale(1.6)');

    // Reset Fit restores 120% and (0, 0)
    const fitBtn = backdrop.querySelector<HTMLButtonElement>(
      '[data-testid="lightbox-zoom-fit"]'
    )!;
    act(() => {
      fitBtn.click();
    });
    expect(readout.textContent).toBe('120%');
    expect(lbContent.style.transform).toBe('translate3d(0px, 0px, 0) scale(1.2)');

    // Direct native wheel zoom (without Ctrl) centered at cursor (250, 174):
    // Reset to 100% first so exact cursor math is clean:
    // stage center=(550, 324), dx=250-550=-300, dy=174-324=-150
    // 1.0 -> 1.1 => nextPanX = -300 - 1.1*(-300) = +30, nextPanY = -150 - 1.1*(-150) = +15
    act(() => {
      actualBtn.click();
    });
    const directWheel = new WheelEvent('wheel', {
      deltaY: -120,
      ctrlKey: false,
      clientX: 250,
      clientY: 174,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      lbStage.dispatchEvent(directWheel);
    });
    expect(directWheel.defaultPrevented).toBe(true);
    expect(readout.textContent).toBe('110%');
    expect(lbContent.style.transform).toBe('translate3d(30px, 15px, 0) scale(1.1)');

    // Escape closes portal cleanly
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(document.body.querySelector('[data-testid="media-lightbox-backdrop"]')).toBeNull();

    // Close button closes cleanly
    act(() => {
      backdrop
        .querySelector<HTMLButtonElement>('[data-testid="lightbox-close-btn"]')!
        .click();
    });
    expect(document.body.querySelector('[data-testid="media-lightbox-backdrop"]')).toBeNull();
  });

  it('opens MediaLightbox with cleanly serialized SVG from DrawCanvasBlock top toolbar button (without bottom-right hover button)', () => {
    const initialJson = JSON.stringify({
      version: 1,
      width: 760,
      height: 360,
      elements: [
        {
          id: 'box-1',
          type: 'rect',
          x: 60,
          y: 70,
          width: 140,
          height: 80,
          text: 'Service Node',
          stroke: '#1e293b',
          fill: '#eff6ff',
          strokeWidth: 2,
          roughStyle: false,
        },
      ],
    });

    act(() => {
      root.render(
        <DrawCanvasBlock
          code={initialJson}
          isDarkTheme={true}
          languageCode="en-US"
          onChange={vi.fn()}
        />
      );
    });

    // Click element to show selection chrome, then pan slightly to verify lightbox resets chrome & transform
    const boxGroup = container.querySelector<SVGGElement>('[data-element-id="box-1"]')!;
    act(() => {
      dispatchPointer(boxGroup, 'pointerdown', { clientX: 80, clientY: 90, button: 0 });
      dispatchPointer(window, 'pointerup', { clientX: 80, clientY: 90 });
    });
    expect(container.querySelector('[data-editor-chrome="true"]')).not.toBeNull();
    expect(
      container.querySelector('[data-testid="draw-hover-zoom-btn"]')
    ).toBeNull();

    const toolbarZoomBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="draw-toolbar-zoom-btn"]'
    )!;
    act(() => {
      toolbarZoomBtn.click();
    });

    const backdrop = document.body.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-backdrop"]'
    )!;
    expect(backdrop).not.toBeNull();
    const lbSvg = backdrop.querySelector<SVGSVGElement>(
      '.media-lightbox-svg-wrapper svg'
    )!;
    expect(lbSvg).not.toBeNull();
    expect(lbSvg.getAttribute('xmlns')).toBe('http://www.w3.org/2000/svg');
    expect(lbSvg.textContent).toContain('Service Node');
    expect(lbSvg.querySelector('[data-editor-chrome="true"]')).toBeNull();
    expect(
      lbSvg.querySelector('[data-world-group="true"]')?.getAttribute('transform')
    ).toBe('translate(0, 0) scale(1)');

    // Backdrop click closes lightbox
    act(() => {
      backdrop.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      );
    });
    expect(document.body.querySelector('[data-testid="media-lightbox-backdrop"]')).toBeNull();

    // Toolbar zoom button opens again and Escape closes it
    act(() => {
      toolbarZoomBtn.click();
    });
    expect(
      document.body.querySelector('[data-testid="media-lightbox-backdrop"]')
    ).not.toBeNull();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(document.body.querySelector('[data-testid="media-lightbox-backdrop"]')).toBeNull();
  });

  it('opens MediaLightbox from ImageNode hover button, toolbar Expand button, and double-click with resolvedSrc', async () => {
    (window as { electronAPI?: unknown }).electronAPI = {};

    await act(async () => {
      root.render(
        <TestImageEditorHarness
          src="./assets/diagram.png"
          alt="System Snapshot"
          languageCode="zh-CN"
          documentPath={'E:\\notes\\guide.md'}
        />
      );
      await Promise.resolve();
    });

    const expectedResolvedSrc =
      'typora-local://local?src=.%2Fassets%2Fdiagram.png&base=E%3A%5Cnotes%5Cguide.md';

    const img = container.querySelector<HTMLImageElement>('img.typora-image')!;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe(expectedResolvedSrc);

    // 1. Hover quick-zoom button
    const hoverBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="image-hover-zoom-btn"]'
    )!;
    expect(hoverBtn).not.toBeNull();
    act(() => {
      hoverBtn.click();
    });

    let backdrop = document.body.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-backdrop"]'
    )!;
    expect(backdrop).not.toBeNull();
    const lbImg = backdrop.querySelector<HTMLImageElement>('img.media-lightbox-image')!;
    expect(lbImg.getAttribute('src')).toBe(expectedResolvedSrc);
    expect(lbImg.getAttribute('alt')).toBe('System Snapshot');

    // Simulate natural image dimensions loaded + stage layout -> auto-fit
    const lbStage = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-stage"]'
    )!;
    const lbContent = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-content"]'
    )!;
    mockStageLayout(lbStage, lbContent, {
      stageW: 1048,
      stageH: 648,
      wrapperW: 2000,
      wrapperH: 1200,
    });
    Object.defineProperty(lbImg, 'naturalWidth', { value: 2000, configurable: true });
    Object.defineProperty(lbImg, 'naturalHeight', { value: 1200, configurable: true });
    act(() => {
      lbImg.dispatchEvent(new Event('load'));
      window.dispatchEvent(new Event('resize'));
    });
    expect(
      backdrop.querySelector('[data-testid="lightbox-zoom-readout"]')?.textContent
    ).toBe('50%');

    // Zoom in and pan in lightbox
    act(() => {
      backdrop
        .querySelector<HTMLButtonElement>('[data-testid="lightbox-zoom-100"]')!
        .click();
    });
    expect(lbContent.style.transform).toBe('translate3d(0px, 0px, 0) scale(1)');
    act(() => {
      dispatchPointer(lbImg, 'pointerdown', { clientX: 200, clientY: 200, pointerId: 4 });
      dispatchPointer(window, 'pointermove', { clientX: 280, clientY: 240, pointerId: 4 });
      dispatchPointer(window, 'pointerup', { clientX: 280, clientY: 240, pointerId: 4 });
    });
    expect(lbContent.style.transform).toBe('translate3d(80px, 40px, 0) scale(1)');

    // Close via close button
    act(() => {
      backdrop
        .querySelector<HTMLButtonElement>('[data-testid="lightbox-close-btn"]')!
        .click();
    });
    expect(document.body.querySelector('[data-testid="media-lightbox-backdrop"]')).toBeNull();

    // 2. Select image -> click toolbar Expand button
    await act(async () => {
      img.click();
      await Promise.resolve();
    });
    const toolbarZoomBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="image-toolbar-zoom-btn"]'
    )!;
    expect(toolbarZoomBtn).not.toBeNull();
    act(() => {
      toolbarZoomBtn.click();
    });
    expect(
      document.body.querySelector('[data-testid="media-lightbox-backdrop"]')
    ).not.toBeNull();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(document.body.querySelector('[data-testid="media-lightbox-backdrop"]')).toBeNull();

    // 3. Double-clicking image opens MediaLightbox
    act(() => {
      img.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true })
      );
    });
    backdrop = document.body.querySelector<HTMLDivElement>(
      '[data-testid="media-lightbox-backdrop"]'
    )!;
    expect(backdrop).not.toBeNull();
    expect(
      backdrop.querySelector<HTMLImageElement>('img.media-lightbox-image')?.getAttribute('src')
    ).toBe(expectedResolvedSrc);

    // Export sanitizer strips hover zoom buttons cleanly
    const exportedHtml = buildStandaloneHtml({
      title: 'Export Test',
      theme: 'github',
      bodyHtml:
        '<p><span class="typora-image-wrapper"><img src="https://example.com/a.png" /><button class="typora-image-zoom-btn" data-export-ignore="true">Expand</button></span></p><div class="diagram-block"><div class="diagram-svg-stage"><svg></svg><button class="diagram-hover-zoom-btn">Expand</button></div></div>',
    });
    expect(exportedHtml).not.toContain('typora-image-zoom-btn');
    expect(exportedHtml).not.toContain('diagram-hover-zoom-btn');
  });
});

describe('xychart-beta dense x-axis overlap optimization', () => {
  it('widens chart and rotates dense x-axis labels while keeping short charts and horizontal charts default', () => {
    const denseChart = `xychart-beta
    title "5分钟周期内写入请求、实际下发与队列积压走势"
    x-axis ["09:20", "09:40", "10:00", "10:30", "11:00", "11:20", "11:40", "12:00", "12:20", "12:40", "12:50", "13:00", "13:10", "13:20", "13:30", "13:40", "13:50", "14:00"]
    y-axis "任务数 (每10秒)" 0 --> 280000
    line "totalAdded(新增写)" [1, 2, 3]
    bar "queueSize(积压)" [0, 0, 1]`;

    const denseCfg = computeSmartXYChartConfig(denseChart);
    expect(denseCfg.width).toBeGreaterThanOrEqual(960);
    expect(denseCfg.xAxis.labelRotation).toBe(-45);
    expect(denseCfg.xAxis.labelFontSize).toBeLessThanOrEqual(12);

    const shortChart = `xychart-beta
    x-axis ["Q1", "Q2", "Q3", "Q4"]
    bar [10, 20, 30, 40]`;
    const shortCfg = computeSmartXYChartConfig(shortChart);
    expect(shortCfg.width).toBe(700);
    expect(shortCfg.xAxis.labelRotation).toBe(0);

    const horizontalChart = `xychart-beta horizontal
    x-axis ["09:20", "09:40", "10:00", "10:30", "11:00", "11:20", "11:40", "12:00", "12:20", "12:40"]
    bar [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]`;
    const horizontalCfg = computeSmartXYChartConfig(horizontalChart);
    expect(horizontalCfg.xAxis.labelRotation).toBe(0);

    expect(
      hasCustomXYChartConfig(`%%{init: {'xyChart': {'width': 900}}}%%\n${denseChart}`)
    ).toBe(true);
    expect(
      hasCustomXYChartConfig(`---\nconfig:\n  xyChart:\n    width: 900\n---\n${denseChart}`)
    ).toBe(true);
    expect(hasCustomXYChartConfig(denseChart)).toBe(false);
  });

  it('thins colliding SVG bottom-axis labels when spacing is tighter than label size and keeps non-colliding labels intact', () => {
    // 18 labels rotated -45deg at 44px step -> 44*sin(45)=31px >= 17.4px => all 18 preserved
    const spacedLabels = Array.from({ length: 18 }, (_, i) => {
      const x = 50 + i * 44;
      return `<text x="0" y="0" font-size="12" transform="translate(${x}, 495) rotate(-45)">09:${String(i).padStart(2, '0')}</text>`;
    }).join('');
    const spacedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 540"><g class="bottom-axis"><g class="label">${spacedLabels}</g></g></svg>`;
    expect(optimizeXYChartSvgLabels(spacedSvg)).toBe(spacedSvg);

    // 40 crowded flat labels at 18px step with 39px width -> automatically thins with stride=3
    const crowdedLabels = Array.from({ length: 40 }, (_, i) => {
      const x = 40 + i * 18;
      return `<text x="0" y="0" font-size="12" transform="translate(${x}, 480) rotate(0)">10:${String(i).padStart(2, '0')}</text>`;
    }).join('');
    const crowdedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><g class="bottom-axis"><g class="label">${crowdedLabels}</g></g></svg>`;
    const optimized = optimizeXYChartSvgLabels(crowdedSvg);
    const doc = new DOMParser().parseFromString(optimized, 'image/svg+xml');
    const keptTexts = Array.from(doc.querySelectorAll('g.bottom-axis g.label text')).map(
      (n) => n.textContent
    );
    expect(keptTexts.length).toBeLessThan(20);
    expect(keptTexts[0]).toBe('10:00');
    expect(keptTexts[1]).toBe('10:03');
  });
});

describe('CodeSourceEditor & diagram source caret tracking', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    mockParse.mockResolvedValue({ diagramType: 'flowchart' });
    mockRender.mockResolvedValue({ svg: SAMPLE_FLOW_SVG });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('auto-focuses diagram source textarea when entering split/code modes and tracks live cursor line/col', async () => {
    act(() => {
      root.render(
        <MermaidDiagramBlock
          code={'flowchart LR\n  A --> B'}
          language="mermaid"
          isDarkTheme={false}
          languageCode="zh-CN"
          onChange={vi.fn()}
        />
      );
    });
    await flushMermaidRender();

    expect(container.querySelector('.diagram-code-textarea')).toBeNull();

    const modeButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.diagram-mode-tabs .diagram-mode-btn')
    );
    const splitBtn = modeButtons.find((b) => b.textContent?.includes('分栏编辑'))!;
    const codeBtn = modeButtons.find((b) => b.textContent?.includes('编辑源码'))!;

    // Toolbar buttons prevent mousedown focus-steal
    const toolbarMouseDown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    splitBtn.dispatchEvent(toolbarMouseDown);
    expect(toolbarMouseDown.defaultPrevented).toBe(true);

    // Click Split View -> textarea mounts, focuses after rAF, and tracks line/col
    act(() => {
      splitBtn.click();
    });
    act(() => {
      vi.advanceTimersByTime(32);
    });

    const textarea = container.querySelector<HTMLTextAreaElement>('.diagram-code-textarea')!;
    expect(textarea).not.toBeNull();
    expect(document.activeElement).toBe(textarea);
    expect(container.querySelector('.code-source-editor')?.classList.contains('is-focused')).toBe(
      true
    );

    // Move caret to line 2, column 5 ("flowchart LR\n  A ") -> offset 17
    act(() => {
      textarea.setSelectionRange(17, 17);
      textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }));
    });
    expect(container.querySelector('.code-source-cursor-readout')?.textContent).toBe(
      '第 2 行 · 第 5 列'
    );
    expect(
      container.querySelector('.code-source-mirror-line.active')?.getAttribute('data-line-num')
    ).toBe('2');

    // Switch to Code-only mode -> stage unmounts and textarea remains focused
    act(() => {
      codeBtn.click();
    });
    act(() => {
      vi.advanceTimersByTime(32);
    });
    expect(container.querySelector('.diagram-svg-stage')).toBeNull();
    const codeOnlyTextarea = container.querySelector<HTMLTextAreaElement>('.diagram-code-textarea')!;
    expect(document.activeElement).toBe(codeOnlyTextarea);
  });

  it('reveals entire MermaidDiagramBlock and DrawCanvasBlock toolbars (left badge/select and right actions) only after click and hides them on outside click', async () => {
    const outsideBtn = document.createElement('button');
    outsideBtn.textContent = 'Outside';
    document.body.appendChild(outsideBtn);

    try {
      const editorCss = fs
        .readFileSync(path.resolve(process.cwd(), 'src/styles/editor.css'), 'utf8')
        .replace(/\r\n/g, '\n');
      expect(editorCss).toContain(
        '.diagram-block:not(.is-active):not(.is-actions-visible):not(.ProseMirror-selectednode) .diagram-toolbar,\n.draw-block:not(.is-active):not(.is-actions-visible):not(.ProseMirror-selectednode) .draw-toolbar {\n  display: none;\n}'
      );
      expect(editorCss).not.toContain('.diagram-block:hover .diagram-toolbar');
      expect(editorCss).not.toContain('.draw-block:hover .draw-toolbar');

      // 1. MermaidDiagramBlock in preview mode
      act(() => {
        root.render(
          <MermaidDiagramBlock
            code={'stateDiagram-v2\n  [*] --> Init'}
            language="mermaid"
            isDarkTheme={false}
            languageCode="zh-CN"
            onChange={vi.fn()}
            onLanguageChange={vi.fn()}
          />
        );
      });
      await flushMermaidRender();

      const block = container.querySelector<HTMLDivElement>('.diagram-block')!;
      const toolbar = block.querySelector<HTMLDivElement>('.diagram-toolbar')!;
      const langSelect = toolbar.querySelector<HTMLSelectElement>('select.code-lang-select')!;
      const actions = toolbar.querySelector<HTMLDivElement>('.diagram-toolbar-actions')!;
      const stage = block.querySelector<HTMLDivElement>('.diagram-svg-stage')!;
      const firstActionBtn = actions.querySelector<HTMLButtonElement>('button')!;

      expect(block.classList.contains('is-active')).toBe(false);
      expect(block.getAttribute('data-actions-visible')).toBe('false');
      expect(toolbar.getAttribute('aria-hidden')).toBe('true');
      expect(langSelect.getAttribute('tabindex')).toBe('-1');
      expect(firstActionBtn.getAttribute('tabindex')).toBe('-1');

      // Hovering does NOT show toolbar
      act(() => {
        block.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        block.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      });
      expect(block.getAttribute('data-actions-visible')).toBe('false');
      expect(toolbar.getAttribute('aria-hidden')).toBe('true');

      // Clicking diagram stage activates entire toolbar (both top-left badge/select and top-right actions)
      act(() => {
        dispatchPointer(stage, 'pointerdown', { clientX: 50, clientY: 50, button: 0 });
        dispatchPointer(window, 'pointerup', { clientX: 50, clientY: 50 });
        stage.click();
      });
      expect(block.classList.contains('is-active')).toBe(true);
      expect(block.getAttribute('data-actions-visible')).toBe('true');
      expect(toolbar.getAttribute('aria-hidden')).toBe('false');
      expect(langSelect.getAttribute('tabindex')).toBe('0');
      expect(firstActionBtn.getAttribute('tabindex')).toBe('0');

      // Clicking outside hides entire toolbar again
      act(() => {
        outsideBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      });
      expect(block.classList.contains('is-active')).toBe(false);
      expect(block.getAttribute('data-actions-visible')).toBe('false');
      expect(toolbar.getAttribute('aria-hidden')).toBe('true');
      expect(langSelect.getAttribute('tabindex')).toBe('-1');

      // 2. DrawCanvasBlock
      const drawJson = JSON.stringify({
        version: 1,
        width: 760,
        height: 360,
        elements: [],
      });
      act(() => {
        root.render(
          <DrawCanvasBlock
            code={drawJson}
            isDarkTheme={false}
            languageCode="zh-CN"
            onChange={vi.fn()}
          />
        );
      });

      const drawBlock = container.querySelector<HTMLDivElement>('.draw-block')!;
      const drawToolbar = drawBlock.querySelector<HTMLDivElement>('.draw-toolbar')!;
      const drawActions = drawToolbar.querySelector<HTMLDivElement>('.draw-toolbar-actions')!;
      const drawStage = drawBlock.querySelector<HTMLDivElement>('.draw-canvas-stage')!;
      const firstDrawBtn = drawActions.querySelector<HTMLButtonElement>('button')!;

      expect(drawBlock.getAttribute('data-actions-visible')).toBe('false');
      expect(drawToolbar.getAttribute('aria-hidden')).toBe('true');
      expect(firstDrawBtn.getAttribute('tabindex')).toBe('-1');

      act(() => {
        drawStage.click();
      });
      expect(drawBlock.classList.contains('is-active')).toBe(true);
      expect(drawBlock.getAttribute('data-actions-visible')).toBe('true');
      expect(drawToolbar.getAttribute('aria-hidden')).toBe('false');
      expect(firstDrawBtn.getAttribute('tabindex')).toBe('0');

      act(() => {
        outsideBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      });
      expect(drawBlock.classList.contains('is-active')).toBe(false);
      expect(drawBlock.getAttribute('data-actions-visible')).toBe('false');
      expect(drawToolbar.getAttribute('aria-hidden')).toBe('true');
    } finally {
      outsideBtn.remove();
    }
  });

  it('commits DrawCanvasBlock new text labels as a single undo step and discards canceled new labels on Escape', () => {
    const emptyJson = JSON.stringify({
      version: 1,
      width: 760,
      height: 360,
      elements: [],
    });
    const onChange = vi.fn();
    const msg = getMessages('en-US');

    act(() => {
      root.render(
        <DrawCanvasBlock
          code={emptyJson}
          isDarkTheme={false}
          languageCode="en-US"
          onChange={onChange}
        />
      );
    });

    const stage = container.querySelector<HTMLDivElement>('.draw-canvas-stage')!;
    const svg = stage.querySelector<SVGSVGElement>('svg')!;
    const textToolBtn = container.querySelector<HTMLButtonElement>(
      `button[title="${msg.draw.tools.text}"]`
    )!;
    const undoBtn = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${msg.draw.actions.undo}"]`
    )!;
    expect(textToolBtn).not.toBeNull();
    expect(undoBtn.disabled).toBe(true);

    // 1. Place text element and edit label, then commit via Enter -> single Undo reverts everything
    act(() => {
      textToolBtn.click();
    });
    act(() => {
      dispatchPointer(svg, 'pointerdown', { clientX: 120, clientY: 80, button: 0 });
    });

    let textarea = container.querySelector<HTMLTextAreaElement>('textarea.draw-text-overlay')!;
    expect(textarea).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(textarea, 'Gateway Node');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      );
    });

    expect(container.querySelector('textarea.draw-text-overlay')).toBeNull();
    const latestAfterCommit = JSON.parse(
      onChange.mock.calls[onChange.mock.calls.length - 1][0] as string
    );
    expect(latestAfterCommit.elements).toHaveLength(1);
    expect(latestAfterCommit.elements[0].text).toBe('Gateway Node');
    expect(undoBtn.disabled).toBe(false);

    // One undo click must completely remove the newly placed+edited text label
    act(() => {
      undoBtn.click();
    });
    const latestAfterUndo = JSON.parse(
      onChange.mock.calls[onChange.mock.calls.length - 1][0] as string
    );
    expect(latestAfterUndo.elements).toHaveLength(0);
    expect(undoBtn.disabled).toBe(true);

    // 2. Place text element and press Escape -> placeholder is discarded with zero history pollution
    act(() => {
      textToolBtn.click();
    });
    act(() => {
      dispatchPointer(svg, 'pointerdown', { clientX: 200, clientY: 140, button: 0 });
    });
    textarea = container.querySelector<HTMLTextAreaElement>('textarea.draw-text-overlay')!;
    expect(textarea).not.toBeNull();
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });

    expect(container.querySelector('textarea.draw-text-overlay')).toBeNull();
    const latestAfterEsc = JSON.parse(
      onChange.mock.calls[onChange.mock.calls.length - 1][0] as string
    );
    expect(latestAfterEsc.elements).toHaveLength(0);
    expect(undoBtn.disabled).toBe(true);
  });

  it('restores focus to previous trigger button or ProseMirror fallback when MediaLightbox closes', () => {
    const proseMirror = document.createElement('div');
    proseMirror.className = 'ProseMirror';
    proseMirror.tabIndex = 0;
    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.textContent = 'Zoom';
    document.body.append(proseMirror, triggerBtn);

    try {
      const onClose = vi.fn();
      triggerBtn.focus();
      expect(document.activeElement).toBe(triggerBtn);

      act(() => {
        root.render(
          <MediaLightbox
            isOpen={true}
            kind="svg"
            title="Diagram"
            svgMarkup={SAMPLE_XYCHART_SVG}
            languageCode="zh-CN"
            isDarkTheme={false}
            onClose={onClose}
          />
        );
      });
      act(() => {
        vi.runAllTimers();
      });

      const dialog = document.body.querySelector<HTMLElement>('[data-testid="media-lightbox"]');
      expect(dialog).not.toBeNull();
      expect(document.activeElement).toBe(dialog);

      // Closing restores focus back to the trigger button
      act(() => {
        root.render(
          <MediaLightbox
            isOpen={false}
            kind="svg"
            title="Diagram"
            svgMarkup={SAMPLE_XYCHART_SVG}
            languageCode="zh-CN"
            isDarkTheme={false}
            onClose={onClose}
          />
        );
      });
      act(() => {
        vi.runAllTimers();
      });
      expect(document.activeElement).toBe(triggerBtn);

      // If original trigger is detached before close, fallback restores focus to .ProseMirror
      triggerBtn.focus();
      act(() => {
        root.render(
          <MediaLightbox
            isOpen={true}
            kind="svg"
            title="Diagram"
            svgMarkup={SAMPLE_XYCHART_SVG}
            languageCode="zh-CN"
            isDarkTheme={false}
            onClose={onClose}
          />
        );
      });
      act(() => {
        vi.runAllTimers();
      });
      triggerBtn.remove();

      act(() => {
        root.render(
          <MediaLightbox
            isOpen={false}
            kind="svg"
            title="Diagram"
            svgMarkup={SAMPLE_XYCHART_SVG}
            languageCode="zh-CN"
            isDarkTheme={false}
            onClose={onClose}
          />
        );
      });
      act(() => {
        vi.runAllTimers();
      });
      expect(document.activeElement).toBe(proseMirror);
    } finally {
      proseMirror.remove();
      triggerBtn.remove();
    }
  });

  it('delegates MediaLightbox to Electron standalone preview window when openMediaPreview is available, and falls back to portal on failure', async () => {
    const openMediaPreview = vi.fn().mockResolvedValue({ ok: true });
    const onClose = vi.fn();
    document.documentElement.setAttribute('data-theme', 'night');
    window.electronAPI = { openMediaPreview } as unknown as ElectronAPI;

    try {
      await act(async () => {
        root.render(
          <MediaLightbox
            isOpen={true}
            kind="svg"
            title="Architecture Diagram"
            fileStem="typora-flowchart"
            svgMarkup={SAMPLE_FLOW_SVG}
            languageCode="zh-CN"
            isDarkTheme={true}
            onClose={onClose}
          />
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(openMediaPreview).toHaveBeenCalledTimes(1);
      expect(openMediaPreview).toHaveBeenCalledWith({
        kind: 'svg',
        svgMarkup: SAMPLE_FLOW_SVG,
        title: 'Architecture Diagram',
        fileStem: 'typora-flowchart',
        languageCode: 'zh-CN',
        isDarkTheme: true,
        theme: 'night',
      });
      expect(
        document.body.querySelector('[data-testid="media-lightbox-backdrop"]')
      ).toBeNull();
      expect(onClose).toHaveBeenCalledTimes(1);

      // Reset closed -> open again with failing IPC should fall back to in-window portal
      openMediaPreview.mockResolvedValueOnce({ ok: false, error: 'boom' });
      const onCloseFail = vi.fn();
      act(() => {
        root.render(
          <MediaLightbox
            isOpen={false}
            kind="svg"
            title="Architecture Diagram"
            svgMarkup={SAMPLE_FLOW_SVG}
            languageCode="zh-CN"
            isDarkTheme={true}
            onClose={onCloseFail}
          />
        );
      });
      await act(async () => {
        root.render(
          <MediaLightbox
            isOpen={true}
            kind="svg"
            title="Architecture Diagram"
            svgMarkup={SAMPLE_FLOW_SVG}
            languageCode="zh-CN"
            isDarkTheme={true}
            onClose={onCloseFail}
          />
        );
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(openMediaPreview).toHaveBeenCalledTimes(2);
      expect(onCloseFail).not.toHaveBeenCalled();
      expect(
        document.body.querySelector('[data-testid="media-lightbox-backdrop"]')
      ).not.toBeNull();
    } finally {
      document.documentElement.removeAttribute('data-theme');
    }
  });

  it('mounts MediaPreviewWindow, performs ready handshake, applies theme/title, updates on new payloads, and closes window on Escape', () => {
    let listener: ((payload: MediaPreviewPayload) => void) | null = null;
    const unsubscribe = vi.fn();
    const notifyMediaPreviewReady = vi.fn(() => {
      listener?.({
        kind: 'svg',
        svgMarkup: SAMPLE_XYCHART_SVG,
        title: 'First Chart',
        fileStem: 'typora-xychart',
        languageCode: 'zh-CN',
        isDarkTheme: true,
        theme: 'gothic',
      });
    });
    const onMediaPreviewData = vi.fn(
      (cb: (payload: MediaPreviewPayload) => void) => {
        listener = cb;
        return unsubscribe;
      }
    );
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {});

    window.electronAPI = {
      onMediaPreviewData,
      notifyMediaPreviewReady,
    } as unknown as ElectronAPI;

    try {
      act(() => {
        root.render(<MediaPreviewWindow />);
      });

      expect(onMediaPreviewData).toHaveBeenCalledTimes(1);
      expect(notifyMediaPreviewReady).toHaveBeenCalledTimes(1);
      expect(document.documentElement.getAttribute('data-theme')).toBe('gothic');
      expect(document.title).toBe('First Chart');

      const backdrop = document.body.querySelector<HTMLDivElement>(
        '[data-testid="media-lightbox-backdrop"]'
      )!;
      const dialog = document.body.querySelector<HTMLDivElement>(
        '[data-testid="media-lightbox"]'
      )!;
      expect(backdrop.classList.contains('media-lightbox-backdrop--standalone')).toBe(true);
      expect(dialog.classList.contains('media-lightbox-dialog--standalone')).toBe(true);
      expect(dialog.getAttribute('aria-modal')).toBeNull();

      // Zoom in, then push a new payload to verify reuse resets zoom state
      const zoomInBtn = backdrop.querySelector<HTMLButtonElement>(
        '[data-testid="lightbox-zoom-in"]'
      )!;
      const readout = backdrop.querySelector<HTMLSpanElement>(
        '[data-testid="lightbox-zoom-readout"]'
      )!;
      act(() => {
        zoomInBtn.click();
      });
      expect(readout.textContent).toBe('115%');

      act(() => {
        listener?.({
          kind: 'image',
          src: 'https://example.com/photo.png',
          alt: 'Sample Photo',
          title: 'Second Image',
          languageCode: 'en-US',
          isDarkTheme: false,
          theme: 'github',
        });
      });

      expect(document.documentElement.getAttribute('data-theme')).toBe('github');
      expect(document.title).toBe('Second Image');
      expect(
        document.body.querySelector<HTMLSpanElement>('[data-testid="lightbox-zoom-readout"]')
          ?.textContent
      ).toBe('100%');
      expect(
        document.body.querySelector<HTMLImageElement>('img.media-lightbox-image')?.alt
      ).toBe('Sample Photo');

      // Escape closes the standalone preview window
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(closeSpy).toHaveBeenCalledTimes(1);

      act(() => {
        root.unmount();
      });
      root = createRoot(container);
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    } finally {
      closeSpy.mockRestore();
      document.documentElement.removeAttribute('data-theme');
    }
  });
});
