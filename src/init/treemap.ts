/**
 * Inicialización TREEMAP (squarified treemap, Bruls/Huizing/van Wijk 2000).
 *
 * Estrategia MVP de la Spec §4 Etapa 1.
 *
 * Recibe un `Program` y `SiteContext`, produce un `RectilinearPartitionGraph`
 * válido (pasa `assertPartitionInvariants` en STRICT) con una cara por
 * habitación. Si la suma de `targetArea` no llena el envelope, el remanente
 * se instancia como una cara `EXTERIOR_SPACE`.
 *
 * Restricciones MVP (Spec §1):
 * - `enableZoningBias: false` siempre. La variante por categoría es V1.1+.
 * - El envelope debe ser rectangular (validado upstream por prevalidación).
 *
 * El algoritmo es determinístico: dada la misma entrada, produce el mismo grafo
 * byte-a-byte. El parámetro `rng` se acepta por consistencia con la firma del
 * resto del motor pero no se consume; squarify no necesita aleatoriedad.
 */

import type {
  BoundaryType,
  CardinalDirection,
  Orientation,
  Rect,
  RectilinearPartitionGraph,
  RoomFace,
  WallSegment,
} from '../core/types.js';
import type { Program, RoomInstance } from '../model/program.js';
import type { SiteContext } from '../model/site.js';
import type { Rng } from '../core/rng.js';
import { snapToGrid } from '../core/geometry.js';

/** Subconjunto mínimo de `EngineConfig` requerido por la inicialización. */
export type TreemapInitConfig = {
  geometry: {
    eps: number;
    minWallLength: number;
    minDimension: number;
  };
  initialization: {
    enableZoningBias: boolean;
  };
};

// =============================================================================
// API pública
// =============================================================================

export function initializeWithTreemap(
  program: Program,
  site: SiteContext,
  config: TreemapInitConfig,
  rng: Rng,
): RectilinearPartitionGraph {
  // RNG no se consume en MVP; firma reservada para `PERTURBED_TREEMAP` (V2).
  void rng;

  if (program.rooms.length === 0) {
    throw new Error('initializeWithTreemap: program.rooms está vacío');
  }

  const eps = config.geometry.eps;
  const envelope = site.buildableEnvelope;
  const envelopeArea = envelope.width * envelope.height;
  const targetSum = program.rooms.reduce((s, r) => s + r.targetArea, 0);

  if (targetSum > envelopeArea + eps) {
    throw new Error(
      `initializeWithTreemap: suma de targetArea (${targetSum}) excede el envelope (${envelopeArea})`,
    );
  }

  const leftover = envelopeArea - targetSum;
  const includesExteriorSpace = leftover > eps;

  // Lista de items en orden estable (rooms primero, EXTERIOR_SPACE al final).
  type Item =
    | { kind: 'room'; faceId: string; value: number; instance: RoomInstance }
    | { kind: 'exterior'; faceId: string; value: number };
  const items: Item[] = program.rooms.map((r, i) => ({
    kind: 'room',
    faceId: makeFaceId(i + 1),
    value: r.targetArea,
    instance: r,
  }));
  if (includesExteriorSpace) {
    items.push({
      kind: 'exterior',
      faceId: makeFaceId(items.length + 1),
      value: leftover,
    });
  }

  // Squarify ordena los items por valor; necesitamos preservar el mapeo
  // posicional (cada rect se asocia al item que lo originó).
  const rects = squarify(
    items.map((it) => it.value),
    envelope,
    eps,
  );

  type RectWithFace = { rect: Rect; faceId: string };
  const rectsWithFace: RectWithFace[] = rects.map((rect, i) => ({
    rect,
    faceId: items[i]!.faceId,
  }));

  const walls = buildWalls(rectsWithFace, envelope, site, eps);

  const faces: Record<string, RoomFace> = {};
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const rect = rects[i]!;
    const boundary = computeFaceBoundary(rect, item.faceId, walls, eps);
    if (item.kind === 'exterior') {
      faces[item.faceId] = {
        id: item.faceId,
        roomInstanceId: 'exterior-space',
        roomType: 'CIRCULATION',
        category: 'EXTERIOR_SPACE',
        boundary,
      };
    } else {
      faces[item.faceId] = {
        id: item.faceId,
        roomInstanceId: item.instance.id,
        roomType: item.instance.type,
        category: item.instance.category,
        boundary,
      };
    }
  }

  const wallsRecord: Record<string, WallSegment> = {};
  for (const w of walls) {
    wallsRecord[w.id] = w;
  }

  return {
    faces,
    walls: wallsRecord,
    entryPoint: { ...site.entryPoint },
    buildableEnvelope: { ...envelope },
    unit: 'meter',
    eps,
  };
}

// =============================================================================
// Squarified treemap (Bruls et al. 2000)
// =============================================================================

