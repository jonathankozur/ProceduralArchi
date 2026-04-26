import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { faceRect } from '../../../src/core/geometry.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { makeRng } from '../../../src/core/rng.js';
import type { ConnectionPolicy } from '../../../src/model/program.js';
import {
  applyMergeSplit,
  mergeSplitLocal,
  MergeSplitError,
  proposeMergeSplitLocal,
} from '../../../src/mutations/mergeSplitLocal.js';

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
 * Two 3×4 faces side by side, sharing a vertical interior wall at x=3.
 *
 *  (0,4)----(3,4)----(6,4)
 *    |   A   |    B    |
 *    | 3×4   |   3×4   |
 *  (0,0)----(3,0)----(6,0)
 */
function makeTwoSquares(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-A': {
        id: 'face-A',
        roomInstanceId: 'room-a',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wall-bot-A', 'wall-shared', 'wall-top-A', 'wall-left-A'],
      },
      'face-B': {
        id: 'face-B',
        roomInstanceId: 'room-b',
        roomType: 'OFFICE',
        category: 'PRIVATE',
        boundary: ['wall-bot-B', 'wall-right-B', 'wall-top-B', 'wall-shared'],
      },
    },
    walls: {
      'wall-bot-A': {
        id: 'wall-bot-A',
        from: { x: 0, y: 0 },
        to: { x: 3, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-A',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-bot-B': {
        id: 'wall-bot-B',
        from: { x: 3, y: 0 },
        to: { x: 6, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-B',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-top-A': {
        id: 'wall-top-A',
        from: { x: 0, y: 4 },
        to: { x: 3, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-A',
        boundaryType: 'REAR',
        openings: [],
      },
      'wall-top-B': {
        id: 'wall-top-B',
        from: { x: 3, y: 4 },
        to: { x: 6, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-B',
        boundaryType: 'REAR',
        openings: [],
      },
      'wall-left-A': {
        id: 'wall-left-A',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 4 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-A',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wall-right-B': {
        id: 'wall-right-B',
        from: { x: 6, y: 0 },
        to: { x: 6, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-B',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wall-shared': {
        id: 'wall-shared',
        from: { x: 3, y: 0 },
        to: { x: 3, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-A',
        positiveSideFaceId: 'face-B',
        boundaryType: 'INTERIOR',
        openings: [],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 6, height: 4 },
    unit: 'meter',
    eps: 0.001,
  };
}

/**
 * Three faces forming an L-shaped union between A and B:
 *
 *  (0,4)----(3,4)
 *    |   A   |
 *    |       |
 *  (0,0)----(3,0)----(6,0)
 *           |   B/C  |
 *
 * A: (0,0)-(3,4)  3×4
 * B: (3,0)-(6,2)  3×2
 * C: (3,2)-(6,4)  3×2
 *
 * Wall A↔B is at x=3, y∈[0,2]. The union of A and B is L-shaped.
 */
function makeLUnion(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-A': {
        id: 'face-A',
        roomInstanceId: 'room-a',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: [
          'wall-bot-A',
          'wall-AB',
          'wall-AC',
          'wall-top-A',
          'wall-left-A',
        ],
      },
      'face-B': {
        id: 'face-B',
        roomInstanceId: 'room-b',
        roomType: 'OFFICE',
        category: 'PRIVATE',
        boundary: ['wall-bot-B', 'wall-right-B-bot', 'wall-BC', 'wall-AB'],
      },
      'face-C': {
        id: 'face-C',
        roomInstanceId: 'room-c',
        roomType: 'STORAGE',
        category: 'SERVICE',
        boundary: ['wall-BC', 'wall-right-C-top', 'wall-top-C', 'wall-AC'],
      },
    },
    walls: {
      'wall-bot-A': {
        id: 'wall-bot-A',
        from: { x: 0, y: 0 },
        to: { x: 3, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-A',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-bot-B': {
        id: 'wall-bot-B',
        from: { x: 3, y: 0 },
        to: { x: 6, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-B',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-top-A': {
        id: 'wall-top-A',
        from: { x: 0, y: 4 },
        to: { x: 3, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-A',
        boundaryType: 'REAR',
        openings: [],
      },
      'wall-top-C': {
        id: 'wall-top-C',
        from: { x: 3, y: 4 },
        to: { x: 6, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-C',
        boundaryType: 'REAR',
        openings: [],
      },
      'wall-left-A': {
        id: 'wall-left-A',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 4 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-A',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wall-right-B-bot': {
        id: 'wall-right-B-bot',
        from: { x: 6, y: 0 },
        to: { x: 6, y: 2 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-B',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wall-right-C-top': {
        id: 'wall-right-C-top',
        from: { x: 6, y: 2 },
        to: { x: 6, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-C',
        boundaryType: 'SIDE',
        openings: [],
      },
      // Shared between A and B (partial: only y ∈ [0,2]).
      'wall-AB': {
        id: 'wall-AB',
        from: { x: 3, y: 0 },
        to: { x: 3, y: 2 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-A',
        positiveSideFaceId: 'face-B',
        boundaryType: 'INTERIOR',
        openings: [],
      },
      // Shared between A and C (partial: only y ∈ [2,4]).
      'wall-AC': {
        id: 'wall-AC',
        from: { x: 3, y: 2 },
        to: { x: 3, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-A',
        positiveSideFaceId: 'face-C',
        boundaryType: 'INTERIOR',
        openings: [],
      },
      // Horizontal wall between B and C at y=2.
      'wall-BC': {
        id: 'wall-BC',
        from: { x: 3, y: 2 },
        to: { x: 6, y: 2 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-B',
        positiveSideFaceId: 'face-C',
        boundaryType: 'INTERIOR',
        openings: [],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 6, height: 4 },
    unit: 'meter',
    eps: 0.001,
  };
}

describe('MERGE_SPLIT_LOCAL mutation', () => {
  it('fuses two 3×4 squares and re-splits perpendicular at Y=2 → two 6×2 halves', () => {
    const graph = makeTwoSquares();

    const result = applyMergeSplit(
      graph,
      'wall-shared',
      'face-A',
      'face-B',
      'Y',
      2,
      { keptHalfFaceId: 'face-A', newHalfFaceId: 'face-B' },
      config,
    );

    // There should still be exactly two faces.
    const faceIds = Object.keys(result.faces).sort();
    expect(faceIds).toHaveLength(2);

    // Each face should be 6×2.
    for (const fid of faceIds) {
      const r = faceRect(result.faces[fid]!, result);
      expect(r.width).toBeCloseTo(6);
      expect(r.height).toBeCloseTo(2);
    }

    // Total coverage matches the envelope.
    const totalArea = faceIds
      .map((fid) => faceRect(result.faces[fid]!, result))
      .reduce((sum, r) => sum + r.width * r.height, 0);
    expect(totalArea).toBeCloseTo(24);

    expect(assertPartitionInvariants(result, 'PERMISSIVE')).toEqual([]);
  });

  it('rejects an L-shaped union with UNSUPPORTED_GEOMETRY', () => {
    const graph = makeLUnion();

    // The only candidate interior wall A|B has an L-shaped union; A|C is also
    // L-shaped (A is 3×4, C is 3×2 — heights differ). B|C aligns rectangularly
    // (both 3×2 with shared edge) so propose may pick that one. To force the
    // test, call applyMergeSplit on the wall-AB pair directly.
    expect(() =>
      applyMergeSplit(
        graph,
        'wall-AB',
        'face-A',
        'face-B',
        'X',
        1.5,
        { keptHalfFaceId: 'face-A', newHalfFaceId: 'face-B' },
        config,
      ),
    ).toThrow(MergeSplitError);

    try {
      applyMergeSplit(
        graph,
        'wall-AB',
        'face-A',
        'face-B',
        'X',
        1.5,
        { keptHalfFaceId: 'face-A', newHalfFaceId: 'face-B' },
        config,
      );
    } catch (err) {
      expect(err).toBeInstanceOf(MergeSplitError);
      expect((err as MergeSplitError).reason).toBe('UNSUPPORTED_GEOMETRY');
    }
  });

  it('rejects when a DOOR (treated as a hard connection) lives on the shared wall', () => {
    const graph = makeTwoSquares();
    graph.walls['wall-shared']!.openings = [
      {
        id: 'door-must-connect',
        kind: 'DOOR',
        wallSegmentId: 'wall-shared',
        offset: 1.5,
        width: 0.9,
        connects: ['face-A', 'face-B'],
      },
    ];

    const proposal = mergeSplitLocal.propose(
      graph,
      makeRng(11),
      config,
      emptyPolicy,
    );

    expect(proposal).toMatchObject({
      ok: false,
      type: 'MERGE_SPLIT_LOCAL',
      reason: 'POLICY_VIOLATION',
    });
  });

  it('proposeMergeSplitLocal succeeds on a valid two-square graph', () => {
    const graph = makeTwoSquares();
    const proposal = proposeMergeSplitLocal(
      graph,
      makeRng(99),
      config,
      emptyPolicy,
    );
    expect(proposal.ok).toBe(true);
    if (proposal.ok) {
      const result = proposal.apply(graph);
      expect(assertPartitionInvariants(result, 'PERMISSIVE')).toEqual([]);
    }
  });
});
