import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { faceRect } from '../../../src/core/geometry.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { makeRng } from '../../../src/core/rng.js';
import type { ConnectionPolicy } from '../../../src/model/program.js';
import {
  computeReachableFaces,
  facesUnreachableFromEntry,
  insertCorridorFace,
  proposeInsertCorridorFace,
} from '../../../src/mutations/insertCorridorFace.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = resolve(currentDir, '../../../fixtures/partitions');

const config = {
  geometry: {
    eps: 0.001,
    minWallLength: 0.6,
    minDimension: 1.2,
  },
  scoring: { weights: {} },
  topologyRepair: { corridorWidth: 1.2, doorWidth: 0.9 },
};

const emptyPolicy: ConnectionPolicy = {};

function loadFixture(name: string): RectilinearPartitionGraph {
  const raw = readFileSync(resolve(fixturesDir, name), 'utf8');
  return JSON.parse(raw) as RectilinearPartitionGraph;
}

/**
 * 4-face 11×11 layout where the largest disconnected face B has no direct
 * interior wall to the entry-reachable face L → straight corridor impossible.
 *
 *   (0,11)         (5,11)         (11,11)
 *      |    M2     |       B       |
 *      |   5×6     |     6×6       |
 *      |           |               |
 *   (0,5)----(5,5)----(11,5)
 *      |    L      |     M1        |
 *      |   5×5     |    6×5        |
 *   (0,0)----(5,0)----(11,0)
 */
