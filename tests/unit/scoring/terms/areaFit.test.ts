import { describe, it, expect } from 'vitest';
import { areaFit } from '../../../../src/scoring/terms/areaFit.js';
import { createMockGraph, createMockConfig } from '../scoringHelpers.js';
import { makeProgram } from '../../../../src/model/program.js';
import type { RoomFace, WallSegment } from '../../../../src/core/types.js';

describe('areaFit', () => {
  it('returns 1.0 when actual area equals target area', () => {
    const wall1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall2: WallSegment = { id: 'w2', from: { x: 5, y: 0 }, to: { x: 5, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall3: WallSegment = { id: 'w3', from: { x: 5, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [wall1, wall2, wall3, wall4]);
    
    const program = makeProgram({
      rooms: [{ id: 'r1', type: 'LIVING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }]
    });

    const score = areaFit(graph, program, createMockConfig());
    expect(score).toBeCloseTo(1.0);
  });

  it('returns 0.5 when actual area is exactly at min boundary', () => {
    const wall1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall2: WallSegment = { id: 'w2', from: { x: 4, y: 0 }, to: { x: 4, y: 5 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall3: WallSegment = { id: 'w3', from: { x: 4, y: 5 }, to: { x: 0, y: 5 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall4: WallSegment = { id: 'w4', from: { x: 0, y: 5 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [wall1, wall2, wall3, wall4]);
    
    const program = makeProgram({
      rooms: [{ id: 'r1', type: 'LIVING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }]
    });

    const score = areaFit(graph, program, createMockConfig());
    expect(score).toBeCloseTo(0.5);
  });

  it('returns near 0 when area is significantly outside bounds', () => {
    const wall1: WallSegment = { id: 'w1', from: { x: 0, y: 0 }, to: { x: 2, y: 0 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall2: WallSegment = { id: 'w2', from: { x: 2, y: 0 }, to: { x: 2, y: 2 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall3: WallSegment = { id: 'w3', from: { x: 2, y: 2 }, to: { x: 0, y: 2 }, orientation: 'HORIZONTAL', boundaryType: 'EXTERIOR', openings: [] };
    const wall4: WallSegment = { id: 'w4', from: { x: 0, y: 2 }, to: { x: 0, y: 0 }, orientation: 'VERTICAL', boundaryType: 'EXTERIOR', openings: [] };
    
    const face: RoomFace = { id: 'f1', roomInstanceId: 'r1', roomType: 'LIVING_ROOM', category: 'SOCIAL', boundary: ['w1', 'w2', 'w3', 'w4'] };
    const graph = createMockGraph([face], [wall1, wall2, wall3, wall4]);
    
    const program = makeProgram({
      rooms: [{ id: 'r1', type: 'LIVING_ROOM', targetArea: 25, minArea: 20, maxArea: 30, aspectRatio: { min: 0.5, max: 2.0 }, category: 'SOCIAL', requiresNaturalLight: true, requiresCrossVentilation: false }]
    });

    const score = areaFit(graph, program, createMockConfig());
    expect(score).toBeLessThan(0.1);
  });
});
