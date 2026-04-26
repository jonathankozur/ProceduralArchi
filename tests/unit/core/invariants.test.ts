import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import { assertPartitionInvariants, InvariantError } from '../../../src/core/invariants.js';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFixture(name: string): RectilinearPartitionGraph {
  const fixturePath = path.join(__dirname, `../../../fixtures/partitions/${name}.json`);
  const fixtureText = fs.readFileSync(fixturePath, 'utf-8');
  return JSON.parse(fixtureText) as RectilinearPartitionGraph;
}

describe('assertPartitionInvariants', () => {
  it('passes valid single room', () => {
    const graph = loadFixture('valid-single-room');
    expect(assertPartitionInvariants(graph, 'PERMISSIVE')).toEqual([]);
    expect(() => assertPartitionInvariants(graph, 'STRICT')).not.toThrow();
    expect(assertPartitionInvariants(graph, 'OFF')).toEqual([]);
  });

  const invalidCases = [
    { name: 'invalid-inv-01-gap', expectedInvariant: 1 },
    { name: 'invalid-inv-02-interior', expectedInvariant: 2 },
    { name: 'invalid-inv-03-exterior', expectedInvariant: 3 },
    { name: 'invalid-inv-04-ccw', expectedInvariant: 4 },
    { name: 'invalid-inv-05-unit', expectedInvariant: 5 },
    { name: 'invalid-inv-06-openings', expectedInvariant: 6 },
    { name: 'invalid-inv-07-doors', expectedInvariant: 7 },
    { name: 'invalid-inv-08-windows', expectedInvariant: 8 },
    { name: 'invalid-inv-09-floating', expectedInvariant: 9 },
    { name: 'invalid-inv-10-wall-length', expectedInvariant: 10 },
    { name: 'invalid-inv-11-dim', expectedInvariant: 11 },
  ] as const;

  for (const testCase of invalidCases) {
    it(`detects invariant ${testCase.expectedInvariant} violation in ${testCase.name}`, () => {
      const graph = loadFixture(testCase.name);

      const result = assertPartitionInvariants(graph, 'PERMISSIVE');
      expect(result.length).toBeGreaterThan(0);
      expect(result.some(violation => violation.invariant === testCase.expectedInvariant)).toBe(true);
      expect(() => assertPartitionInvariants(graph, 'STRICT')).toThrow(InvariantError);
      expect(assertPartitionInvariants(graph, 'OFF')).toEqual([]);
    });
  }
});
