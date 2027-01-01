import { describe, expect, it } from 'vitest';
import mermaid from 'mermaid';
import elkLayouts from '@mermaid-js/layout-elk';
import { DIAGRAM_TEMPLATES, getDefaultStarterDrawScene } from './diagramTemplates';
import {
  serializeSvgElement,
  translateFlowchartJsToMermaid,
  translateJsSequenceToMermaid,
} from './diagramExport';
import type { DrawScene } from '../types/typora';

mermaid.registerLayoutLoaders(elkLayouts);
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'loose',
  suppressErrorRendering: true,
});

describe('DIAGRAM_TEMPLATES & Mermaid v12.4.1 compatibility', () => {
  const mermaidTemplates = DIAGRAM_TEMPLATES.filter((t) => t.engine === 'mermaid');

  it('includes all required latest/modern, classic, compat, and draw templates', () => {
    const ids = new Set(DIAGRAM_TEMPLATES.map((t) => t.id));
    const required = [
      'architecture-beta',
      'packet-beta',
      'kanban',
      'block-beta',
      'radar-beta',
      'treemap-beta',
      'xychart-beta',
      'sankey-beta',
      'mindmap',
      'timeline',
      'quadrantChart',
      'venn-beta',
      'ishikawa-beta',
      'flowchart-elk',
      'agentflow-beta',
      'swimlane-beta',
      'treeView-beta',
      'flowchart',
      'sequenceDiagram',
      'classDiagram',
      'stateDiagram-v2',
      'erDiagram',
      'gantt',
      'pie',
      'journey',
      'gitGraph',
      'requirementDiagram',
      'C4Context',
      'typora-flow',
      'typora-sequence',
      'draw-whiteboard',
    ];
    for (const id of required) {
      expect(ids.has(id), `Missing template id: ${id}`).toBe(true);
    }
  });

  it.each(mermaidTemplates.map((t) => [t.id, t.code]))(
    'parses mermaid template "%s" via mermaid.parse()',
    async (id, code) => {
      const parsed = await mermaid.parse(code);
      expect(parsed, `Expected mermaid.parse() to succeed for ${id}`).toBeTruthy();
      expect(parsed && typeof parsed === 'object' ? parsed.diagramType : '').toBeTruthy();
    },
    15000
  );
});

describe('Typora flow & sequence translators', () => {
  it('translates flowchart.js syntax into valid Mermaid flowchart', async () => {
    const flowTpl = DIAGRAM_TEMPLATES.find((t) => t.engine === 'flow');
    expect(flowTpl).toBeDefined();
    const translated = translateFlowchartJsToMermaid(flowTpl!.code);
    expect(translated).toContain('flowchart TD');
    const parsed = await mermaid.parse(translated);
    expect(parsed).toBeTruthy();
  });

  it('translates complex flowchart.js chains with direction hints and links', async () => {
    const raw = `
      // Workflow comment
      st=>start: Begin:>https://example.com
      op=>operation: Fetch Data|approved
      cond=>condition: Cache Hit?
      sub=>subroutine: Hydrate Store
      e=>end: Finish
      st->op(right)->cond(yes, bottom)->e
      cond(no)->sub->e
    `;
    const translated = translateFlowchartJsToMermaid(raw);
    expect(translated).toContain('-->|yes|');
    expect(translated).toContain('-->|no|');
    expect(translated).not.toContain('-->|right|');
    const parsed = await mermaid.parse(translated);
    expect(parsed).toBeTruthy();
  });

  it('translates js-sequence-diagrams syntax into valid Mermaid sequenceDiagram', async () => {
    const seqTpl = DIAGRAM_TEMPLATES.find((t) => t.engine === 'sequence');
    expect(seqTpl).toBeDefined();
    const translated = translateJsSequenceToMermaid(seqTpl!.code);
    expect(translated).toContain('sequenceDiagram');
    const parsed = await mermaid.parse(translated);
    expect(parsed).toBeTruthy();
  });

  it('normalizes participant names with spaces in js-sequence-diagrams', async () => {
    const raw = `
      Title: Auth Handshake
      Web Client->API Gateway: Login Request
      Note over API Gateway,Auth Service: Validate JWT
      API Gateway-->Web Client: 200 Token
    `;
    const translated = translateJsSequenceToMermaid(raw);
    expect(translated).toContain('participant Web_Client as Web Client');
    const parsed = await mermaid.parse(translated);
    expect(parsed).toBeTruthy();
  });
});

describe('DrawScene v1 template & SVG serialization', () => {
  it('produces valid DrawScene v1 JSON in draw template', () => {
    const drawTpl = DIAGRAM_TEMPLATES.find((t) => t.engine === 'draw');
    expect(drawTpl).toBeDefined();
    const parsed = JSON.parse(drawTpl!.code) as DrawScene;
    expect(parsed.version).toBe(1);
    expect(Array.isArray(parsed.elements)).toBe(true);
    expect(parsed.elements.length).toBeGreaterThanOrEqual(4);
    expect(getDefaultStarterDrawScene().version).toBe(1);
  });

  it('adds SVG XML namespaces during serializeSvgElement', () => {
    const serialized = serializeSvgElement('<svg viewBox="0 0 100 50"><rect width="10" height="10"/></svg>');
    expect(serialized).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(serialized).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
  });
});
