import type { RectilinearPartitionGraph } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { faceRect } from '../../core/geometry.js';

/**
 * Evaluates how well the rooms match their required aspect ratios.
 * Cf. spec maestra §5.2.
 */
export function aspectFit(
  graph: RectilinearPartitionGraph,
  program: Program,
  _config: EngineConfig
): number {
  void _config;

  if (program.rooms.length === 0) return 1.0;

  let totalScore = 0;
  let roomCount = 0;

  for (const room of program.rooms) {
    const face = Object.values(graph.faces).find(f => f.roomInstanceId === room.id);
    if (!face) continue;

    roomCount++;
    const rect = faceRect(face, graph);
    const minDim = Math.min(rect.width, rect.height);
    const maxDim = Math.max(rect.width, rect.height);
    
    // Safety check for degenerate rectangles
    if (minDim <= 0) {
      totalScore += 0;
      continue;
    }

    const actualAspect = maxDim / minDim;
    const { min, max } = room.aspectRatio;

    let score = 0;
    if (actualAspect >= min && actualAspect <= max) {
      score = 1.0;
    } else if (actualAspect < min) {
      // Too square (if min > 1.0)
      score = Math.pow(actualAspect / min, 2);
    } else {
      // Too elongated
      score = Math.pow(max / actualAspect, 2);
    }

    totalScore += score;
  }

  return roomCount > 0 ? totalScore / roomCount : 0.0;
}
