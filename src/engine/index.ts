/**
 * Punto de entrada del paquete `engine`.
 *
 * Re-exporta el orquestador principal `runEngine` y los tipos públicos del
 * pipeline (RunOptions, RunProgress, RunResult, DeliverableLayout, ...).
 */

export { runEngine } from './runEngine.js';
export type {
  RunOptions,
  RunProgress,
  RunResult,
  RunPhase,
  DeliverableLayout,
  RenderOutput,
} from './runEngine.js';
