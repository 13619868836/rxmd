export interface PngExportOptions {
  scale?: number;
  backgroundColor?: string;
}

export interface CopyPngResult {
  ok: boolean;
  method: 'png' | 'svg-text' | 'failed';
  error?: string;
}

/**
 * Resolve intrinsic pixel dimensions from an SVG element or markup string.
 */
function parseSvgDimensions(
  svgEl: SVGSVGElement | null,
  markup: string
): { width: number; height: number } {
  let width = 0;
  let height = 0;

  if (svgEl) {
    const viewBox = svgEl.viewBox?.baseVal;
    if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
      width = viewBox.width;
      height = viewBox.height;
    }
    if ((!width || !height) && typeof svgEl.getBoundingClientRect === 'function') {
      const rect = svgEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        width = rect.width;
        height = rect.height;
      }
    }
    if (!width || !height) {
      const attrW = parseFloat(svgEl.getAttribute('width') ?? '');
      const attrH = parseFloat(svgEl.getAttribute('height') ?? '');
      if (Number.isFinite(attrW) && attrW > 0) width = attrW;
      if (Number.isFinite(attrH) && attrH > 0) height = attrH;
    }
  }

  if (!width || !height) {
    const vbMatch = markup.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
    if (vbMatch) {
      width = parseFloat(vbMatch[1]);
      height = parseFloat(vbMatch[2]);
    }
  }

  if (!width || !height) {
    const wMatch = markup.match(/\bwidth=["']\s*([\d.]+)(?:px)?\s*["']/i);
    const hMatch = markup.match(/\bheight=["']\s*([\d.]+)(?:px)?\s*["']/i);
    if (wMatch) width = parseFloat(wMatch[1]);
    if (hMatch) height = parseFloat(hMatch[1]);
  }

  return {
    width: Number.isFinite(width) && width > 0 ? Math.ceil(width) : 800,
    height: Number.isFinite(height) && height > 0 ? Math.ceil(height) : 480,
  };
}

/**
 * Serialize an SVG element or markup string into standalone valid XML SVG markup.
 */
export function serializeSvgElement(svgElementOrMarkup: SVGSVGElement | string): string {
  if (typeof svgElementOrMarkup === 'string') {
    let raw = svgElementOrMarkup.trim();
    if (!/xmlns=/.test(raw)) {
      raw = raw.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!/xmlns:xlink=/.test(raw)) {
      raw = raw.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    }
    return raw;
  }

  const clone = svgElementOrMarkup.cloneNode(true) as SVGSVGElement;
  if (!clone.getAttribute('xmlns')) {
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  if (!clone.getAttribute('xmlns:xlink')) {
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  }

  const serializer = new XMLSerializer();
  return serializer.serializeToString(clone);
}

/**
 * Encode a UTF-8 string into base64 safely for browser & Electron environments.
 */
function utf8ToBase64(input: string): string {
  if (typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(input);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }
  return btoa(unescape(encodeURIComponent(input)));
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Download an SVG element or SVG markup string as a .svg file.
 */
export function downloadSvg(
  svgElementOrMarkup: SVGSVGElement | string,
  filename = 'diagram.svg'
): void {
  const svgString = serializeSvgElement(svgElementOrMarkup);
  const finalName = filename.toLowerCase().endsWith('.svg') ? filename : `${filename}.svg`;
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, finalName);
}

/**
 * Rasterize an SVG element or SVG markup string into a crisp PNG Blob.
 */
export async function svgToPngBlob(
  svgElementOrMarkup: SVGSVGElement | string,
  options: PngExportOptions = {}
): Promise<Blob> {
  const svgEl = typeof svgElementOrMarkup === 'string' ? null : svgElementOrMarkup;
  let markup = serializeSvgElement(svgElementOrMarkup);
  const { width, height } = parseSvgDimensions(svgEl, markup);
  const scale = options.scale ?? 2;

  // Ensure explicit pixel width/height on root <svg> so <img> renders predictably
  if (!/\bwidth=/.test(markup.slice(0, markup.indexOf('>') + 1))) {
    markup = markup.replace('<svg', `<svg width="${width}"`);
  } else {
    markup = markup.replace(/(<svg[^>]*\swidth=)["'][^"']*["']/i, `$1"${width}"`);
  }
  if (!/\bheight=/.test(markup.slice(0, markup.indexOf('>') + 1))) {
    markup = markup.replace('<svg', `<svg height="${height}"`);
  } else {
    markup = markup.replace(/(<svg[^>]*\sheight=)["'][^"']*["']/i, `$1"${height}"`);
  }

  const dataUrl = `data:image/svg+xml;base64,${utf8ToBase64(markup)}`;

  return new Promise<Blob>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D context is unavailable.'));
          return;
        }
        if (options.backgroundColor) {
          ctx.fillStyle = options.backgroundColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error('Failed to encode canvas as PNG blob.'));
            }
          },
          'image/png',
          1
        );
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    img.onerror = () => {
      reject(new Error('Failed to load SVG into image element for PNG conversion.'));
    };
    img.src = dataUrl;
  });
}

