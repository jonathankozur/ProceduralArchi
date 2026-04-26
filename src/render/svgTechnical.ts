/**
 * Renderer `SVG_TECHNICAL` — Etapa 8.1 del plan de implementación.
 *
 * Produce un SVG string técnico de planta baja a partir de un
 * `RectilinearPartitionGraph` ya consolidado (con aberturas).
 *
 * Elementos renderizados:
 *  - Muros rellenos con grosor `wallThickness` (rectángulos axiales expandidos).
 *  - Puertas como arco de 90° con línea de batiente.
 *  - Ventanas como par de líneas paralelas sobre el muro.
 *  - Etiqueta de habitación centrada en cada cara.
 *  - Cotas del envelope (ancho y alto totales).
 *
 * Scope out (V2):
 *  - Estilos hand-drawn.
 *  - Vista 3D.
 *  - Escala configurable (usa `scalePx` interno).
 *
 * Cf. Spec §4 Etapa 5.
 */

import type {
  Opening,
  Rect,
  RectilinearPartitionGraph,
  RoomFace,
  WallSegment,
} from '../core/types.js';
import { faceRect, wallLength } from '../core/geometry.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export type SvgRenderOptions = {
  /** Pixels per meter. Default: 50. */
  scalePx?: number;
  /** Rendered wall half-thickness in meters. Default: 0.1. */
  wallThickness?: number;
  /** SVG padding in pixels on each side. Default: 40. */
  paddingPx?: number;
  /** Door arc radius in meters. Default: 0.8. */
  doorArcRadius?: number;
  /** Window inset depth in meters. Default: 0.06. */
  windowDepth?: number;
  /** Font size for room labels in pixels. Default: 12. */
  labelFontSizePx?: number;
};

/**
 * Renders a consolidated `RectilinearPartitionGraph` as a UTF-8 SVG string.
 *
 * The SVG uses a coordinate system where Y grows downward (SVG convention),
 * mirroring the layout's Y axis so that North is at the top. Coordinates are
 * expressed in pixels derived from `scalePx` (meters → pixels).
 *
 * @param graph  Consolidated partition graph (with openings).
 * @param opts   Rendering options (all optional, sensible defaults).
 * @returns      Well-formed SVG string starting with `<svg`.
 */
