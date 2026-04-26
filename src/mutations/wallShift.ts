import type {
  Point,
  RectilinearPartitionGraph,
  RoomFace,
  WallSegment,
} from '../core/types.js';
import { cloneGraph } from '../core/graph.js';
import { faceRect, snapToGrid } from '../core/geometry.js';
import { assertPartitionInvariants } from '../core/invariants.js';
import type { Rng } from '../core/rng.js';
import type { ConnectionPolicy } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';
import type { Mutation, MutationProposal, RejectReason } from './types.js';

type RequiredGeometryConfig = {
  eps: number;
  minWallLength: number;
  minDimension: number;
};

type ShiftBounds = {
  min: number;
  max: number;
};

class WallShiftApplicationError extends Error {
  constructor(public readonly reason: RejectReason, message: string) {
    super(message);
    this.name = 'WallShiftApplicationError';
  }
}

export const wallShift: Mutation = {
  type: 'WALL_SHIFT',
  propose: proposeWallShift,
};

export function proposeWallShift(
  graph: RectilinearPartitionGraph,
  rng: Rng,
  config: EngineConfig,
  policy: ConnectionPolicy,
): MutationProposal {
  void policy;

  const geometry = readGeometryConfig(graph, config);
  const candidates = Object.values(graph.walls)
    .filter((wall) => isInteriorWallCandidate(wall, graph))
    .sort((a, b) => a.id.localeCompare(b.id));

  if (candidates.length === 0) {
    return reject('NO_CANDIDATE');
  }

  const wall = candidates[rng.nextInt(0, candidates.length - 1)]!;
  const negativeFace = graph.faces[wall.negativeSideFaceId!];
  const positiveFace = graph.faces[wall.positiveSideFaceId!];

  if (!negativeFace || !positiveFace) {
    return reject('INVARIANT_VIOLATION');
  }

  if (
    !isRectangularFace(negativeFace, graph, geometry.eps) ||
    !isRectangularFace(positiveFace, graph, geometry.eps)
  ) {
    return reject('UNSUPPORTED_GEOMETRY');
  }

  const bounds = computeShiftBounds(graph, wall, negativeFace, positiveFace, geometry);
  if (bounds.max - bounds.min <= geometry.eps) {
    return reject('BOUND_VIOLATION');
  }

  const sigma = (bounds.max - bounds.min) * 0.25;
  const sampled = rng.nextGaussian(0, sigma);
  const snapped = snapToGrid(clamp(sampled, bounds.min, bounds.max), geometry.eps);
  const delta = clamp(snapped, bounds.min, bounds.max);

  if (Math.abs(delta) < geometry.eps) {
    return reject('DEGENERATE_GEOMETRY');
  }

  try {
    const trial = applyWallShift(graph, wall.id, delta, config);
    const violations = assertPartitionInvariants(trial, 'PERMISSIVE');
    if (violations.length > 0) {
      return reject('INVARIANT_VIOLATION');
    }
  } catch (error) {
    if (error instanceof WallShiftApplicationError) {
      return reject(error.reason);
    }
    return reject('INVARIANT_VIOLATION');
  }

  return {
    ok: true,
    type: 'WALL_SHIFT',
    apply: (g) => applyWallShift(g, wall.id, delta, config),
    describe: () => `WALL_SHIFT wall=${wall.id} delta=${delta.toFixed(4)}`,
  };
}

