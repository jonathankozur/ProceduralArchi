import type { RectilinearPartitionGraph, RoomFace, WallSegment } from './types.js';

export type InvariantViolation = {
  invariant: number;
  message: string;
  affectedFaceIds?: string[];
  affectedWallIds?: string[];
};

export class InvariantError extends Error {
  constructor(public violations: InvariantViolation[]) {
    super(`Invariant violation(s):\n${violations.map(v => `- [Inv ${v.invariant}] ${v.message}`).join('\n')}`);
    this.name = 'InvariantError';
  }
}

export function assertPartitionInvariants(
  graph: RectilinearPartitionGraph,
  mode: 'STRICT' | 'PERMISSIVE' | 'OFF' = 'STRICT',
): InvariantViolation[] {
  if (mode === 'OFF') return [];

  const violations: InvariantViolation[] = [];

  const checkers = [
    checkInvariant01Coverage,
    checkInvariant02InteriorWalls,
    checkInvariant03ExteriorWalls,
    checkInvariant04ClosedBoundary,
    checkInvariant05CoordinatesInMeters,
    checkInvariant06Openings,
    checkInvariant07ExteriorDoors,
    checkInvariant08EffectiveExteriorWindows,
    checkInvariant09NoFloatingRooms,
    checkInvariant10MinWallLength,
    checkInvariant11RectangularFaces,
  ];

  for (const checker of checkers) {
    const errs = checker(graph);
    if (errs.length > 0) {
      violations.push(...errs);
      if (mode === 'STRICT') {
        throw new InvariantError(violations);
      }
    }
  }

  return violations;
}

function getFaceRect(face: RoomFace, graph: RectilinearPartitionGraph) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const wId of face.boundary) {
    const w = graph.walls[wId];
    if (!w) continue;
    minX = Math.min(minX, w.from.x, w.to.x);
    minY = Math.min(minY, w.from.y, w.to.y);
    maxX = Math.max(maxX, w.from.x, w.to.x);
    maxY = Math.max(maxY, w.from.y, w.to.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function checkInvariant01Coverage(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const env = graph.buildableEnvelope;
  const envArea = env.width * env.height;
  let totalFaceArea = 0;

  const faces = Object.values(graph.faces);
  for (let i = 0; i < faces.length; i++) {
    const f1 = faces[i]!;
    const r1 = getFaceRect(f1, graph);
    if (
      r1.x < env.x - graph.eps ||
      r1.y < env.y - graph.eps ||
      r1.x + r1.width > env.x + env.width + graph.eps ||
      r1.y + r1.height > env.y + env.height + graph.eps
    ) {
      return [{ invariant: 1, message: `Face ${f1.id} outside envelope`, affectedFaceIds: [f1.id] }];
    }
    totalFaceArea += r1.width * r1.height;

    for (let j = i + 1; j < faces.length; j++) {
      const f2 = faces[j]!;
      const r2 = getFaceRect(f2, graph);
      if (
        r1.x + graph.eps < r2.x + r2.width &&
        r1.x + r1.width - graph.eps > r2.x &&
        r1.y + graph.eps < r2.y + r2.height &&
        r1.y + r1.height - graph.eps > r2.y
      ) {
        return [{ invariant: 1, message: `Faces overlap: ${f1.id} and ${f2.id}`, affectedFaceIds: [f1.id, f2.id] }];
      }
    }
  }

  if (Math.abs(totalFaceArea - envArea) > graph.eps) {
    return [{ invariant: 1, message: `Total area mismatch. Face sum: ${totalFaceArea}, Env: ${envArea}` }];
  }
  return [];
}

export function checkInvariant02InteriorWalls(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const wall of Object.values(graph.walls)) {
    if (wall.boundaryType === 'INTERIOR') {
      if (!wall.negativeSideFaceId || !wall.positiveSideFaceId) {
        errs.push({ invariant: 2, message: `Interior wall ${wall.id} missing side face id`, affectedWallIds: [wall.id] });
      } else {
        if (!graph.faces[wall.negativeSideFaceId]) {
          errs.push({ invariant: 2, message: `Interior wall ${wall.id} refers to non-existent negative face`, affectedWallIds: [wall.id] });
        }
        if (!graph.faces[wall.positiveSideFaceId]) {
          errs.push({ invariant: 2, message: `Interior wall ${wall.id} refers to non-existent positive face`, affectedWallIds: [wall.id] });
        }
      }
    }
  }
  return errs;
}

export function checkInvariant03ExteriorWalls(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const wall of Object.values(graph.walls)) {
    if (wall.boundaryType !== 'INTERIOR') {
      const hasNeg = !!wall.negativeSideFaceId;
      const hasPos = !!wall.positiveSideFaceId;
      if (hasNeg === hasPos) {
        errs.push({ invariant: 3, message: `Exterior wall ${wall.id} must have exactly one side face`, affectedWallIds: [wall.id] });
      }
    }
  }
  return errs;
}

