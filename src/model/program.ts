import type { RoomType, RoomCategory, CardinalDirection } from '../core/types.js';

/**
 * Especificación de los requerimientos de una habitación.
 * Cf. spec maestra §3.2.
 */
export type RoomSpec = {
  type: RoomType;
  targetArea: number;
  minArea: number;
  maxArea: number;
  aspectRatio: {
    min: number;
    max: number;
  };
  requiresNaturalLight: boolean;
  requiresCrossVentilation: boolean;
  category: RoomCategory;
  preferredOrientation?: CardinalDirection;
};

/**
 * Una instancia concreta de una habitación dentro de un programa.
 */
export type RoomInstance = RoomSpec & {
  /** ID único de la instancia (ej: "dormitorio-1"). */
  id: string;
};

/**
 * Restricción de adyacencia entre dos habitaciones.
 * Cf. spec maestra §3.3.
 */
export type AdjacencyConstraint = {
  from: string;
  to: string;
  /** Peso de la adyacencia [-1, 1]. Positivo: deseada; Negativo: indeseada. */
  weight: number;
  /** Restricciones duras opcionales. */
  hard?: 'MUST_CONNECT' | 'MUST_NOT_CONNECT' | 'SHARE_PLUMBING';
};

/**
 * Política de conexiones permitidas entre tipos de habitaciones.
 */
export type ConnectionPolicy = Partial<Record<RoomType, Partial<Record<RoomType, 'FORBIDDEN' | 'ALLOWED' | 'ENCOURAGED'>>>>;

/**
 * Programa arquitectónico completo.
 * Cf. spec maestra §3.3.
 */
export type Program = {
  rooms: RoomInstance[];
  adjacency: AdjacencyConstraint[];
  connectionPolicy: ConnectionPolicy;
};

/**
 * Helper para crear un Program con valores por defecto.
 */
export function makeProgram(params: Partial<Program>): Program {
  return {
    rooms: params.rooms ?? [],
    adjacency: params.adjacency ?? [],
    connectionPolicy: params.connectionPolicy ?? ({} as ConnectionPolicy),
  };
}
