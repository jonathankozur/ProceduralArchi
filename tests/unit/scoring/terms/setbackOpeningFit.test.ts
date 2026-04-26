import { describe, it, expect } from 'vitest';
import { setbackOpeningFit } from '../../../../src/scoring/terms/setbackOpeningFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';
import type { RoomInstance } from '../../../../src/model/program.js';

function room(
  id: string,
  type: RoomInstance['type'],
  requiresNaturalLight: boolean,
): RoomInstance {
  return {
    id,
    type,
    targetArea: 25,
    minArea: 15,
    maxArea: 35,
    aspectRatio: { min: 0.5, max: 2 },
    requiresNaturalLight,
    requiresCrossVentilation: false,
    category: type === 'BEDROOM' ? 'PRIVATE' : 'SOCIAL',
  };
}

describe('setbackOpeningFit', () => {
  it('should return 1.0 if no rooms require natural light', () => {
    const graph = createMockGraph([], []);
    const program = makeProgram({ rooms: [] });
    const config = createMockConfig();
    
    expect(setbackOpeningFit(graph, program, config)).toBe(1.0);
  });

  it('should return 1.0 if all rooms requiring light have exterior walls (non-party)', () => {
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'FRONT', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'INTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [w1, w2, w3, w4]);
    
    const program = makeProgram({
      rooms: [
        room('r1', 'BEDROOM', true)
      ]
    });
    const config = createMockConfig();
    
    expect(setbackOpeningFit(graph, program, config)).toBe(1.0);
  });

  it('should penalize rooms that only have party walls or interior walls', () => {
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'PARTY_WALL', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'PARTY_WALL', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'INTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [w1, w2, w3, w4]);
    
    const program = makeProgram({
      rooms: [
        room('r1', 'BEDROOM', true)
      ]
    });
    const config = createMockConfig();
    
    expect(setbackOpeningFit(graph, program, config)).toBe(0.0);
  });

  it('should return partial score if only some rooms have valid openings', () => {
    // Face 1 (Valid)
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'FRONT', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [], positiveSideFaceId: 'f2' };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'INTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    
    // Face 2 (Invalid - trapped)
    const w5: WallSegment = { id: 'w5', from: { x: 5, y: 0 }, to: { x: 10, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'PARTY_WALL', openings: [] };
    const w6: WallSegment = { id: 'w6', from: { x: 10, y: 0 }, to: { x: 10, y: 5 }, orientation: 'VERTICAL', boundaryType: 'PARTY_WALL', openings: [] };
    const w7: WallSegment = { id: 'w7', from: { x: 10, y: 5 }, to: { x: 5, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'PARTY_WALL', openings: [] };
    
    const f1: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'BEDROOM', category: 'PRIVATE', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const f2: RoomFace = { id: 'f2', roomInstanceId: 'r2', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w2', 'w5', 'w6', 'w7'] };
    
    const graph = createMockGraph([f1, f2], [w1, w2, w3, w4, w5, w6, w7]);
    
    const program = makeProgram({
      rooms: [
        room('r1', 'BEDROOM', true),
        room('r2', 'LIVING_ROOM', true)
      ]
    });
    const config = createMockConfig();
    
    expect(setbackOpeningFit(graph, program, config)).toBe(0.5);
  });
});