/**
 * Convert an SVG element or markup string to PNG and download it.
 */
export async function downloadSvgAsPng(
  svgElementOrMarkup: SVGSVGElement | string,
  filename = 'diagram.png',
  options: PngExportOptions = {}
): Promise<void> {
  const blob = await svgToPngBlob(svgElementOrMarkup, options);
  const finalName = filename.toLowerCase().endsWith('.png') ? filename : `${filename}.png`;
  triggerBlobDownload(blob, finalName);
}

/**
 * Copy rendered SVG as a PNG image to the clipboard via ClipboardItem,
 * falling back gracefully to copying SVG XML text when image clipboard is unsupported.
 */
export async function copySvgAsPng(
  svgElementOrMarkup: SVGSVGElement | string,
  options: PngExportOptions = {}
): Promise<CopyPngResult> {
  const svgString = serializeSvgElement(svgElementOrMarkup);
  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;

  if (clipboard && typeof clipboard.write === 'function' && typeof ClipboardItem !== 'undefined') {
    try {
      const pngBlob = await svgToPngBlob(svgElementOrMarkup, options);
      await clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      return { ok: true, method: 'png' };
    } catch {
      // Fall through to text clipboard fallback
    }
  }

  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(svgString);
      return { ok: true, method: 'svg-text' };
    } catch (err) {
      return {
        ok: false,
        method: 'failed',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    ok: false,
    method: 'failed',
    error: 'Clipboard API is unavailable in this environment.',
  };
}

// ============================================================================
// Classic Typora Diagram Translators (```flow & ```sequence -> Mermaid)
// ============================================================================

const FLOWJS_DIRECTIONS = new Set(['top', 'bottom', 'left', 'right']);

function sanitizeMermaidNodeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_]/g, '_');
  if (!cleaned) return 'node';
  return /^[0-9]/.test(cleaned) ? `n_${cleaned}` : cleaned;
}

function escapeMermaidLabel(label: string): string {
  return label
    .trim()
    .replace(/"/g, '#quot;')
    .replace(/\r?\n/g, '<br/>');
}

function formatFlowchartJsNode(id: string, kindRaw: string, labelRaw: string): string {
  const safeId = sanitizeMermaidNodeId(id);
  // Strip optional |flowstate or :>url suffix in flowchart.js declarations
  let label = labelRaw.trim();
  const linkSepIdx = label.indexOf(':>');
  if (linkSepIdx !== -1) {
    label = label.slice(0, linkSepIdx).trim();
  }
  const stateSepIdx = label.indexOf('|');
  if (stateSepIdx !== -1) {
    label = label.slice(0, stateSepIdx).trim();
  }
  const text = escapeMermaidLabel(label || id);
  const kind = kindRaw.trim().toLowerCase();

  switch (kind) {
    case 'start':
    case 'end':
      return `${safeId}(["${text}"])`;
    case 'condition':
      return `${safeId}{"${text}"}`;
    case 'subroutine':
      return `${safeId}[["${text}"]]`;
    case 'inputoutput':
      return `${safeId}[/"${text}"/]`;
    case 'parallel':
      return `${safeId}[["${text}"]]`;
    case 'operation':
    default:
      return `${safeId}["${text}"]`;
  }
}

function parseFlowSegment(segment: string): { id: string; label: string | null } {
  const trimmed = segment.trim();
  const match = trimmed.match(/^([A-Za-z0-9_.-]+)\s*(?:\(([^)]*)\))?$/);
  if (!match) {
    return { id: sanitizeMermaidNodeId(trimmed), label: null };
  }
  const id = sanitizeMermaidNodeId(match[1]);
  const qualifier = match[2]?.trim();
  if (!qualifier) {
    return { id, label: null };
  }
  const parts = qualifier
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return { id, label: null };
  }

  // If the first part is solely a layout direction (e.g. op1(right)->op2), drop it
  if (parts.length === 1 && FLOWJS_DIRECTIONS.has(parts[0].toLowerCase())) {
    return { id, label: null };
  }

  // Otherwise use the branch/path label (e.g. cond(yes, bottom) -> yes)
  const branchParts = parts.filter((p) => !FLOWJS_DIRECTIONS.has(p.toLowerCase()));
  const label = (branchParts[0] ?? parts[0]).replace(/\|/g, '/').trim();
  return { id, label: label || null };
}

/**
 * Translate classic Typora `flowchart.js` syntax (```flow) into valid Mermaid `flowchart TD`.
 */
