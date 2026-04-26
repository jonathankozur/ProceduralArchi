import { describe, it, expect } from 'vitest';
import { adjacencyFit } from '../../../../src/scoring/terms/adjacencyFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('adjacencyFit', () => {
  it('returns 1.0 when rooms are in contact', () => {
    // Two adjacent rooms sharing w_shared
    const w_ext1: WallSegment = { id: 'w_ext1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w_shared: WallSegment = { id: 'w_shared', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const w_ext2: WallSegment = { id: 'w_ext2', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w_ext3: WallSegment = { id: 'w_ext3', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const w_ext4: WallSegment = { id: 'w_ext4', from: { x: 5, y: 0 }, to: { x: 10, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w_ext5: WallSegment = { id: 'w_ext5', from: { x: 10, y: 0 }, to: { x: 10, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w_ext6: WallSegment = { id: 'w_ext6', from: { x: 10, y: 5 }, to: { x: 5, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };

    const face1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'KITCHEN', category: 'SERVICE', boundary: ['w_ext1', 'w_shared', 'w_ext2', 'w_ext3'] };
    const face2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'DINING_ROOM', category: 'SOCIAL', boundary: ['w_ext4', 'w_ext5', 'w_ext6', 'w_shared'] };
    
    const graph = createMockGraph([face1, face2], [w_ext1, w_shared, w_ext2, w_ext3, w_ext4, w_ext5, w_ext6]);
    
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'KITCHEN', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SERVICE', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'DINING_ROOM', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }
      ],
      adjacency: [{ from: 'r1', to: 'r2', weight: 1.0 }]
    });

    const score = adjacencyFit(graph, program, createMockConfig());
    expect(score).toBe(1.0);
  });

  it('decays with distance when rooms are not in contact', () => {
    // f1 at (0,0) with size 2x2. f2 at (10,10) with size 2x2.
    const f1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'BEDROOM', category: 'PRIVATE', boundary: [] }; // boundary not strictly needed for areaFit/centroid if we mock graph.faces correctly
    const f2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'BATHROOM', category: 'SERVICE', boundary: [] };
    
    // We need to provide enough info for faceRect to work (or we should have mocked faceRect)
    // Actually, createMockGraph takes real faces. Let's make real walls for f1 and f2.
    const w1_1: WallSegment = { id: 'w1_1', from: { x: 0, y: 0 }, to: { x: 2, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w1_2: WallSegment = { id: 'w1_2', from: { x: 2, y: 0 }, to: { x: 2, y: 2 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w1_3: WallSegment = { id: 'w1_3', from: { x: 2, y: 2 }, to: { x: 0, y: 2 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w1_4: WallSegment = { id: 'w1_4', from: { x: 0, y: 2 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    f1.boundary = ['w1_1', 'w1_2', 'w1_3', 'w1_4'];

    const w2_1: WallSegment = { id: 'w2_1', from: { x: 10, y: 10 }, to: { x: 12, y: 10 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2_2: WallSegment = { id: 'w2_2', from: { x: 12, y: 10 }, to: { x: 12, y: 12 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2_3: WallSegment = { id: 'w2_3', from: { x: 12, y: 12 }, to: { x: 10, y: 12 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2_4: WallSegment = { id: 'w2_4', from: { x: 10, y: 12 }, to: { x: 10, y: 10 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    f2.boundary = ['w2_1', 'w2_2', 'w2_3', 'w2_4'];

    const graph = createMockGraph([f1, f2], [w1_1, w1_2, w1_3, w1_4, w2_1, w2_2, w2_3, w2_4]);

    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'BEDROOM', targetArea: 4, minArea: 2, maxArea: 6, aspectRatio: { min: 0.5, max: 2.0 }, category: 'PRIVATE', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'BATHROOM', targetArea: 4, minArea: 2, maxArea: 6, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SERVICE', requiresNaturalLight: true, requiresCrossVentilation: false }
      ],
      adjacency: [{ from: 'r1', to: 'r2', weight: 1.0 }]
    });

    const score = adjacencyFit(graph, program, createMockConfig());
    expect(score).toBeLessThan(0.5);
    expect(score).toBeGreaterThan(0);
  });
});
