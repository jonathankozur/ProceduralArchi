import type {
  Opening,
  Point,
  RectilinearPartitionGraph,
  RoomCategory,
  RoomFace,
  RoomType,
  WallSegment,
} from '../core/types.js';
import { cloneGraph } from '../core/graph.js';
import { faceRect, snapToGrid, wallLength } from '../core/geometry.js';
import { canonicalFaceId, canonicalWallId } from '../core/ids.js';
import { assertPartitionInvariants } from '../core/invariants.js';
import type { Rng } from '../core/rng.js';
import type { ConnectionPolicy } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';
import type { Mutation, MutationProposal, RejectReason } from './types.js';

export type SplitAxis = 'X' | 'Y';

export type NewRoomAssignment = {
  roomInstanceId: string;
  roomType: RoomType;
  category: RoomCategory;
};

export type RequiredGeometryConfig = {
  eps: number;
  minWallLength: number;
  minDimension: number;
};

export class SplitRoomError extends Error {
  constructor(public readonly reason: RejectReason, message: string) {
    super(message);
    this.name = 'SplitRoomError';
  }
}

export const splitRoom: Mutation = {
  type: 'SPLIT_ROOM',
  propose: proposeSplitRoom,
};

export function proposeSplitRoom(
  graph: RectilinearPartitionGraph,
  rng: Rng,
  config: EngineConfig,
  policy: ConnectionPolicy,
): MutationProposal {
  void policy;

  const geometry = readGeometryConfig(graph, config);
  const candidates = Object.values(graph.faces)
    .filter((f) => isSplittable(f, graph, geometry))
    .sort((a, b) => a.id.localeCompare(b.id));

  if (candidates.length === 0) {
    return reject('NO_CANDIDATE');
  }

  const face = candidates[rng.nextInt(0, candidates.length - 1)]!;
  const rect = faceRect(face, graph);

  const axis = chooseCutAxis(rect, rng);
  const span = axis === 'X' ? rect.width : rect.height;
  if (span < 2 * geometry.minDimension - geometry.eps) {
    return reject('BOUND_VIOLATION');
  }

  const cutOffset = sampleCutOffset(span, geometry.minDimension, geometry.eps, rng);
  if (cutOffset === null) {
    return reject('BOUND_VIOLATION');
  }

  const newRoom = chooseNewRoomAssignment(face, graph);

  try {
    const trial = applySplit(graph, face.id, axis, cutOffset, newRoom, config);
    const violations = assertPartitionInvariants(trial, 'PERMISSIVE');
    if (violations.length > 0) {
      return reject('INVARIANT_VIOLATION');
    }
  } catch (error) {
    if (error instanceof SplitRoomError) {
      return reject(error.reason);
    }
    return reject('INVARIANT_VIOLATION');
  }

  return {
    ok: true,
    type: 'SPLIT_ROOM',
    apply: (g) => applySplit(g, face.id, axis, cutOffset, newRoom, config),
    describe: () =>
      `SPLIT face=${face.id} axis=${axis} cut=${cutOffset.toFixed(3)} ` +
      `new=${newRoom.roomType}`,
  };
}