export function translateFlowchartJsToMermaid(code: string): string {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const nodeDefs = new Map<string, string>();
  const edges: string[] = [];
  const comments: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('//') || line.startsWith('#')) {
      comments.push(`    %% ${line.replace(/^(\/\/|#)\s*/, '')}`);
      continue;
    }

    // Node definition: id=>type: label
    const defMatch = line.match(/^([A-Za-z0-9_.-]+)\s*=>\s*([A-Za-z]+)\s*:\s*(.*)$/);
    if (defMatch) {
      const [, rawId, kind, label] = defMatch;
      const safeId = sanitizeMermaidNodeId(rawId);
      nodeDefs.set(safeId, `    ${formatFlowchartJsNode(safeId, kind, label)}`);
      continue;
    }

    // Connection chain: st->op1->cond(yes, right)->io->e
    if (line.includes('->')) {
      const segments = line.split('->').map((s) => s.trim()).filter(Boolean);
      for (let i = 0; i < segments.length - 1; i++) {
        const from = parseFlowSegment(segments[i]);
        const to = parseFlowSegment(segments[i + 1]);
        const fromDecl = nodeDefs.has(from.id) ? from.id : from.id;
        const toDecl = nodeDefs.has(to.id) ? to.id : to.id;
        if (from.label) {
          edges.push(`    ${fromDecl} -->|${escapeMermaidLabel(from.label)}| ${toDecl}`);
        } else {
          edges.push(`    ${fromDecl} --> ${toDecl}`);
        }
      }
    }
  }

  if (nodeDefs.size === 0 && edges.length === 0) {
    return ['flowchart TD', '    Start(["Start"]) --> End(["End"])'].join('\n');
  }

  return ['flowchart TD', ...comments, ...nodeDefs.values(), ...edges].join('\n');
}

function makeSequenceParticipantId(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^A-Za-z0-9_\u4e00-\u9fff]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Actor';
}

/**
 * Translate classic Typora `js-sequence-diagrams` syntax (```sequence) into valid Mermaid `sequenceDiagram`.
 */
export function translateJsSequenceToMermaid(code: string): string {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const declarations: string[] = [];
  const declaredIds = new Set<string>();
  const body: string[] = [];
  let titleLine: string | null = null;

  const ensureParticipant = (rawName: string): string => {
    const trimmed = rawName.trim();
    if (!trimmed) return 'Participant';
    if (/^[A-Za-z0-9_]+$/.test(trimmed)) {
      return trimmed;
    }
    const id = makeSequenceParticipantId(trimmed);
    if (!declaredIds.has(id)) {
      declaredIds.add(id);
      if (id !== trimmed) {
        declarations.push(`    participant ${id} as ${trimmed}`);
      } else {
        declarations.push(`    participant ${id}`);
      }
    }
    return id;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#') || line.startsWith('//')) {
      body.push(`    %% ${line.replace(/^(\/\/|#)\s*/, '')}`);
      continue;
    }

    const titleMatch = line.match(/^title\s*:\s*(.+)$/i);
    if (titleMatch) {
      titleLine = `    title ${titleMatch[1].trim()}`;
      continue;
    }

    const participantMatch = line.match(/^(participant|actor)\s+(.+)$/i);
    if (participantMatch) {
      const keyword = participantMatch[1].toLowerCase();
      const rest = participantMatch[2].trim();
      const aliasMatch = rest.match(/^(.+?)\s+as\s+(.+)$/i);
      if (aliasMatch) {
        const id = makeSequenceParticipantId(aliasMatch[1]);
        const alias = aliasMatch[2].trim();
        declaredIds.add(id);
        declarations.push(`    ${keyword} ${id} as ${alias}`);
      } else {
        const id = makeSequenceParticipantId(rest);
        declaredIds.add(id);
        if (id !== rest) {
          declarations.push(`    ${keyword} ${id} as ${rest}`);
        } else {
          declarations.push(`    ${keyword} ${id}`);
        }
      }
      continue;
    }

    const noteMatch = line.match(/^note\s+(left of|right of|over)\s+([^:]+):\s*(.*)$/i);
    if (noteMatch) {
      const pos = noteMatch[1].toLowerCase();
      const targets = noteMatch[2]
        .split(',')
        .map((t) => ensureParticipant(t))
        .join(',');
      const msg = noteMatch[3].trim();
      body.push(`    Note ${pos} ${targets}: ${msg}`);
      continue;
    }

    // Match js-sequence arrows: -->, -->>, ->, ->>
    const msgMatch = line.match(/^(.+?)\s*(-->>|-->|->>|->)\s*([^:]+):\s*(.*)$/);
    if (msgMatch) {
      const [, rawFrom, arrow, rawTo, msg] = msgMatch;
      const from = ensureParticipant(rawFrom);
      const to = ensureParticipant(rawTo);
      const mermaidArrow =
        arrow === '-->' || arrow === '-->>' ? '-->>' : '->>';
      body.push(`    ${from}${mermaidArrow}${to}: ${msg.trim()}`);
      continue;
    }
  }

  if (declarations.length === 0 && body.length === 0 && !titleLine) {
    return ['sequenceDiagram', '    Alice->>Bob: Hello'].join('\n');
  }

  return [
    'sequenceDiagram',
    ...(titleLine ? [titleLine] : []),
    ...declarations,
    ...body,
  ].join('\n');
}
