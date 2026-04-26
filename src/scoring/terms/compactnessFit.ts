import type { RectilinearPartitionGraph } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { faceArea, isEffectiveExteriorWall, wallLength } from '../../core/geometry.js';

/**
 * Evaluates the geometric compactness of the overall building footprint.
 * Compares the perimeter/area ratio to that of an ideal square.
 * Cf. spec maestra §5.2.
 */
export function compactnessFit(
  graph: RectilinearPartitionGraph,
  _program: Program,
  _config: EngineConfig
): number {
  void _program;
  void _config;

  let totalArea = 0;
  for (const face of Object.values(graph.faces)) {
    if (face.category !== 'EXTERIOR_SPACE') {
      totalArea += faceArea(face, graph);
    }
  }

  if (totalArea <= 0) return 0.0;

  let totalPerimeter = 0;
  for (const wall of Object.values(graph.walls)) {
    if (isEffectiveExteriorWall(wall, graph)) {
      totalPerimeter += wallLength(wall);
    }
  }

  if (totalPerimeter <= 0) return 0.0;

  // For a square: P = 4 * sqrt(A)
  // Score = (Ideal Perimeter) / (Actual Perimeter)
  const idealPerimeter = 4 * Math.sqrt(totalArea);
  const score = idealPerimeter / totalPerimeter;

  // Clamp to [0, 1] just in case of precision errors, though theoretically it shouldn't exceed 1 for rectilinear.
  return Math.max(0, Math.min(1.0, score));
}
