/**
 * Simulated Annealing main loop.
 * Cf. spec maestra §6.
 */
import type { RectilinearPartitionGraph } from '../core/types.js';
import type { Rng } from '../core/rng.js';
import type { Program, ConnectionPolicy } from '../model/program.js';
import type { EngineConfig, ScoringWeights } from '../scoring/index.js';
import { computeScore } from '../scoring/index.js';
import { mutationRegistry } from '../mutations/index.js';
import type { MutationType } from '../mutations/types.js';
import { geometricSchedule } from './schedule.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Optional runtime options for `runSa`.
 */
export interface SaOptions {
  /**
   * Maximum number of mutation proposals attempted at each step before
   * declaring a step exhausted and moving on. Defaults to 5.
   */
  maxProposalsPerStep?: number;

  /**
   * Number of consecutive steps without improvement before triggering a restart.
   * Set to 0 or undefined to disable restarts. Defaults to disabled.
   */
  stagnationSteps?: number;

  /**
   * When stagnation is detected and restartOnStagnation is true, restart from
   * `best` snapshot; otherwise restart from the very initial graph.
   * Defaults to true (restart from best).
   */
  restartFromBest?: boolean;
}

/**
 * Final result returned by `runSa`.
 */
export interface SaResult {
  /** Best graph found across all iterations. */
  bestGraph: RectilinearPartitionGraph;
  /** Score of the best graph. */
  bestScore: number;
  /** Graph at the end of the last iteration (may differ from best). */
  finalGraph: RectilinearPartitionGraph;
  /** Score of the final graph. */
  finalScore: number;
  /** Total number of completed iterations. */
  iterations: number;
  /** Number of accepted mutations (including Metropolis-accepted ones). */
  acceptedMutations: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Selects a mutation type from the registry based on weights provided in
 * `config.optimization.mutationWeights`. Falls back to uniform selection
 * when no weights are configured.
 */
function selectWeightedMutation(
  rng: Rng,
  mutationWeights: Partial<Record<MutationType, number>> | undefined,
): MutationType {
  const available = Object.keys(mutationRegistry) as MutationType[];

  if (!mutationWeights || Object.keys(mutationWeights).length === 0) {
    // Uniform selection
    const idx = rng.nextInt(0, available.length - 1);
    return available[idx]!;
  }

  // Build weighted list (only include types that exist in the registry)
  const weighted: Array<{ type: MutationType; weight: number }> = [];
  for (const type of available) {
    const w = mutationWeights[type] ?? 1;
    if (w > 0) {
      weighted.push({ type, weight: w });
    }
  }

  if (weighted.length === 0) {
    // Degenerate: all weights zero, fall back to uniform
    const idx = rng.nextInt(0, available.length - 1);
    return available[idx]!;
  }

  const total = weighted.reduce((sum, e) => sum + e.weight, 0);
  let pick = rng.nextFloat() * total;

  for (const entry of weighted) {
    pick -= entry.weight;
    if (pick <= 0) return entry.type;
  }
  // Numerical edge-case: return last
  return weighted[weighted.length - 1]!.type;
}

/**
 * Computes the Metropolis acceptance probability.
 *   P(accept) = 1                         if deltaE > 0  (improvement)
 *   P(accept) = exp(deltaE / T)           if deltaE ≤ 0  (degradation)
 */
function metropolisAccept(deltaE: number, temperature: number, rng: Rng): boolean {
  if (deltaE > 0) return true;
  if (temperature <= 0) return false;
  return rng.nextFloat() < Math.exp(deltaE / temperature);
}

// ---------------------------------------------------------------------------
// Main SA loop
// ---------------------------------------------------------------------------

/**
 * Runs a Simulated Annealing optimization loop.
 *
 * @param initialState - The starting `RectilinearPartitionGraph`.
 * @param program      - Architectural requirements for scoring.
 * @param config       - Engine configuration (geometry, scoring weights, etc.).
 * @param rng          - Seeded, deterministic RNG — never uses `Math.random`.
 * @param options      - Optional runtime tunables.
 * @returns            Best graph found and final graph state.
 */
export function runSa(
  initialState: RectilinearPartitionGraph,
  program: Program,
  config: EngineConfig,
  rng: Rng,
  options?: SaOptions,
): SaResult {
  // Destructure optimization parameters from config
  const optimization = (config as Record<string, unknown>)['optimization'] as
    | {
        nIterations?: number;
        tInitial?: number;
        tFinal?: number;
        mutationWeights?: Partial<Record<MutationType, number>>;
      }
    | undefined;

  const nIterations = optimization?.nIterations ?? 1000;
  const tInitial = optimization?.tInitial ?? 1.0;
  const tFinal = optimization?.tFinal ?? 0.01;
  const mutationWeights = optimization?.mutationWeights;

  const maxProposalsPerStep = options?.maxProposalsPerStep ?? 5;
  const stagnationSteps = options?.stagnationSteps ?? 0;
  const restartFromBest = options?.restartFromBest ?? true;

  const weights: ScoringWeights = config.scoring?.weights ?? {};

  // Build policy from config (undefined → empty, which allows all)
  const policy: ConnectionPolicy = {};

  // Initial scoring
  let currentGraph = initialState;
  let currentScore = computeScore(currentGraph, program, weights, config).total;

  let bestGraph = currentGraph;
  let bestScore = currentScore;

  let acceptedMutations = 0;
  let stepsSinceImprovement = 0;

  for (let step = 0; step < nIterations; step++) {
    const temperature = geometricSchedule(step, nIterations, tInitial, tFinal);

    // Attempt up to maxProposalsPerStep mutations per step
    let mutationApplied = false;
    for (let attempt = 0; attempt < maxProposalsPerStep; attempt++) {
      const mutationType = selectWeightedMutation(rng, mutationWeights);
      const mutation = mutationRegistry[mutationType];
      if (!mutation) continue;

      const proposal = mutation.propose(currentGraph, rng, config, policy);
      if (!proposal.ok) continue;

      // Apply the mutation to get a candidate graph
      const candidateGraph = proposal.apply(currentGraph);
      const candidateScore = computeScore(candidateGraph, program, weights, config).total;
      const deltaE = candidateScore - currentScore;

      if (metropolisAccept(deltaE, temperature, rng)) {
        currentGraph = candidateGraph;
        currentScore = candidateScore;
        acceptedMutations++;
        mutationApplied = true;

        // Track best
        if (currentScore > bestScore) {
          bestScore = currentScore;
          bestGraph = currentGraph;
          stepsSinceImprovement = 0;
        }
        break; // One accepted mutation per step
      }
    }

    // Stagnation detection
    if (stagnationSteps > 0) {
      if (!mutationApplied || currentScore <= bestScore) {
        stepsSinceImprovement++;
      }

      if (stepsSinceImprovement >= stagnationSteps) {
        // Restart
        currentGraph = restartFromBest ? bestGraph : initialState;
        currentScore = restartFromBest ? bestScore : computeScore(initialState, program, weights, config).total;
        stepsSinceImprovement = 0;
      }
    }
  }

  return {
    bestGraph,
    bestScore,
    finalGraph: currentGraph,
    finalScore: currentScore,
    iterations: nIterations,
    acceptedMutations,
  };
}
