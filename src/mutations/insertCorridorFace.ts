import type {
  Opening,
  RectilinearPartitionGraph,
  RoomFace,
  WallSegment,
} from '../core/types.js';
import { cloneGraph } from '../core/graph.js';
import { faceArea, faceRect } from '../core/geometry.js';
import { canonicalOpeningId } from '../core/ids.js';
import { assertPartitionInvariants } from '../core/invariants.js';
import type { Rng } from '../core/rng.js';
import type { ConnectionPolicy } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';
import {
  applySplit,
  readGeometryConfig,
  SplitRoomError,
  type NewRoomAssignment,
  type RequiredGeometryConfig,
  type SplitAxis,
} from './splitRoom.js';
import type { Mutation, MutationProposal, RejectReason } from './types.js';

const DEFAULT_CORRIDOR_WIDTH = 1.2;
const DEFAULT_DOOR_WIDTH = 0.9;
const DEFAULT_DOOR_MARGIN = 0.1;

export class InsertCorridorError extends Error {
  constructor(public readonly reason: RejectReason, message: string) {
    super(message);
    this.name = 'InsertCorridorError';
  }
}

export const insertCorridorFace: Mutation = {
  type: 'INSERT_CORRIDOR_FACE',
  propose: proposeInsertCorridorFace,
};

export function proposeInsertCorridorFace(
  graph: RectilinearPartitionGraph,
  rng: Rng,
  config: EngineConfig,
  policy: ConnectionPolicy,
): MutationProposal {
  void rng;
  const geometry = readGeometryConfig(graph, config);
  const corridorWidth = readCorridorWidth(config);
  const doorWidth = readDoorWidth(config);

  const reachable = computeReachableFaces(graph, policy);
  if (reachable.size === 0) {
    return reject('NO_CANDIDATE');
  }

  const habitable = Object.values(graph.faces).filter(
    (f) => f.category !== 'EXTERIOR_SPACE',
  );
  const disconnected = habitable
    .filter((f) => !reachable.has(f.id))
    .sort((a, b) => {
      const da = faceArea(a, graph);
      const db = faceArea(b, graph);
      if (Math.abs(da - db) > geometry.eps) return db - da;
      return a.id.localeCompare(b.id);
    });
  if (disconnected.length === 0) {
    return reject('NO_CANDIDATE');
  }

  const target = disconnected[0]!;

  const directInteriorReachable = target.boundary
    .map((wid) => graph.walls[wid])
    .filter((w): w is WallSegment => w !== undefined && w.boundaryType === 'INTERIOR')
    .map((w) => ({
      wall: w,
      otherId: w.negativeSideFaceId === target.id ? w.positiveSideFaceId : w.negativeSideFaceId,
    }))
    .filter((p) => p.otherId !== undefined && reachable.has(p.otherId))
    .sort((a, b) => a.wall.id.localeCompare(b.wall.id));

  if (directInteriorReachable.length === 0) {
    // No straight (single-wall) path from target to reachable territory.
    // Spec MVP: bends are not yet supported.
    return reject('UNSUPPORTED_GEOMETRY');
  }

  // Filter by donor eligibility: not LIVING_ROOM and able to donate.
  const candidates = directInteriorReachable.filter((p) => {
    const donor = graph.faces[p.otherId!]!;
    if (donor.roomType === 'LIVING_ROOM') return false;
    return canDonate(donor, graph, p.wall, corridorWidth, geometry);
  });

  if (candidates.length === 0) {
    return reject('BOUND_VIOLATION');
  }

  const chosen = candidates[0]!;
  const donor = graph.faces[chosen.otherId!]!;

  try {
    const trial = applyInsertCorridor(
      graph,
      donor.id,
      target.id,
      chosen.wall.id,
      corridorWidth,
      doorWidth,
      config,
    );
    const violations = assertPartitionInvariants(trial, 'PERMISSIVE');
    if (violations.length > 0) return reject('INVARIANT_VIOLATION');
  } catch (error) {
    if (error instanceof InsertCorridorError) return reject(error.reason);
    if (error instanceof SplitRoomError) return reject(error.reason);
    return reject('INVARIANT_VIOLATION');
  }

  return {
    ok: true,
    type: 'INSERT_CORRIDOR_FACE',
    apply: (g) => applyInsertCorridor(g, donor.id, target.id, chosen.wall.id, corridorWidth, doorWidth, config),
    describe: () =>
      `INSERT_CORRIDOR donor=${donor.id} target=${target.id} wall=${chosen.wall.id}`,
  };
}

