import type {
  Point,
  RectilinearPartitionGraph,
  RoomFace,
  WallSegment,
} from '../core/types.js';
import { cloneGraph } from '../core/graph.js';
import { faceRect } from '../core/geometry.js';
import { canonicalWallId } from '../core/ids.js';
import { assertPartitionInvariants } from '../core/invariants.js';
import type { Rng } from '../core/rng.js';
import type { ConnectionPolicy } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';
import {
  applySplit,
  readGeometryConfig,
  sampleCutOffset,
  SplitRoomError,
  type RequiredGeometryConfig,
  type SplitAxis,
} from './splitRoom.js';
import type { Mutation, MutationProposal, RejectReason } from './types.js';

export class MergeSplitError extends Error {
  constructor(public readonly reason: RejectReason, message: string) {
    super(message);
    this.name = 'MergeSplitError';
  }
}

export const mergeSplitLocal: Mutation = {
  type: 'MERGE_SPLIT_LOCAL',
  propose: proposeMergeSplitLocal,
};

export function proposeMergeSplitLocal(
  graph: RectilinearPartitionGraph,
  rng: Rng,
  config: EngineConfig,
  policy: ConnectionPolicy,
): MutationProposal {
  void policy;

  const geometry = readGeometryConfig(graph, config);

  const interiorWalls = Object.values(graph.walls)
    .filter((w) => isInteriorBetweenFaces(w, graph))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (interiorWalls.length === 0) {
    return reject('NO_CANDIDATE');
  }

  const candidates = interiorWalls.filter((w) =>
    isRectangularMergeCandidate(w, graph, geometry),
  );
  if (candidates.length === 0) {
    return reject('UNSUPPORTED_GEOMETRY');
  }

  const wall = candidates[rng.nextInt(0, candidates.length - 1)]!;

  if (wall.openings.some((o) => o.kind === 'DOOR')) {
    return reject('POLICY_VIOLATION');
  }

  const faceA = graph.faces[wall.negativeSideFaceId!]!;
  const faceB = graph.faces[wall.positiveSideFaceId!]!;
  const unionRect = unionOf(faceA, faceB, graph);

  const newAxis: SplitAxis = wall.orientation === 'VERTICAL' ? 'Y' : 'X';
  const span = newAxis === 'X' ? unionRect.width : unionRect.height;
  if (span < 2 * geometry.minDimension - geometry.eps) {
    return reject('BOUND_VIOLATION');
  }

  const cutOffset = sampleCutOffset(span, geometry.minDimension, geometry.eps, rng);
  if (cutOffset === null) {
    return reject('BOUND_VIOLATION');
  }

  const assignment = preserveIdentityAssignment(
    faceA,
    faceB,
    unionRect,
    newAxis,
    cutOffset,
    graph,
  );

  try {
    const trial = applyMergeSplit(graph, wall.id, faceA.id, faceB.id, newAxis, cutOffset, assignment, config);
    const violations = assertPartitionInvariants(trial, 'PERMISSIVE');
    if (violations.length > 0) return reject('INVARIANT_VIOLATION');
  } catch (error) {
    if (error instanceof MergeSplitError) return reject(error.reason);
    if (error instanceof SplitRoomError) return reject(error.reason);
    return reject('INVARIANT_VIOLATION');
  }

  return {
    ok: true,
    type: 'MERGE_SPLIT_LOCAL',
    apply: (g) => applyMergeSplit(g, wall.id, faceA.id, faceB.id, newAxis, cutOffset, assignment, config),
    describe: () =>
      `MERGE_SPLIT wall=${wall.id} newAxis=${newAxis} cut=${cutOffset.toFixed(3)}`,
  };
}

export type IdentityAssignment = {
  keptHalfFaceId: string;
  newHalfFaceId: string;
};

