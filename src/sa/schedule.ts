/**
 * Cooling schedules for the Simulated Annealing loop.
 * Cf. spec maestra §6.
 */

/**
 * Computes the temperature at a given iteration using a geometric (exponential)
 * decay schedule.
 *
 *   T(step) = tInitial * decay^step
 *
 * where:
 *   decay = (tFinal / tInitial) ^ (1 / nIterations)
 *
 * Boundary conditions:
 *   T(0) = tInitial
 *   T(nIterations) = tFinal
 *
 * @param step        - Current iteration index (0-based).
 * @param nIterations - Total number of iterations.
 * @param tInitial    - Temperature at step 0.
 * @param tFinal      - Temperature at step nIterations.
 * @returns           Temperature at `step`.
 */
export function geometricSchedule(
  step: number,
  nIterations: number,
  tInitial: number,
  tFinal: number,
): number {
  if (nIterations <= 0) return tFinal;
  if (step <= 0) return tInitial;
  if (step >= nIterations) return tFinal;

  const decay = Math.pow(tFinal / tInitial, 1 / nIterations);
  return tInitial * Math.pow(decay, step);
}