export function applyWallShift(
  graph: RectilinearPartitionGraph,
  wallId: string,
  delta: number,
  config: EngineConfig,
): RectilinearPartitionGraph {
  const geometry = readGeometryConfig(graph, config);
  const sourceWall = graph.walls[wallId];

  if (!sourceWall || !isInteriorWallCandidate(sourceWall, graph)) {
    throw new WallShiftApplicationError('NO_CANDIDATE', `Wall ${wallId} is not a shiftable interior wall`);
  }

  const negativeFace = graph.faces[sourceWall.negativeSideFaceId!];
  const positiveFace = graph.faces[sourceWall.positiveSideFaceId!];
  if (!negativeFace || !positiveFace) {
    throw new WallShiftApplicationError('INVARIANT_VIOLATION', `Wall ${wallId} does not resolve both neighbor faces`);
  }

  const bounds = computeShiftBounds(graph, sourceWall, negativeFace, positiveFace, geometry);
  if (delta < bounds.min - geometry.eps || delta > bounds.max + geometry.eps) {
    throw new WallShiftApplicationError(
      'BOUND_VIOLATION',
      `Delta ${delta} outside shift bounds [${bounds.min}, ${bounds.max}] for wall ${wallId}`,
    );
  }

  if (Math.abs(delta) < geometry.eps) {
    throw new WallShiftApplicationError('DEGENERATE_GEOMETRY', `Delta ${delta} is below eps`);
  }

  const shifted = cloneGraph(graph);
  const targetWall = shifted.walls[wallId]!;
  const axisCoord = getWallAxisCoord(sourceWall);
  const shiftedCoord = snapToGrid(axisCoord + delta, geometry.eps);

  if (sourceWall.orientation === 'VERTICAL') {
    targetWall.from.x = shiftedCoord;
    targetWall.to.x = shiftedCoord;
  } else {
    targetWall.from.y = shiftedCoord;
    targetWall.to.y = shiftedCoord;
  }

  for (const originalWall of Object.values(graph.walls).sort((a, b) => a.id.localeCompare(b.id))) {
    if (originalWall.id === wallId || originalWall.orientation === sourceWall.orientation) {
      continue;
    }

    const wallToUpdate = shifted.walls[originalWall.id]!;
    if (pointTouchesMovingWall(originalWall.from, sourceWall, geometry.eps)) {
      moveEndpoint(wallToUpdate.from, sourceWall.orientation, shiftedCoord);
    }
    if (pointTouchesMovingWall(originalWall.to, sourceWall, geometry.eps)) {
      moveEndpoint(wallToUpdate.to, sourceWall.orientation, shiftedCoord);
    }
  }

  const violations = assertPartitionInvariants(shifted, 'PERMISSIVE');
  if (violations.length > 0) {
    throw new WallShiftApplicationError(
      'INVARIANT_VIOLATION',
      `WALL_SHIFT produced ${violations.length} partition invariant violation(s)`,
    );
  }

  return shifted;
}

function reject(reason: RejectReason): MutationProposal {
  return {
    ok: false,
    type: 'WALL_SHIFT',
    reason,
  };
}

function readGeometryConfig(
  graph: RectilinearPartitionGraph,
  config: EngineConfig,
): RequiredGeometryConfig {
  return {
    eps: config.geometry?.eps ?? graph.eps,
    minWallLength: config.geometry?.minWallLength ?? 0.1,
    minDimension: config.geometry?.minDimension ?? 0.1,
  };
}

function isInteriorWallCandidate(
  wall: WallSegment,
  graph: RectilinearPartitionGraph,
): boolean {
  return (
    wall.boundaryType === 'INTERIOR' &&
    (wall.orientation === 'VERTICAL' || wall.orientation === 'HORIZONTAL') &&
    wall.negativeSideFaceId !== undefined &&
    wall.positiveSideFaceId !== undefined &&
    graph.faces[wall.negativeSideFaceId] !== undefined &&
    graph.faces[wall.positiveSideFaceId] !== undefined
  );
}

function computeShiftBounds(
  graph: RectilinearPartitionGraph,
  wall: WallSegment,
  negativeFace: RoomFace,
  positiveFace: RoomFace,
  geometry: RequiredGeometryConfig,
): ShiftBounds {
  const negativeRect = faceRect(negativeFace, graph);
  const positiveRect = faceRect(positiveFace, graph);

  let min =
    wall.orientation === 'VERTICAL'
      ? -(negativeRect.width - geometry.minDimension)
      : -(negativeRect.height - geometry.minDimension);
  let max =
    wall.orientation === 'VERTICAL'
      ? positiveRect.width - geometry.minDimension
      : positiveRect.height - geometry.minDimension;

  for (const affectedWall of affectedPerpendicularWalls(graph, wall, geometry.eps)) {
    const requiredLength = requiredLengthForWall(affectedWall, geometry.minWallLength);
    const endpointBounds = boundsForTouchedEndpoint(affectedWall, wall, requiredLength, geometry.eps);
    min = Math.max(min, endpointBounds.min);
    max = Math.min(max, endpointBounds.max);
  }

  return {
    min: snapToGrid(min, geometry.eps),
    max: snapToGrid(max, geometry.eps),
  };
}

