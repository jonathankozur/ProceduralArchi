/**
 * Mock Engine for AGES Visualizer
 * Simulates architectural evolution data.
 */

export const mockRooms = [
    { id: 'r1', name: 'Estar-Comedor', x: 100, y: 100, w: 400, h: 300, color: 'rgba(0, 242, 255, 0.1)' },
    { id: 'r2', name: 'Cocina', x: 500, y: 100, w: 200, h: 300, color: 'rgba(255, 157, 0, 0.1)' },
    { id: 'r3', name: 'Dormitorio 1', x: 100, y: 400, w: 200, h: 200, color: 'rgba(74, 222, 128, 0.1)' },
    { id: 'r4', name: 'Dormitorio 2', x: 300, y: 400, w: 200, h: 200, color: 'rgba(74, 222, 128, 0.1)' },
    { id: 'r5', name: 'Baño', x: 500, y: 400, w: 200, h: 200, color: 'rgba(255, 75, 75, 0.1)' },
];

export const mockMutations = [
    "SWAP_LABELS: Estar <-> Cocina",
    "SHIFT_EDGE: Wall @ x=500",
    "SPLIT_FACE: Created r6 (Lavadero)",
    "MERGE_FACES: r2 + r6",
    "ADJUST_OPENING: Window in r1",
    "OPTIMIZE_RATIO: r3 improved",
];

export function getRandomMutation() {
    return mockMutations[Math.floor(Math.random() * mockMutations.length)];
}
