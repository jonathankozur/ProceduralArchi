import type { RectilinearPartitionGraph, RoomFace } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';
import { sharedSegment, faceRect } from '../../core/geometry.js';

/**
 * Evaluates proximity and contact between pairs of rooms with adjacency constraints.
 * Cf. spec maestra §5.2.
 */
export function adjacencyFit(
  graph: RectilinearPartitionGraph,
  program: Program,
  _config: EngineConfig
): number {
  void _config;

  if (program.adjacency.length === 0) return 1.0;

  let totalScore = 0;

  for (const constraint of program.adjacency) {
    const faceA = Object.values(graph.faces).find(f => f.roomInstanceId === constraint.from);
    const faceB = Object.values(graph.faces).find(f => f.roomInstanceId === constraint.to);

    if (!faceA || !faceB) {
      // If one of the rooms is missing, we don't penalize here (might be exterior space or something)
      totalScore += 0.5; 
      continue;
    }

    const wall = sharedSegment(faceA, faceB, graph);
    const weight = constraint.weight; // [-1, 1]

    if (weight > 0) {
      // Desired adjacency
      if (wall) {
        totalScore += 1.0;
      } else {
        // Not touching: reward proximity
        const dist = getCentroidDistance(faceA, faceB, graph);
        // Normalize distance by a reasonable factor (e.g. 5.0m)
        totalScore += Math.exp(-dist / 5.0);
      }
    } else if (weight < 0) {
      // Undesired adjacency
      if (wall) {
        totalScore += 0.0;
      } else {
        // Not touching: good
        const dist = getCentroidDistance(faceA, faceB, graph);
        totalScore += (1.0 - Math.exp(-dist / 5.0));
      }
    } else {
      totalScore += 1.0; // Neutral
    }
  }

  return totalScore / program.adjacency.length;
}

function getCentroidDistance(a: RoomFace, b: RoomFace, graph: RectilinearPartitionGraph): number {
  const rA = faceRect(a, graph);
  const rB = faceRect(b, graph);
  
  const cA = { x: rA.x + rA.width / 2, y: rA.y + rA.height / 2 };
  const cB = { x: rB.x + rB.width / 2, y: rB.y + rB.height / 2 };
  
  return Math.sqrt((cA.x - cB.x) ** 2 + (cA.y - cB.y) ** 2);
}