/**
 * Particiona `envelope` en rectángulos cuyas áreas son `values`. La suma de
 * `values` debe coincidir con el área del envelope (modulo eps); el caller
 * garantiza esto añadiendo un item EXTERIOR_SPACE con el remanente.
 *
 * Devuelve los rectángulos en el mismo orden que `values` (preservación
 * posicional, no el orden interno por valor descendente).
 */
function squarify(values: number[], envelope: Rect, eps: number): Rect[] {
  if (values.length === 0) return [];

  type Item = { value: number; originalIndex: number };
  const items: Item[] = values.map((v, i) => ({ value: v, originalIndex: i }));
  // Sort descendente; tie-break por originalIndex ascendente para determinismo.
  items.sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return a.originalIndex - b.originalIndex;
  });

  const result: Rect[] = new Array(values.length) as Rect[];
  let pending: Item[] = items.slice();
  let container: Rect = { ...envelope };

  while (pending.length > 0) {
    const shortSide = Math.min(container.width, container.height);
    const row: Item[] = [];

    while (row.length < pending.length) {
      const next = pending[row.length]!;
      const oldWorst =
        row.length === 0 ? Infinity : worst(row.map((r) => r.value), shortSide);
      const newWorst = worst([...row.map((r) => r.value), next.value], shortSide);
      if (row.length === 0 || newWorst <= oldWorst) {
        row.push(next);
      } else {
        break;
      }
    }

    const rowSum = row.reduce((s, r) => s + r.value, 0);

    if (container.width <= container.height) {
      // Fila a lo largo del borde inferior (orientación horizontal).
      const rowHeight = rowSum / container.width;
      let x = container.x;
      for (const item of row) {
        const w = item.value / rowHeight;
        result[item.originalIndex] = {
          x,
          y: container.y,
          width: w,
          height: rowHeight,
        };
        x += w;
      }
      container = {
        x: container.x,
        y: container.y + rowHeight,
        width: container.width,
        height: container.height - rowHeight,
      };
    } else {
      // Fila a lo largo del borde izquierdo (orientación vertical).
      const rowWidth = rowSum / container.height;
      let y = container.y;
      for (const item of row) {
        const h = item.value / rowWidth;
        result[item.originalIndex] = {
          x: container.x,
          y,
          width: rowWidth,
          height: h,
        };
        y += h;
      }
      container = {
        x: container.x + rowWidth,
        y: container.y,
        width: container.width - rowWidth,
        height: container.height,
      };
    }

    pending = pending.slice(row.length);
  }

  // Snap a la grilla de eps para evitar drift de punto flotante.
  return result.map((r) => ({
    x: snapToGrid(r.x, eps),
    y: snapToGrid(r.y, eps),
    width: snapToGrid(r.width, eps),
    height: snapToGrid(r.height, eps),
  }));
}

/** Métrica del paper: peor aspect ratio de los valores en una fila de lado `side`. */
function worst(values: number[], side: number): number {
  if (values.length === 0) return Infinity;
  let sum = 0;
  let maxV = -Infinity;
  let minV = Infinity;
  for (const v of values) {
    sum += v;
    if (v > maxV) maxV = v;
    if (v < minV) minV = v;
  }
  if (minV <= 0 || sum <= 0 || side <= 0) return Infinity;
  const sum2 = sum * sum;
  const side2 = side * side;
  return Math.max((side2 * maxV) / sum2, sum2 / (side2 * minV));
}

// =============================================================================
// Construcción de muros y caras
// =============================================================================

type RectWithFace = { rect: Rect; faceId: string };

/** Edge candidate sobre una línea axial (horizontal: y fijo; vertical: x fijo). */
type EdgeOnLine = { lo: number; hi: number; faceId: string };

/**
 * Construye todos los `WallSegment` que delimitan los rectángulos.
 *
 * Algoritmo: para cada coordenada y donde algún rectángulo tiene tope o piso,
 * recolecta los edges "abajo" (rect cuyo techo está en y) y "arriba" (rect cuyo
 * piso está en y), y barre por x emitiendo un wall por cada intervalo donde
 * (face_abajo, face_arriba) es constante. Análogo para verticales.
 */
