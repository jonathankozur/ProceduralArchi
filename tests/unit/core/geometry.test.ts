import { describe, expect, it } from 'vitest';
import { emptyGraph } from '../../../src/core/graph.js';
import {
  faceArea,
  faceRect,
  isEffectiveExteriorWall,
  neighborsOf,
  sharedSegment,
  snapToGrid,
  wallLength,
  wallsParallelTo,
} from '../../../src/core/geometry.js';
import type { RoomFace, WallSegment } from '../../../src/core/types.js';

function makeInteriorWall(): WallSegment {
  return {
    id: 'wall-int',
    from: { x: 5, y: 0 },
    to: { x: 5, y: 10 },
    orientation: 'VERTICAL',
    boundaryType: 'INTERIOR',
    negativeSideFaceId: 'face-0',
    positiveSideFaceId: 'face-1',
    openings: [],
  };
}

function makeNeighborFace(): RoomFace {
  return {
    id: 'face-1',
    boundary: ['wall-int'],
    category: 'SOCIAL',
    roomType: 'LIVING_ROOM',
    roomInstanceId: 'inst-1',
  };
}

describe('Utilidades geométricas', () => {
  it('faceRect y faceArea calculan correctamente', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    const face = graph.faces['face-0']!;

    expect(faceRect(face, graph)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    expect(faceArea(face, graph)).toBe(100);
  });

  it('snapToGrid ajusta valores al epsilon más cercano', () => {
    expect(snapToGrid(1.2345, 0.05)).toBeCloseTo(1.25, 5);
    expect(snapToGrid(1.22, 0.05)).toBeCloseTo(1.2, 5);
  });

  it('isEffectiveExteriorWall detecta caras EXTERIOR_SPACE', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    const wall = graph.walls['wall-0']!;

    expect(isEffectiveExteriorWall(wall, graph)).toBe(true);

    graph.faces['face-ext'] = {
      id: 'face-ext',
      boundary: [],
      category: 'EXTERIOR_SPACE',
      roomType: 'CIRCULATION',
      roomInstanceId: 'inst-ext',
    };
    const interiorWall: WallSegment = {
      ...wall,
      id: 'wall-int',
      boundaryType: 'INTERIOR',
      negativeSideFaceId: 'face-0',
      positiveSideFaceId: 'face-ext',
    };
    graph.walls[interiorWall.id] = interiorWall;

    expect(isEffectiveExteriorWall(interiorWall, graph)).toBe(true);
  });

  it('wallLength funciona correctamente', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    expect(wallLength(graph.walls['wall-0']!)).toBe(10);
  });

  it('wallsParallelTo filtra muros correctamente', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    const face = graph.faces['face-0']!;

    const horizontalWalls = wallsParallelTo('X', face, graph);
    const verticalWalls = wallsParallelTo('Y', face, graph);

    expect(horizontalWalls).toHaveLength(2);
    expect(verticalWalls).toHaveLength(2);
    expect(horizontalWalls[0]!.orientation).toBe('HORIZONTAL');
    expect(verticalWalls[0]!.orientation).toBe('VERTICAL');
  });

  it('neighborsOf retorna correctamente los vecinos', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    const face = graph.faces['face-0']!;

    expect(neighborsOf(face, graph)).toHaveLength(0);

    graph.faces['face-1'] = makeNeighborFace();
    graph.walls['wall-int'] = makeInteriorWall();
    face.boundary.push('wall-int');

    const neighbors = neighborsOf(face, graph);
    expect(neighbors).toHaveLength(1);
    expect(neighbors[0]?.id).toBe('face-1');
  });

  it('sharedSegment retorna el muro compartido', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    const face0 = graph.faces['face-0']!;
    const face1 = makeNeighborFace();
    const interiorWall = makeInteriorWall();

    graph.faces[face1.id] = face1;
    graph.walls[interiorWall.id] = interiorWall;
    face0.boundary.push(interiorWall.id);

    const shared = sharedSegment(face0, face1, graph);
    expect(shared?.id).toBe('wall-int');
  });
});
