/**
 * Self-contained icon generator for Typora Studio.
 * Produces:
 *   - build/icon.png (512x512 RGBA PNG)
 *   - build/icon.ico (multi-resolution Windows ICO: 256x256 PNG + 128, 64, 48, 32, 16 32-bit BGRA DIB)
 *
 * Uses zero external dependencies — pure Node.js analytical SDFs + supersampled rasterization.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Geometry & SDF primitives (normalized [0, 1] x [0, 1] space)
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Signed distance to a superellipse (squircle) centered at (cx, cy).
 * Negative inside, positive outside, Euclidean-scaled at boundary.
 */
function sdSuperellipse(x, y, cx, cy, rx, ry, p = 4.6) {
  const ax = Math.abs(x - cx) / rx;
  const ay = Math.abs(y - cy) / ry;
  if (ax < 1e-7 && ay < 1e-7) {
    return -Math.min(rx, ry);
  }
  const apx = Math.pow(ax, p);
  const apy = Math.pow(ay, p);
  const f = Math.pow(apx + apy, 1 / p);
  const f1mP = Math.pow(apx + apy, 1 / p - 1);
  const dfdx = (f1mP * Math.pow(ax, p - 1)) / rx;
  const dfdy = (f1mP * Math.pow(ay, p - 1)) / ry;
  const grad = Math.hypot(dfdx, dfdy);
  return grad > 1e-8 ? (f - 1) / grad : 0;
}

function sdRoundedBox(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inn = Math.min(Math.max(qx, qy), 0);
  return out + inn - r;
}

function sdCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

function sdCapsule(x, y, ax, ay, bx, by, r) {
  const pax = x - ax;
  const pay = y - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const lenSq = bax * bax + bay * bay;
  const h = lenSq > 1e-12 ? clamp((pax * bax + pay * bay) / lenSq, 0, 1) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function evalCubicBezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  return [
    uuu * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + ttt * p3[0],
    uuu * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + ttt * p3[1],
  ];
}

function buildPolygonDistance(points) {
  const n = points.length;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const edges = new Array(n);

  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (a[0] < minX) minX = a[0];
    if (a[1] < minY) minY = a[1];
    if (a[0] > maxX) maxX = a[0];
    if (a[1] > maxY) maxY = a[1];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const lenSq = ex * ex + ey * ey;
    edges[i] = { ax: a[0], ay: a[1], bx: b[0], by: b[1], ex, ey, lenSq };
  }

  return function sdPolygon(x, y) {
    const pad = 0.03;
    if (x < minX - pad || x > maxX + pad || y < minY - pad || y > maxY + pad) {
      const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0;
      const dy = y < minY ? minY - y : y > maxY ? y - maxY : 0;
      return Math.hypot(dx, dy);
    }

    let minD2 = Infinity;
    let inside = false;
    for (let i = 0; i < n; i++) {
      const e = edges[i];
      const wx = x - e.ax;
      const wy = y - e.ay;
      const t = e.lenSq > 1e-14 ? clamp((wx * e.ex + wy * e.ey) / e.lenSq, 0, 1) : 0;
      const dx = wx - e.ex * t;
      const dy = wy - e.ey * t;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) minD2 = d2;

      if ((e.ay > y) !== (e.by > y)) {
        const xIntersect = e.ax + ((y - e.ay) * e.ex) / (e.by - e.ay);
        if (x < xIntersect) inside = !inside;
      }
    }
    const d = Math.sqrt(minD2);
    return inside ? -d : d;
  };
}

function buildConnectorPoints(p0, p1, p2, p3, segments = 48) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    pts.push(evalCubicBezier(p0, p1, p2, p3, i / segments));
  }
  return pts;
}

function sdPolylineStroke(x, y, pts, radius) {
  let minD2 = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0];
    const ay = pts[i][1];
    const bx = pts[i + 1][0];
    const by = pts[i + 1][1];
    const ex = bx - ax;
    const ey = by - ay;
    const lenSq = ex * ex + ey * ey;
    const wx = x - ax;
    const wy = y - ay;
    const t = lenSq > 1e-14 ? clamp((wx * ex + wy * ey) / lenSq, 0, 1) : 0;
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2) - radius;
}