function buildWalls(
  rectsWithFace: RectWithFace[],
  envelope: Rect,
  site: SiteContext,
  eps: number,
): WallSegment[] {
  const horizMap = new Map<number, { below: EdgeOnLine[]; above: EdgeOnLine[] }>();
  const vertMap = new Map<number, { west: EdgeOnLine[]; east: EdgeOnLine[] }>();

  for (const rwf of rectsWithFace) {
    const r = rwf.rect;
    const yBottom = snapToGrid(r.y, eps);
    const yTop = snapToGrid(r.y + r.height, eps);
    const xLeft = snapToGrid(r.x, eps);
    const xRight = snapToGrid(r.x + r.width, eps);

    addHoriz(horizMap, yTop, 'below', { lo: xLeft, hi: xRight, faceId: rwf.faceId });
    addHoriz(horizMap, yBottom, 'above', { lo: xLeft, hi: xRight, faceId: rwf.faceId });
    addVert(vertMap, xRight, 'west', { lo: yBottom, hi: yTop, faceId: rwf.faceId });
    addVert(vertMap, xLeft, 'east', { lo: yBottom, hi: yTop, faceId: rwf.faceId });
  }

  const walls: WallSegment[] = [];
  let wallCounter = 0;

  // Walls horizontales: ordenar por y, luego por x.
  const horizEntries = [...horizMap.entries()].sort((a, b) => a[0] - b[0]);
  for (const [y, group] of horizEntries) {
    const xSet = new Set<number>();
    for (const e of group.below) {
      xSet.add(e.lo);
      xSet.add(e.hi);
    }
    for (const e of group.above) {
      xSet.add(e.lo);
      xSet.add(e.hi);
    }
    const xs = [...xSet].sort((a, b) => a - b);
    for (let i = 0; i < xs.length - 1; i++) {
      const x1 = xs[i]!;
      const x2 = xs[i + 1]!;
      if (x2 - x1 < eps) continue;
      const mid = (x1 + x2) / 2;
      const below = group.below.find((e) => e.lo - eps < mid && mid < e.hi + eps);
      const above = group.above.find((e) => e.lo - eps < mid && mid < e.hi + eps);
      if (!below && !above) continue;
      const isInterior = !!below && !!above;
      const boundaryType: BoundaryType = isInterior
        ? 'INTERIOR'
        : mapEnvelopeBoundary(y, 'HORIZONTAL', envelope, site, eps);
      const wall: WallSegment = {
        id: makeWallId(++wallCounter),
        from: { x: x1, y },
        to: { x: x2, y },
        orientation: 'HORIZONTAL',
        boundaryType,
        openings: [],
      };
      if (below) wall.negativeSideFaceId = below.faceId;
      if (above) wall.positiveSideFaceId = above.faceId;
      walls.push(wall);
    }
  }

  // Walls verticales: ordenar por x, luego por y.
  const vertEntries = [...vertMap.entries()].sort((a, b) => a[0] - b[0]);
  for (const [x, group] of vertEntries) {
    const ySet = new Set<number>();
    for (const e of group.west) {
      ySet.add(e.lo);
      ySet.add(e.hi);
    }
    for (const e of group.east) {
      ySet.add(e.lo);
      ySet.add(e.hi);
    }
    const ys = [...ySet].sort((a, b) => a - b);
    for (let i = 0; i < ys.length - 1; i++) {
      const y1 = ys[i]!;
      const y2 = ys[i + 1]!;
      if (y2 - y1 < eps) continue;
      const mid = (y1 + y2) / 2;
      const west = group.west.find((e) => e.lo - eps < mid && mid < e.hi + eps);
      const east = group.east.find((e) => e.lo - eps < mid && mid < e.hi + eps);
      if (!west && !east) continue;
      const isInterior = !!west && !!east;
      const boundaryType: BoundaryType = isInterior
        ? 'INTERIOR'
        : mapEnvelopeBoundary(x, 'VERTICAL', envelope, site, eps);
      const wall: WallSegment = {
        id: makeWallId(++wallCounter),
        from: { x, y: y1 },
        to: { x, y: y2 },
        orientation: 'VERTICAL',
        boundaryType,
        openings: [],
      };
      if (west) wall.negativeSideFaceId = west.faceId;
      if (east) wall.positiveSideFaceId = east.faceId;
      walls.push(wall);
    }
  }

  return walls;
}

function addHoriz(
  map: Map<number, { below: EdgeOnLine[]; above: EdgeOnLine[] }>,
  y: number,
  side: 'below' | 'above',
  edge: EdgeOnLine,
): void {
  let entry = map.get(y);
  if (!entry) {
    entry = { below: [], above: [] };
    map.set(y, entry);
  }
  entry[side].push(edge);
}

function addVert(
  map: Map<number, { west: EdgeOnLine[]; east: EdgeOnLine[] }>,
  x: number,
  side: 'west' | 'east',
  edge: EdgeOnLine,
): void {
  let entry = map.get(x);
  if (!entry) {
    entry = { west: [], east: [] };
    map.set(x, entry);
  }
  entry[side].push(edge);
}

/**
 * Mapea un edge sobre el perímetro del envelope a su `BoundaryType` según
 * `SiteContext`: `frontEdge` ⇒ FRONT, opuesto ⇒ REAR, en `partyWalls` ⇒
 * PARTY_WALL, resto ⇒ SIDE. Si no coincide con ningún borde (no debería
 * pasar para un wall de boundary), cae a EXTERIOR.
 */