export function applyInsertCorridor(
  graph: RectilinearPartitionGraph,
  donorId: string,
  targetId: string,
  sharedWallId: string,
  corridorWidth: number,
  doorWidth: number,
  config: EngineConfig,
): RectilinearPartitionGraph {
  const geometry = readGeometryConfig(graph, config);
  const sharedWall = graph.walls[sharedWallId];
  if (!sharedWall || sharedWall.boundaryType !== 'INTERIOR') {
    throw new InsertCorridorError('NO_CANDIDATE', `Shared wall ${sharedWallId} not interior`);
  }

  const donor = graph.faces[donorId];
  const target = graph.faces[targetId];
  if (!donor || !target) {
    throw new InsertCorridorError('NO_CANDIDATE', `Donor or target missing`);
  }
  if (donor.roomType === 'LIVING_ROOM') {
    throw new InsertCorridorError('UNSUPPORTED_GEOMETRY', 'Cannot carve corridor through LIVING_ROOM');
  }
  if (!canDonate(donor, graph, sharedWall, corridorWidth, geometry)) {
    throw new InsertCorridorError('BOUND_VIOLATION', `Donor ${donor.id} cannot donate`);
  }

  // Determine cut parameters.
  const donorRect = faceRect(donor, graph);
  const params = computeCutParams(donor, donorRect, sharedWall, corridorWidth, geometry);
  const corridorAssignment: NewRoomAssignment = {
    roomInstanceId: nextCorridorInstanceId(graph),
    roomType: 'CIRCULATION',
    category: 'CIRCULATION',
  };

  const splitConfig: EngineConfig = {
    ...config,
    geometry: {
      ...(config.geometry ?? {}),
      eps: geometry.eps,
      minWallLength: geometry.minWallLength,
      minDimension: geometry.minDimension,
    },
  };

  let working: RectilinearPartitionGraph;
  let corridorFaceId: string;

  if (params.corridorIsKept) {
    // Pre-relabel donor → corridor labels; apply split with newRoom = donor's
    // original labels. After split: kept face (donorId) carries corridor
    // labels; new face (fresh id) carries donor labels.
    const cloned = cloneGraph(graph);
    const liveDonor = cloned.faces[donorId]!;
    const donorBackup: NewRoomAssignment = {
      roomInstanceId: liveDonor.roomInstanceId,
      roomType: liveDonor.roomType,
      category: liveDonor.category,
    };
    liveDonor.roomInstanceId = corridorAssignment.roomInstanceId;
    liveDonor.roomType = corridorAssignment.roomType;
    liveDonor.category = corridorAssignment.category;
    working = applySplit(cloned, donorId, params.axis, params.cutOffset, donorBackup, splitConfig);
    corridorFaceId = donorId;
  } else {
    working = applySplit(graph, donorId, params.axis, params.cutOffset, corridorAssignment, splitConfig);
    // The new face carries the corridor labels; locate it by labels.
    const found = Object.values(working.faces).find(
      (f) =>
        f.roomInstanceId === corridorAssignment.roomInstanceId &&
        f.id !== donorId &&
        f.id !== targetId,
    );
    if (!found) {
      throw new InsertCorridorError('INVARIANT_VIOLATION', 'Could not locate created corridor face');
    }
    corridorFaceId = found.id;
  }

  // Identify the cut wall and the (now retargeted) shared wall, then add
  // doors on each.
  const cutWall = findInteriorWallBetween(working, corridorFaceId, donorId);
  if (!cutWall) {
    throw new InsertCorridorError('INVARIANT_VIOLATION', 'No cut wall between corridor and donor');
  }

  const corridorTargetWall = findInteriorWallBetween(working, corridorFaceId, targetId);
  if (!corridorTargetWall) {
    throw new InsertCorridorError('INVARIANT_VIOLATION', 'No wall between corridor and target');
  }

  addCenteredDoor(working, cutWall, doorWidth, geometry, [corridorFaceId, donorId]);
  addCenteredDoor(working, corridorTargetWall, doorWidth, geometry, [corridorFaceId, targetId]);

  return working;
}

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

