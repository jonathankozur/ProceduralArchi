/**
 * Orquestador principal del motor AGES — Etapa 7.3 del plan.
 *
 * Ata todas las etapas del pipeline en un solo punto de entrada de cara al
 * exterior. Sigue la firma de la Spec §12 y el pseudocódigo de §14.
 *
 * Pipeline ejecutado por seed:
 *   PREVALIDATION → INITIALIZATION → OPTIMIZATION → CONSOLIDATION
 *   → (validación dura) → RENDERING
 *
 * Notas de scope MVP:
 * - El renderer (Etapa 8.1) todavía no existe; `renders` se devuelve siempre
 *   como `[]`. Cuando el renderer se implemente bastará con conectarlo aquí
 *   sin cambiar la firma pública.
 * - La selección "best-diverse" de §14 se simplifica a "todos los deliverables
 *   válidos, ordenados por score descendente". La diversidad estructural queda
 *   pendiente para futuras etapas.
 */

import type { RectilinearPartitionGraph } from '../core/types.js';
import { canonicalJson } from '../core/graph.js';
import { makeRng } from '../core/rng.js';
import { assertPartitionInvariants } from '../core/invariants.js';

import type { Program } from '../model/program.js';
import type { SiteContext } from '../model/site.js';
import {
  validateInput,
  type PrevalidationConfig,
  type ValidationError as PrevalidationError,
} from '../model/prevalidation.js';

import { initializeWithTreemap } from '../init/treemap.js';
import { initializeWithBsp } from '../init/bsp.js';

import { runSa } from '../sa/loop.js';
import {
  computeScore,
  type EngineConfig,
  type ScoreBreakdown,
  type ScoringWeights,
} from '../scoring/index.js';

import { consolidateOpenings } from '../consolidation/openings.js';
import { hardValidate, type HardValidation } from '../validation/hard.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type RunPhase =
  | 'PREVALIDATION'
  | 'INITIALIZATION'
  | 'OPTIMIZATION'
  | 'CONSOLIDATION'
  | 'RENDERING';

export type RunProgress = {
  phase: RunPhase;
  seedIndex: number;
  totalSeeds: number;
  step?: number;
  totalSteps?: number;
  currentScore?: number;
  bestScore?: number;
};

export type RunOptions = {
  onProgress?: (progress: RunProgress) => void;
  signal?: AbortSignal;
};

/**
 * Resultado entregable de una corrida exitosa para una seed.
 *
 * Contiene el grafo final consolidado (con aberturas), su score breakdown,
 * el resultado de la validación dura y la seed que la generó. Determinístico
 * dado el mismo input + misma seed.
 */
export type DeliverableLayout = {
  graph: RectilinearPartitionGraph;
  score: ScoreBreakdown;
  validation: HardValidation;
  seed: number;
};

/**
 * Output de render. Placeholder hasta la Etapa 8.1.
 */
export type RenderOutput = {
  format: string;
  payload: string;
  deliverableSeed: number;
};

export type RunResult =
  | {
      ok: true;
      partial: false;
      deliverables: DeliverableLayout[];
      renders: RenderOutput[];
    }
  | {
      ok: true;
      partial: true;
      bestSoFar?: DeliverableLayout | undefined;
      deliverables: DeliverableLayout[];
      renders: RenderOutput[];
    }
  | { ok: false; errors: PrevalidationError[] };

// ---------------------------------------------------------------------------
// Engine config helpers (typed views over the loose EngineConfig placeholder)
// ---------------------------------------------------------------------------

type InitStrategy = 'TREEMAP' | 'BSP';

type OptimizationConfig = {
  enabled: boolean;
  nSeeds: number;
  nIterations: number;
  tInitial: number;
  tFinal: number;
  restartOnStagnation: boolean;
  stagnationSteps: number;
  progressInterval: number;
  maxProposalsPerStep: number;
  seedBase: number;
};

type InitializationConfig = {
  strategies: InitStrategy[];
  strategyMix: Partial<Record<InitStrategy, number>>;
  enableZoningBias: boolean;
};

type ValidationConfigView = {
  invariantMode: 'STRICT' | 'PERMISSIVE' | 'OFF';
  maxTargetAreaOverflow: number;
};

