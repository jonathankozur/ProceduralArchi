import type { Opening, RectilinearPartitionGraph, RoomFace, WallSegment } from '../core/types.js';
import { cloneGraph } from '../core/graph.js';
import { isEffectiveExteriorWall, wallLength } from '../core/geometry.js';
import { canonicalOpeningId } from '../core/ids.js';
import type { Program } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type OpeningConsolidationResult = {
  graph: RectilinearPartitionGraph;
  placedDoors: number;
  placedWindows: number;
};

// ---------------------------------------------------------------------------
// Config helpers
// ---------------------------------------------------------------------------

type OpeningsConfig = {
  doorWidth: number;
  windowMinWidth: number;
  minDistanceToCorner: number;
};

function readOpeningsConfig(config: EngineConfig): OpeningsConfig {
  const oc = (config as { openings?: Partial<OpeningsConfig> }).openings;
  return {
    doorWidth: oc?.doorWidth ?? 0.9,
    windowMinWidth: oc?.windowMinWidth ?? 0.8,
    minDistanceToCorner: oc?.minDistanceToCorner ?? 0.25,
  };
}

// ---------------------------------------------------------------------------
// Core function
// ---------------------------------------------------------------------------

/**
 * Consolidation stage (Pipeline Etapa 3).
 *
 * After SA has produced a stable layout, this function:
 *  1. Places one door per pair of adjacent faces whose connection policy is
 *     ALLOWED or ENCOURAGED, centred on the shared interior wall respecting
 *     `minDistanceToCorner`.  MUST_CONNECT pairs always get a door.
 *  2. Places one window per face that has `requiresNaturalLight`, on the first
 *     effective-exterior wall wide enough to host a window.
 *
 * Returns a cloned graph with all openings added.  The original is untouched.
 *
 * Cf. spec §4 Etapa 3, §10.
 */
