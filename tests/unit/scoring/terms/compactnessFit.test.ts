import { describe, it, expect } from 'vitest';
import { compactnessFit } from '../../../../src/scoring/terms/compactnessFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('compactnessFit', () => {
  it('returns 1.0 for a perfect square', () => {
    // 5x5 square
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [w1, w2, w3, w4]);
    
    const score = compactnessFit(graph, makeProgram({}), createMockConfig());
    expect(score).toBeCloseTo(1.0);
  });

  it('penalizes elongated shapes', () => {
    // 1x10 rectangle. Area=10. Perimeter=22.
    // Ideal square Area=10 -> side=3.16. Ideal Perimeter=12.64.
    // Score = 12.64 / 22 = 0.57
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 1, y: 0 }, to: { x: 1, y: 10 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 1, y: 10 }, to: { x: 0, y: 10 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 10 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [w1, w2, w3, w4]);
    
    const score = compactnessFit(graph, makeProgram({}), createMockConfig());
    expect(score).toBeLessThan(0.6);
  });
});
