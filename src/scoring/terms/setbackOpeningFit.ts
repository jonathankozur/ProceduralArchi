import type { RectilinearPartitionGraph } from '../../core/types.js';
import type { Program } from '../../model/program.js';
import type { EngineConfig } from '../index.js';

/**
 * Evaluates if rooms requiring natural light have viable exterior walls for windows.
 * Penalizes rooms that are "trapped" or only have party walls (where windows are forbidden).
 * Cf. spec maestra §5.2.
 */
export function setbackOpeningFit(
  graph: RectilinearPartitionGraph,
  program: Program,
  _config: EngineConfig
): number {
  void _config;

  const roomsRequiringLight = program.rooms.filter(r => r.requiresNaturalLight);
  if (roomsRequiringLight.length === 0) return 1.0;

  let validRooms = 0;

  for (const room of roomsRequiringLight) {
    const faces = Object.values(graph.faces).filter(f => f.roomInstanceId === room.id);
    
    let hasViableOpeningWall = false;
    for (const face of faces) {
      for (const wallId of face.boundary) {
        const wall = graph.walls[wallId];
        if (!wall) continue;

        // A wall is viable for a window if it's on an exterior boundary 
        // that is not a party wall.
        if (
          wall.boundaryType !== 'INTERIOR' && 
          wall.boundaryType !== 'PARTY_WALL'
        ) {
          hasViableOpeningWall = true;
          break;
        }
      }
      if (hasViableOpeningWall) break;
    }

    if (hasViableOpeningWall) {
      validRooms++;
    }
  }

  return validRooms / roomsRequiringLight.length;
}
