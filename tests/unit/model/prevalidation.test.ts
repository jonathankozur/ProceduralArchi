import { describe, expect, it } from 'vitest';
import {
  validateInput,
  type PrevalidationConfig,
  type ValidationError,
} from '../../../src/model/prevalidation.js';
import {
  makeProgram,
  makeSiteContext,
  type ConnectionPolicy,
  type RoomInstance,
} from '../../../src/model/index.js';

const config: PrevalidationConfig = {
  validation: {
    maxTargetAreaOverflow: 1.15,
  },
};

function createRoom(id: string, overrides: Partial<RoomInstance> = {}): RoomInstance {
  return {
    id,
    type: 'LIVING_ROOM',
    targetArea: 20,
    minArea: 15,
    maxArea: 25,
    aspectRatio: { min: 1, max: 2 },
    requiresNaturalLight: true,
    requiresCrossVentilation: false,
    category: 'SOCIAL',
    ...overrides,
  };
}

function findError(errors: ValidationError[], code: string): ValidationError | undefined {
  return errors.find(error => error.code === code);
}

describe('validateInput', () => {
  it('returns ok=true for a valid program and site', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1')],
    });
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 2, y: 2, width: 6, height: 6 },
      entryPoint: { x: 5, y: 5 },
      partyWalls: ['NORTH', 'EAST'],
    });

    expect(validateInput(program, site, config)).toEqual({ ok: true });
  });

  it('rejects MUST_CONNECT when the connection policy is FORBIDDEN', () => {
    const connectionPolicy = {
      LIVING_ROOM: { BATHROOM: 'FORBIDDEN' },
      BATHROOM: { LIVING_ROOM: 'FORBIDDEN' },
    } satisfies Partial<ConnectionPolicy> as ConnectionPolicy;

    const program = makeProgram({
      rooms: [createRoom('living-1'), createRoom('bath-1', { type: 'BATHROOM', category: 'SERVICE' })],
      adjacency: [{ from: 'living-1', to: 'bath-1', weight: 1, hard: 'MUST_CONNECT' }],
      connectionPolicy,
    });

    const result = validateInput(program, makeSiteContext({}), config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'MUST_CONNECT_FORBIDDEN')).toEqual(
        expect.objectContaining({ affected: ['living-1', 'bath-1'] }),
      );
    }
  });

  it('rejects contradictory MUST_CONNECT and MUST_NOT_CONNECT constraints for the same pair', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1'), createRoom('hall-1', { type: 'HALL', category: 'CIRCULATION' })],
      adjacency: [
        { from: 'living-1', to: 'hall-1', weight: 1, hard: 'MUST_CONNECT' },
        { from: 'hall-1', to: 'living-1', weight: -1, hard: 'MUST_NOT_CONNECT' },
      ],
    });

    const result = validateInput(program, makeSiteContext({}), config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'CONTRADICTORY_CONSTRAINTS')).toEqual(
        expect.objectContaining({ affected: ['hall-1', 'living-1'] }),
      );
    }
  });

  it('rejects programs whose minArea sum exceeds the buildableEnvelope area', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1', { minArea: 40, targetArea: 40, maxArea: 45 })],
    });
    const site = makeSiteContext({
      buildableEnvelope: { x: 0, y: 0, width: 5, height: 5 },
    });

    const result = validateInput(program, site, config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'MIN_AREA_EXCEEDS_BUILDABLE')).toBeDefined();
    }
  });

  it('rejects programs whose targetArea sum exceeds maxTargetAreaOverflow', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1', { targetArea: 30, maxArea: 35 })],
    });
    const site = makeSiteContext({
      buildableEnvelope: { x: 0, y: 0, width: 5, height: 5 },
    });

    const result = validateInput(program, site, config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'TARGET_AREA_EXCEEDS_LIMIT')).toBeDefined();
    }
  });

  it('rejects rooms with invalid area ranges', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1', { minArea: 26, targetArea: 20, maxArea: 25 })],
    });

    const result = validateInput(program, makeSiteContext({}), config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'INVALID_ROOM_AREA_RANGE')).toEqual(
        expect.objectContaining({ affected: ['living-1'] }),
      );
    }
  });

  it('rejects rooms with aspect ratios outside the reasonable range', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1', { aspectRatio: { min: 0.1, max: 10 } })],
    });

    const result = validateInput(program, makeSiteContext({}), config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'INVALID_ASPECT_RATIO_RANGE')).toEqual(
        expect.objectContaining({ affected: ['living-1'] }),
      );
    }
  });

  it('rejects entry points outside the lot or buildableEnvelope', () => {
    const program = makeProgram({
      rooms: [createRoom('living-1')],
    });
    const site = makeSiteContext({
      lot: { x: 0, y: 0, width: 10, height: 10 },
      buildableEnvelope: { x: 2, y: 2, width: 6, height: 6 },
      entryPoint: { x: 1, y: 1 },
    });

    const result = validateInput(program, site, config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'ENTRY_POINT_OUT_OF_BOUNDS')).toBeDefined();
    }
  });

  it('rejects cross ventilation when only one exterior edge is accessible', () => {
    const program = makeProgram({
      rooms: [createRoom('bedroom-1', { type: 'BEDROOM', category: 'PRIVATE', requiresCrossVentilation: true })],
    });
    const site = makeSiteContext({
      partyWalls: ['NORTH', 'SOUTH', 'EAST'],
    });

    const result = validateInput(program, site, config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(findError(result.errors, 'CROSS_VENTILATION_IMPOSSIBLE')).toEqual(
        expect.objectContaining({ affected: ['bedroom-1'] }),
      );
    }
  });

  it('accumulates multiple errors instead of short-circuiting', () => {
    const program = makeProgram({
      rooms: [createRoom('bedroom-1', {
        type: 'BEDROOM',
        category: 'PRIVATE',
        minArea: 30,
        targetArea: 20,
        maxArea: 25,
        requiresCrossVentilation: true,
      })],
    });
    const site = makeSiteContext({
      buildableEnvelope: { x: 0, y: 0, width: 5, height: 5 },
      partyWalls: ['NORTH', 'SOUTH', 'EAST'],
      entryPoint: { x: -1, y: -1 },
    });

    const result = validateInput(program, site, config);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const codes = result.errors.map(error => error.code);
      expect(codes).toContain('MIN_AREA_EXCEEDS_BUILDABLE');
      expect(codes).toContain('INVALID_ROOM_AREA_RANGE');
      expect(codes).toContain('ENTRY_POINT_OUT_OF_BOUNDS');
      expect(codes).toContain('CROSS_VENTILATION_IMPOSSIBLE');
    }
  });
});