// ---------------------------------------------------------------------------
// Typora Studio Icon Vector Definition
// ---------------------------------------------------------------------------

function createTyporaStudioScene(size) {
  const isTiny = size <= 24;
  const isSmall = size <= 48;

  const badgeHalf = isTiny ? 0.468 : isSmall ? 0.452 : 0.436;
  const badgeCy = isTiny ? 0.500 : isSmall ? 0.496 : 0.490;
  const badgeCx = 0.500;

  // Optical shift slightly left so T-nib + right diagram branch feel visually centered together
  const cx = 0.460;
  const scale = isTiny ? 1.07 : isSmall ? 1.03 : 1.0;

  const mapPt = (nx, ny) => [
    cx + (nx - 0.5) * scale,
    badgeCy + (ny - 0.5) * scale,
  ];

  // Build closed editorial "T" + fountain-pen nib contour (clockwise)
  const contour = [];
  const pushCubic = (a, b, c, d, steps = 20) => {
    for (let i = 1; i <= steps; i++) {
      contour.push(evalCubicBezier(a, b, c, d, i / steps));
    }
  };

  const yTop = 0.214;
  const yBarBot = isTiny ? 0.312 : 0.302;
  const xLeft = 0.216;
  const xRight = 0.784;
  const ySerifBot = 0.360;
  const rTop = 0.015;
  const stemHalf = isTiny ? 0.056 : 0.047;

  // Top-left corner
  const tlStart = mapPt(xLeft, yTop + rTop);
  const tlEnd = mapPt(xLeft + rTop, yTop);
  contour.push(tlStart);
  pushCubic(
    tlStart,
    mapPt(xLeft, yTop + rTop * 0.45),
    mapPt(xLeft + rTop * 0.45, yTop),
    tlEnd,
    10
  );

  // Top-right corner
  const trStart = mapPt(xRight - rTop, yTop);
  const trEnd = mapPt(xRight, yTop + rTop);
  contour.push(trStart);
  pushCubic(
    trStart,
    mapPt(xRight - rTop * 0.45, yTop),
    mapPt(xRight, yTop + rTop * 0.45),
    trEnd,
    10
  );

  // Right serif outer edge & sleek beveled foot
  contour.push(mapPt(xRight, ySerifBot - 0.008));
  contour.push(mapPt(xRight - 0.008, ySerifBot));
  contour.push(mapPt(xRight - 0.038, ySerifBot));
  contour.push(mapPt(xRight - 0.046, ySerifBot - 0.010));

  // Right concave serif bracket
  pushCubic(
    mapPt(xRight - 0.046, ySerifBot - 0.010),
    mapPt(xRight - 0.055, yBarBot + 0.014),
    mapPt(xRight - 0.080, yBarBot),
    mapPt(xRight - 0.118, yBarBot),
    18
  );

  // Right crossbar underside -> neck fillet
  const rNeckStart = mapPt(0.5 + stemHalf + 0.042, yBarBot);
  const rNeckEnd = mapPt(0.5 + stemHalf, yBarBot + 0.044);
  contour.push(rNeckStart);
  pushCubic(
    rNeckStart,
    mapPt(0.5 + stemHalf + 0.010, yBarBot),
    mapPt(0.5 + stemHalf, yBarBot + 0.012),
    rNeckEnd,
    14
  );

  // Upper stem down to nib flare
  const rFlareStart = mapPt(0.5 + stemHalf, 0.415);
  contour.push(rFlareStart);

  // Right nib shoulder curve
  const rShoulder = mapPt(0.635, 0.562);
  pushCubic(
    rFlareStart,
    mapPt(0.5 + stemHalf + 0.015, 0.468),
    mapPt(0.635, 0.506),
    rShoulder,
    24
  );

  // Right nib ogive blade tapering cleanly to nib tip
  const nibTip = mapPt(0.500, 0.808);
  pushCubic(
    rShoulder,
    mapPt(0.628, 0.642),
    mapPt(0.555, 0.738),
    nibTip,
    28
  );

  // Left nib ogive blade (mirrored)
  const lShoulder = mapPt(0.365, 0.562);
  pushCubic(
    nibTip,
    mapPt(0.445, 0.738),
    mapPt(0.372, 0.642),
    lShoulder,
    28
  );

  // Left nib shoulder curve
  const lFlareStart = mapPt(0.5 - stemHalf, 0.415);
  pushCubic(
    lShoulder,
    mapPt(0.365, 0.506),
    mapPt(0.5 - stemHalf - 0.015, 0.468),
    lFlareStart,
    24
  );

  // Left upper stem & neck fillet
  const lNeckEnd = mapPt(0.5 - stemHalf, yBarBot + 0.044);
  const lNeckStart = mapPt(0.5 - stemHalf - 0.042, yBarBot);
  contour.push(lNeckEnd);
  pushCubic(
    lNeckEnd,
    mapPt(0.5 - stemHalf, yBarBot + 0.012),
    mapPt(0.5 - stemHalf - 0.010, yBarBot),
    lNeckStart,
    14
  );

  // Left concave serif bracket
  contour.push(mapPt(xLeft + 0.118, yBarBot));
  pushCubic(
    mapPt(xLeft + 0.118, yBarBot),
    mapPt(xLeft + 0.080, yBarBot),
    mapPt(xLeft + 0.055, yBarBot + 0.014),
    mapPt(xLeft + 0.046, ySerifBot - 0.010),
    18
  );

  // Left serif foot & outer edge
  contour.push(mapPt(xLeft + 0.038, ySerifBot));
  contour.push(mapPt(xLeft + 0.008, ySerifBot));
  contour.push(mapPt(xLeft, ySerifBot - 0.008));

  const sdTNib = buildPolygonDistance(contour);

  // Nib breather hole & ink slit
  const breatherPt = mapPt(0.500, 0.568);
  const breatherR = (isTiny ? 0.039 : isSmall ? 0.035 : 0.031) * scale;
  const slitEnd = mapPt(0.500, 0.802);
  const slitR = (isTiny ? 0.012 : isSmall ? 0.0105 : 0.0085) * scale;

  // Connected Diagram Node Motif (horizontal-to-down curved flowchart edge + card node)
  const n1 = mapPt(0.672, 0.474);
  const n1R = (isTiny ? 0.056 : isSmall ? 0.045 : 0.039) * scale;
  const n1InnerR = (isTiny ? 0.0 : 0.017) * scale;

  const n2 = mapPt(0.778, 0.670);
  const n2Hw = (isTiny ? 0.098 : isSmall ? 0.084 : 0.076) * scale;
  const n2Hh = (isTiny ? 0.074 : isSmall ? 0.062 : 0.054) * scale;
  const n2Rad = (isTiny ? 0.028 : 0.022) * scale;
  const n2BarHw = (isTiny ? 0.0 : 0.036) * scale;
  const n2BarHh = (isTiny ? 0.0 : 0.0105) * scale;

  // Crisp flowchart elbow-bezier edge: leaves Node 1 horizontally right, sweeps cleanly into top of Node 2
  const edgePts = buildConnectorPoints(
    n1,
    [n2[0], n1[1]],
    [n2[0], n1[1] + 0.045 * scale],
    n2,
    44
  );
  const edgeR = (isTiny ? 0.026 : isSmall ? 0.016 : 0.0125) * scale;

  const pxWidth = 1.0 / size;
  const borderWidth = isTiny ? 0.026 : isSmall ? 0.017 : 0.012;

  return function samplePixel(x, y) {
    // 1. Soft outer drop shadow (premultiplied RGBA)
    const dShadow = sdSuperellipse(
      x,
      y,
      badgeCx,
      badgeCy + (isTiny ? 0.010 : 0.020),
      badgeHalf * 1.004,
      badgeHalf * 1.004,
      4.6
    );
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;

    if (!isTiny && dShadow > -0.02 && dShadow < 0.052) {
      const shadowT = 1 - smoothstep(-0.004, 0.046, dShadow);
      const sa = 0.21 * shadowT * shadowT;
      r = 15 * sa;
      g = 23 * sa;
      b = 42 * sa;
      a = sa;
    }

    // 2. Squircle Paper Badge
    const dBadge = sdSuperellipse(x, y, badgeCx, badgeCy, badgeHalf, badgeHalf, 4.6);
    const badgeCov = clamp(0.5 - dBadge / (pxWidth * 0.9), 0, 1);

    if (badgeCov > 0) {
      const v = clamp((y - (badgeCy - badgeHalf)) / (2 * badgeHalf), 0, 1);
      const u = clamp((x - (badgeCx - badgeHalf)) / (2 * badgeHalf), 0, 1);

      // Editorial alabaster paper gradient (#ffffff -> #f7f9fc -> #e9eff6)
      let pr = lerp(255, 234, Math.pow(v, 1.15));
      let pg = lerp(255, 240, Math.pow(v, 1.15));
      let pb = lerp(255, 247, Math.pow(v, 1.15));

      // Subtle top-left editorial highlight sheen
      const rad = Math.hypot(u - 0.28, v - 0.22);
      const sheen = Math.max(0, 1 - rad * 1.45);
      pr = lerp(pr, 255, sheen * 0.55);
      pg = lerp(pg, 255, sheen * 0.55);
      pb = lerp(pb, 255, sheen * 0.55);

      // Crisp inner white top rim just inside the outer slate border
      if (!isTiny && v < 0.35 && dBadge < -borderWidth && dBadge > -borderWidth * 2.2) {
        const spec = (1 - v / 0.35) * 0.7;
        pr = lerp(pr, 255, spec);
        pg = lerp(pg, 255, spec);
        pb = lerp(pb, 255, spec);
      }

      // Clean outer slate rim extending smoothly to badge edge (no double-halo)
      const rimMask = smoothstep(-borderWidth * 1.25, -borderWidth * 0.35, dBadge);
      const rimR = lerp(186, 108, v);
      const rimG = lerp(196, 122, v);
      const rimB = lerp(210, 142, v);
      pr = lerp(pr, rimR, rimMask * 0.9);
      pg = lerp(pg, rimG, rimMask * 0.9);
      pb = lerp(pb, rimB, rimMask * 0.9);

      // 3. Editorial "T" + Fountain-Pen Nib
      const dT = sdTNib(x, y);
      const tCov = clamp(0.5 - dT / (pxWidth * 0.95), 0, 1);

      if (tCov > 0) {
        const dBreather = sdCircle(x, y, breatherPt[0], breatherPt[1], breatherR);
        const breatherCut = clamp(0.5 - dBreather / (pxWidth * 0.95), 0, 1);

        let slitCut = 0;
        if (!isTiny && y >= breatherPt[1]) {
          const dSlit = sdCapsule(x, y, breatherPt[0], breatherPt[1], slitEnd[0], slitEnd[1], slitR);
          slitCut = clamp(0.5 - dSlit / (pxWidth * 0.95), 0, 1);
        }

        const cutout = Math.max(breatherCut, slitCut);
        const inkCov = tCov * (1 - cutout);

        if (inkCov > 0) {
          const tv = clamp((y - 0.20) / 0.62, 0, 1);
          let ir = lerp(18, 28, tv);
          let ig = lerp(25, 39, tv);
          let ib = lerp(38, 56, tv);

          // Subtle diagonal machined nib crease on right facet meeting at breather hole
          if (!isTiny && x > cx) {
            const creaseY = breatherPt[1] - (x - cx) * 0.45;
            const facet = smoothstep(cx, cx + 0.008, x) * smoothstep(creaseY - 0.015, creaseY + 0.015, y);
            ir = lerp(ir, 50, facet * 0.52);
            ig = lerp(ig, 67, facet * 0.52);
            ib = lerp(ib, 92, facet * 0.52);
          }

          pr = lerp(pr, ir, inkCov);
          pg = lerp(pg, ig, inkCov);
          pb = lerp(pb, ib, inkCov);
        }
      }

      // 4. Connected Diagram Node Motif (Vibrant Editorial Cobalt)
      const dEdge = sdPolylineStroke(x, y, edgePts, edgeR);
      const dNode1 = sdCircle(x, y, n1[0], n1[1], n1R);
      const dNode2 = sdRoundedBox(x, y, n2[0], n2[1], n2Hw, n2Hh, n2Rad);
      const dDiagram = Math.min(dEdge, dNode1, dNode2);

      // Subtle paper halo around diagram elements (>= 28px; skipped at 16px to keep blue saturated)
      if (!isTiny && dDiagram < 0.015) {
        const haloCov = clamp(0.5 - (dDiagram - 0.007) / (pxWidth * 1.1), 0, 1);
        pr = lerp(pr, 248, haloCov * 0.6);
        pg = lerp(pg, 250, haloCov * 0.6);
        pb = lerp(pb, 252, haloCov * 0.6);
      }

      // Connector edge fill
      const edgeCov = clamp(0.5 - dEdge / (pxWidth * 0.95), 0, 1);
      if (edgeCov > 0) {
        const et = clamp((y - n1[1]) / (n2[1] - n1[1]), 0, 1);
        const er = lerp(14, 9, et);
        const eg = lerp(142, 105, et);
        const eb = lerp(233, 218, et);
        pr = lerp(pr, er, edgeCov);
        pg = lerp(pg, eg, edgeCov);
        pb = lerp(pb, eb, edgeCov);
      }

      // Upper circular source node (sky-cobalt gradient + crisp white inner dot)
      const n1Cov = clamp(0.5 - dNode1 / (pxWidth * 0.95), 0, 1);
      if (n1Cov > 0) {
        const nv = clamp((y - (n1[1] - n1R)) / (2 * n1R), 0, 1);
        let nr = lerp(37, 9, nv);
        let ng = lerp(150, 105, nv);
        let nb = lerp(246, 218, nv);

        if (n1InnerR > 0) {
          const dN1Core = sdCircle(x, y, n1[0], n1[1], n1InnerR);
          const n1CoreCov = clamp(0.5 - dN1Core / (pxWidth * 0.95), 0, 1);
          nr = lerp(nr, 255, n1CoreCov);
          ng = lerp(ng, 255, n1CoreCov);
          nb = lerp(nb, 255, n1CoreCov);
        }

        pr = lerp(pr, nr, n1Cov);
        pg = lerp(pg, ng, n1Cov);
        pb = lerp(pb, nb, n1Cov);
      }

      // Lower horizontal diagram card node (cobalt gradient + crisp white label pill)
      const n2Cov = clamp(0.5 - dNode2 / (pxWidth * 0.95), 0, 1);
      if (n2Cov > 0) {
        const nv = clamp((y - (n2[1] - n2Hh)) / (2 * n2Hh), 0, 1);
        let nr = lerp(30, 8, nv);
        let ng = lerp(136, 92, nv);
        let nb = lerp(244, 202, nv);

        if (n2BarHw > 0 && n2BarHh > 0) {
          const dN2Bar = sdRoundedBox(x, y, n2[0], n2[1], n2BarHw, n2BarHh, n2BarHh);
          const n2BarCov = clamp(0.5 - dN2Bar / (pxWidth * 0.95), 0, 1);
          nr = lerp(nr, 255, n2BarCov);
          ng = lerp(ng, 255, n2BarCov);
          nb = lerp(nb, 255, n2BarCov);
        }

        pr = lerp(pr, nr, n2Cov);
        pg = lerp(pg, ng, n2Cov);
        pb = lerp(pb, nb, n2Cov);
      }

      // Composite badge (premultiplied) over outer drop shadow
      const srcA = badgeCov;
      const invA = 1 - srcA;
      r = pr * srcA + r * invA;
      g = pg * srcA + g * invA;
      b = pb * srcA + b * invA;
      a = srcA + a * invA;
    }

    return [r, g, b, a];
  };
}

