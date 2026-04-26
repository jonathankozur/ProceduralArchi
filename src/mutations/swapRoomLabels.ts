import type { RectilinearPartitionGraph, RoomFace, RoomType } from '../core/types.js';
import { cloneGraph } from '../core/graph.js';
import type { Rng } from '../core/rng.js';
import type { ConnectionPolicy } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';
import type { Mutation, MutationProposal, RejectReason } from './types.js';

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const swapRoomLabels: Mutation = {
  type: 'SWAP_ROOM_LABELS',
  propose: proposeSwapLabels,
};

export function proposeSwapLabels(
  graph: RectilinearPartitionGraph,
  rng: Rng,
  config: EngineConfig,
  policy: ConnectionPolicy,
): MutationProposal {
  void config;

  // Collect habitable faces (not CIRCULATION, not EXTERIOR_SPACE) — sorted for
  // determinism (Object.keys order is not guaranteed across engines).
  const habitable = Object.values(graph.faces)
    .filter(
      (f) =>
        f.category !== 'CIRCULATION' && f.category !== 'EXTERIOR_SPACE',
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  if (habitable.length < 2) {
    return reject('NO_CANDIDATE');
  }

  // Pick an ordered pair (indexA < indexB) uniformly at random — deterministic.
  const [faceA, faceB] = pickUniformPair(habitable, rng);

  if (!policyAllowsSwap(faceA, faceB, graph, policy)) {
    return reject('POLICY_VIOLATION');
  }

  return {
    ok: true,
    type: 'SWAP_ROOM_LABELS',
    apply: (g) => applySwap(g, faceA.id, faceB.id),
    describe: () => `SWAP faceA=${faceA.id} faceB=${faceB.id}`,
  };
}

/**
 * Swap `roomInstanceId`, `roomType`, and `category` between the two faces.
 * Geometry (boundary, walls, openings) is left completely untouched.
 */
export function applySwap(
  graph: RectilinearPartitionGraph,
  faceAId: string,
  faceBId: string,
): RectilinearPartitionGraph {
  const cloned = cloneGraph(graph);
  const faceA = cloned.faces[faceAId];
  const faceB = cloned.faces[faceBId];

  if (!faceA || !faceB) {
    throw new Error(
      `applySwap: one or both face ids not found: ${faceAId}, ${faceBId}`,
    );
  }

  // Swap semantic labels only — geometry is immutable.
  const tmpInstanceId = faceA.roomInstanceId;
  const tmpType = faceA.roomType;
  const tmpCategory = faceA.category;

  faceA.roomInstanceId = faceB.roomInstanceId;
  faceA.roomType = faceB.roomType;
  faceA.category = faceB.category;

  faceB.roomInstanceId = tmpInstanceId;
  faceB.roomType = tmpType;
  faceB.category = tmpCategory;

  return cloned;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Verify that swapping the labels of `faceA` and `faceB` does not violate any
 * hard `FORBIDDEN` connection policy for existing doors between either face and
 * its current neighbours.
 *
 * The check is conservative: for each existing DOOR opening on a wall shared
 * between a swapped face and a neighbour, we verify that the policy between
 * `newType(face)` and `neighbourType` is not FORBIDDEN.
 *
 * Spec §2.3: "policyAllowsSwap verifica para cada vecino V de faceA que la
 * política entre newTypeA y el tipo de V no sea FORBIDDEN si existe una puerta
 * entre ambos. Idem para faceB."
 */
function policyAllowsSwap(
  faceA: RoomFace,
  faceB: RoomFace,
  graph: RectilinearPartitionGraph,
  policy: ConnectionPolicy,
): boolean {
  // After swap: faceA gets faceB's type, faceB gets faceA's type.
  const newTypeA = faceB.roomType;
  const newTypeB = faceA.roomType;

  // 1. Check faceA's neighbours (excluding faceB — handled below).
  if (!checkFacePolicy(faceA, newTypeA, faceB.id, graph, policy)) return false;

  // 2. Check faceB's neighbours (excluding faceA — handled below).
  if (!checkFacePolicy(faceB, newTypeB, faceA.id, graph, policy)) return false;

  // 3. Check the shared wall between faceA and faceB themselves.
  //    After the swap both types change simultaneously, so we must verify
  //    newTypeA ↔ newTypeB across any door that connects them directly.
  if (!checkSharedWallPolicy(faceA, faceB, newTypeA, newTypeB, graph, policy)) return false;

  return true;
}

/**
 * Check the shared interior wall (if any) between faceA and faceB for a door
 * that would violate FORBIDDEN in either direction after the swap.
 */
function checkSharedWallPolicy(
  faceA: RoomFace,
  faceB: RoomFace,
  newTypeA: RoomType,
  newTypeB: RoomType,
  graph: RectilinearPartitionGraph,
  policy: ConnectionPolicy,
): boolean {
  for (const wallId of faceA.boundary) {
    const wall = graph.walls[wallId];
    if (!wall || wall.boundaryType !== 'INTERIOR') continue;

    const neighbourId =
      wall.negativeSideFaceId === faceA.id
        ? wall.positiveSideFaceId
        : wall.negativeSideFaceId;

    if (neighbourId !== faceB.id) continue;

    const hasDoor = wall.openings.some((o) => o.kind === 'DOOR');
    if (!hasDoor) continue;

    if (policy[newTypeA]?.[newTypeB] === 'FORBIDDEN') return false;
    if (policy[newTypeB]?.[newTypeA] === 'FORBIDDEN') return false;
  }
  return true;
}

/**
 * For a given face (post-swap `newType`) verify that no existing DOOR to a
 * neighbour violates FORBIDDEN. `excludeId` is the swap-partner's id: its type
 * will also change, so we handle that pair separately in the caller.
 */
function checkFacePolicy(
  face: RoomFace,
  newType: RoomType,
  partnerId: string,
  graph: RectilinearPartitionGraph,
  policy: ConnectionPolicy,
): boolean {
  for (const wallId of face.boundary) {
    const wall = graph.walls[wallId];
    if (!wall) continue;

    // Only interior walls can carry doors between rooms.
    if (wall.boundaryType !== 'INTERIOR') continue;

    // Determine the neighbour on the other side of this wall.
    const neighbourId =
      wall.negativeSideFaceId === face.id
        ? wall.positiveSideFaceId
        : wall.negativeSideFaceId;

    if (!neighbourId || neighbourId === partnerId) continue;

    const neighbour = graph.faces[neighbourId];
    if (!neighbour) continue;

    // Check only if there is at least one DOOR opening on this wall connecting
    // these two faces.
    const hasDoor = wall.openings.some((o) => o.kind === 'DOOR');
    if (!hasDoor) continue;

    // After the swap, face has newType; neighbour keeps its current type.
    const policyForPair = policy[newType]?.[neighbour.roomType];
    if (policyForPair === 'FORBIDDEN') return false;
  }
  return true;
}

/**
 * Pick two distinct elements from `arr` uniformly at random using `rng`.
 * The returned pair is [arr[i], arr[j]] with i < j (deterministic ordering).
 *
 * Requires arr.length >= 2.
 */
function pickUniformPair(arr: RoomFace[], rng: Rng): [RoomFace, RoomFace] {
  const n = arr.length;
  // Total pairs = n*(n-1)/2. Pick one index uniformly.
  const totalPairs = (n * (n - 1)) / 2;
  const pairIndex = rng.nextInt(0, totalPairs - 1);

  // Map flat pair index to (i, j) with i < j.
  let i = 0;
  let remaining = pairIndex;
  while (remaining >= n - 1 - i) {
    remaining -= n - 1 - i;
    i++;
  }
  const j = i + 1 + remaining;

  return [arr[i]!, arr[j]!];
}

function reject(reason: RejectReason): MutationProposal {
  return {
    ok: false,
    type: 'SWAP_ROOM_LABELS',
    reason,
  };
}
