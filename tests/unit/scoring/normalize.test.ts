import { describe, it, expect } from 'vitest';
import { normalizedScore } from '../../../src/scoring/normalize.js';
import { computeScore, registerScoreTerm } from '../../../src/scoring/index.js';
import type { ScoringWeights, EngineConfig } from '../../../src/scoring/index.js';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import type { Program } from '../../../src/model/program.js';

describe('Scoring Framework - normalize', () => {
  it('should return 0 when no weights are active', () => {
    const terms = { areaFit: 0.8, aspectFit: 0.5 };
    const weights: ScoringWeights = { areaFit: 0, aspectFit: 0 };
    
    expect(normalizedScore(terms, weights)).toBe(0);
  });

  it('should normalize weights dynamically (50/50 split)', () => {
    const terms = { areaFit: 1.0, aspectFit: 0.0 };
    const weights: ScoringWeights = { areaFit: 1, aspectFit: 1 };
    
    // (1/2)*1.0 + (1/2)*0.0 = 0.5
    expect(normalizedScore(terms, weights)).toBe(0.5);
  });

  it('should ignore terms with undefined or zero weights', () => {
    const terms = { areaFit: 1.0, aspectFit: 0.5, adjacencyFit: 0.2 };
    const weights: ScoringWeights = { areaFit: 1, aspectFit: 0 };
    
    // Only areaFit contributes: (1/1)*1.0 = 1.0
    expect(normalizedScore(terms, weights)).toBe(1.0);
  });

  it('should handle different weight magnitudes correctly', () => {
    const terms = { areaFit: 1.0, aspectFit: 0.5 };
    const weights: ScoringWeights = { areaFit: 3, aspectFit: 1 };
    
    // (3/4)*1.0 + (1/4)*0.5 = 0.75 + 0.125 = 0.875
    expect(normalizedScore(terms, weights)).toBe(0.875);
  });
});

describe('Scoring Framework - computeScore', () => {
  it('should call registered terms and return a breakdown', () => {
    // Mock data
    const mockGraph = {} as RectilinearPartitionGraph;
    const mockProgram = {} as Program;
    const mockConfig = { scoring: { weights: {} } } as EngineConfig;
    
    // Register mock terms
    const restoreAreaFit = registerScoreTerm('areaFit', () => 0.9);
    const restoreAspectFit = registerScoreTerm('aspectFit', () => 0.7);
    
    const weights: ScoringWeights = { areaFit: 1, aspectFit: 1 };
    const breakdown = computeScore(mockGraph, mockProgram, weights, mockConfig);
    
    expect(breakdown.terms.areaFit).toBe(0.9);
    expect(breakdown.terms.aspectFit).toBe(0.7);
    expect(breakdown.total).toBe(0.8); // (0.9 + 0.7) / 2

    restoreAreaFit();
    restoreAspectFit();
  });

  it('should leave inactive terms at 0 in the breakdown', () => {
    const mockGraph = {} as RectilinearPartitionGraph;
    const mockProgram = {} as Program;
    const mockConfig = { scoring: { weights: {} } } as EngineConfig;
    
    const weights: ScoringWeights = { connectionFit: 0 };
    const breakdown = computeScore(mockGraph, mockProgram, weights, mockConfig);
    
    expect(breakdown.terms.connectionFit).toBe(0);
    expect(breakdown.total).toBe(0);
  });
});
