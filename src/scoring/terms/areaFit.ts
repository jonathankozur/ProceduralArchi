import type { RectilinearPartitionGraph } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { faceArea } from '../../core/geometry.js';

/**
 * Evaluates how well the rooms match their target areas and required ranges.
 * Cf. spec maestra §5.2.
 */
export function areaFit(
  graph: RectilinearPartitionGraph,
  program: Program,
  _config: EngineConfig
): number {
  void _config;

  if (program.rooms.length === 0) return 1.0;

  let totalScore = 0;
  let roomCount = 0;

  for (const room of program.rooms) {
    // Find the face corresponding to this room instance
    const face = Object.values(graph.faces).find(f => f.roomInstanceId === room.id);
    if (!face) continue;

    roomCount++;
    const actual = faceArea(face, graph);
    const { targetArea, minArea, maxArea } = room;

    let score = 0;

    if (actual >= minArea && actual <= maxArea) {
      // Within bounds: 1.0 at target, 0.5 at min/max boundaries
      if (actual === targetArea) {
        score = 1.0;
      } else if (actual < targetArea) {
        // Range [minArea, targetArea]
        const range = targetArea - minArea;
        if (range <= 0) {
          score = 1.0;
        } else {
          score = 0.5 + 0.5 * ((actual - minArea) / range);
        }
      } else {
        // Range [targetArea, maxArea]
        const range = maxArea - targetArea;
        if (range <= 0) {
          score = 1.0;
        } else {
          score = 1.0 - 0.5 * ((actual - targetArea) / range);
        }
      }
    } else if (actual < minArea) {
      // Below min: quadratic decay from 0.5
      score = 0.5 * Math.pow(actual / minArea, 2);
    } else {
      // Above max: quadratic decay from 0.5
      score = 0.5 * Math.pow(maxArea / actual, 2);
    }

    totalScore += score;
  }

  return roomCount > 0 ? totalScore / roomCount : 0.0;
}