export function checkInvariant04ClosedBoundary(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const face of Object.values(graph.faces)) {
    let isLoop = true;
    for (const wId of face.boundary) {
      if (!graph.walls[wId]) {
        isLoop = false;
        break;
      }
    }
    if (!isLoop || face.boundary.length < 4) {
      errs.push({ invariant: 4, message: `Face ${face.id} boundary not valid or too short`, affectedFaceIds: [face.id] });
      continue;
    }

    let validOrder = true;
    for (let i = 0; i < face.boundary.length; i++) {
      const w1Id = face.boundary[i]!;
      const w2Id = face.boundary[(i + 1) % face.boundary.length]!;
      const w1 = graph.walls[w1Id]!;
      const w2 = graph.walls[w2Id]!;
      const match =
        (Math.abs(w1.from.x - w2.from.x) <= graph.eps && Math.abs(w1.from.y - w2.from.y) <= graph.eps) ||
        (Math.abs(w1.from.x - w2.to.x) <= graph.eps && Math.abs(w1.from.y - w2.to.y) <= graph.eps) ||
        (Math.abs(w1.to.x - w2.from.x) <= graph.eps && Math.abs(w1.to.y - w2.from.y) <= graph.eps) ||
        (Math.abs(w1.to.x - w2.to.x) <= graph.eps && Math.abs(w1.to.y - w2.to.y) <= graph.eps);
      if (!match) {
        validOrder = false;
        break;
      }
    }

    if (!validOrder) {
      errs.push({ invariant: 4, message: `Face ${face.id} boundary is not a closed ordered loop`, affectedFaceIds: [face.id] });
    }
  }
  return errs;
}

export function checkInvariant05CoordinatesInMeters(graph: RectilinearPartitionGraph): InvariantViolation[] {
  if (graph.unit !== 'meter') {
    return [{ invariant: 5, message: 'Coordinates must be in meters.' }];
  }
  return [];
}

export function checkInvariant06Openings(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const wall of Object.values(graph.walls)) {
    const len = Math.max(Math.abs(wall.to.x - wall.from.x), Math.abs(wall.to.y - wall.from.y));
    for (const op of wall.openings) {
      if (op.wallSegmentId !== wall.id) {
        errs.push({ invariant: 6, message: `Opening ${op.id} has wrong wallSegmentId`, affectedWallIds: [wall.id] });
      }
      if (op.offset < -graph.eps || op.offset + op.width > len + graph.eps) {
        errs.push({ invariant: 6, message: `Opening ${op.id} out of bounds on wall ${wall.id}`, affectedWallIds: [wall.id] });
      }
    }
  }
  return errs;
}

