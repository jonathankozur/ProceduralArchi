import type { ScoreTerm, ScoringWeights } from './index.js';

/**
 * Calculates the weighted average of scores, normalizing weights dynamically.
 * Only terms with a weight > 0 are considered.
 * 
 * @param terms - Map of term names to their [0, 1] scores.
 * @param weights - Map of term names to their relative weights.
 * @returns A single normalized score in [0, 1].
 */
export function normalizedScore(
  terms: Partial<Record<ScoreTerm, number>>,
  weights: ScoringWeights
): number {
  const activeWeightEntries = Object.entries(weights).filter(
    ([, w]) => w !== undefined && w > 0
  ) as [ScoreTerm, number][];

  if (activeWeightEntries.length === 0) {
    return 0;
  }

  const sumWeights = activeWeightEntries.reduce((sum, [, w]) => sum + w, 0);

  return activeWeightEntries.reduce((total, [key, weight]) => {
    const termScore = terms[key] ?? 0;
    return total + (weight / sumWeights) * termScore;
  }, 0);
}
