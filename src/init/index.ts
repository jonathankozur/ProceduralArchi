/**
 * Punto de entrada del paquete `init`.
 *
 * Re-exporta las estrategias de inicialización registradas. Cada estrategia
 * recibe `(program, site, config, rng)` y devuelve un
 * `RectilinearPartitionGraph` válido (que pasa `assertPartitionInvariants`
 * en STRICT).
 */

export { initializeWithBsp } from './bsp.js';
export type { BspInitConfig } from './bsp.js';
export { initializeWithTreemap } from './treemap.js';
export type { TreemapInitConfig } from './treemap.js';
