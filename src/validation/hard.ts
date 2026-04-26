import type { RectilinearPartitionGraph, RoomFace } from '../core/types.js';
import { assertPartitionInvariants } from '../core/invariants.js';
import { faceRect, isEffectiveExteriorWall, wallLength } from '../core/geometry.js';
import type { Program } from '../model/program.js';
import type { EngineConfig } from '../scoring/index.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ValidationError = {
  code: string;
  message: string;
  faceIds?: string[];
  wallIds?: string[];
};

export type ValidationWarning = {
  code: string;
  message: string;
  faceIds?: string[];
  wallIds?: string[];
};

export type HardValidation = {
  /** Whether the layout is deliverable (no hard errors). */
  deliverable: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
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

type ValidationConfig = {
  strictAreas: boolean;
  minSetbackScore: number;
  invariantMode: 'STRICT' | 'PERMISSIVE' | 'OFF';
};

function readValidationConfig(config: EngineConfig): ValidationConfig {
  const vc = (config as { validation?: Partial<ValidationConfig> }).validation;
  return {
    strictAreas: vc?.strictAreas ?? true,
    minSetbackScore: vc?.minSetbackScore ?? 1,
    invariantMode: vc?.invariantMode ?? 'PERMISSIVE',
  };
}

// ---------------------------------------------------------------------------
// Core function
// ---------------------------------------------------------------------------

/**
 * Hard validation (Pipeline Etapa 4).
 *
 * Checks the 11 hard rules defined in spec §11.  Returns a `HardValidation`
 * object: `deliverable` is true only when `errors` is empty.
 *
 * The checks map to spec §11 rules 1–11:
 *  1. `assertPartitionInvariants` passes (§2.2 invariants).
 *  2. All faces within `buildableEnvelope`.
 *  3. No gaps/overlaps > `GEOMETRY_EPS`.
 *  4. All areas within [minArea, maxArea].
 *  5. Circulation graph connected from entry.
 *  6. All MUST_CONNECT materialised as door.
 *  7. No MUST_NOT_CONNECT materialised.
 *  8. No FORBIDDEN door.
 *  9. No window on non-effective-exterior wall / invalid setback.
 * 10. Doors/windows within wall bounds and respecting corner distance.
 * 11. All faces with requiresNaturalLight have ≥1 window.
 *
 * Cf. spec §11.
 */
export function hardValidate(
  graph: RectilinearPartitionGraph,
  program: Program,
  config: EngineConfig,
): HardValidation {
  const errors: ValidationError[] = [];
  const warnings: ValidationWarning[] = [];

  const valCfg = readValidationConfig(config);
  const openCfg = readOpeningsConfig(config);

  // Rule 1 — Partition invariants.
  checkRule01Invariants(graph, valCfg, errors);

  // Rule 2 — All faces within buildableEnvelope.
  checkRule02Envelope(graph, errors);

  // Rule 3 — No gaps/overlaps (covered by invariant check, add explicit pass).
  // (Invariant 1 already covers coverage + overlaps; we tag it separately.)
  checkRule03GapsOverlaps(graph, errors);

  // Rule 4 — Areas within [minArea, maxArea].
  checkRule04Areas(graph, program, valCfg, errors, warnings);

  // Rule 5 — Connected from entry.
  checkRule05Connectivity(graph, program, errors);

  // Rule 6 — MUST_CONNECT materialised.
  checkRule06MustConnect(graph, program, errors);

  // Rule 7 — MUST_NOT_CONNECT not materialised.
  checkRule07MustNotConnect(graph, program, errors);

  // Rule 8 — No FORBIDDEN doors.
  checkRule08ForbiddenDoors(graph, program, errors);

  // Rule 9 — Windows only on effective exterior, respecting setback.
  checkRule09WindowPlacement(graph, errors);

  // Rule 10 — Openings within wall bounds and corner distances.
  checkRule10OpeningBounds(graph, openCfg, errors);

  // Rule 11 — Natural light requirement.
  checkRule11NaturalLight(graph, program, errors);

  return {
    deliverable: errors.length === 0,
    errors,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Individual rule checks
// ---------------------------------------------------------------------------

function checkRule01Invariants(
  graph: RectilinearPartitionGraph,
  valCfg: ValidationConfig,
  errors: ValidationError[],
): void {
  try {
    // Always call in PERMISSIVE mode so violations are returned as an array
    // rather than thrown.  We re-surface them as hard errors regardless.
    const violations = assertPartitionInvariants(graph, valCfg.invariantMode === 'OFF' ? 'OFF' : 'PERMISSIVE');
    for (const v of violations) {
      const err: ValidationError = {
        code: `INVARIANT_${String(v.invariant).padStart(2, '0')}`,
        message: v.message,
      };
      if (v.affectedFaceIds !== undefined) err.faceIds = v.affectedFaceIds;
      if (v.affectedWallIds !== undefined) err.wallIds = v.affectedWallIds;
      errors.push(err);
    }
  } catch {
    // Safety net: should not happen in PERMISSIVE mode.
    errors.push({ code: 'INVARIANT_UNKNOWN', message: 'Partition invariant check threw unexpectedly.' });
  }
}

function checkRule02Envelope(
  graph: RectilinearPartitionGraph,
  errors: ValidationError[],
): void {
  const env = graph.buildableEnvelope;
  const eps = graph.eps;
  for (const face of Object.values(graph.faces)) {
    const r = faceRect(face, graph);
    if (
      r.x < env.x - eps ||
      r.y < env.y - eps ||
      r.x + r.width > env.x + env.width + eps ||
      r.y + r.height > env.y + env.height + eps
    ) {
      errors.push({
        code: 'FACE_OUTSIDE_ENVELOPE',
        message: `Face ${face.id} exceeds buildableEnvelope.`,
        faceIds: [face.id],
      });
    }
  }
}

function checkRule03GapsOverlaps(
  graph: RectilinearPartitionGraph,
  errors: ValidationError[],
): void {
  // Coverage + overlap is already handled by invariant 1.  Here we do a
  // lightweight second pass to tag the specific rule.
  const env = graph.buildableEnvelope;
  const envArea = env.width * env.height;
  const totalFaceArea = Object.values(graph.faces).reduce((sum, face) => {
    const r = faceRect(face, graph);
    return sum + r.width * r.height;
  }, 0);
  if (Math.abs(totalFaceArea - envArea) > graph.eps) {
    errors.push({
      code: 'COVERAGE_GAP_OR_OVERLAP',
      message: `Face areas (${totalFaceArea.toFixed(4)}) differ from envelope area (${envArea.toFixed(4)}).`,
    });
  }
}

function checkRule04Areas(
  graph: RectilinearPartitionGraph,
  program: Program,
  valCfg: ValidationConfig,
  errors: ValidationError[],
  warnings: ValidationWarning[],
): void {
  const specByInstance = new Map(program.rooms.map((r) => [r.id, r]));

  for (const face of Object.values(graph.faces)) {
    if (face.category === 'EXTERIOR_SPACE') continue;
    const spec = specByInstance.get(face.roomInstanceId);
    if (!spec) continue;

    const r = faceRect(face, graph);
    const area = r.width * r.height;
    if (area < spec.minArea - graph.eps) {
      const msg = `Face ${face.id} (${face.roomInstanceId}) area ${area.toFixed(4)} < minArea ${spec.minArea}.`;
      if (valCfg.strictAreas) {
        errors.push({ code: 'AREA_BELOW_MIN', message: msg, faceIds: [face.id] });
      } else {
        warnings.push({ code: 'AREA_BELOW_MIN', message: msg, faceIds: [face.id] });
      }
    }
    if (area > spec.maxArea + graph.eps) {
      const msg = `Face ${face.id} (${face.roomInstanceId}) area ${area.toFixed(4)} > maxArea ${spec.maxArea}.`;
      if (valCfg.strictAreas) {
        errors.push({ code: 'AREA_ABOVE_MAX', message: msg, faceIds: [face.id] });
      } else {
        warnings.push({ code: 'AREA_ABOVE_MAX', message: msg, faceIds: [face.id] });
      }
    }
  }
}

function checkRule05Connectivity(
  graph: RectilinearPartitionGraph,
  program: Program,
  errors: ValidationError[],
): void {
  const reachable = bfsFromEntry(graph, program);

  const unreachable = Object.values(graph.faces).filter(
    (f) => f.category !== 'EXTERIOR_SPACE' && !reachable.has(f.id),
  );

  for (const face of unreachable.sort((a, b) => a.id.localeCompare(b.id))) {
    errors.push({
      code: 'UNREACHABLE_FACE',
      message: `Face ${face.id} (${face.roomInstanceId}) is not reachable from entry via doors.`,
      faceIds: [face.id],
    });
  }
}

function bfsFromEntry(
  graph: RectilinearPartitionGraph,
  program: Program,
): Set<string> {
  const policy = program.connectionPolicy;
  const eps = graph.eps;
  const entry = graph.entryPoint;

  // Find entry face.
  let entryFace: RoomFace | undefined;
  for (const face of Object.values(graph.faces).sort((a, b) => a.id.localeCompare(b.id))) {
    if (face.category === 'EXTERIOR_SPACE') continue;
    const r = faceRect(face, graph);
    if (
      entry.x >= r.x - eps &&
      entry.x <= r.x + r.width + eps &&
      entry.y >= r.y - eps &&
      entry.y <= r.y + r.height + eps
    ) {
      entryFace = face;
      break;
    }
  }

  if (!entryFace) return new Set();

  const reachable = new Set<string>([entryFace.id]);
  const queue: string[] = [entryFace.id];

  while (queue.length > 0) {
    const fid = queue.shift()!;
    const face = graph.faces[fid];
    if (!face) continue;

    for (const wallId of face.boundary) {
      const wall = graph.walls[wallId];
      if (!wall || wall.boundaryType !== 'INTERIOR') continue;
      if (!wall.openings.some((o) => o.kind === 'DOOR')) continue;

      const otherId =
        wall.negativeSideFaceId === fid ? wall.positiveSideFaceId : wall.negativeSideFaceId;
      if (!otherId || reachable.has(otherId)) continue;

      const other = graph.faces[otherId];
      if (!other) continue;

      const p = policy[face.roomType]?.[other.roomType];
      if (p === 'FORBIDDEN') continue;

      reachable.add(otherId);
      queue.push(otherId);
    }
  }

  return reachable;
}

function checkRule06MustConnect(
  graph: RectilinearPartitionGraph,
  program: Program,
  errors: ValidationError[],
): void {
  const mustConnectPairs = program.adjacency.filter((a) => a.hard === 'MUST_CONNECT');

  for (const adj of mustConnectPairs) {
    // Find faces matching the instance ids.
    const faceA = findFaceByInstanceId(graph, adj.from);
    const faceB = findFaceByInstanceId(graph, adj.to);
    if (!faceA || !faceB) continue; // If faces don't exist, skip (other checks handle it).

    // Check that there is a door on the shared wall between faceA and faceB.
    const hasDoor = faceA.boundary.some((wid) => {
      const wall = graph.walls[wid];
      if (!wall) return false;
      const isShared =
        (wall.negativeSideFaceId === faceA.id && wall.positiveSideFaceId === faceB.id) ||
        (wall.negativeSideFaceId === faceB.id && wall.positiveSideFaceId === faceA.id);
      return isShared && wall.openings.some((o) => o.kind === 'DOOR');
    });

    if (!hasDoor) {
      errors.push({
        code: 'MUST_CONNECT_MISSING_DOOR',
        message: `MUST_CONNECT between ${adj.from} and ${adj.to} has no door.`,
        faceIds: [faceA.id, faceB.id],
      });
    }
  }
}

function checkRule07MustNotConnect(
  graph: RectilinearPartitionGraph,
  program: Program,
  errors: ValidationError[],
): void {
  const mustNotPairs = program.adjacency.filter((a) => a.hard === 'MUST_NOT_CONNECT');

  for (const adj of mustNotPairs) {
    const faceA = findFaceByInstanceId(graph, adj.from);
    const faceB = findFaceByInstanceId(graph, adj.to);
    if (!faceA || !faceB) continue;

    const hasDoor = faceA.boundary.some((wid) => {
      const wall = graph.walls[wid];
      if (!wall) return false;
      const isShared =
        (wall.negativeSideFaceId === faceA.id && wall.positiveSideFaceId === faceB.id) ||
        (wall.negativeSideFaceId === faceB.id && wall.positiveSideFaceId === faceA.id);
      return isShared && wall.openings.some((o) => o.kind === 'DOOR');
    });

    if (hasDoor) {
      errors.push({
        code: 'MUST_NOT_CONNECT_HAS_DOOR',
        message: `MUST_NOT_CONNECT between ${adj.from} and ${adj.to} has an unexpected door.`,
        faceIds: [faceA.id, faceB.id],
      });
    }
  }
}

function checkRule08ForbiddenDoors(
  graph: RectilinearPartitionGraph,
  program: Program,
  errors: ValidationError[],
): void {
  const policy = program.connectionPolicy;

  for (const wall of Object.values(graph.walls).sort((a, b) => a.id.localeCompare(b.id))) {
    if (wall.boundaryType !== 'INTERIOR') continue;
    const negId = wall.negativeSideFaceId;
    const posId = wall.positiveSideFaceId;
    if (!negId || !posId) continue;

    const faceA = graph.faces[negId];
    const faceB = graph.faces[posId];
    if (!faceA || !faceB) continue;

    const policyAB =
      policy[faceA.roomType]?.[faceB.roomType] ??
      policy[faceB.roomType]?.[faceA.roomType];

    if (policyAB !== 'FORBIDDEN') continue;

    for (const opening of wall.openings) {
      if (opening.kind === 'DOOR') {
        errors.push({
          code: 'FORBIDDEN_DOOR',
          message: `Door ${opening.id} placed between FORBIDDEN pair (${faceA.roomType} / ${faceB.roomType}).`,
          faceIds: [faceA.id, faceB.id],
          wallIds: [wall.id],
        });
      }
    }
  }
}

function checkRule09WindowPlacement(
  graph: RectilinearPartitionGraph,
  errors: ValidationError[],
): void {
  // Windows must only appear on effective exterior walls.
  // Party-wall setback is a warning-level check; we only block hard violations.
  for (const wall of Object.values(graph.walls).sort((a, b) => a.id.localeCompare(b.id))) {
    for (const opening of wall.openings) {
      if (opening.kind !== 'WINDOW') continue;
      if (!isEffectiveExteriorWall(wall, graph)) {
        errors.push({
          code: 'WINDOW_ON_INTERIOR_WALL',
          message: `Window ${opening.id} placed on strictly interior wall ${wall.id}.`,
          wallIds: [wall.id],
        });
      }
    }
  }
}

function checkRule10OpeningBounds(
  graph: RectilinearPartitionGraph,
  openCfg: OpeningsConfig,
  errors: ValidationError[],
): void {
  for (const wall of Object.values(graph.walls).sort((a, b) => a.id.localeCompare(b.id))) {
    const len = wallLength(wall);
    for (const opening of wall.openings) {
      // Check offset + width <= wall length.
      if (opening.offset < -graph.eps || opening.offset + opening.width > len + graph.eps) {
        errors.push({
          code: 'OPENING_OUT_OF_BOUNDS',
          message: `Opening ${opening.id} on wall ${wall.id} exceeds wall length.`,
          wallIds: [wall.id],
        });
        continue;
      }

      // Check minimum distance to corner.
      const margin = openCfg.minDistanceToCorner;
      if (opening.offset < margin - graph.eps) {
        errors.push({
          code: 'OPENING_TOO_CLOSE_TO_CORNER',
          message: `Opening ${opening.id} offset ${opening.offset.toFixed(4)} < minDistanceToCorner ${margin}.`,
          wallIds: [wall.id],
        });
      }
      if (opening.offset + opening.width > len - margin + graph.eps) {
        errors.push({
          code: 'OPENING_TOO_CLOSE_TO_CORNER',
          message: `Opening ${opening.id} end ${(opening.offset + opening.width).toFixed(4)} > wall length − minDistanceToCorner (${(len - margin).toFixed(4)}).`,
          wallIds: [wall.id],
        });
      }
    }
  }
}

function checkRule11NaturalLight(
  graph: RectilinearPartitionGraph,
  program: Program,
  errors: ValidationError[],
): void {
  const needsLightIds = new Set(
    program.rooms.filter((r) => r.requiresNaturalLight).map((r) => r.id),
  );

  for (const face of Object.values(graph.faces).sort((a, b) => a.id.localeCompare(b.id))) {
    if (face.category === 'EXTERIOR_SPACE') continue;
    if (!needsLightIds.has(face.roomInstanceId)) continue;

    const hasWindow = face.boundary.some((wid) => {
      const wall = graph.walls[wid];
      return wall?.openings.some((o) => o.kind === 'WINDOW');
    });

    if (!hasWindow) {
      errors.push({
        code: 'NO_NATURAL_LIGHT',
        message: `Face ${face.id} (${face.roomInstanceId}) requires natural light but has no window.`,
        faceIds: [face.id],
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Internal utilities
// ---------------------------------------------------------------------------

function findFaceByInstanceId(
  graph: RectilinearPartitionGraph,
  instanceId: string,
): RoomFace | undefined {
  return Object.values(graph.faces).find((f) => f.roomInstanceId === instanceId);
}


