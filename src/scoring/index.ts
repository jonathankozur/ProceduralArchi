import type { RectilinearPartitionGraph } from '../core/types.js';
import type { Program } from '../model/program.js';
import { normalizedScore } from './normalize.js';

/**
 * All available score terms in the AGES engine.
 * Cf. spec maestra §5.2.
 */
export type ScoreTerm =
  | 'areaFit'
  | 'aspectFit'
  | 'adjacencyFit'
  | 'connectionFit'
  | 'circulationFit'
  | 'compactnessFit'
  | 'plumbingCompactnessFit'
  | 'doorViabilityFit'
  | 'setbackOpeningFit';

/**
 * Weights for each score term. A weight of 0 or undefined disables the term.
 */
export type ScoringWeights = Partial<Record<ScoreTerm, number>>;

/**
 * Breakdown of the total score and individual term contributions.
 */
export type ScoreBreakdown = {
  total: number;
  terms: Record<ScoreTerm, number>;
};

import type { SiteContext } from '../model/site.js';

/**
 * Placeholder for the engine configuration. 
 * Will be fully defined in later stages, but required for the scoring terms.
 */
export type EngineConfig = {
  site?: SiteContext;
  scoring?: {
    weights?: ScoringWeights;
    [key: string]: unknown;
  };
  geometry?: {
    eps?: number;
    minWallLength?: number;
    minDimension?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

/**
 * Function signature for a scoring term.
 */
export type ScoreTermFunction = (
  graph: RectilinearPartitionGraph,
  program: Program,
  config: EngineConfig
) => number;

import { areaFit } from './terms/areaFit.js';
import { aspectFit } from './terms/aspectFit.js';
import { adjacencyFit } from './terms/adjacencyFit.js';
import { connectionFit } from './terms/connectionFit.js';
import { circulationFit } from './terms/circulationFit.js';
import { compactnessFit } from './terms/compactnessFit.js';
import { plumbingCompactnessFit } from './terms/plumbingCompactnessFit.js';
import { doorViabilityFit } from './terms/doorViabilityFit.js';
import { setbackOpeningFit } from './terms/setbackOpeningFit.js';

/**
 * Registry of scoring term implementations.
 */
const termRegistry: Partial<Record<ScoreTerm, ScoreTermFunction>> = {
  areaFit,
  aspectFit,
  adjacencyFit,
  connectionFit,
  circulationFit,
  compactnessFit,
  plumbingCompactnessFit,
  doorViabilityFit,
  setbackOpeningFit,
};

export function registerScoreTerm(term: ScoreTerm, fn: ScoreTermFunction): () => void {
  const previous = termRegistry[term];
  termRegistry[term] = fn;
  return () => {
    if (previous) {
      termRegistry[term] = previous;
    } else {
      delete termRegistry[term];
    }
  };
}

/**
 * Computes the complete score breakdown for a given graph.
 * 
 * @param graph - The geometric partition to score.
 * @param program - The architectural program requirements.
 * @param weights - The relative importance of each term.
 * @param config - The global engine configuration.
 * @returns A detailed score breakdown.
 */
export function computeScore(
  graph: RectilinearPartitionGraph,
  program: Program,
  weights: ScoringWeights,
  config: EngineConfig
): ScoreBreakdown {
  const termScores: Record<ScoreTerm, number> = {
    areaFit: 0,
    aspectFit: 0,
    adjacencyFit: 0,
    connectionFit: 0,
    circulationFit: 0,
    compactnessFit: 0,
    plumbingCompactnessFit: 0,
    doorViabilityFit: 0,
    setbackOpeningFit: 0,
  };

  // Execute only terms that actively contribute to the score. This keeps
  // inactive terms from doing unnecessary work or requiring fixtures they do
  // not need for a given test/run.
  const activeTermKeys = Object.entries(weights)
    .filter(([, weight]) => weight !== undefined && weight > 0)
    .map(([key]) => key as ScoreTerm)
    .sort();

  for (const termKey of activeTermKeys) {
    const fn = termRegistry[termKey];
    if (fn) {
      termScores[termKey] = fn(graph, program, config);
    }
  }

  return {
    total: normalizedScore(termScores, weights),
    terms: termScores,
  };
}

export { normalizedScore };
