import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { faceRect } from '../../../src/core/geometry.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { makeRng } from '../../../src/core/rng.js';
import type { ConnectionPolicy } from '../../../src/model/program.js';
import {
  applySplit,
  chooseNewRoomAssignment,
  proposeSplitRoom,
  SplitRoomError,
} from '../../../src/mutations/splitRoom.js';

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
 * Single-face rectangular graph: a 6×4 LIVING_ROOM.
 *
 *  (0,4)--------------(6,4)
 *    |                  |
 *    |    LIVING        |
 *    |                  |
 *  (0,0)--------------(6,0)
 */
function makeSingleRoom(width: number, height: number): RectilinearPartitionGraph {
  return {
    faces: {
      'face-0': {
        id: 'face-0',
        roomInstanceId: 'room-0',
        roomType: 'LIVING_ROOM',
        category: 'SOCIAL',
        boundary: ['wall-0', 'wall-1', 'wall-2', 'wall-3'],
      },
    },
    walls: {
      'wall-0': {
        id: 'wall-0',
        from: { x: 0, y: 0 },
        to: { x: width, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-1': {
        id: 'wall-1',
        from: { x: width, y: 0 },
        to: { x: width, y: height },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-2': {
        id: 'wall-2',
        from: { x: 0, y: height },
        to: { x: width, y: height },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-3': {
        id: 'wall-3',
        from: { x: 0, y: 0 },
        to: { x: 0, y: height },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width, height },
    unit: 'meter',
    eps: 0.001,
  };
}

describe('SPLIT_ROOM mutation', () => {
  it('splits a 6×4 face along X=3 into two 3×4 halves preserving invariants', () => {
    const graph = makeSingleRoom(6, 4);
    const newRoom = chooseNewRoomAssignment(graph.faces['face-0']!, graph);

    const result = applySplit(graph, 'face-0', 'X', 3, newRoom, config);

    // Two faces in result.
    const faceIds = Object.keys(result.faces).sort();
    expect(faceIds).toHaveLength(2);

    const left = result.faces['face-0']!;
    const right = result.faces[faceIds.find((id) => id !== 'face-0')!]!;

    const leftRect = faceRect(left, result);
    const rightRect = faceRect(right, result);
    expect(leftRect.width).toBeCloseTo(3);
    expect(leftRect.height).toBeCloseTo(4);
    expect(rightRect.width).toBeCloseTo(3);
    expect(rightRect.height).toBeCloseTo(4);

    // The two halves cover the original envelope without overlap.
    expect(leftRect.width + rightRect.width).toBeCloseTo(6);

    // Cut wall is INTERIOR with both side faces.
    const interiorWalls = Object.values(result.walls).filter(
      (w) => w.boundaryType === 'INTERIOR',
    );
    expect(interiorWalls).toHaveLength(1);
    const cutWall = interiorWalls[0]!;
    expect(cutWall.orientation).toBe('VERTICAL');
    expect(cutWall.from.x).toBeCloseTo(3);
    expect(cutWall.to.x).toBeCloseTo(3);

    // Original graph untouched.
    expect(Object.keys(graph.faces)).toHaveLength(1);

    // Invariants pass.
    expect(assertPartitionInvariants(result, 'PERMISSIVE')).toEqual([]);
  });

  it('rejects when the cut would leave a sub-face below minDimension', () => {
    // Face is 2×4 wide. With minDimension=1.2, span=2 < 2*1.2=2.4 → no
    // valid X cut. Y-cut: span=4 ≥ 2.4 → would propose along Y.
    // Force a too-thin face: 2×2 → both spans below 2*1.2.
    const graph = makeSingleRoom(2, 2);

    const proposal = proposeSplitRoom(graph, makeRng(7), config, emptyPolicy);

    expect(proposal).toEqual({
      ok: false,
      type: 'SPLIT_ROOM',
      reason: 'NO_CANDIDATE',
    });
  });

  it('rejects when an opening straddles the cut line', () => {
    const graph = makeSingleRoom(6, 4);
    // Add a window centered around x=3 on the bottom wall.
    graph.walls['wall-0']!.openings = [
      {
        id: 'opening-bad',
        kind: 'WINDOW',
        wallSegmentId: 'wall-0',
        offset: 2.5,
        width: 1,
      },
    ];
    const newRoom = chooseNewRoomAssignment(graph.faces['face-0']!, graph);

    expect(() => applySplit(graph, 'face-0', 'X', 3, newRoom, config)).toThrow(
      SplitRoomError,
    );
  });

  it('keeps openings on their respective half when the cut does not straddle them', () => {
    const graph = makeSingleRoom(6, 4);
    // Window entirely on left half.
    graph.walls['wall-0']!.openings = [
      {
        id: 'win-left',
        kind: 'WINDOW',
        wallSegmentId: 'wall-0',
        offset: 0.5,
        width: 1,
      },
      {
        id: 'win-right',
        kind: 'WINDOW',
        wallSegmentId: 'wall-0',
        offset: 4,
        width: 1.5,
      },
    ];
    const newRoom = chooseNewRoomAssignment(graph.faces['face-0']!, graph);

    const result = applySplit(graph, 'face-0', 'X', 3, newRoom, config);

    // Both openings should land on different walls; locate them.
    const allOpenings = Object.values(result.walls).flatMap((w) =>
      w.openings.map((o) => ({ wall: w, opening: o })),
    );
    const leftOpening = allOpenings.find((p) => p.opening.id === 'win-left');
    const rightOpening = allOpenings.find((p) => p.opening.id === 'win-right');
    expect(leftOpening).toBeDefined();
    expect(rightOpening).toBeDefined();
    // Their parent walls should be different sub-walls.
    expect(leftOpening!.wall.id).not.toBe(rightOpening!.wall.id);
    // Right opening's offset is now relative to the new sub-wall (x∈[3,6]).
    expect(rightOpening!.opening.offset).toBeCloseTo(1); // (4 - 3)
    expect(leftOpening!.opening.offset).toBeCloseTo(0.5);
  });
});