export function consolidateOpenings(
  graph: RectilinearPartitionGraph,
  program: Program,
  config: EngineConfig,
): OpeningConsolidationResult {
  const working = cloneGraph(graph);
  const cfg = readOpeningsConfig(config);
  const policy = program.connectionPolicy;

  let placedDoors = 0;
  let placedWindows = 0;

  // ---- 1. Doors on interior walls ----------------------------------------

  // Track which wall<->pair combos already got a door to avoid duplicates.
  const dooredWalls = new Set<string>();

  // We iterate walls in deterministic sorted order.
  const sortedWalls = Object.values(working.walls).sort((a, b) =>
    a.id.localeCompare(b.id),
  );

  for (const wall of sortedWalls) {
    if (wall.boundaryType !== 'INTERIOR') continue;

    const negId = wall.negativeSideFaceId;
    const posId = wall.positiveSideFaceId;
    if (!negId || !posId) continue;

    const faceA = working.faces[negId];
    const faceB = working.faces[posId];
    if (!faceA || !faceB) continue;

    // Skip exterior-space faces — they don't receive doors.
    if (faceA.category === 'EXTERIOR_SPACE' || faceB.category === 'EXTERIOR_SPACE') continue;

    if (dooredWalls.has(wall.id)) continue;

    const policyAB =
      policy[faceA.roomType]?.[faceB.roomType] ??
      policy[faceB.roomType]?.[faceA.roomType];

    // FORBIDDEN → no door.
    if (policyAB === 'FORBIDDEN') continue;

    // Check MUST_CONNECT hard constraint.
    const mustConnect = program.adjacency.some(
      (adj) =>
        adj.hard === 'MUST_CONNECT' &&
        ((adj.from === faceA.roomInstanceId && adj.to === faceB.roomInstanceId) ||
          (adj.from === faceB.roomInstanceId && adj.to === faceA.roomInstanceId)),
    );

    // For regular ALLOWED/ENCOURAGED or MUST_CONNECT, place a door.
    const shouldPlace = mustConnect || policyAB === 'ALLOWED' || policyAB === 'ENCOURAGED';
    if (!shouldPlace) continue;

    const len = wallLength(wall);
    if (!canHostDoor(len, cfg.doorWidth, cfg.minDistanceToCorner)) continue;

    const door = makeCenteredDoor(working, wall, cfg.doorWidth, [faceA.id, faceB.id]);
    wall.openings.push(door);
    dooredWalls.add(wall.id);
    placedDoors++;
  }

  // ---- 2. Windows on effective-exterior walls -----------------------------

  // For each face that requires natural light and hasn't got a window yet,
  // find the first effective-exterior wall wide enough.
  const facesNeedingLight = computeFacesNeedingLight(working, program);

  for (const faceId of facesNeedingLight) {
    const face = working.faces[faceId];
    if (!face) continue;

    // Check if already has a window (could come from prior state).
    const alreadyHasWindow = face.boundary.some((wid) => {
      const w = working.walls[wid];
      return w?.openings.some((o) => o.kind === 'WINDOW');
    });
    if (alreadyHasWindow) continue;

    // Find effective-exterior walls belonging to this face, sorted
    // deterministically.
    const exteriorWalls = face.boundary
      .map((wid) => working.walls[wid])
      .filter((w): w is WallSegment => w !== undefined && isEffectiveExteriorWall(w, working))
      .sort((a, b) => a.id.localeCompare(b.id));

    for (const wall of exteriorWalls) {
      const len = wallLength(wall);
      if (!canHostWindow(len, cfg.windowMinWidth, cfg.minDistanceToCorner)) continue;

      const window = makeCenteredWindow(working, wall, cfg.windowMinWidth);
      wall.openings.push(window);
      placedWindows++;
      break; // One window per face is enough.
    }
  }

  return { graph: working, placedDoors, placedWindows };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function canHostDoor(wallLen: number, doorWidth: number, margin: number): boolean {
  return wallLen >= doorWidth + 2 * margin;
}

function canHostWindow(wallLen: number, windowWidth: number, margin: number): boolean {
  return wallLen >= windowWidth + 2 * margin;
}

function makeCenteredDoor(
  graph: RectilinearPartitionGraph,
  wall: WallSegment,
  doorWidth: number,
  connects: [string, string],
): Opening {
  const len = wallLength(wall);
  const offset = (len - doorWidth) / 2;
  return {
    id: canonicalOpeningId(graph),
    kind: 'DOOR',
    wallSegmentId: wall.id,
    offset,
    width: doorWidth,
    connects: [...connects] as [string, string],
  };
}

function makeCenteredWindow(
  graph: RectilinearPartitionGraph,
  wall: WallSegment,
  windowWidth: number,
): Opening {
  const len = wallLength(wall);
  const offset = (len - windowWidth) / 2;
  return {
    id: canonicalOpeningId(graph),
    kind: 'WINDOW',
    wallSegmentId: wall.id,
    offset,
    width: windowWidth,
  };
}

/**
 * Returns the face ids of faces whose roomInstanceId maps to a RoomInstance
 * with `requiresNaturalLight: true`, in deterministic order.
 */
function computeFacesNeedingLight(
  graph: RectilinearPartitionGraph,
  program: Program,
): string[] {
  const needsLightIds = new Set(
    program.rooms
      .filter((r) => r.requiresNaturalLight)
      .map((r) => r.id),
  );

  return Object.values(graph.faces)
    .filter((f) => needsLightIds.has(f.roomInstanceId) && f.category !== 'EXTERIOR_SPACE')
    .map((f) => f.id)
    .sort();
}

// ---------------------------------------------------------------------------
// Re-export helpers used in hard validation
// ---------------------------------------------------------------------------

/**
 * Returns all faces that require natural light but currently have no window
 * on any effective-exterior wall.
 */
export function facesLackingNaturalLight(
  graph: RectilinearPartitionGraph,
  program: Program,
): RoomFace[] {
  const needsLightIds = new Set(
    program.rooms
      .filter((r) => r.requiresNaturalLight)
      .map((r) => r.id),
  );

  return Object.values(graph.faces)
    .filter((face) => {
      if (!needsLightIds.has(face.roomInstanceId)) return false;
      if (face.category === 'EXTERIOR_SPACE') return false;
      return !face.boundary.some((wid) => {
        const w = graph.walls[wid];
        return w?.openings.some((o) => o.kind === 'WINDOW');
      });
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}
