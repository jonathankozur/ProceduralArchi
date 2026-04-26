import type { Mutation, MutationType } from './types.js';
import { wallShift } from './wallShift.js';
import { swapRoomLabels } from './swapRoomLabels.js';
import { splitRoom } from './splitRoom.js';
import { mergeSplitLocal } from './mergeSplitLocal.js';
import { insertCorridorFace } from './insertCorridorFace.js';

export type {
  Mutation,
  MutationProposal,
  MutationType,
  RejectReason,
} from './types.js';

export {
  applyWallShift,
  proposeWallShift,
  wallShift,
} from './wallShift.js';

export {
  applySwap,
  proposeSwapLabels,
  swapRoomLabels,
} from './swapRoomLabels.js';

export {
  applySplit,
  chooseCutAxis,
  chooseNewRoomAssignment,
  isSplittable,
  proposeSplitRoom,
  sampleCutOffset,
  splitRoom,
  SplitRoomError,
} from './splitRoom.js';
export type { NewRoomAssignment, SplitAxis } from './splitRoom.js';

export {
  applyMergeSplit,
  isInteriorBetweenFaces,
  isRectangularMergeCandidate,
  mergeSplitLocal,
  MergeSplitError,
  preserveIdentityAssignment,
  proposeMergeSplitLocal,
  unionIsRectangular,
  unionOf,
} from './mergeSplitLocal.js';
export type { IdentityAssignment } from './mergeSplitLocal.js';

export {
  applyInsertCorridor,
  computeReachableFaces,
  facesUnreachableFromEntry,
  insertCorridorFace,
  InsertCorridorError,
  proposeInsertCorridorFace,
} from './insertCorridorFace.js';

export const mutationRegistry: Partial<Record<MutationType, Mutation>> = {
  WALL_SHIFT: wallShift,
  SWAP_ROOM_LABELS: swapRoomLabels,
  SPLIT_ROOM: splitRoom,
  MERGE_SPLIT_LOCAL: mergeSplitLocal,
  INSERT_CORRIDOR_FACE: insertCorridorFace,
};
