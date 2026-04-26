import type { Point, Rect, RectilinearPartitionGraph, RoomFace, WallSegment } from './types.js';

export function emptyGraph(envelope: Rect, entryPoint: Point, eps: number): RectilinearPartitionGraph {
  const faceId = 'face-0';

  const bottomWallId = 'wall-0';
  const rightWallId = 'wall-1';
  const topWallId = 'wall-2';
  const leftWallId = 'wall-3';

  const bottomWall: WallSegment = {
    id: bottomWallId,
    from: { x: envelope.x, y: envelope.y },
    to: { x: envelope.x + envelope.width, y: envelope.y },
    orientation: 'HORIZONTAL',
    positiveSideFaceId: faceId,
    boundaryType: 'EXTERIOR',
    openings: [],
  };

  const rightWall: WallSegment = {
    id: rightWallId,
    from: { x: envelope.x + envelope.width, y: envelope.y },
    to: { x: envelope.x + envelope.width, y: envelope.y + envelope.height },
    orientation: 'VERTICAL',
    negativeSideFaceId: faceId,
    boundaryType: 'EXTERIOR',
    openings: [],
  };

  const topWall: WallSegment = {
    id: topWallId,
    from: { x: envelope.x, y: envelope.y + envelope.height },
    to: { x: envelope.x + envelope.width, y: envelope.y + envelope.height },
    orientation: 'HORIZONTAL',
    negativeSideFaceId: faceId,
    boundaryType: 'EXTERIOR',
    openings: [],
  };

  const leftWall: WallSegment = {
    id: leftWallId,
    from: { x: envelope.x, y: envelope.y },
    to: { x: envelope.x, y: envelope.y + envelope.height },
    orientation: 'VERTICAL',
    positiveSideFaceId: faceId,
    boundaryType: 'EXTERIOR',
    openings: [],
  };

  const face: RoomFace = {
    id: faceId,
    roomInstanceId: 'placeholder',
    roomType: 'LIVING_ROOM',
    category: 'SOCIAL',
    boundary: [bottomWallId, rightWallId, topWallId, leftWallId],
  };

  return {
    faces: { [faceId]: face },
    walls: {
      [bottomWallId]: bottomWall,
      [rightWallId]: rightWall,
      [topWallId]: topWall,
      [leftWallId]: leftWall,
    },
    entryPoint: { ...entryPoint },
    buildableEnvelope: { ...envelope },
    unit: 'meter',
    eps,
  };
}

export function cloneGraph(g: RectilinearPartitionGraph): RectilinearPartitionGraph {
  return JSON.parse(JSON.stringify(g)) as RectilinearPartitionGraph;
}

function sortAny(val: unknown): unknown {
  if (Array.isArray(val)) {
    const arr = val as unknown[];
    if (arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null && 'id' in arr[0]) {
      const sortedArray = [...arr].sort((a, b) => {
        const aObj = a as { id: string };
        const bObj = b as { id: string };
        if (aObj.id < bObj.id) return -1;
        if (aObj.id > bObj.id) return 1;
        return 0;
      });
      return sortedArray.map(sortAny);
    }
    return arr.map(sortAny);
  } else if (val !== null && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const result: Record<string, unknown> = {};
    for (const k of keys) {
      if (obj[k] !== undefined) {
        result[k] = sortAny(obj[k]);
      }
    }
    return result;
  }
  return val;
}

export function canonicalJson(g: RectilinearPartitionGraph): string {
  return JSON.stringify(sortAny(g));
}