function makeBendRequiredGraph(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-L': {
        id: 'face-L',
        roomInstanceId: 'living',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wL-bot', 'wL-right', 'wL-top', 'wL-left'],
      },
      'face-M1': {
        id: 'face-M1',
        roomInstanceId: 'm1',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wM1-bot', 'wM1-right', 'wM1-top', 'wL-right'],
      },
      'face-M2': {
        id: 'face-M2',
        roomInstanceId: 'm2',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wL-top', 'wM2-right', 'wM2-top', 'wM2-left'],
      },
      'face-B': {
        id: 'face-B',
        roomInstanceId: 'big',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wM1-top', 'wB-right', 'wB-top', 'wM2-right'],
      },
    },
    walls: {
      'wL-bot': {
        id: 'wL-bot',
        from: { x: 0, y: 0 },
        to: { x: 5, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-L',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wL-left': {
        id: 'wL-left',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 5 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-L',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wL-right': {
        id: 'wL-right',
        from: { x: 5, y: 0 },
        to: { x: 5, y: 5 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-L',
        positiveSideFaceId: 'face-M1',
        boundaryType: 'INTERIOR',
        openings: [],
      },
      'wL-top': {
        id: 'wL-top',
        from: { x: 0, y: 5 },
        to: { x: 5, y: 5 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-L',
        positiveSideFaceId: 'face-M2',
        boundaryType: 'INTERIOR',
        openings: [],
      },
      'wM1-bot': {
        id: 'wM1-bot',
        from: { x: 5, y: 0 },
        to: { x: 11, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-M1',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wM1-right': {
        id: 'wM1-right',
        from: { x: 11, y: 0 },
        to: { x: 11, y: 5 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-M1',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wM1-top': {
        id: 'wM1-top',
        from: { x: 5, y: 5 },
        to: { x: 11, y: 5 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-M1',
        positiveSideFaceId: 'face-B',
        boundaryType: 'INTERIOR',
        openings: [],
      },
      'wM2-left': {
        id: 'wM2-left',
        from: { x: 0, y: 5 },
        to: { x: 0, y: 11 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-M2',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wM2-right': {
        id: 'wM2-right',
        from: { x: 5, y: 5 },
        to: { x: 5, y: 11 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-M2',
        positiveSideFaceId: 'face-B',
        boundaryType: 'INTERIOR',
        openings: [],
      },
      'wM2-top': {
        id: 'wM2-top',
        from: { x: 0, y: 11 },
        to: { x: 5, y: 11 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-M2',
        boundaryType: 'REAR',
        openings: [],
      },
      'wB-right': {
        id: 'wB-right',
        from: { x: 11, y: 5 },
        to: { x: 11, y: 11 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-B',
        boundaryType: 'SIDE',
        openings: [],
      },
      'wB-top': {
        id: 'wB-top',
        from: { x: 5, y: 11 },
        to: { x: 11, y: 11 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-B',
        boundaryType: 'REAR',
        openings: [],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 11, height: 11 },
    unit: 'meter',
    eps: 0.001,
  };
}

function makeLivingOnlyGraph(): RectilinearPartitionGraph {
  // Same fixture as corridor-required but the donor (face-A) is LIVING_ROOM,
  // so the corridor cannot carve through it. Test 4 of the etapa.
  const graph = loadFixture('corridor-required.json');
  graph.faces['face-A']!.roomType = 'LIVING_ROOM';
  graph.faces['face-A']!.category = 'SOCIAL';
  return graph;
}

describe('INSERT_CORRIDOR_FACE mutation (MVP straight)', () => {
  it('inserts a corridor between two disjoint zones and produces full connectivity', () => {
    const graph = loadFixture('corridor-required.json');

    // Sanity: B is unreachable initially.
    expect(facesUnreachableFromEntry(graph, emptyPolicy).map((f) => f.id)).toContain(
      'face-B',
    );

    const proposal = proposeInsertCorridorFace(graph, makeRng(1), config, emptyPolicy);
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;

    const result = proposal.apply(graph);
    expect(assertPartitionInvariants(result, 'PERMISSIVE')).toEqual([]);

    // After insertion every habitable face is reachable from the entry.
    const reachable = computeReachableFaces(result, emptyPolicy);
    for (const face of Object.values(result.faces)) {
      if (face.category === 'EXTERIOR_SPACE') continue;
      expect(reachable.has(face.id)).toBe(true);
    }

    // A CIRCULATION face exists with non-zero area.
    const corridor = Object.values(result.faces).find(
      (f) => f.category === 'CIRCULATION',
    );
    expect(corridor).toBeDefined();
    if (corridor) {
      const r = faceRect(corridor, result);
      expect(r.width * r.height).toBeGreaterThan(0);
    }
  });

  it('rejects with UNSUPPORTED_GEOMETRY when the disconnected target needs a bend', () => {
    const graph = makeBendRequiredGraph();

    const proposal = insertCorridorFace.propose(graph, makeRng(1), config, emptyPolicy);

    expect(proposal).toMatchObject({
      ok: false,
      type: 'INSERT_CORRIDOR_FACE',
      reason: 'UNSUPPORTED_GEOMETRY',
    });
  });

  it('rejects with BOUND_VIOLATION when the only donor cannot donate corridorWidth', () => {
    const graph = loadFixture('corridor-required.json');
    // Tighten minDimension so donor can no longer absorb the corridor cleanly.
    const tightConfig = {
      ...config,
      geometry: { ...config.geometry, minDimension: 3.5 }, // donor width 4 < cw + minDim
    };

    const proposal = insertCorridorFace.propose(graph, makeRng(1), tightConfig, emptyPolicy);
    expect(proposal).toMatchObject({
      ok: false,
      type: 'INSERT_CORRIDOR_FACE',
      reason: 'BOUND_VIOLATION',
    });
  });

  it('never carves a corridor through a LIVING_ROOM donor', () => {
    const graph = makeLivingOnlyGraph();

    const proposal = insertCorridorFace.propose(graph, makeRng(1), config, emptyPolicy);

    // Either reject (no other donor available) — but if it succeeds, the
    // resulting corridor must not overlap the original LIVING_ROOM rect.
    if (proposal.ok) {
      const livingRectBefore = faceRect(graph.faces['face-A']!, graph);
      const result = proposal.apply(graph);
      const corridor = Object.values(result.faces).find(
        (f) => f.category === 'CIRCULATION',
      );
      expect(corridor).toBeDefined();
      if (corridor) {
        const cr = faceRect(corridor, result);
        const overlap =
          cr.x < livingRectBefore.x + livingRectBefore.width - 0.001 &&
          cr.x + cr.width > livingRectBefore.x + 0.001 &&
          cr.y < livingRectBefore.y + livingRectBefore.height - 0.001 &&
          cr.y + cr.height > livingRectBefore.y + 0.001;
        expect(overlap).toBe(false);
      }
    } else {
      // Most common case for this fixture: only adjacent reachable face is
      // the LIVING_ROOM, so no donor candidate remains.
      expect(proposal.reason === 'BOUND_VIOLATION' || proposal.reason === 'UNSUPPORTED_GEOMETRY').toBe(true);
    }
  });
});
