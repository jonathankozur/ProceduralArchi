/**
 * Suite E2E canónica — Etapa 9.1: determinismo global.
 *
 * Criterios de aceptación:
 *  1. Los 3 programas fixture producen al menos un `DeliverableLayout`.
 *  2. Cada deliverable pasa la validación dura (`validation.deliverable === true`).
 *  3. El score total supera un mínimo aceptable (> 0).
 *  4. Determinismo estricto: dos corridas con la misma seed producen exactamente
 *     el mismo `canonicalJson(graph)`, el mismo `score.total` y el mismo
 *     `validation.deliverable`.
 *
 * Estrategia BSP:
 *  El TREEMAP puede generar muros degenerados (< minWallLength) con programas
 *  de 5+ habitaciones en una planta rectangular, porque la suma acumulativa de
 *  targetArea produce coordenadas con error de punto flotante. El BSP genera
 *  cortes con coordenadas más limpias y es la estrategia recomendada para los
 *  fixtures E2E del MVP.
 *
 * Los fixtures están en `fixtures/programs/*.json` y contienen los campos
 * `site` y `program` alineados con `SiteContext` y `Program`.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEngine } from '../../src/engine/index.js';
import { canonicalJson } from '../../src/core/graph.js';
import type { Program } from '../../src/model/program.js';
import type { SiteContext } from '../../src/model/site.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const __dirname = fileURLToPath(new URL('.', import.meta.url));

function loadFixture(filename: string): { program: Program; site: SiteContext } {
  const path = resolve(__dirname, '../../fixtures/programs', filename);
  const raw = JSON.parse(readFileSync(path, 'utf-8')) as {
    program: Program;
    site: SiteContext;
  };
  return { program: raw.program, site: raw.site };
}

/**
 * Config rápida para producir deliverables y verificar score/determinismo.
 * Usa BSP que genera cortes con coordenadas sin error de punto flotante.
 */
function fastConfig(seedBase: number = 7) {
  return {
    geometry: { eps: 1e-6, minWallLength: 0.6, minDimension: 1.2 },
    initialization: {
      strategies: ['BSP'] as const,
      strategyMix: { BSP: 1 },
      enableZoningBias: false,
    },
    optimization: {
      enabled: true,
      nSeeds: 1,
      nIterations: 30,
      tInitial: 0.1,
      tFinal: 0.001,
      restartOnStagnation: false,
      stagnationSteps: 0,
      progressInterval: 10,
      maxProposalsPerStep: 5,
      seedBase,
    },
    scoring: {
      weights: {
        areaFit: 1,
        compactnessFit: 0.5,
        adjacencyFit: 0.5,
      },
    },
    openings: {
      doorWidth: 0.9,
      windowMinWidth: 0.8,
      minDistanceToCorner: 0.25,
    },
    validation: {
      strictAreas: false,
      minSetbackScore: 0,
      invariantMode: 'PERMISSIVE' as const,
      maxTargetAreaOverflow: 1.5,
    },
  };
}

/**
 * Config con más seeds/iteraciones para el test de validación dura.
 * Garantiza convergencia incluso con programas más complejos.
 */
function strictConfig(seedBase: number = 42) {
  return {
    ...fastConfig(seedBase),
    optimization: {
      enabled: true,
      nSeeds: 3,
      nIterations: 100,
      tInitial: 0.1,
      tFinal: 0.001,
      restartOnStagnation: false,
      stagnationSteps: 0,
      progressInterval: 25,
      maxProposalsPerStep: 5,
      seedBase,
    },
  };
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const FIXTURES: Array<{ label: string; filename: string }> = [
  { label: 'Casa 3 dormitorios', filename: 'casa-3-dormitorios.json' },
  { label: 'Monoambiente grande',   filename: 'monoambiente-grande.json' },
  { label: 'Pensión 2 dormitorios', filename: 'pension-2-dormitorios.json' },
];

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Suite E2E — determinismo global (Etapa 9.1)', () => {
  for (const { label, filename } of FIXTURES) {
    describe(label, () => {
      it('produce al menos un deliverable', async () => {
        const { program, site } = loadFixture(filename);
        const result = await runEngine(program, site, fastConfig());

        expect(result.ok).toBe(true);
        if (!result.ok) return;

        expect(result.partial).toBe(false);
        expect(result.deliverables.length).toBeGreaterThanOrEqual(1);
      });

      it('el deliverable tiene score total > 0', async () => {
        const { program, site } = loadFixture(filename);
        const result = await runEngine(program, site, fastConfig());

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.deliverables.length).toBeGreaterThanOrEqual(1);

        const best = result.deliverables[0]!;
        expect(best.score.total).toBeGreaterThan(0);
      });

      it('el deliverable pasa la validación dura (deliverable === true)', async () => {
        const { program, site } = loadFixture(filename);
        // Config estricta: más seeds e iteraciones para garantizar convergencia
        const result = await runEngine(program, site, strictConfig());

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.deliverables.length).toBeGreaterThanOrEqual(1);

        const best = result.deliverables[0]!;
        expect(
          best.validation.deliverable,
          `Errors: ${JSON.stringify(best.validation.errors)}`
        ).toBe(true);
        expect(best.validation.errors).toHaveLength(0);
      });

      it('determinismo: dos corridas con la misma seed producen output idéntico', async () => {
        const { program, site } = loadFixture(filename);
        const config = fastConfig(42);

        const r1 = await runEngine(program, site, config);
        const r2 = await runEngine(program, site, config);

        expect(r1.ok).toBe(true);
        expect(r2.ok).toBe(true);
        if (!r1.ok || !r2.ok) return;

        expect(r1.deliverables).toHaveLength(r2.deliverables.length);

        for (let i = 0; i < r1.deliverables.length; i++) {
          const a = r1.deliverables[i]!;
          const b = r2.deliverables[i]!;

          expect(a.seed).toBe(b.seed);
          expect(canonicalJson(a.graph)).toBe(canonicalJson(b.graph));
          expect(a.score.total).toBe(b.score.total);
          expect(a.validation.deliverable).toBe(b.validation.deliverable);
        }
      });
    });
  }
});
