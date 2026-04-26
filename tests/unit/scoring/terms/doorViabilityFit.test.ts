import { describe, it, expect } from 'vitest';
import { doorViabilityFit } from '../../../../src/scoring/terms/doorViabilityFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('doorViabilityFit', () => {
  it('returns 1.0 when shared walls are long enough', () => {
    // 5m shared wall
    const w_shared: WallSegment = { id: 'ws', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const f1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['ws'] };
    const f2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'DINING_ROOM', category: 'SOCIAL', boundary: ['ws'] };
    
    const graph = createMockGraph([f1, f2], [w_shared]);
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'LIVING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'DINING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }
      ]
    });

    const score = doorViabilityFit(graph, program, createMockConfig());
    expect(score).toBe(1.0);
  });

  it('penalizes very short shared walls', () => {
    // 0.5m shared wall. Threshold 0.9m.
    const w_shared: WallSegment = { id: 'ws', from: { x: 5, y: 0 }, to: { x: 5, y: 0.5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const f1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['ws'] };
    const f2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'DINING_ROOM', category: 'SOCIAL', boundary: ['ws'] };
    
    const graph = createMockGraph([f1, f2], [w_shared]);
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'LIVING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'DINING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }
      ]
    });

    const score = doorViabilityFit(graph, program, createMockConfig());
    expect(score).toBe(0.0);
  });
});
