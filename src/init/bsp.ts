/**
 * Inicialización BSP (Binary Space Partitioning) para la Etapa 3.2.
 *
 * Divide recursivamente el `buildableEnvelope` con cortes axiales muestreados,
 * asigna habitaciones a hojas en orden determinístico por área y construye un
 * `RectilinearPartitionGraph` válido.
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

/** Subconjunto mínimo de `EngineConfig` requerido por la inicialización BSP. */
export type BspInitConfig = {
  geometry: {
    eps: number;
    minWallLength: number;
    minDimension: number;
  };
  initialization: {
    enableZoningBias: boolean;
  };
};

type PartitionItem =
  | { kind: 'room'; value: number; instance: RoomInstance }
  | { kind: 'exterior'; value: number };

type Leaf = {
  rect: Rect;
  item: PartitionItem;
};

type RectWithFace = { rect: Rect; faceId: string };
type EdgeOnLine = { lo: number; hi: number; faceId: string };

export function initializeWithBsp(
  program: Program,
  site: SiteContext,
  config: BspInitConfig,
  rng: Rng,
): RectilinearPartitionGraph {
  if (program.rooms.length === 0) {
    throw new Error('initializeWithBsp: program.rooms está vacío');
  }

  const eps = config.geometry.eps;
  const minDimension = config.geometry.minDimension;
  const minWallLength = config.geometry.minWallLength;
  const envelope = site.buildableEnvelope;
  const envelopeArea = envelope.width * envelope.height;
  const targetSum = program.rooms.reduce((sum, room) => sum + room.targetArea, 0);

  if (targetSum > envelopeArea + eps) {
    throw new Error(
      `initializeWithBsp: suma de targetArea (${targetSum}) excede el envelope (${envelopeArea})`,
    );
  }

  // MVP: zoning bias fuera de alcance; se mantiene para compatibilidad de firma.
  void config.initialization.enableZoningBias;

  const sortedRooms = [...program.rooms].sort((a, b) => {
    if (b.targetArea !== a.targetArea) return b.targetArea - a.targetArea;
    return a.id.localeCompare(b.id);
  });

  const items: PartitionItem[] = sortedRooms.map((room) => ({
    kind: 'room',
    value: room.targetArea,
    instance: room,
  }));

  const leftover = envelopeArea - targetSum;
  if (leftover > eps) {
    items.push({ kind: 'exterior', value: leftover });
  }

  const leaves = partitionRecursive(
    envelope,
    items,
    rng,
    minDimension,
    minWallLength,
    eps,
  );

  const rectsWithFace: RectWithFace[] = leaves.map((leaf, index) => ({
    rect: leaf.rect,
    faceId: makeFaceId(index + 1),
  }));

  const walls = buildWalls(rectsWithFace, envelope, site, eps);

  const faces: Record<string, RoomFace> = {};
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i]!;
    const faceId = rectsWithFace[i]!.faceId;

    const boundary = computeFaceBoundary(leaf.rect, faceId, walls, eps);
    if (leaf.item.kind === 'exterior') {
      faces[faceId] = {
        id: faceId,
        roomInstanceId: 'exterior-space',
        roomType: 'CIRCULATION',
        category: 'EXTERIOR_SPACE',
        boundary,
      };
      continue;
    }

    const room = leaf.item.instance;
    faces[faceId] = {
      id: faceId,
      roomInstanceId: room.id,
      roomType: room.type,
      category: room.category,
      boundary,
    };
  }

  const wallsRecord: Record<string, WallSegment> = {};
  for (const wall of walls) {
    wallsRecord[wall.id] = wall;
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

function partitionRecursive(
  rect: Rect,
  items: PartitionItem[],
  rng: Rng,
  minDimension: number,
  minWallLength: number,
  eps: number,
): Leaf[] {
  if (items.length === 1) {
    return [{ rect: normalizeRect(rect, eps), item: items[0]! }];
  }

  const splitOrientation: Orientation =
    rect.width >= rect.height ? 'VERTICAL' : 'HORIZONTAL';

  const split = splitItemsByArea(items);
  const totalArea = split.leftArea + split.rightArea;
  const leftRatio = split.leftArea / totalArea;

  const [firstRect, secondRect] = splitRect(
    rect,
    splitOrientation,
    leftRatio,
    rng,
    minDimension,
    minWallLength,
    eps,
  );

  return [
    ...partitionRecursive(
      firstRect,
      split.leftItems,
      rng,
      minDimension,
      minWallLength,
      eps,
    ),
    ...partitionRecursive(
      secondRect,
      split.rightItems,
      rng,
      minDimension,
      minWallLength,
      eps,
    ),
  ];
}

function splitItemsByArea(items: PartitionItem[]): {
  leftItems: PartitionItem[];
  rightItems: PartitionItem[];
  leftArea: number;
  rightArea: number;
} {
  let total = 0;
  for (const item of items) total += item.value;

  let bestIndex = 1;
  let bestDistance = Number.POSITIVE_INFINITY;
  let running = 0;

  for (let index = 1; index < items.length; index++) {
    running += items[index - 1]!.value;
    const distance = Math.abs(total / 2 - running);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }

  const leftItems = items.slice(0, bestIndex);
  const rightItems = items.slice(bestIndex);
  const leftArea = leftItems.reduce((acc, item) => acc + item.value, 0);
  const rightArea = rightItems.reduce((acc, item) => acc + item.value, 0);

  return { leftItems, rightItems, leftArea, rightArea };
}

function splitRect(
  rect: Rect,
  orientation: Orientation,
  leftRatio: number,
  rng: Rng,
  minDimension: number,
  minWallLength: number,
  eps: number,
): [Rect, Rect] {
  if (orientation === 'VERTICAL') {
    const xMin = rect.x + minDimension;
    const xMax = rect.x + rect.width - minDimension;
    if (xMax < xMin - eps) {
      throw new Error('initializeWithBsp: no hay espacio para un corte vertical válido');
    }

    const ideal = rect.x + rect.width * leftRatio;
    const sampled = sampleCut(ideal, xMin, xMax, rng, minWallLength, eps);
    const cut = snapToGrid(sampled, eps);

    const leftRect: Rect = {
      x: rect.x,
      y: rect.y,
      width: snapToGrid(cut - rect.x, eps),
      height: rect.height,
    };
    const rightRect: Rect = {
      x: cut,
      y: rect.y,
      width: snapToGrid(rect.x + rect.width - cut, eps),
      height: rect.height,
    };

    return [normalizeRect(leftRect, eps), normalizeRect(rightRect, eps)];
  }

  const yMin = rect.y + minDimension;
  const yMax = rect.y + rect.height - minDimension;
  if (yMax < yMin - eps) {
    throw new Error('initializeWithBsp: no hay espacio para un corte horizontal válido');
  }

  const ideal = rect.y + rect.height * leftRatio;
  const sampled = sampleCut(ideal, yMin, yMax, rng, minWallLength, eps);
  const cut = snapToGrid(sampled, eps);

  const bottomRect: Rect = {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: snapToGrid(cut - rect.y, eps),
  };
  const topRect: Rect = {
    x: rect.x,
    y: cut,
    width: rect.width,
    height: snapToGrid(rect.y + rect.height - cut, eps),
  };

  return [normalizeRect(bottomRect, eps), normalizeRect(topRect, eps)];
}

/**
 * Muestrea alrededor del corte ideal con una perturbación suave para evitar
 * layouts completamente rígidos.
 */
function sampleCut(
  ideal: number,
  min: number,
  max: number,
  rng: Rng,
  minWallLength: number,
  eps: number,
): number {
  if (max - min <= eps) return min;

  const span = max - min;
  const maxJitter = span * 0.1;
  const jitter = (rng.nextFloat() * 2 - 1) * maxJitter;
  const candidate = ideal + jitter;
  const quantized = quantizeToStep(candidate, minWallLength);

  if (quantized < min) return min;
  if (quantized > max) return max;
  return quantized;
}

function quantizeToStep(value: number, step: number): number {
  if (step <= 0) return value;
  return Math.round(value / step) * step;
}

function normalizeRect(rect: Rect, eps: number): Rect {
  return {
    x: snapToGrid(rect.x, eps),
    y: snapToGrid(rect.y, eps),
    width: snapToGrid(rect.width, eps),
    height: snapToGrid(rect.height, eps),
  };
}

function buildWalls(
  rectsWithFace: RectWithFace[],
  envelope: Rect,
  site: SiteContext,
  eps: number,
): WallSegment[] {
  const horizMap = new Map<number, { below: EdgeOnLine[]; above: EdgeOnLine[] }>();
  const vertMap = new Map<number, { west: EdgeOnLine[]; east: EdgeOnLine[] }>();

  for (const rwf of rectsWithFace) {
    const rect = rwf.rect;
    const yBottom = snapToGrid(rect.y, eps);
    const yTop = snapToGrid(rect.y + rect.height, eps);
    const xLeft = snapToGrid(rect.x, eps);
    const xRight = snapToGrid(rect.x + rect.width, eps);

    addHoriz(horizMap, yTop, 'below', { lo: xLeft, hi: xRight, faceId: rwf.faceId });
    addHoriz(horizMap, yBottom, 'above', { lo: xLeft, hi: xRight, faceId: rwf.faceId });
    addVert(vertMap, xRight, 'west', { lo: yBottom, hi: yTop, faceId: rwf.faceId });
    addVert(vertMap, xLeft, 'east', { lo: yBottom, hi: yTop, faceId: rwf.faceId });
  }

  const walls: WallSegment[] = [];
  let wallCounter = 0;

  const horizEntries = [...horizMap.entries()].sort((a, b) => a[0] - b[0]);
  for (const [y, group] of horizEntries) {
    const xSet = new Set<number>();
    for (const edge of group.below) {
      xSet.add(edge.lo);
      xSet.add(edge.hi);
    }
    for (const edge of group.above) {
      xSet.add(edge.lo);
      xSet.add(edge.hi);
    }

    const xs = [...xSet].sort((a, b) => a - b);
    for (let i = 0; i < xs.length - 1; i++) {
      const x1 = xs[i]!;
      const x2 = xs[i + 1]!;
      if (x2 - x1 < eps) continue;

      const mid = (x1 + x2) / 2;
      const below = group.below.find((edge) => edge.lo - eps < mid && mid < edge.hi + eps);
      const above = group.above.find((edge) => edge.lo - eps < mid && mid < edge.hi + eps);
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

  const vertEntries = [...vertMap.entries()].sort((a, b) => a[0] - b[0]);
  for (const [x, group] of vertEntries) {
    const ySet = new Set<number>();
    for (const edge of group.west) {
      ySet.add(edge.lo);
      ySet.add(edge.hi);
    }
    for (const edge of group.east) {
      ySet.add(edge.lo);
      ySet.add(edge.hi);
    }

    const ys = [...ySet].sort((a, b) => a - b);
    for (let i = 0; i < ys.length - 1; i++) {
      const y1 = ys[i]!;
      const y2 = ys[i + 1]!;
      if (y2 - y1 < eps) continue;

      const mid = (y1 + y2) / 2;
      const west = group.west.find((edge) => edge.lo - eps < mid && mid < edge.hi + eps);
      const east = group.east.find((edge) => edge.lo - eps < mid && mid < edge.hi + eps);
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
    else if (Math.abs(axisCoord - (envelope.y + envelope.height)) < eps) {
      direction = 'NORTH';
    }
  } else {
    if (Math.abs(axisCoord - envelope.x) < eps) direction = 'WEST';
    else if (Math.abs(axisCoord - (envelope.x + envelope.width)) < eps) {
      direction = 'EAST';
    }
  }

  if (direction === null) return 'EXTERIOR';
  if (site.frontEdge === direction) return 'FRONT';
  if (oppositeDirection(site.frontEdge) === direction) return 'REAR';
  if (site.partyWalls.includes(direction)) return 'PARTY_WALL';
  return 'SIDE';
}

function oppositeDirection(direction: CardinalDirection): CardinalDirection {
  switch (direction) {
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

  const wallsInsideX = (wall: WallSegment): boolean =>
    Math.min(wall.from.x, wall.to.x) >= xMin - eps &&
    Math.max(wall.from.x, wall.to.x) <= xMax + eps;
  const wallsInsideY = (wall: WallSegment): boolean =>
    Math.min(wall.from.y, wall.to.y) >= yMin - eps &&
    Math.max(wall.from.y, wall.to.y) <= yMax + eps;

  const boundary: string[] = [];

  const bottom = walls
    .filter(
      (wall) =>
        wall.orientation === 'HORIZONTAL' &&
        Math.abs(wall.from.y - yMin) < eps &&
        wall.positiveSideFaceId === faceId &&
        wallsInsideX(wall),
    )
    .sort((a, b) => Math.min(a.from.x, a.to.x) - Math.min(b.from.x, b.to.x));
  boundary.push(...bottom.map((wall) => wall.id));

  const right = walls
    .filter(
      (wall) =>
        wall.orientation === 'VERTICAL' &&
        Math.abs(wall.from.x - xMax) < eps &&
        wall.negativeSideFaceId === faceId &&
        wallsInsideY(wall),
    )
    .sort((a, b) => Math.min(a.from.y, a.to.y) - Math.min(b.from.y, b.to.y));
  boundary.push(...right.map((wall) => wall.id));

  const top = walls
    .filter(
      (wall) =>
        wall.orientation === 'HORIZONTAL' &&
        Math.abs(wall.from.y - yMax) < eps &&
        wall.negativeSideFaceId === faceId &&
        wallsInsideX(wall),
    )
    .sort((a, b) => Math.min(b.from.x, b.to.x) - Math.min(a.from.x, a.to.x));
  boundary.push(...top.map((wall) => wall.id));

  const left = walls
    .filter(
      (wall) =>
        wall.orientation === 'VERTICAL' &&
        Math.abs(wall.from.x - xMin) < eps &&
        wall.positiveSideFaceId === faceId &&
        wallsInsideY(wall),
    )
    .sort((a, b) => Math.min(b.from.y, b.to.y) - Math.min(a.from.y, a.to.y));
  boundary.push(...left.map((wall) => wall.id));

  return boundary;
}

function makeFaceId(n: number): string {
  return `face-${String(n).padStart(4, '0')}`;
}

function makeWallId(n: number): string {
  return `wall-${String(n).padStart(4, '0')}`;
}