function affectedPerpendicularWalls(
  graph: RectilinearPartitionGraph,
  movingWall: WallSegment,
  eps: number,
): WallSegment[] {
  return Object.values(graph.walls)
    .filter(
      (wall) =>
        wall.id !== movingWall.id &&
        wall.orientation !== movingWall.orientation &&
        (pointTouchesMovingWall(wall.from, movingWall, eps) ||
          pointTouchesMovingWall(wall.to, movingWall, eps)),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

function requiredLengthForWall(wall: WallSegment, minWallLength: number): number {
  return Math.max(
    minWallLength,
    ...wall.openings.map((opening) => opening.offset + opening.width),
  );
}

function boundsForTouchedEndpoint(
  wall: WallSegment,
  movingWall: WallSegment,
  requiredLength: number,
  eps: number,
): ShiftBounds {
  const fromTouches = pointTouchesMovingWall(wall.from, movingWall, eps);
  const toTouches = pointTouchesMovingWall(wall.to, movingWall, eps);

  if (fromTouches === toTouches) {
    return { min: -Infinity, max: Infinity };
  }

  const movingPoint = fromTouches ? wall.from : wall.to;
  const fixedPoint = fromTouches ? wall.to : wall.from;

  if (movingWall.orientation === 'VERTICAL') {
    return boundsForAxisEndpoint(movingPoint.x, fixedPoint.x, requiredLength);
  }

  return boundsForAxisEndpoint(movingPoint.y, fixedPoint.y, requiredLength);
}

function boundsForAxisEndpoint(
  movingCoord: number,
  fixedCoord: number,
  requiredLength: number,
): ShiftBounds {
  if (fixedCoord < movingCoord) {
    return {
      min: requiredLength - (movingCoord - fixedCoord),
      max: Infinity,
    };
  }

  return {
    min: -Infinity,
    max: fixedCoord - movingCoord - requiredLength,
  };
}

function pointTouchesMovingWall(point: Point, movingWall: WallSegment, eps: number): boolean {
  if (movingWall.orientation === 'VERTICAL') {
    const x = movingWall.from.x;
    const yMin = Math.min(movingWall.from.y, movingWall.to.y);
    const yMax = Math.max(movingWall.from.y, movingWall.to.y);
    return Math.abs(point.x - x) <= eps && point.y >= yMin - eps && point.y <= yMax + eps;
  }

  const y = movingWall.from.y;
  const xMin = Math.min(movingWall.from.x, movingWall.to.x);
  const xMax = Math.max(movingWall.from.x, movingWall.to.x);
  return Math.abs(point.y - y) <= eps && point.x >= xMin - eps && point.x <= xMax + eps;
}

function moveEndpoint(
  point: Point,
  movingWallOrientation: WallSegment['orientation'],
  shiftedCoord: number,
): void {
  if (movingWallOrientation === 'VERTICAL') {
    point.x = shiftedCoord;
  } else {
    point.y = shiftedCoord;
  }
}

function getWallAxisCoord(wall: WallSegment): number {
  return wall.orientation === 'VERTICAL' ? wall.from.x : wall.from.y;
}

function isRectangularFace(
  face: RoomFace,
  graph: RectilinearPartitionGraph,
  eps: number,
): boolean {
  const rect = faceRect(face, graph);
  if (!Number.isFinite(rect.width) || !Number.isFinite(rect.height)) {
    return false;
  }

  for (const wallId of face.boundary) {
    const wall = graph.walls[wallId];
    if (!wall) return false;

    if (wall.orientation === 'HORIZONTAL') {
      const isHorizontalBoundary =
        Math.abs(wall.from.y - rect.y) <= eps ||
        Math.abs(wall.from.y - (rect.y + rect.height)) <= eps;
      const isInsideX =
        Math.min(wall.from.x, wall.to.x) >= rect.x - eps &&
        Math.max(wall.from.x, wall.to.x) <= rect.x + rect.width + eps;
      if (!isHorizontalBoundary || !isInsideX) return false;
    } else {
      const isVerticalBoundary =
        Math.abs(wall.from.x - rect.x) <= eps ||
        Math.abs(wall.from.x - (rect.x + rect.width)) <= eps;
      const isInsideY =
        Math.min(wall.from.y, wall.to.y) >= rect.y - eps &&
        Math.max(wall.from.y, wall.to.y) <= rect.y + rect.height + eps;
      if (!isVerticalBoundary || !isInsideY) return false;
    }
  }

  return true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
