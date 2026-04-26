import { describe, it, expect } from 'vitest';
import { circulationFit } from '../../../../src/scoring/terms/circulationFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('circulationFit', () => {
  it('returns 1.0 when all rooms are reachable from entry', () => {
    // Hall at entry (5,0). Connected to Bedroom.
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 10, y: 0 }, to: { x: 10, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w_shared: WallSegment = { id: 'w_shared', from: { x: 10, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const w5: WallSegment = { id: 'w5', from: { x: 0, y: 5 }, to: { x: 0, y: 10 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w6: WallSegment = { id: 'w6', from: { x: 0, y: 10 }, to: { x: 10, y: 10 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w7: WallSegment = { id: 'w7', from: { x: 10, y: 10 }, to: { x: 10, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };

    const face1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'HALL', category: 'CIRCULATION', boundary: ['w1', 'w2', 'w_shared', 'w4'] };
    const face2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w_shared', 'w7', 'w6', 'w5'] };
    
    const graph = createMockGraph([face1, face2], [w1, w2, w_shared, w4, w5, w6, w7]);
    
    // Entry at (5, 2) which is inside f1
    const config = createMockConfig({ entryPoint: { x: 5, y: 2 } });
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'HALL', targetArea: 50, minArea: 40, maxArea: 60, aspectRatio: { min: 0.5, max: 2.0 }, category: 'CIRCULATION', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'BEDROOM', targetArea: 50, minArea: 40, maxArea: 60, aspectRatio: { min: 0.5, max: 2.0 }, category: 'PRIVATE', requiresNaturalLight: true, requiresCrossVentilation: false }
      ]
    });

    const score = circulationFit(graph, program, config);
    expect(score).toBe(1.0);
  });

  it('penalizes isolated rooms', () => {
    // f1 (entry) and f2 (isolated)
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };

    const w5: WallSegment = { id: 'w5', from: { x: 10, y: 10 }, to: { x: 15, y: 10 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w6: WallSegment = { id: 'w6', from: { x: 15, y: 10 }, to: { x: 15, y: 15 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const w7: WallSegment = { id: 'w7', from: { x: 15, y: 15 }, to: { x: 10, y: 15 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const w8: WallSegment = { id: 'w8', from: { x: 10, y: 15 }, to: { x: 10, y: 10 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };

    const face1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'HALL', category: 'CIRCULATION', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const face2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w5', 'w6', 'w7', 'w8'] };
    
    const graph = createMockGraph([face1, face2], [w1, w2, w3, w4, w5, w6, w7, w8]);
    
    const config = createMockConfig({ entryPoint: { x: 2, y: 2 } });
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'HALL', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'CIRCULATION', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'BEDROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'PRIVATE', requiresNaturalLight: true, requiresCrossVentilation: false }
      ]
    });

    const score = circulationFit(graph, program, config);
    expect(score).toBe(0.5); // Only 1 of 2 rooms is reachable
  });
});
