import type { RectilinearPartitionGraph, Point, RoomFace } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { faceRect } from '../../core/geometry.js';

function getCentroid(graph: RectilinearPartitionGraph, face: RoomFace): Point {
  const rect = faceRect(face, graph);
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function distance(p1: Point, p2: Point): number {
  return Math.sqrt((p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2);
}

/**
 * Evaluates the proximity of "wet zones" (plumbing-heavy rooms like KITCHEN and BATHROOM).
 * Compact plumbing reduces infrastructure costs.
 * Cf. spec maestra §5.2.
 */
export function plumbingCompactnessFit(
  graph: RectilinearPartitionGraph,
  _program: Program,
  _config: EngineConfig
): number {
  void _program;
  void _config;

  const wetZones = Object.values(graph.faces).filter(
    f => f.roomType === 'KITCHEN' || f.roomType === 'BATHROOM'
  );

  if (wetZones.length < 2) return 1.0;

  const centroids = wetZones.map(f => getCentroid(graph, f));
  
  let totalDist = 0;
  let pairs = 0;

  for (let i = 0; i < centroids.length; i++) {
    for (let j = i + 1; j < centroids.length; j++) {
      totalDist += distance(centroids[i]!, centroids[j]!);
      pairs++;
    }
  }

  const avgDist = totalDist / pairs;

  // Heuristic: 
  // - 0m to 3m distance: excellent (1.0)
  // - 15m distance: poor (near 0)
  // Decay formula: 1.0 / (1.0 + max(0, avgDist - 3) / 5)
  const score = 1.0 / (1.0 + Math.max(0, avgDist - 3) / 5);

  return score;
}
