import { describe, expect, it } from 'vitest';
import { geometricSchedule } from '../../../src/sa/schedule.js';

describe('geometricSchedule', () => {
  it('returns tInitial at step 0', () => {
    expect(geometricSchedule(0, 1000, 1.0, 0.01)).toBeCloseTo(1.0, 10);
  });

  it('returns tFinal at step nIterations', () => {
    expect(geometricSchedule(1000, 1000, 1.0, 0.01)).toBeCloseTo(0.01, 10);
  });

  it('is strictly decreasing for every step', () => {
    const n = 100;
    const tInit = 2.0;
    const tFinal = 0.001;
    let prev = geometricSchedule(0, n, tInit, tFinal);
    for (let step = 1; step <= n; step++) {
      const curr = geometricSchedule(step, n, tInit, tFinal);
      expect(curr).toBeLessThan(prev);
      prev = curr;
    }
  });

  it('satisfies T(step) = tInitial * decay^step exactly', () => {
    const n = 500;
    const tInit = 5.0;
    const tFinal = 0.005;
    const decay = Math.pow(tFinal / tInit, 1 / n);
    const step = 250;
    const expected = tInit * Math.pow(decay, step);
    expect(geometricSchedule(step, n, tInit, tFinal)).toBeCloseTo(expected, 10);
  });

  it('clamps to tInitial when step <= 0', () => {
    expect(geometricSchedule(-5, 100, 2.0, 0.1)).toBe(2.0);
  });

  it('clamps to tFinal when step >= nIterations', () => {
    expect(geometricSchedule(200, 100, 2.0, 0.1)).toBe(0.1);
  });

  it('handles nIterations=0 gracefully (returns tFinal)', () => {
    expect(geometricSchedule(0, 0, 1.0, 0.01)).toBe(0.01);
  });
});
