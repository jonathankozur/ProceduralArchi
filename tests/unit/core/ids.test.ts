import { describe, it, expect } from 'vitest';
import { canonicalFaceId, canonicalWallId, canonicalOpeningId } from '../../../src/core/ids.js';
import { emptyGraph } from '../../../src/core/graph.js';

describe('Generación de IDs canónicos', () => {
  it('genera el próximo id basado en los existentes', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    // emptyGraph creates face-0, wall-0, wall-1, wall-2, wall-3
    expect(canonicalFaceId(graph)).toBe('face-0001');
    expect(canonicalWallId(graph)).toBe('wall-0004');
    expect(canonicalOpeningId(graph)).toBe('opening-0001');
  });

  it('no es afectado por eliminación de entidades intermedias', () => {
    const graph = emptyGraph({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 10 }, 0.05);
    graph.faces['face-0005'] = { ...graph.faces['face-0']!, id: 'face-0005' };
    expect(canonicalFaceId(graph)).toBe('face-0006');
  });
});
