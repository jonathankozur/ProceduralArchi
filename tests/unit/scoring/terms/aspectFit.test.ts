import { describe, it, expect } from 'vitest';
import { aspectFit } from '../../../../src/scoring/terms/aspectFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('aspectFit', () => {
  it('returns 1.0 when aspect ratio is within range', () => {
    // 4x5 room -> ratio 1.25. Range [0.5, 2.0]
    const wall1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall2: WallSegment = { id: 'w2', from: { x: 4, y: 0 }, to: { x: 4, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall3: WallSegment = { id: 'w3', from: { x: 4, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [wall1, wall2, wall3, wall4]);
    
    const program = makeProgram({
      rooms: [{ id: 'r1', type: 'BEDROOM', targetArea: 20, minArea: 10, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'PRIVATE', requiresNaturalLight: true, requiresCrossVentilation: false }]
    });

    const score = aspectFit(graph, program, createMockConfig());
    expect(score).toBe(1.0);
  });

  it('penalizes aspect ratio outside range', () => {
    // 1x10 room -> ratio 10. Range [0.5, 2.0]
    const wall1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall2: WallSegment = { id: 'w2', from: { x: 1, y: 0 }, to: { x: 1, y: 10 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall3: WallSegment = { id: 'w3', from: { x: 1, y: 10 }, to: { x: 0, y: 10 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall4: WallSegment = { id: 'w4', from: { x: 0, y: 10 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [wall1, wall2, wall3, wall4]);
    
    const program = makeProgram({
      rooms: [{ id: 'r1', type: 'BEDROOM', targetArea: 10, minArea: 5, maxArea: 20, aspectRatio: { min: 0.5, max: 2.0 }, category: 'PRIVATE', requiresNaturalLight: true, requiresCrossVentilation: false }]
    });

    const score = aspectFit(graph, program, createMockConfig());
    expect(score).toBeLessThan(0.5);
  });
});