export function renderSvgTechnical(
  graph: RectilinearPartitionGraph,
  opts: SvgRenderOptions = {},
): string {
  const scalePx = opts.scalePx ?? 50;
  const wallThickness = opts.wallThickness ?? 0.1; // meters
  const paddingPx = opts.paddingPx ?? 40;
  const doorArcRadius = opts.doorArcRadius ?? 0.8;
  const windowDepth = opts.windowDepth ?? 0.06;
  const labelFontSizePx = opts.labelFontSizePx ?? 12;

  const env = graph.buildableEnvelope;

  // SVG viewport dimensions (pixels)
  const svgW = Math.round(env.width * scalePx) + 2 * paddingPx;
  const svgH = Math.round(env.height * scalePx) + 2 * paddingPx;

  // Coordinate transform helpers —————————————————————————————————————————
  // Layout coords: origin bottom-left, Y up.
  // SVG coords:    origin top-left,    Y down.
  const tx = (mx: number): number => (mx - env.x) * scalePx + paddingPx;
  const ty = (my: number): number =>
    svgH - paddingPx - (my - env.y) * scalePx;
  const ts = (meters: number): number => meters * scalePx;

  // Collect SVG elements
  const parts: string[] = [];

  // ── Room fills ────────────────────────────────────────────────────────────
  const FILL_PALETTE: Record<string, string> = {
    LIVING_ROOM: '#e8f4fd',
    KITCHEN: '#fef9e7',
    BEDROOM: '#eafaf1',
    BATHROOM: '#fdf2f8',
    DINING_ROOM: '#fef5e4',
    HALL: '#f2f3f4',
    CIRCULATION: '#f0f0f0',
    STORAGE: '#f9f9f9',
    OFFICE: '#eaf2ff',
  };
  const DEFAULT_FILL = '#f5f5f5';

  const sortedFaces = Object.values(graph.faces).sort((a, b) =>
    a.id.localeCompare(b.id),
  );

  for (const face of sortedFaces) {
    const r = faceRect(face, graph);
    const fill = FILL_PALETTE[face.roomType] ?? DEFAULT_FILL;
    const px = tx(r.x);
    const py = ty(r.y + r.height); // top in SVG coords
    const pw = ts(r.width);
    const ph = ts(r.height);
    parts.push(
      `<rect x="${fmt(px)}" y="${fmt(py)}" width="${fmt(pw)}" height="${fmt(ph)}" ` +
        `fill="${fill}" stroke="none" data-face="${esc(face.id)}" />`,
    );
  }

  // ── Walls ─────────────────────────────────────────────────────────────────
  const sortedWalls = Object.values(graph.walls).sort((a, b) =>
    a.id.localeCompare(b.id),
  );

  const wallThPx = ts(wallThickness);

  for (const wall of sortedWalls) {
    // Draw wall as a thick line (stroke-linecap square to close corners).
    const x1 = tx(wall.from.x);
    const y1 = ty(wall.from.y);
    const x2 = tx(wall.to.x);
    const y2 = ty(wall.to.y);
    parts.push(
      `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" ` +
        `stroke="#2c3e50" stroke-width="${fmt(wallThPx * 2)}" stroke-linecap="square" ` +
        `data-wall="${esc(wall.id)}" />`,
    );

    // ── Openings on this wall ──────────────────────────────────────────────
    for (const opening of wall.openings) {
      const openingSvg = renderOpening(
        opening,
        wall,
        graph,
        tx,
        ty,
        ts,
        wallThickness,
        doorArcRadius,
        windowDepth,
      );
      if (openingSvg) parts.push(openingSvg);
    }
  }

  // ── Room labels ───────────────────────────────────────────────────────────
  for (const face of sortedFaces) {
    const label = roomLabel(face);
    const r = faceRect(face, graph);
    const cx = tx(r.x + r.width / 2);
    const cy = ty(r.y + r.height / 2);
    parts.push(
      `<text x="${fmt(cx)}" y="${fmt(cy)}" ` +
        `text-anchor="middle" dominant-baseline="middle" ` +
        `font-family="sans-serif" font-size="${labelFontSizePx}" fill="#2c3e50" ` +
        `data-label="${esc(face.id)}">${esc(label)}</text>`,
    );
  }

  // ── Dimension annotations (envelope) ─────────────────────────────────────
  const dimParts = renderDimensions(env, tx, ty, ts, paddingPx);
  parts.push(...dimParts);

  // ── SVG root ──────────────────────────────────────────────────────────────
  const body = parts.join('\n  ');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `width="${svgW}" height="${svgH}" ` +
    `viewBox="0 0 ${svgW} ${svgH}" ` +
    `data-engine="AGES" data-format="SVG_TECHNICAL">\n  ` +
    body +
    `\n</svg>`
  );
}

// ---------------------------------------------------------------------------
// Opening renderers
// ---------------------------------------------------------------------------

function renderOpening(
  opening: Opening,
  wall: WallSegment,
  _graph: RectilinearPartitionGraph,
  tx: (mx: number) => number,
  ty: (my: number) => number,
  ts: (m: number) => number,
  wallThickness: number,
  doorArcRadius: number,
  windowDepth: number,
): string | null {
  const len = wallLength(wall);
  if (len === 0) return null;

  // Unit vector along the wall (from → to).
  const dx = wall.to.x - wall.from.x;
  const dy = wall.to.y - wall.from.y;
  const ux = dx / len;
  const uy = dy / len;

  // Normal (perpendicular, pointing to positive side = interior).
  // In SVG Y is flipped so we negate ny.
  const nx = -uy;
  const ny = ux; // layout normal; will be flipped in SVG below

  // Start and end points of the opening in layout coords.
  const startLx = wall.from.x + ux * opening.offset;
  const startLy = wall.from.y + uy * opening.offset;
  const endLx = startLx + ux * opening.width;
  const endLy = startLy + uy * opening.width;

  if (opening.kind === 'DOOR') {
    return renderDoor(
      startLx, startLy, endLx, endLy,
      nx, ny,
      tx, ty, ts,
      wallThickness,
      doorArcRadius,
      opening.id,
    );
  }

  if (opening.kind === 'WINDOW') {
    return renderWindow(
      startLx, startLy, endLx, endLy,
      nx, ny,
      tx, ty, ts,
      wallThickness,
      windowDepth,
      opening.id,
    );
  }

  return null;
}

