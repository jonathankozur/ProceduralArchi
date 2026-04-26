import { describe, it, expect } from 'vitest';
import { emptyGraph, cloneGraph, canonicalJson } from '../../../src/core/graph.js';
import type { Opening, RoomFace } from '../../../src/core/types.js';

describe('graph', () => {
  it('emptyGraph produces a face covering the envelope', () => {
    const env = { x: 0, y: 0, width: 10, height: 20 };
    const entry = { x: 5, y: 0 };
    const g = emptyGraph(env, entry, 0.01);

    expect(Object.keys(g.faces).length).toBe(1);
    expect(Object.keys(g.walls).length).toBe(4);
    
    const face = Object.values(g.faces)[0]!;
    expect(face.boundary.length).toBe(4);
    
    for (const wallId of face.boundary) {
      const wall = g.walls[wallId]!;
      expect(wall.boundaryType).toBe('EXTERIOR');
    }
  });

  it('cloneGraph creates a deep copy', () => {
    const env = { x: 0, y: 0, width: 10, height: 20 };
    const entry = { x: 5, y: 0 };
    const g = emptyGraph(env, entry, 0.01);
    const cloned = cloneGraph(g);

    expect(cloned).toEqual(g);
    expect(cloned).not.toBe(g);
    expect(cloned.faces).not.toBe(g.faces);

    // Mutation shouldn't affect clone
    g.eps = 0.05;
    expect(cloned.eps).toBe(0.01);
  });

  it('canonicalJson is deterministic regardless of key insertion order', () => {
    const env = { x: 0, y: 0, width: 10, height: 20 };
    const entry = { x: 5, y: 0 };
    
    const g1 = emptyGraph(env, entry, 0.01);
    const g2 = emptyGraph(env, entry, 0.01);

    // Reorder keys in g2.faces manually
    const faceKeys = Object.keys(g2.faces).reverse();
    const newFaces: Record<string, RoomFace> = {};
    for (const k of faceKeys) {
      newFaces[k] = g2.faces[k]!;
    }
    g2.faces = newFaces;

    const opening1: Opening = { id: 'op-1', kind: 'DOOR', wallSegmentId: 'wall-0', offset: 1, width: 1 };
    const opening2: Opening = { id: 'op-2', kind: 'WINDOW', wallSegmentId: 'wall-0', offset: 5, width: 1 };

    g1.walls['wall-0']!.openings = [opening1, opening2];
    g2.walls['wall-0']!.openings = [opening2, opening1];

    expect(canonicalJson(g1)).toBe(canonicalJson(g2));
    
    expect(canonicalJson(g1)).toBe(canonicalJson(cloneGraph(g1)));
  });
});