export function computeReachableFaces(
  graph: RectilinearPartitionGraph,
  policy: ConnectionPolicy,
): Set<string> {
  const eps = graph.eps;
  const entry = findEntryFace(graph, eps);
  if (!entry) return new Set();

  const reachable = new Set<string>([entry.id]);
  const queue: string[] = [entry.id];
  while (queue.length > 0) {
    const fid = queue.shift()!;
    const face = graph.faces[fid];
    if (!face) continue;
    for (const wallId of face.boundary) {
      const wall = graph.walls[wallId];
      if (!wall) continue;
      if (wall.boundaryType !== 'INTERIOR') continue;
      if (!wall.openings.some((o) => o.kind === 'DOOR')) continue;
      const otherId =
        wall.negativeSideFaceId === fid
          ? wall.positiveSideFaceId
          : wall.negativeSideFaceId;
      if (!otherId || reachable.has(otherId)) continue;
      const other = graph.faces[otherId];
      if (!other) continue;
      // Respect FORBIDDEN policy for traversal.
      const p = policy[face.roomType]?.[other.roomType];
      if (p === 'FORBIDDEN') continue;
      reachable.add(otherId);
      queue.push(otherId);
    }
  }
  return reachable;
}

export function facesUnreachableFromEntry(
  graph: RectilinearPartitionGraph,
  policy: ConnectionPolicy,
): RoomFace[] {
  const reachable = computeReachableFaces(graph, policy);
  return Object.values(graph.faces)
    .filter((f) => f.category !== 'EXTERIOR_SPACE' && !reachable.has(f.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function reject(reason: RejectReason): MutationProposal {
  return { ok: false, type: 'INSERT_CORRIDOR_FACE', reason };
}

function readCorridorWidth(config: EngineConfig): number {
  const repair = (config as { topologyRepair?: { corridorWidth?: number } })
    .topologyRepair;
  return repair?.corridorWidth ?? DEFAULT_CORRIDOR_WIDTH;
}

function readDoorWidth(config: EngineConfig): number {
  const repair = (config as { topologyRepair?: { doorWidth?: number } })
    .topologyRepair;
  return repair?.doorWidth ?? DEFAULT_DOOR_WIDTH;
}

function findEntryFace(
  graph: RectilinearPartitionGraph,
  eps: number,
): RoomFace | null {
  const entry = graph.entryPoint;
  for (const face of Object.values(graph.faces).sort((a, b) => a.id.localeCompare(b.id))) {
    if (face.category === 'EXTERIOR_SPACE') continue;
    const r = faceRect(face, graph);
    if (
      entry.x >= r.x - eps &&
      entry.x <= r.x + r.width + eps &&
      entry.y >= r.y - eps &&
      entry.y <= r.y + r.height + eps
    ) {
      return face;
    }
  }
  return null;
}

function canDonate(
  donor: RoomFace,
  graph: RectilinearPartitionGraph,
  sharedWall: WallSegment,
  corridorWidth: number,
  geometry: RequiredGeometryConfig,
): boolean {
  const donorRect = faceRect(donor, graph);
  const perpendicularDim =
    sharedWall.orientation === 'VERTICAL' ? donorRect.width : donorRect.height;
  return perpendicularDim - corridorWidth >= geometry.minDimension - geometry.eps;
}

type CutParams = {
  axis: SplitAxis;
  cutOffset: number;
  corridorIsKept: boolean;
};

function computeCutParams(
  donor: RoomFace,
  donorRect: { x: number; y: number; width: number; height: number },
  sharedWall: WallSegment,
  corridorWidth: number,
  geometry: RequiredGeometryConfig,
): CutParams {
  void donor;
  const eps = geometry.eps;
  if (sharedWall.orientation === 'VERTICAL') {
    const sharedX = sharedWall.from.x;
    if (Math.abs(sharedX - (donorRect.x + donorRect.width)) <= eps) {
      // Donor is to the LEFT of the shared wall (target on +x side).
      return { axis: 'X', cutOffset: donorRect.width - corridorWidth, corridorIsKept: false };
    }
    if (Math.abs(sharedX - donorRect.x) <= eps) {
      // Donor is to the RIGHT of the shared wall (target on -x side).
      return { axis: 'X', cutOffset: corridorWidth, corridorIsKept: true };
    }
    throw new InsertCorridorError('INVARIANT_VIOLATION', 'Vertical shared wall not aligned with donor edge');
  }
  // HORIZONTAL shared wall.
  const sharedY = sharedWall.from.y;
  if (Math.abs(sharedY - (donorRect.y + donorRect.height)) <= eps) {
    // Donor below target.
    return { axis: 'Y', cutOffset: donorRect.height - corridorWidth, corridorIsKept: false };
  }
  if (Math.abs(sharedY - donorRect.y) <= eps) {
    // Donor above target.
    return { axis: 'Y', cutOffset: corridorWidth, corridorIsKept: true };
  }
  throw new InsertCorridorError('INVARIANT_VIOLATION', 'Horizontal shared wall not aligned with donor edge');
}

function nextCorridorInstanceId(graph: RectilinearPartitionGraph): string {
  let max = 0;
  for (const face of Object.values(graph.faces)) {
    const m = /^corridor-(\d+)$/.exec(face.roomInstanceId);
    if (m) {
      const v = parseInt(m[1]!, 10);
      if (Number.isFinite(v) && v > max) max = v;
    }
  }
  return `corridor-${max + 1}`;
}

function findInteriorWallBetween(
  graph: RectilinearPartitionGraph,
  faceAId: string,
  faceBId: string,
): WallSegment | null {
  for (const wall of Object.values(graph.walls).sort((a, b) => a.id.localeCompare(b.id))) {
    if (wall.boundaryType !== 'INTERIOR') continue;
    const sides = [wall.negativeSideFaceId, wall.positiveSideFaceId].sort();
    const want = [faceAId, faceBId].sort();
    if (sides[0] === want[0] && sides[1] === want[1]) return wall;
  }
  return null;
}

function addCenteredDoor(
  graph: RectilinearPartitionGraph,
  wall: WallSegment,
  doorWidth: number,
  geometry: RequiredGeometryConfig,
  connects: [string, string],
): void {
  const length =
    wall.orientation === 'HORIZONTAL'
      ? Math.abs(wall.to.x - wall.from.x)
      : Math.abs(wall.to.y - wall.from.y);
  const margin = DEFAULT_DOOR_MARGIN;
  if (length < doorWidth + 2 * margin - geometry.eps) {
    // Wall too short for a centered door — skip silently. The corridor still
    // exists but this side may stay sealed.
    return;
  }
  const offset = (length - doorWidth) / 2;
  const door: Opening = {
    id: canonicalOpeningId(graph),
    kind: 'DOOR',
    wallSegmentId: wall.id,
    offset,
    width: doorWidth,
    connects: [...connects] as [string, string],
  };
  wall.openings.push(door);
}
