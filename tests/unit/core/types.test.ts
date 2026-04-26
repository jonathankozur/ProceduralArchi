import { describe, it, expect } from 'vitest';
import type {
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
} from '../../../src/core/index.js';

/**
 * Tests de tipos puros. La validación principal es de compilación: si este
 * archivo type-checkea, los tipos están bien declarados. Los `expect` confirman
 * que los valores literales pasan en runtime y que `@ts-expect-error` cubre los
 * negativos.
 */

describe('core/types', () => {
  it('Unit accepts only meter', () => {
    const u: Unit = 'meter';
    expect(u).toBe('meter');
    // @ts-expect-error: 'feet' is not a Unit
    const bad: Unit = 'feet';
    expect(bad).toBe('feet');
  });

  it('Point and Vector2 are structurally compatible', () => {
    const p: Point = { x: 1, y: 2 };
    const v: Vector2 = { x: 3, y: 4 };
    // estructural: una variable Point puede recibir un Vector2 literal y vice versa
    const asPoint: Point = v;
    const asVector: Vector2 = p;
    expect(asPoint).toEqual({ x: 3, y: 4 });
    expect(asVector).toEqual({ x: 1, y: 2 });
  });

  it('Rect has x, y, width, height', () => {
    const r: Rect = { x: 0, y: 0, width: 10, height: 5 };
    expect(r.x + r.width).toBe(10);
    expect(r.y + r.height).toBe(5);
    // @ts-expect-error: missing width/height
    const bad: Rect = { x: 0, y: 0 };
    expect(bad).toBeDefined();
  });

  it('CardinalDirection enumerates the 4 axes', () => {
    const all: CardinalDirection[] = ['NORTH', 'SOUTH', 'EAST', 'WEST'];
    expect(all).toHaveLength(4);
    // @ts-expect-error: NE is not a CardinalDirection
    const bad: CardinalDirection = 'NE';
    expect(bad).toBe('NE');
  });

  it('Orientation has HORIZONTAL and VERTICAL', () => {
    const h: Orientation = 'HORIZONTAL';
    const v: Orientation = 'VERTICAL';
    expect([h, v]).toEqual(['HORIZONTAL', 'VERTICAL']);
    // @ts-expect-error: DIAGONAL is not allowed
    const bad: Orientation = 'DIAGONAL';
    expect(bad).toBe('DIAGONAL');
  });

  it('BoundaryType covers interior + exterior variants', () => {
    const all: BoundaryType[] = [
      'INTERIOR',
      'EXTERIOR',
      'FRONT',
      'REAR',
      'SIDE',
      'PARTY_WALL',
    ];
    expect(all).toHaveLength(6);
    // @ts-expect-error: ROOF is not a wall boundary type in MVP
    const bad: BoundaryType = 'ROOF';
    expect(bad).toBe('ROOF');
  });

  it('RoomCategory enumerates the 5 categories', () => {
    const all: RoomCategory[] = [
      'SOCIAL',
      'SERVICE',
      'PRIVATE',
      'CIRCULATION',
      'EXTERIOR_SPACE',
    ];
    expect(all).toHaveLength(5);
    // @ts-expect-error: WORK is not a category
    const bad: RoomCategory = 'WORK';
    expect(bad).toBe('WORK');
  });

  it('RoomType enumerates the MVP closed set', () => {
    const all: RoomType[] = [
      'LIVING_ROOM',
      'KITCHEN',
      'BEDROOM',
      'BATHROOM',
      'DINING_ROOM',
      'HALL',
      'CIRCULATION',
      'STORAGE',
      'OFFICE',
    ];
    expect(all).toHaveLength(9);
    // @ts-expect-error: GARAGE is intentionally outside MVP
    const bad: RoomType = 'GARAGE';
    expect(bad).toBe('GARAGE');
  });

  it('OpeningKind covers DOOR and WINDOW', () => {
    const d: OpeningKind = 'DOOR';
    const w: OpeningKind = 'WINDOW';
    expect([d, w]).toEqual(['DOOR', 'WINDOW']);
    // @ts-expect-error: SKYLIGHT is V2+
    const bad: OpeningKind = 'SKYLIGHT';
    expect(bad).toBe('SKYLIGHT');
  });
});
