import { describe, expect, it } from 'vitest';
import type { Opening, RectilinearPartitionGraph } from '../../../src/core/types.js';
import { hardValidate } from '../../../src/validation/hard.js';
import type { Program } from '../../../src/model/program.js';
import type { EngineConfig } from '../../../src/scoring/index.js';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const baseConfig: EngineConfig = {
  geometry: { eps: 0.001, minWallLength: 0.6, minDimension: 1.2 },
  openings: { doorWidth: 0.9, windowMinWidth: 0.8, minDistanceToCorner: 0.25 },
  validation: { strictAreas: true, minSetbackScore: 1, invariantMode: 'PERMISSIVE' },
};

/**
 * Builds a valid two-room graph (LIVING_ROOM left, BEDROOM right, 5×4 each).
 * Includes a door on the interior wall and a window on the right exterior wall.
 */
function makeValidGraph(): RectilinearPartitionGraph {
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
        openings: [
          {
            id: 'window-1',
            kind: 'WINDOW',
            wallSegmentId: 'wall-right',
            offset: 1.55,
            width: 0.9,
          } as Opening,
        ],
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
        openings: [
          {
            id: 'door-1',
            kind: 'DOOR',
            wallSegmentId: 'wall-interior',
            offset: 1.55,
            width: 0.9,
            connects: ['face-left', 'face-right'],
          },
        ],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 10, height: 4 },
    unit: 'meter',
    eps: 0.001,
  };
}

function makeBaseProgram(): Program {
  return {
    rooms: [
      {
        id: 'living-1',
        type: 'LIVING_ROOM',
        targetArea: 20,
        minArea: 5,
        maxArea: 35,
        aspectRatio: { min: 0.3, max: 3.0 },
        requiresNaturalLight: false,
        requiresCrossVentilation: false,
        category: 'SOCIAL',
      },
      {
        id: 'bedroom-1',
        type: 'BEDROOM',
        targetArea: 12,
        minArea: 5,
        maxArea: 25,
        aspectRatio: { min: 0.3, max: 3.0 },
        requiresNaturalLight: true,
        requiresCrossVentilation: false,
        category: 'PRIVATE',
      },
    ],
    adjacency: [],
    connectionPolicy: {},
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('hardValidate — happy path', () => {
  it('returns deliverable:true for a valid graph', () => {
    const result = hardValidate(makeValidGraph(), makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(true);
    expect(result.errors).toHaveLength(0);
  });
});

// Rule 1 — invariants
describe('hardValidate — Rule 1: partition invariants', () => {
  it('returns error when an interior wall is missing a side face id', () => {
    const graph = makeValidGraph();
    // Remove positive side to break invariant 2.
    delete graph.walls['wall-interior']!.positiveSideFaceId;

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code.startsWith('INVARIANT_'))).toBe(true);
  });
});

// Rule 2 — envelope
describe('hardValidate — Rule 2: faces within buildableEnvelope', () => {
  it('returns error when a face exceeds the envelope', () => {
    const graph = makeValidGraph();
    // Shift wall-right to x=15 → face-right exceeds the 10-wide envelope.
    graph.walls['wall-right']!.from.x = 15;
    graph.walls['wall-right']!.to.x = 15;

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'FACE_OUTSIDE_ENVELOPE')).toBe(true);
  });
});

// Rule 3 — coverage
describe('hardValidate — Rule 3: no gaps/overlaps', () => {
  it('returns error when face areas do not fill the envelope (gap)', () => {
    const graph = makeValidGraph();
    // Shrink the right face to 4m wide, leaving a 1m gap.
    graph.walls['wall-interior']!.from.x = 6;
    graph.walls['wall-interior']!.to.x = 6;

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    // Coverage rule fires (or invariant 1 fires — either code signals the problem).
    expect(result.deliverable).toBe(false);
    const coverageOrInvariant = result.errors.some(
      (e) => e.code === 'COVERAGE_GAP_OR_OVERLAP' || e.code.startsWith('INVARIANT_'),
    );
    expect(coverageOrInvariant).toBe(true);
  });
});

// Rule 4 — areas
describe('hardValidate — Rule 4: areas within [minArea, maxArea]', () => {
  it('returns error when face area is below minArea in strict mode', () => {
    const graph = makeValidGraph();
    const program = makeBaseProgram();
    // Set a very high minArea for bedroom so 20m² fails.
    program.rooms[1]!.minArea = 50;

    const result = hardValidate(graph, program, baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'AREA_BELOW_MIN')).toBe(true);
  });

  it('returns warning (not error) when strictAreas is false and area is out of range', () => {
    const graph = makeValidGraph();
    const program = makeBaseProgram();
    program.rooms[1]!.minArea = 50;

    const config: EngineConfig = {
      ...baseConfig,
      validation: { strictAreas: false, minSetbackScore: 1, invariantMode: 'PERMISSIVE' },
    };

    const result = hardValidate(graph, program, config);
    expect(result.deliverable).toBe(true); // No hard errors.
    expect(result.warnings.some((w) => w.code === 'AREA_BELOW_MIN')).toBe(true);
  });
});

