/**
 * Punto de entrada del paquete `core`.
 */

export type {
  Unit,
  Point,
  Vector2,
  Rect,
  CardinalDirection,
  Orientation,
  BoundaryType,
  RoomCategory,
  RoomType,
  OpeningKind,
  WallSegment,
  RoomFace,
  Opening,
  RectilinearPartitionGraph,
} from './types.js';

export {
  emptyGraph,
  cloneGraph,
  canonicalJson,
} from './graph.js';

export {
  assertPartitionInvariants,
  InvariantError,
} from './invariants.js';

export type {
  InvariantViolation,
} from './invariants.js';

export type {
  Rng,
  RngState,
} from './rng.js';

export {
  makeRng,
} from './rng.js';

export {
  canonicalFaceId,
  canonicalWallId,
  canonicalOpeningId,
} from './ids.js';

export {
  sharedSegment,
  faceRect,
  neighborsOf,
  wallsParallelTo,
  snapToGrid,
  isExteriorWall,
  isEffectiveExteriorWall,
  wallLength,
  faceArea,
  rectangularDecomposition,
} from './geometry.js';
