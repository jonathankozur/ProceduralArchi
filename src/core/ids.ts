import type { RectilinearPartitionGraph } from './types.js';

function getNextId(prefix: string, ids: string[]): string {
  let max = 0;
  for (const id of ids) {
    if (id.startsWith(prefix + '-')) {
      const num = parseInt(id.slice(prefix.length + 1), 10);
      if (!isNaN(num) && num > max) {
        max = num;
      }
    }
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

export function canonicalFaceId(graph: RectilinearPartitionGraph): string {
  return getNextId('face', Object.keys(graph.faces));
}

export function canonicalWallId(graph: RectilinearPartitionGraph): string {
  return getNextId('wall', Object.keys(graph.walls));
}

export function canonicalOpeningId(graph: RectilinearPartitionGraph): string {
  const openingIds = Object.values(graph.walls).flatMap(w => w.openings.map(o => o.id));
  return getNextId('opening', openingIds);
}
