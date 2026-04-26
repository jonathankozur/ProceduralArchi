import type { RectilinearPartitionGraph } from '../core/types.js';
import type { Rng } from '../core/rng.js';
import type { ConnectionPolicy } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';

export type MutationType =
  | 'WALL_SHIFT'
  | 'SWAP_ROOM_LABELS'
  | 'SPLIT_ROOM'
  | 'MERGE_SPLIT_LOCAL'
  | 'INSERT_CORRIDOR_FACE'
  | 'DOOR_CANDIDATE_MOVE';

export type RejectReason =
  | 'NO_CANDIDATE'
  | 'BOUND_VIOLATION'
  | 'INVARIANT_VIOLATION'
  | 'POLICY_VIOLATION'
  | 'DEGENERATE_GEOMETRY'
  | 'UNSUPPORTED_GEOMETRY'
  | 'NOT_IMPLEMENTED_IN_VERSION';

export type MutationProposal =
  | {
      ok: true;
      type: MutationType;
      apply: (graph: RectilinearPartitionGraph) => RectilinearPartitionGraph;
      describe: () => string;
    }
  | {
      ok: false;
      type: MutationType;
      reason: RejectReason;
    };

export interface Mutation {
  type: MutationType;
  propose(
    graph: RectilinearPartitionGraph,
    rng: Rng,
    config: EngineConfig,
    policy: ConnectionPolicy,
  ): MutationProposal;
}
