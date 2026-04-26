import type { Program, RoomInstance } from './program.js';
import type { SiteContext } from './site.js';

const MIN_REASONABLE_ASPECT_RATIO = 0.25;
const MAX_REASONABLE_ASPECT_RATIO = 8;
const CARDINAL_DIRECTIONS = ['NORTH', 'SOUTH', 'EAST', 'WEST'] as const;

type ConnectionPolicyValue = 'FORBIDDEN' | 'ALLOWED' | 'ENCOURAGED';

export type PrevalidationConfig = {
  validation: {
    maxTargetAreaOverflow: number;
  };
};

export type ValidationError = {
  code: string;
  message: string;
  affected?: string[];
};

export type PrevalidationResult =
  | { ok: true }
  | { ok: false; errors: ValidationError[] };

function buildRoomIndex(program: Program): Map<string, RoomInstance> {
  return new Map(program.rooms.map(room => [room.id, room]));
}

function getConnectionPolicy(
  program: Program,
  fromType: RoomInstance['type'],
  toType: RoomInstance['type'],
): ConnectionPolicyValue | undefined {
  return program.connectionPolicy[fromType]?.[toType] ?? program.connectionPolicy[toType]?.[fromType];
}

function pairKey(left: string, right: string): string {
  return [left, right].sort((a, b) => a.localeCompare(b)).join('::');
}

export function checkMustConnectNotForbidden(program: Program): ValidationError[] {
  const errors: ValidationError[] = [];
  const roomIndex = buildRoomIndex(program);

  for (const constraint of program.adjacency) {
    if (constraint.hard !== 'MUST_CONNECT') {
      continue;
    }

    const fromRoom = roomIndex.get(constraint.from);
    const toRoom = roomIndex.get(constraint.to);
    if (!fromRoom || !toRoom) {
      continue;
    }

    const policy = getConnectionPolicy(program, fromRoom.type, toRoom.type);
    if (policy === 'FORBIDDEN') {
      errors.push({
        code: 'MUST_CONNECT_FORBIDDEN',
        message: `Rooms ${constraint.from} and ${constraint.to} cannot be MUST_CONNECT because their ConnectionPolicy is FORBIDDEN.`,
        affected: [constraint.from, constraint.to],
      });
    }
  }

  return errors;
}

export function checkMustConnectAndMustNotConnect(program: Program): ValidationError[] {
  const mustConnectPairs = new Set<string>();
  const mustNotConnectPairs = new Set<string>();

  for (const constraint of program.adjacency) {
    const key = pairKey(constraint.from, constraint.to);
    if (constraint.hard === 'MUST_CONNECT') {
      mustConnectPairs.add(key);
    }
    if (constraint.hard === 'MUST_NOT_CONNECT') {
      mustNotConnectPairs.add(key);
    }
  }

  const errors: ValidationError[] = [];
  for (const key of mustConnectPairs) {
    if (!mustNotConnectPairs.has(key)) {
      continue;
    }

    const pair = key.split('::');
    const from = pair[0];
    const to = pair[1];
    if (!from || !to) {
      continue;
    }

    errors.push({
      code: 'CONTRADICTORY_CONSTRAINTS',
      message: `Rooms ${from} and ${to} cannot be both MUST_CONNECT and MUST_NOT_CONNECT.`,
      affected: [from, to],
    });
  }

  return errors;
}

export function checkMinAreaSum(program: Program, site: SiteContext): ValidationError[] {
  const totalMinArea = program.rooms.reduce((sum, room) => sum + room.minArea, 0);
  const buildableArea = site.buildableEnvelope.width * site.buildableEnvelope.height;

  if (totalMinArea <= buildableArea) {
    return [];
  }

  return [
    {
      code: 'MIN_AREA_EXCEEDS_BUILDABLE',
      message: `Total minArea ${totalMinArea} exceeds buildableEnvelope area ${buildableArea}.`,
      affected: program.rooms.map(room => room.id),
    },
  ];
}