/**
 * Renders a door as:
 *  - A gap in the wall (white rectangle to mask the wall stroke).
 *  - An arc from the hinge point sweeping 90° to show the door swing.
 *  - A thin line from hinge to arc end (door leaf).
 */
function renderDoor(
  sx: number, sy: number, ex: number, ey: number,
  nx: number, ny: number,
  tx: (mx: number) => number,
  ty: (my: number) => number,
  ts: (m: number) => number,
  wallThickness: number,
  arcRadius: number,
  id: string,
): string {
  // Hinge at start point of door opening.
  const hingeSvgX = tx(sx);
  const hingeSvgY = ty(sy);

  // Door leaf end (full door width along wall).
  const leafEndX = tx(ex);
  const leafEndY = ty(ey);

  // Arc end point: swing 90° inward (along normal direction).
  // In SVG coords, Y is flipped: uy contribution becomes -uy.
  const arcEndX = tx(sx + nx * arcRadius);
  const arcEndY = ty(sy - ny * arcRadius); // ny flip for SVG

  const r = ts(arcRadius);

  // Mask gap over the wall line.
  const gapW = ts(ex - sx + (ex - sx)) || ts(arcRadius * 0.1); // rough gap
  const wallTh = ts(wallThickness * 3);
  const gapSvgX = Math.min(hingeSvgX, leafEndX) - wallTh;
  const gapSvgY = Math.min(hingeSvgY, leafEndY) - wallTh;
  const gapSvgW = Math.abs(leafEndX - hingeSvgX) + wallTh * 2;
  const gapSvgH = Math.abs(leafEndY - hingeSvgY) + wallTh * 2;

  return (
    `<g data-opening="${esc(id)}" data-kind="DOOR">\n` +
    // White gap mask
    `    <rect x="${fmt(gapSvgX)}" y="${fmt(gapSvgY)}" ` +
    `width="${fmt(gapSvgW)}" height="${fmt(gapSvgH)}" fill="white" stroke="none" />\n` +
    // Door leaf line
    `    <line x1="${fmt(hingeSvgX)}" y1="${fmt(hingeSvgY)}" ` +
    `x2="${fmt(arcEndX)}" y2="${fmt(arcEndY)}" ` +
    `stroke="#2c3e50" stroke-width="1" />\n` +
    // Arc sweep (large-arc=0, sweep=1 → clockwise in SVG)
    `    <path d="M ${fmt(hingeSvgX)},${fmt(hingeSvgY)} ` +
    `L ${fmt(leafEndX)},${fmt(leafEndY)} ` +
    `A ${fmt(r)},${fmt(r)} 0 0 0 ${fmt(arcEndX)},${fmt(arcEndY)} Z" ` +
    `fill="#cce5ff" fill-opacity="0.5" stroke="#2c3e50" stroke-width="0.8" />\n` +
    `  </g>`
  );
}

/**
 * Renders a window as a pair of parallel lines crossing the wall thickness,
 * plus a thin white mask to break the wall stroke.
 */
