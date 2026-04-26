import { describe, it, expect } from 'vitest';
import { connectionFit } from '../../../../src/scoring/terms/connectionFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('connectionFit', () => {
  it('rewards MUST_CONNECT when rooms are neighbors', () => {
    const w_shared: WallSegment = { id: 'w_shared', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const face1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'KITCHEN', category: 'SERVICE', boundary: ['w_shared'] };
    const face2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'DINING_ROOM', category: 'SOCIAL', boundary: ['w_shared'] };
    
    const graph = createMockGraph([face1, face2], [w_shared]);
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'KITCHEN', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SERVICE', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'DINING_ROOM', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }
      ],
      adjacency: [{ from: 'r1', to: 'r2', weight: 1.0, hard: 'MUST_CONNECT' }]
    });

    const score = connectionFit(graph, program, createMockConfig());
    expect(score).toBe(1.0);
  });

  it('penalizes MUST_CONNECT when rooms are NOT neighbors', () => {
    const face1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'KITCHEN', category: 'SERVICE', boundary: [] };
    const face2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'DINING_ROOM', category: 'SOCIAL', boundary: [] };
    
    const graph = createMockGraph([face1, face2], []);
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'KITCHEN', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SERVICE', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'DINING_ROOM', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }
      ],
      adjacency: [{ from: 'r1', to: 'r2', weight: 1.0, hard: 'MUST_CONNECT' }]
    });

    const score = connectionFit(graph, program, createMockConfig());
    expect(score).toBe(0.0);
  });

  it('rewards ENCOURAGED connection policy', () => {
    const w_shared: WallSegment = { id: 'w_shared', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], negativeSideFaceId: 'f1', positiveSideFaceId: 'f2' };
    const face1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w_shared'] };
    const face2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'DINING_ROOM', category: 'SOCIAL', boundary: ['w_shared'] };
    
    const graph = createMockGraph([face1, face2], [w_shared]);
    const program = makeProgram({
      rooms: [
        { id: 'r1', type: 'LIVING_ROOM', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false },
        { id: 'r2', type: 'DINING_ROOM', targetArea: 10, minArea: 5, maxArea: 15, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }
      ],
      connectionPolicy: {
        'LIVING_ROOM': { 'DINING_ROOM': 'ENCOURAGED' }
      }
    });

    const score = connectionFit(graph, program, createMockConfig());
    expect(score).toBe(1.0);
  });
});