const DEFAULT_OPTIMIZATION: OptimizationConfig = {
  enabled: true,
  nSeeds: 4,
  nIterations: 1000,
  tInitial: 0.1,
  tFinal: 1e-4,
  restartOnStagnation: true,
  stagnationSteps: 250,
  progressInterval: 50,
  maxProposalsPerStep: 10,
  seedBase: 1,
};

const DEFAULT_INITIALIZATION: InitializationConfig = {
  strategies: ['TREEMAP', 'BSP'],
  strategyMix: { TREEMAP: 0.7, BSP: 0.3 },
  enableZoningBias: false,
};

function readOptimization(config: EngineConfig): OptimizationConfig {
  const raw = (config as { optimization?: Partial<OptimizationConfig> }).optimization;
  if (!raw) return { ...DEFAULT_OPTIMIZATION };
  return {
    enabled: raw.enabled ?? DEFAULT_OPTIMIZATION.enabled,
    nSeeds: raw.nSeeds ?? DEFAULT_OPTIMIZATION.nSeeds,
    nIterations: raw.nIterations ?? DEFAULT_OPTIMIZATION.nIterations,
    tInitial: raw.tInitial ?? DEFAULT_OPTIMIZATION.tInitial,
    tFinal: raw.tFinal ?? DEFAULT_OPTIMIZATION.tFinal,
    restartOnStagnation:
      raw.restartOnStagnation ?? DEFAULT_OPTIMIZATION.restartOnStagnation,
    stagnationSteps: raw.stagnationSteps ?? DEFAULT_OPTIMIZATION.stagnationSteps,
    progressInterval: raw.progressInterval ?? DEFAULT_OPTIMIZATION.progressInterval,
    maxProposalsPerStep:
      raw.maxProposalsPerStep ?? DEFAULT_OPTIMIZATION.maxProposalsPerStep,
    seedBase: raw.seedBase ?? DEFAULT_OPTIMIZATION.seedBase,
  };
}

function readInitialization(config: EngineConfig): InitializationConfig {
  const raw = (config as { initialization?: Partial<InitializationConfig> })
    .initialization;
  if (!raw) return { ...DEFAULT_INITIALIZATION };
  const strategies =
    raw.strategies && raw.strategies.length > 0
      ? raw.strategies
      : DEFAULT_INITIALIZATION.strategies;
  return {
    strategies,
    strategyMix: raw.strategyMix ?? DEFAULT_INITIALIZATION.strategyMix,
    enableZoningBias:
      raw.enableZoningBias ?? DEFAULT_INITIALIZATION.enableZoningBias,
  };
}

function readValidation(config: EngineConfig): ValidationConfigView {
  const raw = (config as { validation?: Partial<ValidationConfigView> }).validation;
  return {
    invariantMode: raw?.invariantMode ?? 'PERMISSIVE',
    maxTargetAreaOverflow: raw?.maxTargetAreaOverflow ?? 1.15,
  };
}

function readScoringWeights(config: EngineConfig): ScoringWeights {
  return config.scoring?.weights ?? {};
}

// ---------------------------------------------------------------------------
// Seed generation
// ---------------------------------------------------------------------------

/**
 * Genera `n` seeds enteras determinísticas a partir de `base`.
 * Spec §14 menciona `generateSeeds(n)` sin definir el algoritmo; usamos
 * la secuencia más simple posible (base, base+1, ...) para garantizar
 * determinismo y reproducibilidad.
 */
function generateSeeds(n: number, base: number): number[] {
  const seeds: number[] = [];
  for (let i = 0; i < n; i++) seeds.push(base + i);
  return seeds;
}

// ---------------------------------------------------------------------------
// Initialization strategy selection
// ---------------------------------------------------------------------------

/**
 * Selecciona una estrategia de inicialización basada en `strategyMix`.
 * Determinístico: usa el `seedIndex` como índice de rotación pseudo-aleatorio
 * derivado del `Rng` ya seedeado (no se consume `Math.random`).
 */
function selectInitStrategy(
  initCfg: InitializationConfig,
  seedIndex: number,
  rngFloat: number,
): InitStrategy {
  const available = initCfg.strategies;
  if (available.length === 1) return available[0]!;

  // Construye lista ponderada.
  const weighted: Array<{ strategy: InitStrategy; weight: number }> = [];
  for (const s of available) {
    const w = initCfg.strategyMix[s] ?? 1;
    if (w > 0) weighted.push({ strategy: s, weight: w });
  }
  if (weighted.length === 0) {
    // Degenerate: cae a round-robin con seedIndex.
    return available[seedIndex % available.length]!;
  }
  const total = weighted.reduce((sum, e) => sum + e.weight, 0);
  let pick = rngFloat * total;
  for (const entry of weighted) {
    pick -= entry.weight;
    if (pick <= 0) return entry.strategy;
  }
  return weighted[weighted.length - 1]!.strategy;
}

