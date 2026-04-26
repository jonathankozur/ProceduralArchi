import { describe, it, expect } from 'vitest';
import { computeScore } from '../../../src/scoring/index.js';
import { createMockGraph, createMockConfig } from './scoringHelpers.js';
import { makeProgram } from '../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../src/core/types.js';

describe('computeScore global integration', () => {
  it('should compute a combined score correctly with multiple active terms', () => {
    // Basic valid room (5x5 = 25m2)
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'FRONT', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'INTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [w1, w2, w3, w4]);
    
    const program = makeProgram({
      rooms: [{ 
        id: 'r1', 
        type: 'LIVING_ROOM', 
        targetArea: 25, 
        minArea: 20, 
        maxArea: 30, 
        aspectRatio: { min: 0.5, max: 2.0 },
        category: 'SOCIAL',
        requiresNaturalLight: true,
        requiresCrossVentilation: false
      }]
    });

    const weights = {
      areaFit: 10,
      setbackOpeningFit: 5
    };

    const config = createMockConfig();
    const breakdown = computeScore(graph, program, weights, config);

    // Total should be 1.0 (both terms are 1.0)
    expect(breakdown.terms.areaFit).toBeCloseTo(1.0);
    expect(breakdown.terms.setbackOpeningFit).toBe(1.0);
    expect(breakdown.total).toBeCloseTo(1.0);
  });

  it('should correctly balance scores with weights', () => {
    // Face with 25m2 but NO exterior wall
    const w1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'PARTY_WALL', openings: [] };
    const w2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'PARTY_WALL', openings: [] };
    const w3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'INTERIOR', openings: [] };
    const w4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'INTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [w1, w2, w3, w4]);
    
    const program = makeProgram({
      rooms: [{ 
        id: 'r1', 
        type: 'LIVING_ROOM', 
        targetArea: 25, 
        minArea: 20, 
        maxArea: 30, 
        aspectRatio: { min: 0.5, max: 2.0 },
        category: 'SOCIAL',
        requiresNaturalLight: true,
        requiresCrossVentilation: false
      }]
    });

    const weights = {
      areaFit: 1,           
      setbackOpeningFit: 1  
    };

    const config = createMockConfig();
    const breakdown = computeScore(graph, program, weights, config);

    // areaFit = 1.0, setbackOpeningFit = 0.0
    expect(breakdown.total).toBeCloseTo(0.5);
  });
});
