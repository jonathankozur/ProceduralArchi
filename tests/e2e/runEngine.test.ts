/**
 * Tests E2E del orquestador `runEngine` (Etapa 7.3).
 *
 * Cubre los criterios de la Spec §15.7 + §15.6:
 *  - Programa válido converge a `{ ok: true }` con al menos un deliverable.
 *  - Programa inválido retorna `{ ok: false, errors }`.
 *  - Cancelación vía AbortSignal devuelve `partial: true`.
 *  - Determinismo byte-a-byte: mismo input + misma seed ⇒ mismo output
 *    serializado canónicamente.
 */

import { describe, expect, it } from 'vitest';
import { runEngine, type RunProgress } from '../../src/engine/index.js';
import { canonicalJson } from '../../src/core/graph.js';
import { makeProgram, type Program } from '../../src/model/program.js';
import { makeSiteContext, type SiteContext } from '../../src/model/site.js';

// ---------------------------------------------------------------------------
// Fixtures: programa simple y site mínimo, suficientes para que el pipeline
// produzca un deliverable sin tropezar con la prevalidación dura.
// ---------------------------------------------------------------------------

function tinyValidProgram(): Program {
  return makeProgram({
    rooms: [
      {
        id: 'living',
        type: 'LIVING_ROOM',
        targetArea: 25,
        minArea: 18,
        maxArea: 35,
        aspectRatio: { min: 0.5, max: 2 },
        requiresNaturalLight: false,
        requiresCrossVentilation: false,
        category: 'SOCIAL',
      },
      {
        id: 'bedroom',
        type: 'BEDROOM',
        targetArea: 25,
        minArea: 18,
        maxArea: 35,
        aspectRatio: { min: 0.5, max: 2 },
        requiresNaturalLight: false,
        requiresCrossVentilation: false,
        category: 'PRIVATE',
      },
    ],
    adjacency: [],
    connectionPolicy: {
      LIVING_ROOM: { BEDROOM: 'ALLOWED' },
      BEDROOM: { LIVING_ROOM: 'ALLOWED' },
    },
  });
}

function tinySite(): SiteContext {
  return makeSiteContext({
    lot: { x: 0, y: 0, width: 10, height: 10 },
    buildableEnvelope: { x: 0, y: 0, width: 10, height: 5 },
    entryPoint: { x: 5, y: 0 },
    partyWalls: ['EAST', 'WEST'],
  });
}

/**
 * Configuración mínima del motor para los tests E2E. Mantiene el pipeline
 * rápido (pocas iteraciones, una seed por defecto) sin perder cobertura del
 * camino completo.
 */
function fastConfig(overrides?: Record<string, unknown>) {
  const base = {
    geometry: { eps: 1e-6, minWallLength: 0.6, minDimension: 1.2 },
    initialization: {
      strategies: ['TREEMAP'] as const,
      strategyMix: { TREEMAP: 1 },
      enableZoningBias: false,
    },
    optimization: {
      enabled: true,
      nSeeds: 1,
      nIterations: 20,
      tInitial: 0.1,
      tFinal: 0.001,
      restartOnStagnation: false,
      stagnationSteps: 0,
      progressInterval: 5,
      maxProposalsPerStep: 5,
      seedBase: 42,
    },
    scoring: {
      weights: {
        areaFit: 1,
        compactnessFit: 0.5,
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
  return { ...base, ...(overrides ?? {}) };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('runEngine — orquestador (E2E)', () => {
  it('programa válido converge a `{ ok: true }` con al menos un deliverable', async () => {
    const program = tinyValidProgram();
    const site = tinySite();
    const config = fastConfig();
    const progress: RunProgress[] = [];

    const result = await runEngine(program, site, config, {
      onProgress: (p) => progress.push(p),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.partial).toBe(false);
    expect(result.deliverables.length).toBeGreaterThanOrEqual(1);

    const deliverable = result.deliverables[0]!;
    expect(deliverable.seed).toBe(42);
    expect(deliverable.graph.faces).toBeDefined();
    expect(Object.keys(deliverable.graph.faces).length).toBeGreaterThan(0);
    expect(deliverable.score.total).toBeTypeOf('number');
    expect(deliverable.validation).toBeDefined();

    // onProgress fue llamada al menos una vez por fase.
    const phases = new Set(progress.map((p) => p.phase));
    expect(phases.has('PREVALIDATION')).toBe(true);
    expect(phases.has('INITIALIZATION')).toBe(true);
    expect(phases.has('OPTIMIZATION')).toBe(true);
    expect(phases.has('CONSOLIDATION')).toBe(true);
    expect(phases.has('RENDERING')).toBe(true);
  });

  it('programa inválido (MUST_CONNECT vs FORBIDDEN) retorna `{ ok: false, errors }`', async () => {
    const program = makeProgram({
      rooms: [
        {
          id: 'a',
          type: 'LIVING_ROOM',
          targetArea: 25,
          minArea: 18,
          maxArea: 35,
          aspectRatio: { min: 0.5, max: 2 },
          requiresNaturalLight: false,
          requiresCrossVentilation: false,
          category: 'SOCIAL',
        },
        {
          id: 'b',
          type: 'BATHROOM',
          targetArea: 25,
          minArea: 18,
          maxArea: 35,
          aspectRatio: { min: 0.5, max: 2 },
          requiresNaturalLight: false,
          requiresCrossVentilation: false,
          category: 'SERVICE',
        },
      ],
      adjacency: [{ from: 'a', to: 'b', weight: 1, hard: 'MUST_CONNECT' }],
      connectionPolicy: {
        LIVING_ROOM: { BATHROOM: 'FORBIDDEN' },
        BATHROOM: { LIVING_ROOM: 'FORBIDDEN' },
      },
    });
    const site = tinySite();
    const config = fastConfig();

    const result = await runEngine(program, site, config);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.some((e) => e.code === 'MUST_CONNECT_FORBIDDEN')).toBe(true);
  });

  it('cancelación vía AbortSignal retorna parcial', async () => {
    const program = tinyValidProgram();
    const site = tinySite();
    // Más seeds → más oportunidades para abortar entre iteraciones.
    const config = fastConfig({
      optimization: {
        ...fastConfig().optimization,
        nSeeds: 5,
        nIterations: 50,
      },
    });

    const controller = new AbortController();
    // Cancela en el primer evento de progreso de OPTIMIZATION.
    const result = await runEngine(program, site, config, {
      signal: controller.signal,
      onProgress: (p) => {
        if (p.phase === 'OPTIMIZATION' && p.seedIndex >= 0) {
          controller.abort();
        }
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.partial).toBe(true);
  });

  it('determinismo byte-a-byte: misma seed + mismo input ⇒ mismo output canónico', async () => {
    const program = tinyValidProgram();
    const site = tinySite();
    const config = fastConfig();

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