export function checkTargetAreaSum(
  program: Program,
  site: SiteContext,
  config: PrevalidationConfig,
): ValidationError[] {
  const totalTargetArea = program.rooms.reduce((sum, room) => sum + room.targetArea, 0);
  const buildableArea = site.buildableEnvelope.width * site.buildableEnvelope.height;
  const maxAllowedTargetArea = buildableArea * config.validation.maxTargetAreaOverflow;

  if (totalTargetArea <= maxAllowedTargetArea) {
    return [];
  }

  return [
    {
      code: 'TARGET_AREA_EXCEEDS_LIMIT',
      message: `Total targetArea ${totalTargetArea} exceeds the allowed maximum ${maxAllowedTargetArea} based on maxTargetAreaOverflow.`,
      affected: program.rooms.map(room => room.id),
    },
  ];
}

export function checkRoomAreaRanges(program: Program): ValidationError[] {
  return program.rooms.flatMap(room => {
    if (room.minArea <= room.targetArea && room.targetArea <= room.maxArea) {
      return [];
    }

    return [
      {
        code: 'INVALID_ROOM_AREA_RANGE',
        message: `Room ${room.id} must satisfy minArea <= targetArea <= maxArea.`,
        affected: [room.id],
      },
    ];
  });
}

export function checkRoomAspectRatios(program: Program): ValidationError[] {
  return program.rooms.flatMap(room => {
    const { min, max } = room.aspectRatio;
    const isReasonable =
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min >= MIN_REASONABLE_ASPECT_RATIO &&
      max <= MAX_REASONABLE_ASPECT_RATIO;

    if (min <= max && isReasonable) {
      return [];
    }

    return [
      {
        code: 'INVALID_ASPECT_RATIO_RANGE',
        message: `Room ${room.id} must satisfy ${MIN_REASONABLE_ASPECT_RATIO} <= aspectRatio.min <= aspectRatio.max <= ${MAX_REASONABLE_ASPECT_RATIO}.`,
        affected: [room.id],
      },
    ];
  });
}

export function checkEntryPointWithinSite(site: SiteContext): ValidationError[] {
  const entryX = site.entryPoint.x;
  const entryY = site.entryPoint.y;
  const lot = site.lot;
  const buildableEnvelope = site.buildableEnvelope;

  const isInsideLot =
    entryX >= lot.x &&
    entryX <= lot.x + lot.width &&
    entryY >= lot.y &&
    entryY <= lot.y + lot.height;
  const isInsideBuildableEnvelope =
    entryX >= buildableEnvelope.x &&
    entryX <= buildableEnvelope.x + buildableEnvelope.width &&
    entryY >= buildableEnvelope.y &&
    entryY <= buildableEnvelope.y + buildableEnvelope.height;

  if (isInsideLot && isInsideBuildableEnvelope) {
    return [];
  }

  return [
    {
      code: 'ENTRY_POINT_OUT_OF_BOUNDS',
      message: 'entryPoint must be inside both lot and buildableEnvelope.',
    },
  ];
}

function countAccessibleExteriorEdges(site: SiteContext): number {
  return CARDINAL_DIRECTIONS.filter(direction => !site.partyWalls.includes(direction)).length;
}

export function checkCrossVentilationFeasibility(program: Program, site: SiteContext): ValidationError[] {
  const accessibleExteriorEdges = countAccessibleExteriorEdges(site);
  if (accessibleExteriorEdges > 1) {
    return [];
  }

  return program.rooms.flatMap(room => {
    if (!room.requiresCrossVentilation) {
      return [];
    }

    return [
      {
        code: 'CROSS_VENTILATION_IMPOSSIBLE',
        message: `Room ${room.id} requires cross ventilation but the buildableEnvelope exposes only ${accessibleExteriorEdges} accessible exterior edge(s).`,
        affected: [room.id],
      },
    ];
  });
}

export function validateInput(
  program: Program,
  site: SiteContext,
  config: PrevalidationConfig,
): PrevalidationResult {
  const errors: ValidationError[] = [
    ...checkMustConnectNotForbidden(program),
    ...checkMustConnectAndMustNotConnect(program),
    ...checkMinAreaSum(program, site),
    ...checkTargetAreaSum(program, site, config),
    ...checkRoomAreaRanges(program),
    ...checkRoomAspectRatios(program),
    ...checkEntryPointWithinSite(site),
    ...checkCrossVentilationFeasibility(program, site),
  ];

  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}