export function checkInvariant07ExteriorDoors(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const wall of Object.values(graph.walls)) {
    if (wall.boundaryType !== 'INTERIOR') {
      const onSeg =
        wall.orientation === 'HORIZONTAL'
          ? Math.abs(graph.entryPoint.y - wall.from.y) <= graph.eps &&
            graph.entryPoint.x >= Math.min(wall.from.x, wall.to.x) - graph.eps &&
            graph.entryPoint.x <= Math.max(wall.from.x, wall.to.x) + graph.eps
          : Math.abs(graph.entryPoint.x - wall.from.x) <= graph.eps &&
            graph.entryPoint.y >= Math.min(wall.from.y, wall.to.y) - graph.eps &&
            graph.entryPoint.y <= Math.max(wall.from.y, wall.to.y) + graph.eps;

      for (const op of wall.openings) {
        if (op.kind === 'DOOR' && !onSeg) {
          errs.push({ invariant: 7, message: `Exterior door ${op.id} on wall ${wall.id} but entry point not here`, affectedWallIds: [wall.id] });
        }
      }
    }
  }
  return errs;
}

function isEffectiveExteriorWall(wall: WallSegment, graph: RectilinearPartitionGraph): boolean {
  if (wall.boundaryType !== 'INTERIOR') return true;
  const negId = wall.negativeSideFaceId;
  const posId = wall.positiveSideFaceId;
  const neg = negId ? graph.faces[negId] : null;
  const pos = posId ? graph.faces[posId] : null;
  if (neg && neg.category === 'EXTERIOR_SPACE') return true;
  if (pos && pos.category === 'EXTERIOR_SPACE') return true;
  return false;
}

export function checkInvariant08EffectiveExteriorWindows(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const wall of Object.values(graph.walls)) {
    for (const op of wall.openings) {
      if (op.kind === 'WINDOW' && !isEffectiveExteriorWall(wall, graph)) {
        errs.push({ invariant: 8, message: `Window ${op.id} on strictly interior wall ${wall.id}`, affectedWallIds: [wall.id] });
      }
    }
  }
  return errs;
}

export function checkInvariant09NoFloatingRooms(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  for (const face of Object.values(graph.faces)) {
    for (const wId of face.boundary) {
      if (!graph.walls[wId]) {
        errs.push({ invariant: 9, message: `Face ${face.id} references missing wall ${wId}`, affectedFaceIds: [face.id] });
      }
    }
  }
  return errs;
}

export function checkInvariant10MinWallLength(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  const minLength = 0.1;
  for (const wall of Object.values(graph.walls)) {
    const len = Math.max(Math.abs(wall.to.x - wall.from.x), Math.abs(wall.to.y - wall.from.y));
    if (len < minLength - graph.eps) {
      errs.push({ invariant: 10, message: `Wall ${wall.id} is too short (${len})`, affectedWallIds: [wall.id] });
    }
  }
  return errs;
}

export function checkInvariant11RectangularFaces(graph: RectilinearPartitionGraph): InvariantViolation[] {
  const errs: InvariantViolation[] = [];
  const minDim = 0.1;
  for (const face of Object.values(graph.faces)) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const wId of face.boundary) {
      const w = graph.walls[wId];
      if (!w) continue;
      minX = Math.min(minX, w.from.x, w.to.x);
      minY = Math.min(minY, w.from.y, w.to.y);
      maxX = Math.max(maxX, w.from.x, w.to.x);
      maxY = Math.max(maxY, w.from.y, w.to.y);

      if (Math.abs(w.from.x - w.to.x) > graph.eps && Math.abs(w.from.y - w.to.y) > graph.eps) {
        errs.push({ invariant: 11, message: `Face ${face.id} boundary is not orthogonal`, affectedFaceIds: [face.id] });
      }
    }

    if (maxX - minX < minDim - graph.eps || maxY - minY < minDim - graph.eps) {
      errs.push({ invariant: 11, message: `Face ${face.id} is too small`, affectedFaceIds: [face.id] });
    }

    for (const wId of face.boundary) {
      const w = graph.walls[wId];
      if (!w) continue;
      const onHorizontalBound = Math.abs(w.from.y - minY) < graph.eps || Math.abs(w.from.y - maxY) < graph.eps;
      const onVerticalBound = Math.abs(w.from.x - minX) < graph.eps || Math.abs(w.from.x - maxX) < graph.eps;
      if (!onHorizontalBound && !onVerticalBound) {
        errs.push({ invariant: 11, message: `Face ${face.id} is not rectangular`, affectedFaceIds: [face.id] });
        break;
      }
    }
  }
  return errs;
}