export function applySplit(
  graph: RectilinearPartitionGraph,
  faceId: string,
  axis: SplitAxis,
  cutOffset: number,
  newRoom: NewRoomAssignment,
  config: EngineConfig,
): RectilinearPartitionGraph {
  const geometry = readGeometryConfig(graph, config);
  const sourceFace = graph.faces[faceId];
  if (!sourceFace) {
    throw new SplitRoomError('NO_CANDIDATE', `Face ${faceId} does not exist`);
  }
  if (!isRectangularFace(sourceFace, graph, geometry.eps)) {
    throw new SplitRoomError('UNSUPPORTED_GEOMETRY', `Face ${faceId} is not rectangular`);
  }

  const rect = faceRect(sourceFace, graph);
  const span = axis === 'X' ? rect.width : rect.height;
  if (cutOffset < geometry.minDimension - geometry.eps) {
    throw new SplitRoomError(
      'BOUND_VIOLATION',
      `cutOffset ${cutOffset} below minDimension ${geometry.minDimension}`,
    );
  }
  if (span - cutOffset < geometry.minDimension - geometry.eps) {
    throw new SplitRoomError(
      'BOUND_VIOLATION',
      `complementary cut ${span - cutOffset} below minDimension ${geometry.minDimension}`,
    );
  }

  const cutCoord =
    axis === 'X'
      ? snapToGrid(rect.x + cutOffset, geometry.eps)
      : snapToGrid(rect.y + cutOffset, geometry.eps);

  const next = cloneGraph(graph);
  const liveSourceFace = next.faces[faceId]!;

  const sourceBoundary = liveSourceFace.boundary.slice();
  const crossingCount = sourceBoundary.filter((wid) => {
    const w = next.walls[wid];
    return w !== undefined && wallCrossesCut(w, axis, cutCoord, geometry.eps);
  }).length;
  const wallIdPool = reserveWallIds(next, 1 + crossingCount * 2);
  const newFaceId = canonicalFaceId(next);

  const cutWallId = wallIdPool.shift()!;
  const cutWall: WallSegment = buildCutWall(cutWallId, axis, cutCoord, rect, faceId, newFaceId);

  const keptHalfBoundary: string[] = [];
  const newHalfBoundary: string[] = [];

  for (const wallId of sourceBoundary) {
    const wall = next.walls[wallId];
    if (!wall) {
      throw new SplitRoomError('INVARIANT_VIOLATION', `Source face references missing wall ${wallId}`);
    }

    const crosses = wallCrossesCut(wall, axis, cutCoord, geometry.eps);
    if (!crosses) {
      const side = wallSideRelativeToCut(wall, axis, cutCoord, geometry.eps);
      if (side === 'kept') {
        keptHalfBoundary.push(wall.id);
      } else if (side === 'new') {
        if (wall.negativeSideFaceId === faceId) wall.negativeSideFaceId = newFaceId;
        if (wall.positiveSideFaceId === faceId) wall.positiveSideFaceId = newFaceId;
        newHalfBoundary.push(wall.id);
      } else {
        throw new SplitRoomError(
          'UNSUPPORTED_GEOMETRY',
          `Wall ${wall.id} spans both sides of the cut without crossing it`,
        );
      }
      continue;
    }

    const keptId = wallIdPool.shift()!;
    const newId = wallIdPool.shift()!;
    const split = splitCrossingWall(wall, axis, cutCoord, geometry, keptId, newId);

    if (split.newHalf.negativeSideFaceId === faceId) {
      split.newHalf.negativeSideFaceId = newFaceId;
    }
    if (split.newHalf.positiveSideFaceId === faceId) {
      split.newHalf.positiveSideFaceId = newFaceId;
    }

    next.walls[keptId] = split.keptHalf;
    next.walls[newId] = split.newHalf;
    delete next.walls[wallId];

    keptHalfBoundary.push(keptId);
    newHalfBoundary.push(newId);

    updateNeighborBoundary(next, faceId, wallId, [keptId, newId], wall);
  }

  next.walls[cutWall.id] = cutWall;

  liveSourceFace.boundary = orderBoundaryLoop([...keptHalfBoundary, cutWall.id], next);
  const newFace: RoomFace = {
    id: newFaceId,
    roomInstanceId: newRoom.roomInstanceId,
    roomType: newRoom.roomType,
    category: newRoom.category,
    boundary: orderBoundaryLoop([...newHalfBoundary, cutWall.id], next),
  };
  next.faces[newFaceId] = newFace;

  return next;
}

export function isSplittable(
  face: RoomFace,
  graph: RectilinearPartitionGraph,
  geometry: RequiredGeometryConfig,
): boolean {
  if (face.category === 'EXTERIOR_SPACE') return false;
  if (!isRectangularFace(face, graph, geometry.eps)) return false;

  const rect = faceRect(face, graph);
  const minDim = geometry.minDimension;
  return rect.width >= 2 * minDim - geometry.eps || rect.height >= 2 * minDim - geometry.eps;
}

export function chooseCutAxis(
  rect: { width: number; height: number },
  rng: Rng,
): SplitAxis {
  if (Math.abs(rect.width - rect.height) < 1e-9) {
    return rng.nextInt(0, 1) === 0 ? 'X' : 'Y';
  }
  return rect.width >= rect.height ? 'X' : 'Y';
}

