import { describe, it, expect } from 'vitest';
import { plumbingCompactnessFit } from '../../../../src/scoring/terms/plumbingCompactnessFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('plumbingCompactnessFit', () => {
  it('returns 1.0 when wet zones are close', () => {
    // KITCHEN and BATHROOM sharing a wall
    const f1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'KITCHEN', category: 'SERVICE', boundary: ['ws'] }; // Not fully defined but centroid only needs rect
    const f2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'BATHROOM', category: 'SERVICE', boundary: ['ws'] };
    
    // Manual bounding boxes for centroids
    // f1: (0,0)-(5,5) -> centroid (2.5, 2.5)
    // f2: (5,0)-(10,5) -> centroid (7.5, 2.5)
    // Dist = 5.0. 
    // Formula: 1.0 / (1.0 + max(0, 5.0 - 3) / 5) = 1.0 / (1.4) = 0.71
    
    // Wait, my formula was 1.0 if dist < 3.
    // If dist = 5, it's 0.71.
    // Let's make them closer.
    // f1: (4,0)-(5,5) -> centroid (4.5, 2.5)
    // f2: (5,0)-(6,5) -> centroid (5.5, 2.5)
    // Dist = 1.0. Score = 1.0.
    
    const w1_1: WallSegment = { id: 'w1_1', from: { x: 4, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w1_2: WallSegment = { id: 'w1_2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const w1_3: WallSegment = { id: 'w1_3', from: { x: 5, y: 5 }, to: { x: 4, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w1_4: WallSegment = { id: 'w1_4', from: { x: 4, y: 5 }, to: { x: 4, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    f1.boundary = ['w1_1', 'w1_2', 'w1_3', 'w1_4'];

    const w2_1: WallSegment = { id: 'w2_1', from: { x: 5, y: 0 }, to: { x: 6, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2_2: WallSegment = { id: 'w2_2', from: { x: 6, y: 0 }, to: { x: 6, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2_3: WallSegment = { id: 'w2_3', from: { x: 6, y: 5 }, to: { x: 5, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    // w1_2 is shared
    f2.boundary = ['w2_1', 'w2_2', 'w2_3', 'w1_2'];

    const graph = createMockGraph([f1, f2], [w1_1, w1_2, w1_3, w1_4, w2_1, w2_2, w2_3]);
    
    const score = plumbingCompactnessFit(graph, makeProgram({}), createMockConfig());
    expect(score).toBe(1.0);
  });

  it('penalizes distant wet zones', () => {
    // KITCHEN at (0,0), BATHROOM at (20,20)
    const f1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'KITCHEN', category: 'SERVICE', boundary: [] };
    const f2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'BATHROOM', category: 'SERVICE', boundary: [] };
    
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 2, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 2, y: 0 }, to: { x: 2, y: 2 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 2, y: 2 }, to: { x: 0, y: 2 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 2 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    f1.boundary = ['w1', 'w2', 'w3', 'w4'];

    const w5: WallSegment = { id: 'w5', from: { x: 20, y: 20 }, to: { x: 22, y: 20 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w6: WallSegment = { id: 'w6', from: { x: 22, y: 20 }, to: { x: 22, y: 22 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w7: WallSegment = { id: 'w7', from: { x: 22, y: 22 }, to: { x: 20, y: 22 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w8: WallSegment = { id: 'w8', from: { x: 20, y: 22 }, to: { x: 20, y: 20 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    f2.boundary = ['w5', 'w6', 'w7', 'w8'];

    const graph = createMockGraph([f1, f2], [w1, w2, w3, w4, w5, w6, w7, w8]);
    
    const score = plumbingCompactnessFit(graph, makeProgram({}), createMockConfig());
    expect(score).toBeLessThan(0.3);
  });
});