function mapEnvelopeBoundary(
  axisCoord: number,
  orientation: Orientation,
  envelope: Rect,
  site: SiteContext,
  eps: number,
): BoundaryType {
  let direction: CardinalDirection | null = null;
  if (orientation === 'HORIZONTAL') {
    if (Math.abs(axisCoord - envelope.y) < eps) direction = 'SOUTH';
    else if (Math.abs(axisCoord - (envelope.y + envelope.height)) < eps)
      direction = 'NORTH';
  } else {
    if (Math.abs(axisCoord - envelope.x) < eps) direction = 'WEST';
    else if (Math.abs(axisCoord - (envelope.x + envelope.width)) < eps)
      direction = 'EAST';
  }
  if (direction === null) return 'EXTERIOR';
  if (site.frontEdge === direction) return 'FRONT';
  if (oppositeDirection(site.frontEdge) === direction) return 'REAR';
  if (site.partyWalls.includes(direction)) return 'PARTY_WALL';
  return 'SIDE';
}

function oppositeDirection(d: CardinalDirection): CardinalDirection {
  switch (d) {
    case 'NORTH':
      return 'SOUTH';
    case 'SOUTH':
      return 'NORTH';
    case 'EAST':
      return 'WEST';
    case 'WEST':
      return 'EAST';
  }
}

/**
 * Devuelve los wall ids que delimitan `rect` en orden CCW: bottom (izq→der),
 * right (abajo→arriba), top (der→izq), left (arriba→abajo).
 *
 * Cada lado puede estar fragmentado en varios walls si vecinos partieron el
 * borde; los walls se ordenan a lo largo del lado en la dirección CCW.
 */
function computeFaceBoundary(
  rect: Rect,
  faceId: string,
  walls: WallSegment[],
  eps: number,
): string[] {
  const xMin = rect.x;
  const xMax = rect.x + rect.width;
  const yMin = rect.y;
  const yMax = rect.y + rect.height;
  const result: string[] = [];

  const walls_inside_x = (w: WallSegment): boolean =>
    Math.min(w.from.x, w.to.x) >= xMin - eps &&
    Math.max(w.from.x, w.to.x) <= xMax + eps;
  const walls_inside_y = (w: WallSegment): boolean =>
    Math.min(w.from.y, w.to.y) >= yMin - eps &&
    Math.max(w.from.y, w.to.y) <= yMax + eps;

  // Bottom: y == yMin, face = positiveSideFaceId, ordenado ascendente por x.
  const bottom = walls
    .filter(
      (w) =>
        w.orientation === 'HORIZONTAL' &&
        Math.abs(w.from.y - yMin) < eps &&
        w.positiveSideFaceId === faceId &&
        walls_inside_x(w),
    )
    .sort((a, b) => Math.min(a.from.x, a.to.x) - Math.min(b.from.x, b.to.x));
  result.push(...bottom.map((w) => w.id));

  // Right: x == xMax, face = negativeSideFaceId, ordenado ascendente por y.
  const right = walls
    .filter(
      (w) =>
        w.orientation === 'VERTICAL' &&
        Math.abs(w.from.x - xMax) < eps &&
        w.negativeSideFaceId === faceId &&
        walls_inside_y(w),
    )
    .sort((a, b) => Math.min(a.from.y, a.to.y) - Math.min(b.from.y, b.to.y));
  result.push(...right.map((w) => w.id));

  // Top: y == yMax, face = negativeSideFaceId, ordenado descendente por x.
  const top = walls
    .filter(
      (w) =>
        w.orientation === 'HORIZONTAL' &&
        Math.abs(w.from.y - yMax) < eps &&
        w.negativeSideFaceId === faceId &&
        walls_inside_x(w),
    )
    .sort((a, b) => Math.min(b.from.x, b.to.x) - Math.min(a.from.x, a.to.x));
  result.push(...top.map((w) => w.id));

  // Left: x == xMin, face = positiveSideFaceId, ordenado descendente por y.
  const left = walls
    .filter(
      (w) =>
        w.orientation === 'VERTICAL' &&
        Math.abs(w.from.x - xMin) < eps &&
        w.positiveSideFaceId === faceId &&
        walls_inside_y(w),
    )
    .sort((a, b) => Math.min(b.from.y, b.to.y) - Math.min(a.from.y, a.to.y));
  result.push(...left.map((w) => w.id));

  return result;
}

// =============================================================================
// Helpers
// =============================================================================

function makeFaceId(n: number): string {
  return `face-${String(n).padStart(4, '0')}`;
}

function makeWallId(n: number): string {
  return `wall-${String(n).padStart(4, '0')}`;
}
