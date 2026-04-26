import { describe, it, expect } from 'vitest';
import { makeProgram } from '../../../src/model/program.js';
import type { RoomInstance } from '../../../src/model/program.js';

describe('Program Model', () => {
  it('debería crear un programa vacío por defecto', () => {
    const program = makeProgram({});
    expect(program.rooms).toEqual([]);
    expect(program.adjacency).toEqual([]);
  });

  it('debería almacenar habitaciones y restricciones de adyacencia', () => {
    const room1: RoomInstance = {
      id: 'living-1',
      type: 'LIVING_ROOM',
      targetArea: 20,
      minArea: 15,
      maxArea: 30,
      aspectRatio: { min: 0.5, max: 2.0 },
      requiresNaturalLight: true,
      requiresCrossVentilation: false,
      category: 'SOCIAL'
    };

    const program = makeProgram({
      rooms: [room1],
      adjacency: [
        { from: 'living-1', to: 'kitchen-1', weight: 0.8, hard: 'MUST_CONNECT' }
      ]
    });

    expect(program.rooms).toHaveLength(1);
    expect(program.rooms[0]?.id).toBe('living-1');
    expect(program.adjacency[0]?.weight).toBe(0.8);
    expect(program.adjacency[0]?.hard).toBe('MUST_CONNECT');
  });
});
