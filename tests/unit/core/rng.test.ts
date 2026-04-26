import { describe, it, expect } from 'vitest';
import { makeRng } from '../../../src/core/rng.js';

describe('RNG Determinístico', () => {
  it('dos RNGs con la misma seed producen la misma secuencia', () => {
    const rng1 = makeRng(42);
    const rng2 = makeRng(42);

    for (let i = 0; i < 1000; i++) {
      expect(rng1.nextFloat()).toBe(rng2.nextFloat());
    }
  });

  it('getState y setState restauran la secuencia idéntica', () => {
    const rng1 = makeRng(12345);
    for (let i = 0; i < 100; i++) rng1.nextFloat();
    
    const state = rng1.getState();
    const val1 = rng1.nextFloat();
    const val2 = rng1.nextFloat();
    
    rng1.setState(state);
    expect(rng1.nextFloat()).toBe(val1);
    expect(rng1.nextFloat()).toBe(val2);
  });

  it('fork("a") y fork("a") con estados iguales producen secuencias iguales', () => {
    const rng1 = makeRng(999);
    const rng2 = makeRng(999);
    const forked1 = rng1.fork('a');
    const forked2 = rng2.fork('a');
    
    expect(forked1.nextFloat()).toBe(forked2.nextFloat());
  });

  it('fork("a") y fork("b") con estados iguales producen secuencias distintas', () => {
    const rng1 = makeRng(999);
    const rng2 = makeRng(999);
    const forked1 = rng1.fork('a');
    const forked2 = rng2.fork('b');
    
    expect(forked1.nextFloat()).not.toBe(forked2.nextFloat());
  });

  it('nextInt cubre los 11 valores uniformemente', () => {
    const rng = makeRng(1);
    const counts = new Array(11).fill(0);
    const N = 100000;
    for (let i = 0; i < N; i++) {
      const v = rng.nextInt(0, 10);
      counts[v]++;
    }
    
    const expected = N / 11;
    for (const c of counts) {
      expect(Math.abs(c - expected) / expected).toBeLessThan(0.05);
    }
  });

  it('nextGaussian genera valores consistentes', () => {
    const rng1 = makeRng(1);
    const rng2 = makeRng(1);
    
    for (let i = 0; i < 10; i++) {
      expect(rng1.nextGaussian(0, 1)).toBe(rng2.nextGaussian(0, 1));
    }
  });
});
