import type { Point, Rect, Vector2, CardinalDirection } from '../core/types.js';

/**
 * Contexto del sitio donde se implantará la vivienda.
 * Cf. spec maestra §3.1.
 */
export type SiteContext = {
  /** Dimensiones totales del lote. */
  lot: Rect;
  /** Área máxima donde se puede construir (restando retiros, etc.). */
  buildableEnvelope: Rect;
  /** Vector que apunta al norte real. */
  north: Vector2;
  /** Hemisferio geográfico. Afecta el cuadrante solar óptimo. */
  hemisphere: 'NORTH' | 'SOUTH';
  /** Lado del lote que da a la vía pública. */
  frontEdge: CardinalDirection;
  /** Lados del lote que tienen muros medianeros. */
  partyWalls: CardinalDirection[];
  /** Retiros obligatorios. */
  setbacks: {
    front: number;
    rear: number;
    side: number;
    /** Distancia mínima de una ventana a un muro medianero. */
    windowToPartyWallMin: number;
  };
  /** Punto de entrada principal a la vivienda (coordenada absoluta). */
  entryPoint: Point;
};

/**
 * Helper para crear un SiteContext con valores por defecto razonables.
 */
export function makeSiteContext(params: Partial<SiteContext>): SiteContext {
  const defaultRect: Rect = { x: 0, y: 0, width: 10, height: 20 };
  return {
    lot: params.lot ?? { ...defaultRect },
    buildableEnvelope: params.buildableEnvelope ?? { ...defaultRect },
    north: params.north ?? { x: 0, y: 1 },
    hemisphere: params.hemisphere ?? 'SOUTH',
    frontEdge: params.frontEdge ?? 'SOUTH',
    partyWalls: params.partyWalls ?? ['EAST', 'WEST'],
    setbacks: params.setbacks ?? {
      front: 3,
      rear: 3,
      side: 1.5,
      windowToPartyWallMin: 1.1,
    },
    entryPoint: params.entryPoint ?? { x: 5, y: 0 },
    ...params, // Sobrescribir campos específicos si se pasaron
  };
}