export function applyMergeSplit(
  graph: RectilinearPartitionGraph,
  sharedWallId: string,
  faceAId: string,
  faceBId: string,
  newAxis: SplitAxis,
  cutOffset: number,
  assignment: IdentityAssignment,
  config: EngineConfig,
): RectilinearPartitionGraph {
  const geometry = readGeometryConfig(graph, config);
  const sharedWall = graph.walls[sharedWallId];
  if (!sharedWall) {
    throw new MergeSplitError('NO_CANDIDATE', `Shared wall ${sharedWallId} missing`);
  }
  if (!isRectangularMergeCandidate(sharedWall, graph, geometry)) {
    throw new MergeSplitError('UNSUPPORTED_GEOMETRY', `Wall ${sharedWallId} not a rectangular merge candidate`);
  }

  const faceA = graph.faces[faceAId];
  const faceB = graph.faces[faceBId];
  if (!faceA || !faceB) {
    throw new MergeSplitError('NO_CANDIDATE', `Faces missing: ${faceAId} ${faceBId}`);
  }

  const merged = mergeFaces(graph, sharedWall, faceA, faceB, geometry);

  const mergedFaceId = faceAId;
  const partnerInstanceId = faceB.roomInstanceId;
  const partnerType = faceB.roomType;
  const partnerCategory = faceB.category;

  const splitConfig: EngineConfig = {
    ...config,
    geometry: {
      ...(config.geometry ?? {}),
      eps: geometry.eps,
      minWallLength: geometry.minWallLength,
      minDimension: geometry.minDimension,
    },
  };

  const newHalfFaceId = assignment.newHalfFaceId;
  const newHalfIsB = newHalfFaceId === faceBId;
  const newRoom = newHalfIsB
    ? {
        roomInstanceId: partnerInstanceId,
        roomType: partnerType,
        category: partnerCategory,
      }
    : {
        roomInstanceId: faceA.roomInstanceId,
        roomType: faceA.roomType,
        category: faceA.category,
      };

  if (assignment.keptHalfFaceId === faceBId) {
    const fa = merged.faces[mergedFaceId]!;
    fa.roomInstanceId = partnerInstanceId;
    fa.roomType = partnerType;
    fa.category = partnerCategory;
  }

  let result: RectilinearPartitionGraph;
  try {
    result = applySplit(merged, mergedFaceId, newAxis, cutOffset, newRoom, splitConfig);
  } catch (error) {
    if (error instanceof SplitRoomError) {
      throw new MergeSplitError(error.reason, error.message);
    }
    throw error;
  }
  return result;
}

export function isInteriorBetweenFaces(
  wall: WallSegment,
  graph: RectilinearPartitionGraph,
): boolean {
  if (wall.boundaryType !== 'INTERIOR') return false;
  if (!wall.negativeSideFaceId || !wall.positiveSideFaceId) return false;
  const a = graph.faces[wall.negativeSideFaceId];
  const b = graph.faces[wall.positiveSideFaceId];
  if (!a || !b) return false;
  if (a.category === 'EXTERIOR_SPACE' || b.category === 'EXTERIOR_SPACE') return false;
  return true;
}

export function isRectangularMergeCandidate(
  wall: WallSegment,
  graph: RectilinearPartitionGraph,
  geometry: RequiredGeometryConfig,
): boolean {
  if (!isInteriorBetweenFaces(wall, graph)) return false;
  const a = graph.faces[wall.negativeSideFaceId!]!;
  const b = graph.faces[wall.positiveSideFaceId!]!;
  if (!unionIsRectangular(a, b, graph, geometry)) return false;
  const eps = geometry.eps;
  const wallSpan =
    wall.orientation === 'VERTICAL'
      ? Math.abs(wall.to.y - wall.from.y)
      : Math.abs(wall.to.x - wall.from.x);
  const expected =
    wall.orientation === 'VERTICAL'
      ? Math.min(faceRect(a, graph).height, faceRect(b, graph).height)
      : Math.min(faceRect(a, graph).width, faceRect(b, graph).width);
  if (Math.abs(wallSpan - expected) > eps) return false;
  return true;
}

export function unionIsRectangular(
  a: RoomFace,
  b: RoomFace,
  graph: RectilinearPartitionGraph,
  geometry: RequiredGeometryConfig,
): boolean {
  const ra = faceRect(a, graph);
  const rb = faceRect(b, graph);
  const eps = geometry.eps;

  if (
    Math.abs(ra.y - rb.y) <= eps &&
    Math.abs(ra.height - rb.height) <= eps
  ) {
    if (Math.abs(ra.x + ra.width - rb.x) <= eps) return true;
    if (Math.abs(rb.x + rb.width - ra.x) <= eps) return true;
  }
  if (
    Math.abs(ra.x - rb.x) <= eps &&
    Math.abs(ra.width - rb.width) <= eps
  ) {
    if (Math.abs(ra.y + ra.height - rb.y) <= eps) return true;
    if (Math.abs(rb.y + rb.height - ra.y) <= eps) return true;
  }
  return false;
}