/**
 * Renders the icon at `size x size` using NxN supersampling and returns straight RGBA Uint8Array.
 */
function renderIconRgba(size) {
  const ss = size <= 64 ? 6 : size <= 128 ? 4 : 3;
  const samplePixel = createTyporaStudioScene(size);
  const out = new Uint8Array(size * size * 4);
  const invSs = 1 / ss;
  const invSamples = 1 / (ss * ss);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < ss; sy++) {
        const y = (py + (sy + 0.5) * invSs) / size;
        for (let sx = 0; sx < ss; sx++) {
          const x = (px + (sx + 0.5) * invSs) / size;
          const [r, g, b, a] = samplePixel(x, y);
          sumR += r;
          sumG += g;
          sumB += b;
          sumA += a;
        }
      }

      const avgA = sumA * invSamples;
      const idx = (py * size + px) * 4;
      if (avgA > 1e-4) {
        out[idx] = clamp(Math.round((sumR * invSamples) / avgA), 0, 255);
        out[idx + 1] = clamp(Math.round((sumG * invSamples) / avgA), 0, 255);
        out[idx + 2] = clamp(Math.round((sumB * invSamples) / avgA), 0, 255);
        out[idx + 3] = clamp(Math.round(avgA * 255), 0, 255);
      } else {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// PNG Encoder (CRC32 + Sub-filtered IDAT + IHDR + IEND)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = data.length;
  const buf = Buffer.allocUnsafe(12 + len);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);
  const crc = crc32(buf.subarray(4, 8 + len));
  buf.writeUInt32BE(crc, 8 + len);
  return buf;
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    const rowIn = y * stride;
    raw[rowOut] = 1; // Sub filter
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[rowIn + x - 4] : 0;
      raw[rowOut + 1 + x] = (rgba[rowIn + x] - left) & 0xff;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Windows ICO Encoder (256x256 PNG + <=128x128 32-bit BGRA DIB + 1-bit AND mask)
