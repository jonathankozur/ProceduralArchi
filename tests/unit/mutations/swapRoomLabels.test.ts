import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { canonicalJson } from '../../../src/core/graph.js';
import { makeRng } from '../../../src/core/rng.js';
import type { ConnectionPolicy } from '../../../src/model/program.js';
import { applySwap, swapRoomLabels } from '../../../src/mutations/swapRoomLabels.js';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const config = {
  geometry: {
    eps: 0.001,
    minWallLength: 0.6,
    minDimension: 1.2,
  },
  scoring: {
    weights: {},
  },
};

const emptyPolicy: ConnectionPolicy = {};

/**
 * A minimal 2-room graph: LIVING_ROOM (left) and BEDROOM (right) separated by
 * a vertical interior wall.  Both are habitable so they can be swapped.
 *
 *  (0,4)----------(5,4)----------(10,4)
 *    |   LIVING   |   BEDROOM    |
 *    |            |              |
 *  (0,0)----------(5,0)----------(10,0)
 */
function makeTwoRoomGraph(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-left': {
        id: 'face-left',
        roomInstanceId: 'living',
        roomType: 'LIVING_ROOM',
        category: 'SOCIAL',
        boundary: ['wall-bottom-left', 'wall-interior', 'wall-top-left', 'wall-left'],
      },
      'face-right': {
        id: 'face-right',
        roomInstanceId: 'bedroom',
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
        boundaryType: 'SIDE',
        openings: [],
      },
      'wall-top-right': {
        id: 'wall-top-right',
        from: { x: 5, y: 4 },
        to: { x: 10, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-right',
        boundaryType: 'REAR',
        openings: [],
      },
      'wall-top-left': {
        id: 'wall-top-left',
        from: { x: 0, y: 4 },
        to: { x: 5, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-left',
        boundaryType: 'REAR',
        openings: [],
      },
      'wall-left': {
        id: 'wall-left',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 4 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-left',
        boundaryType: 'SIDE',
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SWAP_ROOM_LABELS mutation', () => {
  it('swaps room labels between two habitable faces and leaves geometry intact', () => {
    const graph = makeTwoRoomGraph();

    const result = applySwap(graph, 'face-left', 'face-right');

    // Labels are swapped.
    expect(result.faces['face-left']?.roomType).toBe('BEDROOM');
    expect(result.faces['face-left']?.category).toBe('PRIVATE');
    expect(result.faces['face-left']?.roomInstanceId).toBe('bedroom');

    expect(result.faces['face-right']?.roomType).toBe('LIVING_ROOM');
    expect(result.faces['face-right']?.category).toBe('SOCIAL');
    expect(result.faces['face-right']?.roomInstanceId).toBe('living');

    // Geometry (boundary and walls) is untouched.
    expect(result.faces['face-left']?.boundary).toEqual(
      graph.faces['face-left']?.boundary,
    );
    expect(result.walls).toEqual(graph.walls);

    // Original graph is not mutated.
    expect(graph.faces['face-left']?.roomType).toBe('LIVING_ROOM');
  });

  it('rejects a swap that would violate a FORBIDDEN connection policy via an existing door', () => {
    const graph = makeTwoRoomGraph();

    // Add a door between face-left (LIVING_ROOM) and face-right (BEDROOM).
    graph.walls['wall-interior']!.openings = [
      {
        id: 'door-1',
        kind: 'DOOR',
        wallSegmentId: 'wall-interior',
        offset: 1.5,
        width: 0.9,
        connects: ['face-left', 'face-right'],
      },
    ];

    // After the swap: face-left becomes BEDROOM, face-right becomes LIVING_ROOM.
    // The door would then connect BEDROOM → LIVING_ROOM.
    // We forbid BEDROOM → LIVING_ROOM to trigger rejection.
    const policy: ConnectionPolicy = {
      BEDROOM: { LIVING_ROOM: 'FORBIDDEN' },
    };

    const proposal = swapRoomLabels.propose(graph, makeRng(42), config, policy);

    expect(proposal).toMatchObject({
      ok: false,
      type: 'SWAP_ROOM_LABELS',
      reason: 'POLICY_VIOLATION',
    });
  });

  it('applying applySwap twice on the same pair restores the graph byte-for-byte', () => {
    const graph = makeTwoRoomGraph();

    const swapped = applySwap(graph, 'face-left', 'face-right');
    const restored = applySwap(swapped, 'face-left', 'face-right');

    expect(canonicalJson(restored)).toBe(canonicalJson(graph));
  });

  it('is deterministic: same seed produces same proposal', () => {
    const graph = makeTwoRoomGraph();

    const proposal1 = swapRoomLabels.propose(graph, makeRng(99), config, emptyPolicy);
    const proposal2 = swapRoomLabels.propose(graph, makeRng(99), config, emptyPolicy);

    expect(proposal1.ok).toBe(true);
    expect(proposal2.ok).toBe(true);

    if (proposal1.ok && proposal2.ok) {
      // Both proposals describe the same swap.
      expect(proposal1.describe()).toBe(proposal2.describe());

      // Both apply functions produce the same result graph.
      const result1 = proposal1.apply(graph);
      const result2 = proposal2.apply(graph);
      expect(canonicalJson(result1)).toBe(canonicalJson(result2));
    }
  });
});