export function unionOf(
  a: RoomFace,
  b: RoomFace,
  graph: RectilinearPartitionGraph,
): { x: number; y: number; width: number; height: number } {
  const ra = faceRect(a, graph);
  const rb = faceRect(b, graph);
  const minX = Math.min(ra.x, rb.x);
  const minY = Math.min(ra.y, rb.y);
  const maxX = Math.max(ra.x + ra.width, rb.x + rb.width);
  const maxY = Math.max(ra.y + ra.height, rb.y + rb.height);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function preserveIdentityAssignment(
  a: RoomFace,
  b: RoomFace,
  unionRect: { x: number; y: number; width: number; height: number },
  newAxis: SplitAxis,
  cutOffset: number,
  graph: RectilinearPartitionGraph,
): IdentityAssignment {
  void cutOffset;
  const centroidPosition = (face: RoomFace): number => {
    const r = faceRect(face, graph);
    return newAxis === 'X' ? r.x + r.width / 2 - unionRect.x : r.y + r.height / 2 - unionRect.y;
  };
  const ca = centroidPosition(a);
  const cb = centroidPosition(b);

  const aIsLower = ca <= cb;
  return {
    keptHalfFaceId: aIsLower ? a.id : b.id,
    newHalfFaceId: aIsLower ? b.id : a.id,
  };
}

function reject(reason: RejectReason): MutationProposal {
  return { ok: false, type: 'MERGE_SPLIT_LOCAL', reason };
}

function mergeFaces(
  graph: RectilinearPartitionGraph,
  sharedWall: WallSegment,
  faceA: RoomFace,
  faceB: RoomFace,
  geometry: RequiredGeometryConfig,
): RectilinearPartitionGraph {
  const next = cloneGraph(graph);
  const eps = geometry.eps;

  const liveA = next.faces[faceA.id]!;

  const combined = [...liveA.boundary, ...next.faces[faceB.id]!.boundary].filter(
    (id) => id !== sharedWall.id,
  );
  const uniqueIds = Array.from(new Set(combined));

  const perpOrientation = sharedWall.orientation === 'VERTICAL' ? 'HORIZONTAL' : 'VERTICAL';
  const fusedIds: Set<string> = new Set();
  const idsAfterFusion: string[] = [];
  const wallsAfterFusion: Record<string, WallSegment> = {};

  let maxNum = 0;
  for (const id of Object.keys(next.walls)) {
    const m = /^wall-(\d+)$/.exec(id);
    if (m) {
      const v = parseInt(m[1]!, 10);
      if (Number.isFinite(v) && v > maxNum) maxNum = v;
    }
  }
  let nextWallNum = maxNum + 1;
  void canonicalWallId;
  const allocateId = (): string => {
    const id = `wall-${String(nextWallNum).padStart(4, '0')}`;
    nextWallNum++;
    return id;
  };

  for (const wid of uniqueIds) {
    if (fusedIds.has(wid)) continue;
    const w = next.walls[wid];
    if (!w) continue;

    if (w.orientation !== perpOrientation) {
      idsAfterFusion.push(wid);
      continue;
    }

    const sibling = uniqueIds
      .filter((sid) => sid !== wid && !fusedIds.has(sid))
      .map((sid) => next.walls[sid])
      .find((cand): cand is WallSegment => {
        if (!cand) return false;
        if (cand.orientation !== perpOrientation) return false;
        return wallsAreCollinearAndAdjacent(w, cand, eps);
      });

    if (!sibling) {
      idsAfterFusion.push(wid);
      continue;
    }

    const fused = fuseColinearWalls(w, sibling, allocateId());

    if (fused.negativeSideFaceId === faceB.id) fused.negativeSideFaceId = faceA.id;
    if (fused.positiveSideFaceId === faceB.id) fused.positiveSideFaceId = faceA.id;

    wallsAfterFusion[fused.id] = fused;
    idsAfterFusion.push(fused.id);
    fusedIds.add(wid);
    fusedIds.add(sibling.id);

    updateBoundariesAfterFusion(next, [w.id, sibling.id], fused.id);
  }

  for (const oldId of fusedIds) {
    delete next.walls[oldId];
  }
  for (const id of Object.keys(wallsAfterFusion)) {
    next.walls[id] = wallsAfterFusion[id]!;
  }
  delete next.walls[sharedWall.id];

  for (const wall of Object.values(next.walls)) {
    if (wall.negativeSideFaceId === faceB.id) wall.negativeSideFaceId = faceA.id;
    if (wall.positiveSideFaceId === faceB.id) wall.positiveSideFaceId = faceA.id;
  }

  delete next.faces[faceB.id];

  liveA.boundary = idsAfterFusion.filter((id) => next.walls[id] !== undefined);
  liveA.boundary = orderClosedLoop(liveA.boundary, next, eps);

  return next;
}

function wallsAreCollinearAndAdjacent(
  a: WallSegment,
  b: WallSegment,
  eps: number,
): boolean {
  if (a.orientation !== b.orientation) return false;
  if (a.orientation === 'HORIZONTAL') {
    if (Math.abs(a.from.y - b.from.y) > eps) return false;
    return shareEndpoint(a, b, eps);
  }
  if (Math.abs(a.from.x - b.from.x) > eps) return false;
  return shareEndpoint(a, b, eps);
}

function shareEndpoint(a: WallSegment, b: WallSegment, eps: number): boolean {
  return (
    approxEq(a.from, b.from, eps) ||
    approxEq(a.from, b.to, eps) ||
    approxEq(a.to, b.from, eps) ||
    approxEq(a.to, b.to, eps)
  );
}

function fuseColinearWalls(
  a: WallSegment,
  b: WallSegment,
  newId: string,
): WallSegment {
  if (a.orientation === 'HORIZONTAL') {
    const minX = Math.min(a.from.x, a.to.x, b.from.x, b.to.x);
    const maxX = Math.max(a.from.x, a.to.x, b.from.x, b.to.x);
    const y = a.from.y;
    const fused: WallSegment = {
      id: newId,
      from: { x: minX, y },
      to: { x: maxX, y },
      orientation: 'HORIZONTAL',
      boundaryType: a.boundaryType,
      openings: mergeOpenings(a, b, 'HORIZONTAL', minX).map((o) => ({
        ...o,
        wallSegmentId: newId,
      })),
    };
    if (a.negativeSideFaceId !== undefined) fused.negativeSideFaceId = a.negativeSideFaceId;
    else if (b.negativeSideFaceId !== undefined) fused.negativeSideFaceId = b.negativeSideFaceId;
    if (a.positiveSideFaceId !== undefined) fused.positiveSideFaceId = a.positiveSideFaceId;
    else if (b.positiveSideFaceId !== undefined) fused.positiveSideFaceId = b.positiveSideFaceId;
    return fused;
  }
  const minY = Math.min(a.from.y, a.to.y, b.from.y, b.to.y);
  const maxY = Math.max(a.from.y, a.to.y, b.from.y, b.to.y);
  const x = a.from.x;
  const fused: WallSegment = {
    id: newId,
    from: { x, y: minY },
    to: { x, y: maxY },
    orientation: 'VERTICAL',
    boundaryType: a.boundaryType,
    openings: mergeOpenings(a, b, 'VERTICAL', minY).map((o) => ({
      ...o,
      wallSegmentId: newId,
    })),
  };
  if (a.negativeSideFaceId !== undefined) fused.negativeSideFaceId = a.negativeSideFaceId;
  else if (b.negativeSideFaceId !== undefined) fused.negativeSideFaceId = b.negativeSideFaceId;
  if (a.positiveSideFaceId !== undefined) fused.positiveSideFaceId = a.positiveSideFaceId;
  else if (b.positiveSideFaceId !== undefined) fused.positiveSideFaceId = b.positiveSideFaceId;
  return fused;
}

function mergeOpenings(
  a: WallSegment,
  b: WallSegment,
  orientation: 'HORIZONTAL' | 'VERTICAL',
  loCoord: number,
): typeof a.openings {
  const translate = (w: WallSegment): typeof w.openings => {
    const wallStart = orientation === 'HORIZONTAL' ? Math.min(w.from.x, w.to.x) : Math.min(w.from.y, w.to.y);
    const shift = wallStart - loCoord;
    return w.openings.map((o) => ({ ...o, offset: o.offset + shift }));
  };
  return [...translate(a), ...translate(b)];
}

function approxEq(a: Point, b: Point, eps: number): boolean {
  return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
}

function orderClosedLoop(
  ids: string[],
  graph: RectilinearPartitionGraph,
  eps: number,
): string[] {
  if (ids.length === 0) return [];
  const sorted = [...ids].sort((a, b) => a.localeCompare(b));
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
      if (approxEq(w.from, pivot, eps)) {
        nextWallId = id;
        nextPivot = w.to;
        break;
      }
      if (approxEq(w.to, pivot, eps)) {
        nextWallId = id;
        nextPivot = w.from;
        break;
      }
    }
    if (!nextWallId || !nextPivot) {
      throw new MergeSplitError(
        'INVARIANT_VIOLATION',
        `Could not close merged boundary; remaining=${[...remaining].join(',')}`,
      );
    }
    ordered.push(nextWallId);
    remaining.delete(nextWallId);
    pivot = nextPivot;
  }
  return ordered;
}

function updateBoundariesAfterFusion(
  graph: RectilinearPartitionGraph,
  oldIds: string[],
  newId: string,
): void {
  for (const face of Object.values(graph.faces)) {
    let mutated = false;
    const result: string[] = [];
    let alreadyEmitted = false;
    for (const wid of face.boundary) {
      if (oldIds.includes(wid)) {
        mutated = true;
        if (!alreadyEmitted) {
          result.push(newId);
          alreadyEmitted = true;
        }
      } else {
        result.push(wid);
      }
    }
    if (mutated) face.boundary = result;
  }
}
