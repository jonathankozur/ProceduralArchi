import type { RectilinearPartitionGraph, RoomFace, WallSegment } from '../../../src/core/types.js';
import type { EngineConfig } from '../../../src/scoring/index.js';
import { makeSiteContext } from '../../../src/model/site.js';
import type { SiteContext } from '../../../src/model/site.js';

export function createMockGraph(faces: RoomFace[], walls: WallSegment[]): RectilinearPartitionGraph {
  const faceMap: Record<string, RoomFace> = {};
  faces.forEach(f => faceMap[f.id] = f);

  const wallMap: Record<string, WallSegment> = {};
  walls.forEach(w => wallMap[w.id] = w);

  return {
    faces: faceMap,
    walls: wallMap,
    entryPoint: { x: 0, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 10, height: 10 },
    unit: 'meter',
    eps: 0.01,
  };
}

export function createMockConfig(siteParams: Partial<SiteContext> = {}): EngineConfig {
  return {
    site: makeSiteContext(siteParams),
    scoring: {
      weights: {},
    },
    geometry: {
      minWallLength: 0.9,
    },
  };
}
