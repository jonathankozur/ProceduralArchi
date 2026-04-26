/**
 * Public entrypoint of the AGES Engine package.
 */

export { runEngine } from './engine/index.js';
export type {
  RunOptions,
  RunProgress,
  RunResult,
  RunPhase,
  DeliverableLayout,
  RenderOutput,
} from './engine/index.js';

export { renderSvgTechnical } from './render/svgTechnical.js';
export type { SvgRenderOptions } from './render/svgTechnical.js';
