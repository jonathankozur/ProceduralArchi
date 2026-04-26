import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { canonicalJson } from '../../../src/core/graph.js';
import { faceRect } from '../../../src/core/geometry.js';
import { makeRng } from '../../../src/core/rng.js';
import type { ConnectionPolicy } from '../../../src/model/program.js';
import { applyWallShift, wallShift } from '../../../src/mutations/wallShift.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = resolve(currentDir, '../../../fixtures/partitions');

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

const policy = {} as ConnectionPolicy;

function loadPartition(name: string): RectilinearPartitionGraph {
  const raw = readFileSync(resolve(fixturesDir, name), 'utf8');
  return JSON.parse(raw) as RectilinearPartitionGraph;
}

describe('WALL_SHIFT mutation', () => {
  it('applies a valid shift and preserves partition invariants', () => {
    const graph = loadPartition('two-rooms-vertical.json');

    const shifted = applyWallShift(graph, 'wall-interior', 1, config);

    expect(graph.walls['wall-interior']?.from.x).toBe(5);
    expect(shifted.walls['wall-interior']?.from.x).toBe(6);
    expect(faceRect(shifted.faces['face-left']!, shifted).width).toBeCloseTo(6);
    expect(faceRect(shifted.faces['face-right']!, shifted).width).toBeCloseTo(4);
    expect(assertPartitionInvariants(shifted, 'PERMISSIVE')).toEqual([]);
  });

  it('rejects a shift when both neighbor faces are already at minDimension', () => {
    const graph = loadPartition('min-dimensions-tight.json');

    const proposal = wallShift.propose(graph, makeRng(1), config, policy);

    expect(proposal).toEqual({
      ok: false,
      type: 'WALL_SHIFT',
      reason: 'BOUND_VIOLATION',
    });
  });

  it('rejects graphs without interior wall candidates', () => {
    const graph = loadPartition('valid-single-room.json');

    const proposal = wallShift.propose(graph, makeRng(1), config, policy);

    expect(proposal).toEqual({
      ok: false,
      type: 'WALL_SHIFT',
      reason: 'NO_CANDIDATE',
    });
  });

  it('rejects when an opening would end outside a shortened wall', () => {
    const graph = loadPartition('two-rooms-vertical.json');
    graph.walls['wall-bottom-left']!.openings = [
      {
        id: 'opening-left',
        kind: 'WINDOW',
        wallSegmentId: 'wall-bottom-left',
        offset: 4.8,
        width: 0.2,
      },
    ];
    graph.walls['wall-bottom-right']!.openings = [
      {
        id: 'opening-right',
        kind: 'WINDOW',
        wallSegmentId: 'wall-bottom-right',
        offset: 4.8,
        width: 0.2,
      },
    ];

    const proposal = wallShift.propose(graph, makeRng(1), config, policy);

    expect(proposal).toEqual({
      ok: false,
      type: 'WALL_SHIFT',
      reason: 'BOUND_VIOLATION',
    });
  });

  it('is reversible when applying the opposite delta to the same wall', () => {
    const graph = loadPartition('two-rooms-vertical.json');

    const shifted = applyWallShift(graph, 'wall-interior', 0.75, config);
    const restored = applyWallShift(shifted, 'wall-interior', -0.75, config);

    expect(canonicalJson(restored)).toBe(canonicalJson(graph));
    expect(assertPartitionInvariants(restored, 'PERMISSIVE')).toEqual([]);
  });
});