export function sampleCutOffset(
  span: number,
  minCut: number,
  eps: number,
  rng: Rng,
): number | null {
  const lo = minCut;
  const hi = span - minCut;
  if (hi - lo < eps) return null;
  const u = rng.nextFloat();
  return snapToGrid(lo + u * (hi - lo), eps);
}

export function chooseNewRoomAssignment(
  face: RoomFace,
  graph: RectilinearPartitionGraph,
): NewRoomAssignment {
  const baseId = face.roomInstanceId;
  const existingInstanceIds = new Set(
    Object.values(graph.faces).map((f) => f.roomInstanceId),
  );
  let suffix = 2;
  let candidate = `${baseId}-split-${suffix}`;
  while (existingInstanceIds.has(candidate)) {
    suffix++;
    candidate = `${baseId}-split-${suffix}`;
  }
  return {
    roomInstanceId: candidate,
    roomType: face.roomType,
    category: face.category,
  };
}

export function readGeometryConfig(
  graph: RectilinearPartitionGraph,
  config: EngineConfig,
): RequiredGeometryConfig {
  return {
    eps: config.geometry?.eps ?? graph.eps,
    minWallLength: config.geometry?.minWallLength ?? 0.1,
    minDimension: config.geometry?.minDimension ?? 0.1,
  };
}

function isRectangularFace(
  face: RoomFace,
  graph: RectilinearPartitionGraph,
  eps: number,
): boolean {
  const rect = faceRect(face, graph);
  if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) return false;
  if (rect.width <= eps || rect.height <= eps) return false;
  for (const wallId of face.boundary) {
    const wall = graph.walls[wallId];
    if (!wall) return false;
    if (wall.orientation === 'HORIZONTAL') {
      const horizontalAtBoundary =
        Math.abs(wall.from.y - rect.y) <= eps ||
        Math.abs(wall.from.y - (rect.y + rect.height)) <= eps;
      const xWithin =
        Math.min(wall.from.x, wall.to.x) >= rect.x - eps &&
        Math.max(wall.from.x, wall.to.x) <= rect.x + rect.width + eps;
      if (!horizontalAtBoundary || !xWithin) return false;
    } else {
      const verticalAtBoundary =
        Math.abs(wall.from.x - rect.x) <= eps ||
        Math.abs(wall.from.x - (rect.x + rect.width)) <= eps;
      const yWithin =
        Math.min(wall.from.y, wall.to.y) >= rect.y - eps &&
        Math.max(wall.from.y, wall.to.y) <= rect.y + rect.height + eps;
      if (!verticalAtBoundary || !yWithin) return false;
    }
  }
  return true;
}

function buildCutWall(
  id: string,
  axis: SplitAxis,
  cutCoord: number,
  rect: { x: number; y: number; width: number; height: number },
  keptFaceId: string,
  newFaceId: string,
): WallSegment {
  if (axis === 'X') {
    return {
      id,
      from: { x: cutCoord, y: rect.y },
      to: { x: cutCoord, y: rect.y + rect.height },
      orientation: 'VERTICAL',
      boundaryType: 'INTERIOR',
      negativeSideFaceId: keptFaceId,
      positiveSideFaceId: newFaceId,
      openings: [],
    };
  }
  return {
    id,
    from: { x: rect.x, y: cutCoord },
    to: { x: rect.x + rect.width, y: cutCoord },
    orientation: 'HORIZONTAL',
    boundaryType: 'INTERIOR',
    negativeSideFaceId: keptFaceId,
    positiveSideFaceId: newFaceId,
    openings: [],
  };
}

function wallCrossesCut(
  wall: WallSegment,
  axis: SplitAxis,
  cutCoord: number,
  eps: number,
): boolean {
  if (axis === 'X') {
    if (wall.orientation !== 'HORIZONTAL') return false;
    const lo = Math.min(wall.from.x, wall.to.x);
    const hi = Math.max(wall.from.x, wall.to.x);
    return lo < cutCoord - eps && hi > cutCoord + eps;
  }
  if (wall.orientation !== 'VERTICAL') return false;
  const lo = Math.min(wall.from.y, wall.to.y);
  const hi = Math.max(wall.from.y, wall.to.y);
  return lo < cutCoord - eps && hi > cutCoord + eps;
}

