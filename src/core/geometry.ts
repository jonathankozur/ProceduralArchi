import type { Rect, RectilinearPartitionGraph, RoomFace, WallSegment } from './types.js';

export function sharedSegment(a: RoomFace, b: RoomFace, graph: RectilinearPartitionGraph): WallSegment | null {
  for (const wallId of a.boundary) {
    const wall = graph.walls[wallId];
    if (!wall) continue;
    if (
      (wall.negativeSideFaceId === a.id && wall.positiveSideFaceId === b.id) ||
      (wall.negativeSideFaceId === b.id && wall.positiveSideFaceId === a.id)
    ) {
      return wall;
    }
  }
  return null;
}

export function faceRect(face: RoomFace, graph: RectilinearPartitionGraph): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const wallId of face.boundary) {
    const wall = graph.walls[wallId];
    if (!wall) continue;
    minX = Math.min(minX, wall.from.x, wall.to.x);
    minY = Math.min(minY, wall.from.y, wall.to.y);
    maxX = Math.max(maxX, wall.from.x, wall.to.x);
    maxY = Math.max(maxY, wall.from.y, wall.to.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function neighborsOf(face: RoomFace, graph: RectilinearPartitionGraph): RoomFace[] {
  const neighbors = new Set<string>();
  for (const wallId of face.boundary) {
    const wall = graph.walls[wallId];
    if (!wall) continue;
    if (wall.negativeSideFaceId && wall.negativeSideFaceId !== face.id) {
      neighbors.add(wall.negativeSideFaceId);
    }
    if (wall.positiveSideFaceId && wall.positiveSideFaceId !== face.id) {
      neighbors.add(wall.positiveSideFaceId);
    }
  }
  return Array.from(neighbors)
    .map(id => graph.faces[id])
    .filter((candidate): candidate is RoomFace => candidate !== undefined);
}

export function wallsParallelTo(axis: 'X' | 'Y', face: RoomFace, graph: RectilinearPartitionGraph): WallSegment[] {
  const result: WallSegment[] = [];
  const targetOrientation = axis === 'X' ? 'HORIZONTAL' : 'VERTICAL';
  for (const wallId of face.boundary) {
    const wall = graph.walls[wallId];
    if (wall && wall.orientation === targetOrientation) {
      result.push(wall);
    }
  }
  return result;
}

export function snapToGrid(value: number, eps: number): number {
  return Math.round(value / eps) * eps;
}

export function isExteriorWall(wall: WallSegment): boolean {
  return wall.boundaryType === 'EXTERIOR';
}

export function isEffectiveExteriorWall(wall: WallSegment, graph: RectilinearPartitionGraph): boolean {
  if (isExteriorWall(wall)) return true;

  if (wall.negativeSideFaceId && graph.faces[wall.negativeSideFaceId]?.category === 'EXTERIOR_SPACE') return true;
  if (wall.positiveSideFaceId && graph.faces[wall.positiveSideFaceId]?.category === 'EXTERIOR_SPACE') return true;

  return false;
}

export function wallLength(wall: WallSegment): number {
  return Math.sqrt((wall.to.x - wall.from.x) ** 2 + (wall.to.y - wall.from.y) ** 2);
}

export function faceArea(face: RoomFace, graph: RectilinearPartitionGraph): number {
  const rect = faceRect(face, graph);
  return rect.width * rect.height;
}

export function rectangularDecomposition(): Rect[] {
  throw new Error('V1.1: rectangularDecomposition is not implemented in MVP');
}
