import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { consolidateOpenings } from '../../../src/consolidation/openings.js';
import type { Program } from '../../../src/model/program.js';
import type { EngineConfig } from '../../../src/scoring/index.js';

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------

const config: EngineConfig = {
  geometry: { eps: 0.001, minWallLength: 0.6, minDimension: 1.2 },
  openings: { doorWidth: 0.9, windowMinWidth: 0.8, minDistanceToCorner: 0.25 },
};

/**
 * Two-room graph: LIVING_ROOM (left, 5×4) and BEDROOM (right, 5×4).
 * Interior wall at x=5, no openings initially.
 *
 *   wall-left  wall-interior  wall-right
 *   (0,0–4)    (5,0–4)        (10,0–4)
 *   ←  face-left  →←  face-right  →
 */
function makeTwoRoomGraph(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-left': {
        id: 'face-left',
        roomInstanceId: 'living-1',
        roomType: 'LIVING_ROOM',
        category: 'SOCIAL',
        boundary: ['wall-bottom-left', 'wall-interior', 'wall-top-left', 'wall-left'],
      },
      'face-right': {
        id: 'face-right',
        roomInstanceId: 'bedroom-1',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wall-bottom-right', 'wall-right', 'wall-top-right', 'wall-interior'],
      },
    },
    walls: {
      'wall-bottom-left': {
        id: 'wall-bottom-left',
        from: { x: 0, y: 0 },
        to: { x: 5, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-left',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-bottom-right': {
        id: 'wall-bottom-right',
        from: { x: 5, y: 0 },
        to: { x: 10, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-right',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-right': {
        id: 'wall-right',
        from: { x: 10, y: 0 },
        to: { x: 10, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-right',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-top-right': {
        id: 'wall-top-right',
        from: { x: 5, y: 4 },
        to: { x: 10, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-right',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-top-left': {
        id: 'wall-top-left',
        from: { x: 0, y: 4 },
        to: { x: 5, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-left',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-left': {
        id: 'wall-left',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 4 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-left',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-interior': {
        id: 'wall-interior',
        from: { x: 5, y: 0 },
        to: { x: 5, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-left',
        positiveSideFaceId: 'face-right',
        boundaryType: 'INTERIOR',
        openings: [],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 10, height: 4 },
    unit: 'meter',
    eps: 0.001,
  };
}

function makeProgram(overrides?: Partial<Program>): Program {
  return {
    rooms: [
      {
        id: 'living-1',
        type: 'LIVING_ROOM',
        targetArea: 20,
        minArea: 12,
        maxArea: 30,
        aspectRatio: { min: 0.5, max: 2.0 },
        requiresNaturalLight: false,
        requiresCrossVentilation: false,
        category: 'SOCIAL',
      },
      {
        id: 'bedroom-1',
        type: 'BEDROOM',
        targetArea: 12,
        minArea: 8,
        maxArea: 25,
        aspectRatio: { min: 0.5, max: 2.0 },
        requiresNaturalLight: true,
        requiresCrossVentilation: false,
        category: 'PRIVATE',
      },
    ],
    adjacency: [],
    connectionPolicy: {},
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('consolidateOpenings', () => {
  it('places a door on the shared interior wall when policy is ALLOWED', () => {
    const graph = makeTwoRoomGraph();
    const program = makeProgram({
      connectionPolicy: {
        LIVING_ROOM: { BEDROOM: 'ALLOWED' },
      },
    });

    const result = consolidateOpenings(graph, program, config);

    // A door must exist on the interior wall.
    const interiorWall = result.graph.walls['wall-interior']!;
    const doors = interiorWall.openings.filter((o) => o.kind === 'DOOR');
    expect(doors).toHaveLength(1);
    expect(result.placedDoors).toBe(1);

    // The graph must still pass invariants (openings within wall bounds).
    expect(() => assertPartitionInvariants(result.graph, 'STRICT')).not.toThrow();
  });

  it('places a door for MUST_CONNECT pairs even with an empty policy', () => {
    const graph = makeTwoRoomGraph();
    const program = makeProgram({
      adjacency: [
        {
          from: 'living-1',
          to: 'bedroom-1',
          weight: 1,
          hard: 'MUST_CONNECT',
        },
      ],
      connectionPolicy: {},
    });

    const result = consolidateOpenings(graph, program, config);

    const interiorWall = result.graph.walls['wall-interior']!;
    const doors = interiorWall.openings.filter((o) => o.kind === 'DOOR');
    expect(doors).toHaveLength(1);
    expect(result.placedDoors).toBe(1);
  });

  it('does NOT place a door when policy is FORBIDDEN', () => {
    const graph = makeTwoRoomGraph();
    const program = makeProgram({
      connectionPolicy: {
        LIVING_ROOM: { BEDROOM: 'FORBIDDEN' },
      },
    });

    const result = consolidateOpenings(graph, program, config);

    const interiorWall = result.graph.walls['wall-interior']!;
    const doors = interiorWall.openings.filter((o) => o.kind === 'DOOR');
    expect(doors).toHaveLength(0);
    expect(result.placedDoors).toBe(0);
  });

  it('places at least one window for a face with requiresNaturalLight', () => {
    const graph = makeTwoRoomGraph();
    const program = makeProgram({
      connectionPolicy: {},
    });

    const result = consolidateOpenings(graph, program, config);

    // bedroom-1 requires natural light → it should get a window on one of its
    // exterior walls (wall-right or wall-top-right).
    const bedroomFace = result.graph.faces['face-right']!;
    const hasWindow = bedroomFace.boundary.some((wid) => {
      const wall = result.graph.walls[wid];
      return wall?.openings.some((o) => o.kind === 'WINDOW');
    });

    expect(hasWindow).toBe(true);
    expect(result.placedWindows).toBeGreaterThanOrEqual(1);

    // Graph must still pass invariants.
    expect(() => assertPartitionInvariants(result.graph, 'STRICT')).not.toThrow();
  });

  it('does NOT place a window for a face that does NOT require natural light', () => {
    const graph = makeTwoRoomGraph();
    // Neither room requires natural light.
    const program = makeProgram({
      rooms: [
        {
          id: 'living-1',
          type: 'LIVING_ROOM',
          targetArea: 20,
          minArea: 12,
          maxArea: 30,
          aspectRatio: { min: 0.5, max: 2.0 },
          requiresNaturalLight: false,
          requiresCrossVentilation: false,
          category: 'SOCIAL',
        },
        {
          id: 'bedroom-1',
          type: 'BEDROOM',
          targetArea: 12,
          minArea: 8,
          maxArea: 25,
          aspectRatio: { min: 0.5, max: 2.0 },
          requiresNaturalLight: false,
          requiresCrossVentilation: false,
          category: 'PRIVATE',
        },
      ],
      connectionPolicy: {},
    });

    const result = consolidateOpenings(graph, program, config);

    // No windows should be placed.
    const allWindows = Object.values(result.graph.walls).flatMap((w) =>
      w.openings.filter((o) => o.kind === 'WINDOW'),
    );
    expect(allWindows).toHaveLength(0);
    expect(result.placedWindows).toBe(0);
  });

  it('does not modify the original graph (immutability)', () => {
    const graph = makeTwoRoomGraph();
    const original = JSON.parse(JSON.stringify(graph)) as RectilinearPartitionGraph;
    const program = makeProgram({ connectionPolicy: { LIVING_ROOM: { BEDROOM: 'ALLOWED' } } });

    consolidateOpenings(graph, program, config);

    // Original must be unchanged.
    expect(graph.walls['wall-interior']!.openings).toHaveLength(0);
    expect(JSON.stringify(graph)).toBe(JSON.stringify(original));
  });
});