// ---------------------------------------------------------------------------

function encodeBmpDibEntry(size, rgba) {
  const headerSize = 40;
  const xorSize = size * size * 4;
  const andStride = Math.ceil(size / 32) * 4;
  const andSize = andStride * size;
  const buf = Buffer.alloc(headerSize + xorSize + andSize);

  buf.writeUInt32LE(headerSize, 0);
  buf.writeInt32LE(size, 4);
  buf.writeInt32LE(size * 2, 8);
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(xorSize + andSize, 20);
  buf.writeInt32LE(0, 24);
  buf.writeInt32LE(0, 28);
  buf.writeUInt32LE(0, 32);
  buf.writeUInt32LE(0, 36);

  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const d = headerSize + (y * size + x) * 4;
      buf[d] = rgba[s + 2];
      buf[d + 1] = rgba[s + 1];
      buf[d + 2] = rgba[s];
      buf[d + 3] = rgba[s + 3];
    }
  }

  const andBase = headerSize + xorSize;
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const alpha = rgba[(srcY * size + x) * 4 + 3];
      if (alpha === 0) {
        const byteIdx = andBase + y * andStride + (x >> 3);
        buf[byteIdx] |= 0x80 >> (x & 7);
      }
    }
  }

  return buf;
}

function encodeIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  const payloads = [];

  for (let i = 0; i < count; i++) {
    const { size, data } = entries[i];
    const base = i * 16;
    dir[base] = size >= 256 ? 0 : size;
    dir[base + 1] = size >= 256 ? 0 : size;
    dir[base + 2] = 0;
    dir[base + 3] = 0;
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(data.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += data.length;
    payloads.push(data);
  }

  return Buffer.concat([header, dir, ...payloads]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const t0 = Date.now();

  const rgba512 = renderIconRgba(512);
  const png512 = encodePng(512, 512, rgba512);
  fs.writeFileSync(path.join(__dirname, 'icon.png'), png512);

  const icoSizes = [256, 128, 64, 48, 32, 16];
  const icoEntries = icoSizes.map((size) => {
    const rgba = renderIconRgba(size);
    const data = size === 256 ? encodePng(256, 256, rgba) : encodeBmpDibEntry(size, rgba);
    return { size, data };
  });

  const icoBuffer = encodeIco(icoEntries);
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), icoBuffer);

  const elapsed = Date.now() - t0;
  console.log(
    `Generated icon.png (${png512.length} bytes) and icon.ico (${icoBuffer.length} bytes, sizes: ${icoSizes.join(', ')}) in ${elapsed}ms`
  );
}

main();