// ---------------------------------------------------------------------------
// Initialization dispatcher
// ---------------------------------------------------------------------------

function initializePartition(
  strategy: InitStrategy,
  program: Program,
  site: SiteContext,
  config: EngineConfig,
  rng: ReturnType<typeof makeRng>,
  initCfg: InitializationConfig,
): RectilinearPartitionGraph {
  const initConfig = {
    geometry: {
      eps: config.geometry?.eps ?? 1e-6,
      minWallLength: config.geometry?.minWallLength ?? 0.6,
      minDimension: config.geometry?.minDimension ?? 1.2,
    },
    initialization: {
      enableZoningBias: initCfg.enableZoningBias,
    },
  };
  switch (strategy) {
    case 'TREEMAP':
      return initializeWithTreemap(program, site, initConfig, rng);
    case 'BSP':
      return initializeWithBsp(program, site, initConfig, rng);
  }
}

// ---------------------------------------------------------------------------
// Cancellation helper
// ---------------------------------------------------------------------------

function isAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true;
}

// ---------------------------------------------------------------------------
// Best-deliverable selection
// ---------------------------------------------------------------------------

function pickBest(
  prev: DeliverableLayout | undefined,
  next: DeliverableLayout,
): DeliverableLayout {
  if (!prev) return next;
  // Prefer deliverable (no hard errors) over non-deliverable.
  if (prev.validation.deliverable !== next.validation.deliverable) {
    return next.validation.deliverable ? next : prev;
  }
  // Otherwise compare by score; ties broken by seed (lower seed wins) for
  // determinismo estable.
  if (next.score.total > prev.score.total) return next;
  if (next.score.total < prev.score.total) return prev;
  return next.seed < prev.seed ? next : prev;
}

