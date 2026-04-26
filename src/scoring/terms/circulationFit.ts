import type { RectilinearPartitionGraph, Point, Rect } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { neighborsOf, faceRect } from '../../core/geometry.js';

function isPointInsideRect(p: Point, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/**
 * Evaluates the connectivity of the layout starting from the entry point.
 * Penalizes rooms that are unreachable from the entrance.
 * Cf. spec maestra §5.2.
 */
export function circulationFit(
  graph: RectilinearPartitionGraph,
  _program: Program,
  config: EngineConfig
): number {
  const site = config.site;
  if (!site) return 1.0;

  // 1. Identify all internal habitable faces
  const internalFaces = Object.values(graph.faces).filter(f => f.category !== 'EXTERIOR_SPACE');
  if (internalFaces.length === 0) return 1.0;

  // 2. Find the "entry face" (the one containing the site's entryPoint)
  const entryFace = internalFaces.find(f => {
    const rect = faceRect(f, graph);
    return isPointInsideRect(site.entryPoint, rect);
  });

  // If entryPoint doesn't land on any internal face, we check for faces adjacent to the exterior 
  // that are close to the entry point. But for the MVP, let's be strict: 
  // the entry point must be inside the house or the score is 0.
  if (!entryFace) return 0.0;

  // 3. BFS to find all reachable internal faces
  const reachable = new Set<string>();
  const queue = [entryFace.id];
  reachable.add(entryFace.id);

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const currentFace = graph.faces[currentId];
    if (!currentFace) continue;

    const neighbors = neighborsOf(currentFace, graph);

    for (const neighbor of neighbors) {
      if (neighbor.category !== 'EXTERIOR_SPACE' && !reachable.has(neighbor.id)) {
        reachable.add(neighbor.id);
        queue.push(neighbor.id);
      }
    }
  }

  // 4. Return the fraction of internal faces that are reachable
  return reachable.size / internalFaces.length;
}
