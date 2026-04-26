import type { RectilinearPartitionGraph } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { neighborsOf } from '../../core/geometry.js';

/**
 * Evaluates if connections between rooms follow the connection policy.
 * Cf. spec maestra §5.2.
 */
export function connectionFit(
  graph: RectilinearPartitionGraph,
  program: Program,
  _config: EngineConfig
): number {
  void _config;

  const policy = program.connectionPolicy;
  const hardConstraints = program.adjacency.filter(a => a.hard === 'MUST_CONNECT');
  
  let scoreSum = 0;
  let count = 0;

  // 1. Check MUST_CONNECT hard constraints
  for (const constraint of hardConstraints) {
    const faceA = Object.values(graph.faces).find(f => f.roomInstanceId === constraint.from);
    const faceB = Object.values(graph.faces).find(f => f.roomInstanceId === constraint.to);
    
    if (!faceA || !faceB) {
      scoreSum += 0;
    } else {
      const areNeighbors = neighborsOf(faceA, graph).some(n => n.id === faceB.id);
      scoreSum += areNeighbors ? 1.0 : 0.0;
    }
    count++;
  }

  // 2. Check general connection policy for all adjacent rooms
  const processedPairs = new Set<string>();
  for (const face of Object.values(graph.faces)) {
    if (face.category === 'EXTERIOR_SPACE') continue;
    
    const neighbors = neighborsOf(face, graph);
    for (const neighbor of neighbors) {
      if (neighbor.category === 'EXTERIOR_SPACE') continue;
      
      const pairId = [face.id, neighbor.id].sort().join('-');
      if (processedPairs.has(pairId)) continue;
      processedPairs.add(pairId);

      const typeA = face.roomType;
      const typeB = neighbor.roomType;
      
      const policyVal = policy[typeA]?.[typeB] ?? policy[typeB]?.[typeA] ?? 'ALLOWED';

      if (policyVal === 'FORBIDDEN') {
        scoreSum += 0.0;
        count++;
      } else if (policyVal === 'ENCOURAGED') {
        scoreSum += 1.0;
        count++;
      }
      // 'ALLOWED' is neutral, we don't necessarily add it to the average 
      // unless we want to reward the absence of FORBIDDEN connections.
    }
  }

  return count > 0 ? scoreSum / count : 1.0;
}
