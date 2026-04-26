import { describe, it, expect } from 'vitest';
import { initializeWithTreemap } from '../../../src/init/treemap.js';
import type { TreemapInitConfig } from '../../../src/init/treemap.js';
import { makeProgram } from '../../../src/model/program.js';
import { makeSiteContext } from '../../../src/model/site.js';
import { makeRng } from '../../../src/core/rng.js';
import { assertPartitionInvariants } from '../../../src/core/invariants.js';
import { canonicalJson } from '../../../src/core/graph.js';
import { faceArea, faceRect } from '../../../src/core/geometry.js';
import type { RoomInstance } from '../../../src/model/program.js';
import type { RoomCategory, RoomType } from '../../../src/core/types.js';

const config: TreemapInitConfig = {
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

describe('init/treemap', () => {
  it('produces 1 face covering the full envelope when given a single room with full area', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 0, y: 0, width: 10, height: 10 },
      entryPoint: { x: 5, y: 0 },
    });
    const program = makeProgram({
      rooms: [room('main', 'LIVING_ROOM', 100)],
    });
    const graph = initializeWithTreemap(program, site, config, makeRng(42));

    const faces = Object.values(graph.faces);
    expect(faces).toHaveLength(1);
    const face = faces[0]!;
    expect(face.roomInstanceId).toBe('main');
    expect(face.category).toBe('SOCIAL');
    expect(face.boundary).toHaveLength(4);
    expect(faceArea(face, graph)).toBeCloseTo(100, 6);

    for (const w of Object.values(graph.walls)) {
      expect(w.boundaryType).not.toBe('INTERIOR');
    }

    expect(assertPartitionInvariants(graph, 'STRICT')).toEqual([]);
  });

  it('produces 4 faces with aspect ratio close to 1 when given 4 equal rooms in a square envelope', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 0, y: 0, width: 10, height: 10 },
      entryPoint: { x: 5, y: 0 },
    });
    const program = makeProgram({
      rooms: [
        room('a', 'LIVING_ROOM', 25),
        room('b', 'KITCHEN', 25, 'SERVICE'),
        room('c', 'BEDROOM', 25, 'PRIVATE'),
        room('d', 'BATHROOM', 25, 'SERVICE'),
      ],
    });
    const graph = initializeWithTreemap(program, site, config, makeRng(42));

    expect(Object.keys(graph.faces)).toHaveLength(4);

    for (const face of Object.values(graph.faces)) {
      const r = faceRect(face, graph);
      const aspect = Math.max(r.width / r.height, r.height / r.width);
      expect(aspect).toBeLessThan(2);
      expect(faceArea(face, graph)).toBeCloseTo(25, 6);
    }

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
    const graph = initializeWithTreemap(program, site, config, makeRng(42));

    const faces = Object.values(graph.faces);
    expect(faces).toHaveLength(2);

    const exterior = faces.find((f) => f.category === 'EXTERIOR_SPACE');
    const main = faces.find((f) => f.roomInstanceId === 'main');
    expect(exterior).toBeDefined();
    expect(main).toBeDefined();

    expect(faceArea(main!, graph)).toBeCloseTo(60, 6);
    expect(faceArea(exterior!, graph)).toBeCloseTo(40, 6);

    expect(assertPartitionInvariants(graph, 'STRICT')).toEqual([]);
  });

  it('passes assertPartitionInvariants for an N-room layout', () => {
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
    const graph = initializeWithTreemap(program, site, config, makeRng(7));

    expect(Object.keys(graph.faces)).toHaveLength(6);

    const totalArea = Object.values(graph.faces).reduce(
      (s, f) => s + faceArea(f, graph),
      0,
    );
    expect(totalArea).toBeCloseTo(150, 4);

    expect(assertPartitionInvariants(graph, 'STRICT')).toEqual([]);
  });

  it('is deterministic: same inputs produce the same canonical JSON', () => {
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

    const g1 = initializeWithTreemap(program, site, config, makeRng(7));
    const g2 = initializeWithTreemap(program, site, config, makeRng(7));

    expect(canonicalJson(g1)).toBe(canonicalJson(g2));
  });

  it('throws when targetArea sum exceeds the envelope', () => {
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 0, y: 0, width: 10, height: 10 },
      entryPoint: { x: 5, y: 0 },
    });
    const program = makeProgram({
      rooms: [room('main', 'LIVING_ROOM', 200)],
    });
    expect(() => initializeWithTreemap(program, site, config, makeRng(0))).toThrow(
      /excede el envelope/,
    );
  });

  it('throws when program has no rooms', () => {
    const site = makeSiteContext({});
    const program = makeProgram({ rooms: [] });
    expect(() => initializeWithTreemap(program, site, config, makeRng(0))).toThrow(
      /vac/,
    );
  });
});