function sortDeliverables(items: DeliverableLayout[]): DeliverableLayout[] {
  return [...items].sort((a, b) => {
    if (a.validation.deliverable !== b.validation.deliverable) {
      return a.validation.deliverable ? -1 : 1;
    }
    if (b.score.total !== a.score.total) return b.score.total - a.score.total;
    // Tie-breaker determinístico: seed ascendente, luego canonicalJson.
    if (a.seed !== b.seed) return a.seed - b.seed;
    return canonicalJson(a.graph).localeCompare(canonicalJson(b.graph));
  });
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/**
 * Ejecuta el pipeline completo del motor AGES sobre `program` + `site`.
 *
 * Es asíncrona por compatibilidad con la firma de la Spec §12 (que admite
 * cancelación con `AbortSignal` y permite que en el futuro se introduzcan
 * pasos asíncronos —por ejemplo, workers paralelos—). En el MVP la ejecución
 * es síncrona internamente pero la promesa siempre se resuelve.
 *
 * @returns RunResult
 *  - `ok: false, errors`: prevalidación falló.
 *  - `ok: true, partial: false, deliverables, renders`: corrida completa.
 *  - `ok: true, partial: true, bestSoFar, deliverables, renders`: cancelada.
 */
// MVP execution path is synchronous; the async signature is mandated by the
// public Spec §12 to keep cancellation/async-friendly callers compatible.
// eslint-disable-next-line @typescript-eslint/require-await
export async function runEngine(
  program: Program,
  site: SiteContext,
  config: EngineConfig,
  options?: RunOptions,
): Promise<RunResult> {
  const opt = readOptimization(config);
  const initCfg = readInitialization(config);
  const valCfg = readValidation(config);
  const weights = readScoringWeights(config);

  // -----------------------------------------------------------------------
  // PHASE 1 — PREVALIDATION
  // -----------------------------------------------------------------------
  options?.onProgress?.({
    phase: 'PREVALIDATION',
    seedIndex: 0,
    totalSeeds: opt.nSeeds,
  });

  const prevalConfig: PrevalidationConfig = {
    validation: { maxTargetAreaOverflow: valCfg.maxTargetAreaOverflow },
  };
  const prevalidation = validateInput(program, site, prevalConfig);
  if (!prevalidation.ok) {
    return { ok: false, errors: prevalidation.errors };
  }

  // -----------------------------------------------------------------------
  // PHASE 2..4 — per-seed loop: INITIALIZATION → OPTIMIZATION → CONSOLIDATION
  // -----------------------------------------------------------------------
  const seeds = generateSeeds(opt.nSeeds, opt.seedBase);
  const deliverables: DeliverableLayout[] = [];
  let bestSoFar: DeliverableLayout | undefined;
  let cancelled = false;

  for (let i = 0; i < seeds.length; i++) {
    if (isAborted(options?.signal)) {
      cancelled = true;
      break;
    }

    const seed = seeds[i]!;
    const rng = makeRng(seed);

    // -- INITIALIZATION ---------------------------------------------------
    options?.onProgress?.({
      phase: 'INITIALIZATION',
      seedIndex: i,
      totalSeeds: seeds.length,
    });

    const strategy = selectInitStrategy(initCfg, i, rng.nextFloat());
    const initial = initializePartition(strategy, program, site, config, rng, initCfg);
    if (valCfg.invariantMode !== 'OFF') {
      assertPartitionInvariants(initial, valCfg.invariantMode);
    }

    if (isAborted(options?.signal)) {
      cancelled = true;
      break;
    }

    // -- OPTIMIZATION -----------------------------------------------------
    options?.onProgress?.({
      phase: 'OPTIMIZATION',
      seedIndex: i,
      totalSeeds: seeds.length,
      step: 0,
      totalSteps: opt.nIterations,
    });

    let optimizedGraph: RectilinearPartitionGraph;
    let optimizedScore: ScoreBreakdown;

    if (opt.enabled) {
      const saResult = runSa(initial, program, config, rng, {
        maxProposalsPerStep: opt.maxProposalsPerStep,
        stagnationSteps: opt.restartOnStagnation ? opt.stagnationSteps : 0,
        restartFromBest: true,
      });
      optimizedGraph = saResult.bestGraph;
      optimizedScore = computeScore(optimizedGraph, program, weights, config);
      // Emit a progress tick after optimization ends.
      options?.onProgress?.({
        phase: 'OPTIMIZATION',
        seedIndex: i,
        totalSeeds: seeds.length,
        step: opt.nIterations,
        totalSteps: opt.nIterations,
        currentScore: saResult.finalScore,
        bestScore: saResult.bestScore,
      });
    } else {
      optimizedGraph = initial;
      optimizedScore = computeScore(optimizedGraph, program, weights, config);
    }

    if (valCfg.invariantMode !== 'OFF') {
      assertPartitionInvariants(optimizedGraph, valCfg.invariantMode);
    }

    if (isAborted(options?.signal)) {
      // Aún así guardamos lo que optimizamos como bestSoFar parcial,
      // sin consolidar aberturas (no hay aberturas todavía).
      const partial: DeliverableLayout = {
        graph: optimizedGraph,
        score: optimizedScore,
        validation: hardValidate(optimizedGraph, program, config),
        seed,
      };
      bestSoFar = pickBest(bestSoFar, partial);
      cancelled = true;
      break;
    }

    // -- CONSOLIDATION ----------------------------------------------------
    options?.onProgress?.({
      phase: 'CONSOLIDATION',
      seedIndex: i,
      totalSeeds: seeds.length,
    });

    const consolidation = consolidateOpenings(optimizedGraph, program, config);
    const finalGraph = consolidation.graph;
    const finalScore = computeScore(finalGraph, program, weights, config);
    const validation = hardValidate(finalGraph, program, config);

    const deliverable: DeliverableLayout = {
      graph: finalGraph,
      score: finalScore,
      validation,
      seed,
    };
    deliverables.push(deliverable);
    bestSoFar = pickBest(bestSoFar, deliverable);
  }

  // -----------------------------------------------------------------------
  // PHASE 5 — RENDERING (placeholder hasta Etapa 8.1)
  // -----------------------------------------------------------------------
  options?.onProgress?.({
    phase: 'RENDERING',
    seedIndex: seeds.length,
    totalSeeds: seeds.length,
  });
  const renders: RenderOutput[] = [];

  const sorted = sortDeliverables(deliverables);

  if (cancelled) {
    return {
      ok: true,
      partial: true,
      bestSoFar,
      deliverables: sorted,
      renders,
    };
  }

  return {
    ok: true,
    partial: false,
    deliverables: sorted,
    renders,
  };
}