// Rule 5 — connectivity
describe('hardValidate — Rule 5: connected from entry', () => {
  it('returns error when a face is not reachable from entry via doors', () => {
    const graph = makeValidGraph();
    // Remove the door from the interior wall → bedroom becomes unreachable.
    graph.walls['wall-interior']!.openings = [];

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'UNREACHABLE_FACE')).toBe(true);
  });
});

// Rule 6 — MUST_CONNECT
describe('hardValidate — Rule 6: MUST_CONNECT materialised', () => {
  it('returns error when MUST_CONNECT pair has no door', () => {
    const graph = makeValidGraph();
    // Remove the door.
    graph.walls['wall-interior']!.openings = [];

    const program = makeBaseProgram();
    program.adjacency = [{ from: 'living-1', to: 'bedroom-1', weight: 1, hard: 'MUST_CONNECT' }];

    const result = hardValidate(graph, program, baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'MUST_CONNECT_MISSING_DOOR')).toBe(true);
  });
});

// Rule 7 — MUST_NOT_CONNECT
describe('hardValidate — Rule 7: MUST_NOT_CONNECT not materialised', () => {
  it('returns error when MUST_NOT_CONNECT pair has a door', () => {
    const graph = makeValidGraph(); // Already has a door on interior wall.
    const program = makeBaseProgram();
    program.adjacency = [{ from: 'living-1', to: 'bedroom-1', weight: -1, hard: 'MUST_NOT_CONNECT' }];

    const result = hardValidate(graph, program, baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'MUST_NOT_CONNECT_HAS_DOOR')).toBe(true);
  });
});

// Rule 8 — FORBIDDEN doors
describe('hardValidate — Rule 8: no FORBIDDEN doors', () => {
  it('returns error when a door connects a FORBIDDEN pair', () => {
    const graph = makeValidGraph(); // Has a door between LIVING_ROOM and BEDROOM.
    const program = makeBaseProgram();
    program.connectionPolicy = {
      LIVING_ROOM: { BEDROOM: 'FORBIDDEN' },
    };

    const result = hardValidate(graph, program, baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'FORBIDDEN_DOOR')).toBe(true);
  });
});

// Rule 9 — windows on effective exterior
describe('hardValidate — Rule 9: windows only on effective exterior walls', () => {
  it('returns error when a window is on an interior wall', () => {
    const graph = makeValidGraph();
    // Add a window to the interior wall.
    graph.walls['wall-interior']!.openings.push({
      id: 'bad-window',
      kind: 'WINDOW',
      wallSegmentId: 'wall-interior',
      offset: 1.0,
      width: 0.8,

    } as Opening);

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'WINDOW_ON_INTERIOR_WALL')).toBe(true);
  });
});

// Rule 10 — opening bounds
describe('hardValidate — Rule 10: openings within bounds and corner distances', () => {
  it('returns error when opening exceeds wall length', () => {
    const graph = makeValidGraph();
    // Offset + width > 4m wall length.
    const door = graph.walls['wall-interior']!.openings[0]!;
    door.offset = 3.5;
    door.width = 0.9; // 3.5 + 0.9 = 4.4 > 4.0

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'OPENING_OUT_OF_BOUNDS')).toBe(true);
  });

  it('returns error when opening is too close to a corner', () => {
    const graph = makeValidGraph();
    // Place door at offset 0.1, violating minDistanceToCorner (0.25).
    graph.walls['wall-interior']!.openings[0]!.offset = 0.1;

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'OPENING_TOO_CLOSE_TO_CORNER')).toBe(true);
  });
});

// Rule 11 — natural light
describe('hardValidate — Rule 11: requiresNaturalLight faces have a window', () => {
  it('returns error when a room requires natural light but has no window', () => {
    const graph = makeValidGraph();
    // Remove the window from wall-right so bedroom-1 has no window.
    graph.walls['wall-right']!.openings = [];

    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    expect(result.deliverable).toBe(false);
    expect(result.errors.some((e) => e.code === 'NO_NATURAL_LIGHT')).toBe(true);
  });

  it('passes when the room has a window on an exterior wall', () => {
    const graph = makeValidGraph(); // Already has window-1 on wall-right.
    const result = hardValidate(graph, makeBaseProgram(), baseConfig);
    // No NO_NATURAL_LIGHT error should exist.
    expect(result.errors.some((e) => e.code === 'NO_NATURAL_LIGHT')).toBe(false);
  });
});