function wallSideRelativeToCut(
  wall: WallSegment,
  axis: SplitAxis,
  cutCoord: number,
  eps: number,
): 'kept' | 'new' | 'spans' {
  if (axis === 'X') {
    const lo = Math.min(wall.from.x, wall.to.x);
    const hi = Math.max(wall.from.x, wall.to.x);
    if (hi <= cutCoord + eps) return 'kept';
    if (lo >= cutCoord - eps) return 'new';
    return 'spans';
  }
  const lo = Math.min(wall.from.y, wall.to.y);
  const hi = Math.max(wall.from.y, wall.to.y);
  if (hi <= cutCoord + eps) return 'kept';
  if (lo >= cutCoord - eps) return 'new';
  return 'spans';
}

function splitCrossingWall(
  wall: WallSegment,
  axis: SplitAxis,
  cutCoord: number,
  geometry: RequiredGeometryConfig,
  keptId: string,
  newId: string,
): { keptHalf: WallSegment; newHalf: WallSegment } {
  const eps = geometry.eps;
  const fromFirst = isFromBeforeTo(wall, axis);
  const lo: Point = fromFirst ? wall.from : wall.to;
  const hi: Point = fromFirst ? wall.to : wall.from;
  const length = wallLength(wall);

  const cutInWall = axis === 'X' ? cutCoord - lo.x : cutCoord - lo.y;

  if (cutInWall < geometry.minWallLength - eps) {
    throw new SplitRoomError(
      'BOUND_VIOLATION',
      `Sub-wall length ${cutInWall} would be below minWallLength on wall ${wall.id}`,
    );
  }
  if (length - cutInWall < geometry.minWallLength - eps) {
    throw new SplitRoomError(
      'BOUND_VIOLATION',
      `Sub-wall length ${length - cutInWall} would be below minWallLength on wall ${wall.id}`,
    );
  }

  const offsetTransform = fromFirst
    ? (offset: number) => offset
    : (offset: number) => length - offset;

  const keptOpenings: Opening[] = [];
  const newOpenings: Opening[] = [];

  for (const opening of wall.openings) {
    const startInLoFrame = offsetTransform(opening.offset);
    const endInLoFrame = offsetTransform(opening.offset + opening.width);
    const a = Math.min(startInLoFrame, endInLoFrame);
    const b = Math.max(startInLoFrame, endInLoFrame);
    if (a < cutInWall - eps && b > cutInWall + eps) {
      throw new SplitRoomError(
        'DEGENERATE_GEOMETRY',
        `Opening ${opening.id} straddles split on wall ${wall.id}`,
      );
    }
    if (b <= cutInWall + eps) {
      keptOpenings.push(opening);
    } else {
      newOpenings.push(opening);
    }
  }

  const cutPoint: Point =
    axis === 'X' ? { x: cutCoord, y: lo.y } : { x: lo.x, y: cutCoord };

  const keptHalf: WallSegment = {
    id: keptId,
    from: { x: lo.x, y: lo.y },
    to: { x: cutPoint.x, y: cutPoint.y },
    orientation: wall.orientation,
    boundaryType: wall.boundaryType,
    openings: keptOpenings.map((o) => ({
      ...o,
      wallSegmentId: keptId,
      offset: offsetForKeptHalf(o, fromFirst, length),
    })),
  };
  if (wall.negativeSideFaceId !== undefined) {
    keptHalf.negativeSideFaceId = wall.negativeSideFaceId;
  }
  if (wall.positiveSideFaceId !== undefined) {
    keptHalf.positiveSideFaceId = wall.positiveSideFaceId;
  }
  if (wall.renderThickness !== undefined) {
    keptHalf.renderThickness = wall.renderThickness;
  }

  const newHalf: WallSegment = {
    id: newId,
    from: { x: cutPoint.x, y: cutPoint.y },
    to: { x: hi.x, y: hi.y },
    orientation: wall.orientation,
    boundaryType: wall.boundaryType,
    openings: newOpenings.map((o) => ({
      ...o,
      wallSegmentId: newId,
      offset: offsetForNewHalf(o, cutInWall, fromFirst, length),
    })),
  };
  if (wall.negativeSideFaceId !== undefined) {
    newHalf.negativeSideFaceId = wall.negativeSideFaceId;
  }
  if (wall.positiveSideFaceId !== undefined) {
    newHalf.positiveSideFaceId = wall.positiveSideFaceId;
  }
  if (wall.renderThickness !== undefined) {
    newHalf.renderThickness = wall.renderThickness;
  }

  return { keptHalf, newHalf };
}