function renderWindow(
  sx: number, sy: number, ex: number, ey: number,
  nx: number, ny: number,
  tx: (mx: number) => number,
  ty: (my: number) => number,
  ts: (m: number) => number,
  wallThickness: number,
  windowDepth: number,
  id: string,
): string {
  const wt = ts(wallThickness);
  const wd = ts(windowDepth);

  // Four corners of the window sill opening (slightly inset from wall faces).
  const x1 = tx(sx + nx * windowDepth);
  const y1 = ty(sy - ny * windowDepth);
  const x2 = tx(ex + nx * windowDepth);
  const y2 = ty(ey - ny * windowDepth);
  const x3 = tx(ex - nx * windowDepth);
  const y3 = ty(ey + ny * windowDepth);
  const x4 = tx(sx - nx * windowDepth);
  const y4 = ty(sy + ny * windowDepth);

  // White mask gap
  const wallThPx = ts(wallThickness * 3);
  const mSx = tx(sx);
  const mSy = ty(sy);
  const mEx = tx(ex);
  const mEy = ty(ey);
  const gapX = Math.min(mSx, mEx) - wallThPx;
  const gapY = Math.min(mSy, mEy) - wallThPx;
  const gapW = Math.abs(mEx - mSx) + wallThPx * 2;
  const gapH = Math.abs(mEy - mSy) + wallThPx * 2;

  void wt;
  void wd;

  return (
    `<g data-opening="${esc(id)}" data-kind="WINDOW">\n` +
    `    <rect x="${fmt(gapX)}" y="${fmt(gapY)}" ` +
    `width="${fmt(gapW)}" height="${fmt(gapH)}" fill="white" stroke="none" />\n` +
    // Two sill lines
    `    <line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" ` +
    `stroke="#2c3e50" stroke-width="1" />\n` +
    `    <line x1="${fmt(x3)}" y1="${fmt(y3)}" x2="${fmt(x4)}" y2="${fmt(y4)}" ` +
    `stroke="#2c3e50" stroke-width="1" />\n` +
    `  </g>`
  );
}

// ---------------------------------------------------------------------------
// Dimension annotations
// ---------------------------------------------------------------------------

function renderDimensions(
  env: Rect,
  tx: (mx: number) => number,
  ty: (my: number) => number,
  ts: (m: number) => number,
  paddingPx: number,
): string[] {
  const parts: string[] = [];
  const tickH = 6;
  const fontSize = 11;
  const offset = Math.round(paddingPx * 0.6);

  // Horizontal dimension (width) — below envelope
  {
    const x1 = tx(env.x);
    const y1 = ty(env.y) + offset;
    const x2 = tx(env.x + env.width);
    const y2 = y1;
    const mid = (x1 + x2) / 2;
    const label = `${fmtDim(env.width)} m`;
    parts.push(
      `<g data-dim="width">\n` +
        `    <line x1="${x1}" y1="${y1 - tickH}" x2="${x1}" y2="${y1 + tickH}" stroke="#7f8c8d" stroke-width="1" />\n` +
        `    <line x1="${x2}" y1="${y2 - tickH}" x2="${x2}" y2="${y2 + tickH}" stroke="#7f8c8d" stroke-width="1" />\n` +
        `    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#7f8c8d" stroke-width="1" />\n` +
        `    <text x="${fmt(mid)}" y="${fmt(y1 + 14)}" text-anchor="middle" font-family="sans-serif" ` +
        `font-size="${fontSize}" fill="#7f8c8d">${esc(label)}</text>\n` +
        `  </g>`,
    );
  }

  // Vertical dimension (height) — left of envelope
  {
    const x1 = tx(env.x) - offset;
    const y1 = ty(env.y + env.height);
    const y2 = ty(env.y);
    const mid = (y1 + y2) / 2;
    const label = `${fmtDim(env.height)} m`;
    parts.push(
      `<g data-dim="height">\n` +
        `    <line x1="${x1 - tickH}" y1="${y1}" x2="${x1 + tickH}" y1="${y1}" ` +
        // SVG line needs y2 not y1 for second point
        `y2="${y1}" stroke="#7f8c8d" stroke-width="1" />\n` +
        `    <line x1="${x1 - tickH}" y1="${y2}" x2="${x1 + tickH}" y2="${y2}" stroke="#7f8c8d" stroke-width="1" />\n` +
        `    <line x1="${x1}" y1="${y1}" x2="${x1}" y2="${y2}" stroke="#7f8c8d" stroke-width="1" />\n` +
        `    <text x="${fmt(x1 - 16)}" y="${fmt(mid)}" text-anchor="middle" ` +
        `font-family="sans-serif" font-size="${fontSize}" fill="#7f8c8d" ` +
        `transform="rotate(-90 ${fmt(x1 - 16)} ${fmt(mid)})">${esc(label)}</text>\n` +
        `  </g>`,
    );
  }

  return parts;
}

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

function roomLabel(face: RoomFace): string {
  return face.roomType
    .split('_')
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

function fmt(n: number): string {
  return n.toFixed(2);
}

function fmtDim(n: number): string {
  return n.toFixed(2);
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
