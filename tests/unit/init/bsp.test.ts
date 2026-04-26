import { describe, it, expect } from 'vitest';
import { initializeWithBsp } from '../../../src/init/bsp.js';
import type { BspInitConfig } from '../../../src/init/bsp.js';
import { makeProgram } from '../../../src/model/program.js';
import { makeSiteContext } from '../../../src/model/site.js';
import { makeRng } from '../../../src/core/rng.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { canonicalJson } from '../../../src/core/graph.js';
import { faceArea, faceRect } from '../../../src/core/geometry.js';
import type { RoomCategory, RoomType } from '../../../src/core/types.js';
import type { RoomInstance } from '../../../src/model/program.js';

const config: BspInitConfig = {
  geometry: {
    eps: 1e-6,
    minWallLength: 0.6,
    minDimension: 1.2,
  },
  initialization: {
    enableZoningBias: false,
  },
};

function room(
  id: string,
  type: RoomType,
  area: number,
  category: RoomCategory = 'SOCIAL',
): RoomInstance {
  return {
    id,
    type,
    targetArea: area,
    minArea: area * 0.7,
    maxArea: area * 1.3,
    aspectRatio: { min: 0.5, max: 2 },
    requiresNaturalLight: false,
    requiresCrossVentilation: false,
    category,
  };
}

describe('init/bsp', () => {
  it('produces 1 face covering the full envelope when given a single room with full area', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 0, y: 0, width: 10, height: 10 },
      entryPoint: { x: 5, y: 0 },
    });
    const program = makeProgram({
      rooms: [room('main', 'LIVING_ROOM', 100)],
    });

    const graph = initializeWithBsp(program, site, config, makeRng(42));
    const faces = Object.values(graph.faces);

    expect(faces).toHaveLength(1);
    expect(faces[0]!.roomInstanceId).toBe('main');
    expect(faceArea(faces[0]!, graph)).toBeCloseTo(100, 6);
    expect(assertPartitionInvariants(graph, 'STRICT')).toEqual([]);
  });

  it('creates an EXTERIOR_SPACE face when target areas leave a remainder', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 0, y: 0, width: 10, height: 10 },
      entryPoint: { x: 5, y: 0 },
    });
    const program = makeProgram({
      rooms: [room('main', 'LIVING_ROOM', 60)],
    });

    const graph = initializeWithBsp(program, site, config, makeRng(7));
    const faces = Object.values(graph.faces);

    expect(faces).toHaveLength(2);

    const exterior = faces.find((face) => face.category === 'EXTERIOR_SPACE');
    const main = faces.find((face) => face.roomInstanceId === 'main');

    expect(exterior).toBeDefined();
    expect(main).toBeDefined();
    expect(faceArea(main!, graph)).toBeGreaterThan(50);
    expect(faceArea(main!, graph)).toBeLessThan(70);
    expect(faceArea(exterior!, graph)).toBeGreaterThan(30);
    expect(faceArea(exterior!, graph)).toBeLessThan(50);
    expect(assertPartitionInvariants(graph, 'STRICT')).toEqual([]);
  });

  it('produces an N-room layout that passes invariants and covers the envelope', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 15, height: 10 },
      buildableEnvelope: { x: 0, y: 0, width: 15, height: 10 },
      entryPoint: { x: 7, y: 0 },
    });
    const program = makeProgram({
      rooms: [
        room('a', 'LIVING_ROOM', 40),
        room('b', 'KITCHEN', 25, 'SERVICE'),
        room('bedroom-1', 'BEDROOM', 30, 'PRIVATE'),
        room('d', 'BATHROOM', 15, 'SERVICE'),
        room('bedroom-2', 'BEDROOM', 25, 'PRIVATE'),
        room('f', 'OFFICE', 15, 'PRIVATE'),
      ],
    });

    const graph = initializeWithBsp(program, site, config, makeRng(11));

    expect(Object.keys(graph.faces)).toHaveLength(6);

    const totalArea = Object.values(graph.faces).reduce(
      (sum, face) => sum + faceArea(face, graph),
      0,
    );
    expect(totalArea).toBeCloseTo(150, 4);
    expect(assertPartitionInvariants(graph, 'STRICT')).toEqual([]);
  });

  it('is deterministic: same input and same seed produce the same canonical JSON', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 12, height: 8 },
      buildableEnvelope: { x: 0, y: 0, width: 12, height: 8 },
      entryPoint: { x: 6, y: 0 },
    });
    const program = makeProgram({
      rooms: [
        room('a', 'LIVING_ROOM', 30),
        room('b', 'KITCHEN', 20, 'SERVICE'),
        room('c', 'BEDROOM', 25, 'PRIVATE'),
        room('d', 'BATHROOM', 15, 'SERVICE'),
      ],
    });

    const g1 = initializeWithBsp(program, site, config, makeRng(9));
    const g2 = initializeWithBsp(program, site, config, makeRng(9));

    expect(canonicalJson(g1)).toBe(canonicalJson(g2));
  });

  it('uses sampled cuts: different seeds produce different partitions for the same program', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 12, height: 8 },
      buildableEnvelope: { x: 0, y: 0, width: 12, height: 8 },
      entryPoint: { x: 6, y: 0 },
    });
    const program = makeProgram({
      rooms: [
        room('a', 'LIVING_ROOM', 30),
        room('b', 'KITCHEN', 20, 'SERVICE'),
        room('c', 'BEDROOM', 25, 'PRIVATE'),
        room('d', 'BATHROOM', 15, 'SERVICE'),
      ],
    });

    const g1 = initializeWithBsp(program, site, config, makeRng(1));
    const g2 = initializeWithBsp(program, site, config, makeRng(2));

    expect(canonicalJson(g1)).not.toBe(canonicalJson(g2));

    for (const face of Object.values(g1.faces)) {
      const rect = faceRect(face, g1);
      expect(rect.width).toBeGreaterThanOrEqual(config.geometry.minDimension - g1.eps);
      expect(rect.height).toBeGreaterThanOrEqual(config.geometry.minDimension - g1.eps);
    }
    expect(assertPartitionInvariants(g1, 'STRICT')).toEqual([]);
    expect(assertPartitionInvariants(g2, 'STRICT')).toEqual([]);
  });
});