function offsetForKeptHalf(
  opening: Opening,
  fromFirst: boolean,
  totalLength: number,
): number {
  if (fromFirst) return opening.offset;
  const startInLoFrame = totalLength - opening.offset - opening.width;
  return Math.max(0, startInLoFrame);
}

function offsetForNewHalf(
  opening: Opening,
  cutInWall: number,
  fromFirst: boolean,
  totalLength: number,
): number {
  if (fromFirst) {
    return Math.max(0, opening.offset - cutInWall);
  }
  const startInLoFrame = totalLength - opening.offset - opening.width;
  return Math.max(0, startInLoFrame - cutInWall);
}

function isFromBeforeTo(wall: WallSegment, axis: SplitAxis): boolean {
  if (axis === 'X') return wall.from.x <= wall.to.x;
  return wall.from.y <= wall.to.y;
}

function updateNeighborBoundary(
  next: RectilinearPartitionGraph,
  faceId: string,
  oldWallId: string,
  newWallIds: [string, string],
  originalWall: WallSegment,
): void {
  const neighborId =
    originalWall.negativeSideFaceId === faceId
      ? originalWall.positiveSideFaceId
      : originalWall.negativeSideFaceId;
  if (!neighborId) return;
  const neighbor = next.faces[neighborId];
  if (!neighbor) return;
  const idx = neighbor.boundary.indexOf(oldWallId);
  if (idx === -1) return;
  neighbor.boundary.splice(idx, 1, ...newWallIds);
}

function reserveWallIds(graph: RectilinearPartitionGraph, n: number): string[] {
  let maxNum = 0;
  for (const id of Object.keys(graph.walls)) {
    const m = /^wall-(\d+)$/.exec(id);
    if (m) {
      const v = parseInt(m[1]!, 10);
      if (Number.isFinite(v) && v > maxNum) maxNum = v;
    }
  }
  const ids: string[] = [];
  for (let i = 1; i <= n; i++) {
    ids.push(`wall-${String(maxNum + i).padStart(4, '0')}`);
  }
  void canonicalWallId;
  return ids;
}

function orderBoundaryLoop(wallIds: string[], graph: RectilinearPartitionGraph): string[] {
  if (wallIds.length === 0) return [];
  const sorted = [...wallIds].sort((a, b) => a.localeCompare(b));
  const remaining = new Set(sorted);
  const ordered: string[] = [];
  const current = sorted[0]!;
  ordered.push(current);
  remaining.delete(current);
  let pivot = graph.walls[current]!.to;

  while (remaining.size > 0) {
    let nextWallId: string | null = null;
    let nextPivot: Point | null = null;
    for (const id of [...remaining].sort()) {
      const w = graph.walls[id]!;
      if (approxEq(w.from, pivot, graph.eps)) {
        nextWallId = id;
        nextPivot = w.to;
        break;
      }
      if (approxEq(w.to, pivot, graph.eps)) {
        nextWallId = id;
        nextPivot = w.from;
        break;
      }
    }
    if (!nextWallId || !nextPivot) {
      throw new SplitRoomError(
        'INVARIANT_VIOLATION',
        `Could not close boundary; remaining=${[...remaining].join(',')}`,
      );
    }
    ordered.push(nextWallId);
    remaining.delete(nextWallId);
    pivot = nextPivot;
  }
  return ordered;
}

function approxEq(a: Point, b: Point, eps: number): boolean {
  return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
}

function reject(reason: RejectReason): MutationProposal {
  return { ok: false, type: 'SPLIT_ROOM', reason };
}
