import type { RectilinearPartitionGraph } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { wallLength } from '../../core/geometry.js';

/**
 * Evaluates if internal shared walls are long enough to host a standard door.
 * Shared walls shorter than a certain threshold (e.g., 0.9m) are penalized.
 * Cf. spec maestra §5.2.
 */
export function doorViabilityFit(
  graph: RectilinearPartitionGraph,
  program: Program,
  config: EngineConfig
): number {
  const minDoorWidth = config.geometry?.minWallLength ?? 0.9;
  const policy = program.connectionPolicy;

  const internalWalls = Object.values(graph.walls).filter(
    (wall) => wall.boundaryType === 'INTERIOR' && wall.negativeSideFaceId && wall.positiveSideFaceId,
  );

  if (internalWalls.length === 0) return 1.0;

  let viableCount = 0;
  let potentialCount = 0;

  for (const wall of internalWalls) {
    const negativeSideFaceId = wall.negativeSideFaceId;
    const positiveSideFaceId = wall.positiveSideFaceId;
    if (!negativeSideFaceId || !positiveSideFaceId) continue;

    const faceA = graph.faces[negativeSideFaceId];
    const faceB = graph.faces[positiveSideFaceId];
    if (!faceA || !faceB) continue;
    if (faceA.category === 'EXTERIOR_SPACE' || faceB.category === 'EXTERIOR_SPACE') continue;
    
    const p = policy[faceA.roomType]?.[faceB.roomType] ?? 
               policy[faceB.roomType]?.[faceA.roomType] ?? 'ALLOWED';

    // Only count if a door is possible/encouraged
    if (p !== 'FORBIDDEN') {
      potentialCount++;
      if (wallLength(wall) >= minDoorWidth) {
        viableCount++;
      }
    }
  }

  return potentialCount > 0 ? viableCount / potentialCount : 1.0;
}
