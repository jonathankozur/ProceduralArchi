/**
 * Tipos base puramente geométricos del motor AGES.
 *
 * Todas las coordenadas del motor están expresadas en `Unit = 'meter'`.
 * Cf. spec maestra §2.1 y §2.2 invariante 5.
 */

/** Unidad fija del motor: metros. */
export type Unit = 'meter';

/** Punto cartesiano 2D en metros. */
export type Point = {
  x: number;
  y: number;
};

/**
 * Vector 2D en metros. Estructuralmente idéntico a `Point`, pero el alias
 * marca intención: dirección/desplazamiento, no posición absoluta.
 */
export type Vector2 = {
  x: number;
  y: number;
};

/** Rectángulo axial alineado, esquina inferior izquierda en `(x, y)`. */
export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Dirección cardinal. Usada por `SiteContext`, `RoomSpec.preferredOrientation`, etc. */
export type CardinalDirection = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';

/** Orientación de un muro axial. */
export type Orientation = 'HORIZONTAL' | 'VERTICAL';

/**
 * Tipo de borde de un muro. `INTERIOR` separa dos caras del grafo; el resto
 * son variantes de exterior con semántica regulatoria.
 * Cf. spec maestra §2.1, campo `WallSegment.boundaryType`.
 */
export type BoundaryType =
  | 'INTERIOR'
  | 'EXTERIOR'
  | 'FRONT'
  | 'REAR'
  | 'SIDE'
  | 'PARTY_WALL';

/**
 * Categoría funcional de una cara.
 * Cf. spec maestra §2.1, campo `RoomFace.category`.
 */
export type RoomCategory =
  | 'SOCIAL'
  | 'SERVICE'
  | 'PRIVATE'
  | 'CIRCULATION'
  | 'EXTERIOR_SPACE';

/**
 * Tipo concreto de habitación.
 * Cf. spec maestra §3.2 (`RoomSpec.type`) y §3.3 (`ConnectionPolicy`).
 */
export type RoomType =
  | 'LIVING_ROOM'
  | 'KITCHEN'
  | 'BEDROOM'
  | 'BATHROOM'
  | 'DINING_ROOM'
  | 'HALL'
  | 'CIRCULATION'
  | 'STORAGE'
  | 'OFFICE'
  | 'GARAGE'
  | 'LAUNDRY'
  | 'PATIO';

/** Tipo de abertura. Cf. spec maestra §2.1, campo `Opening.kind`. */
export type OpeningKind = 'DOOR' | 'WINDOW';

export type WallSegment = {
  id: string;
  from: Point;
  to: Point;
  renderThickness?: number;
  orientation: Orientation;
  negativeSideFaceId?: string;
  positiveSideFaceId?: string;
  boundaryType: BoundaryType;
  openings: Opening[];
};

export type RoomFace = {
  id: string;
  roomInstanceId: string;
  roomType: RoomType;
  category: RoomCategory;
  boundary: string[];
};

export type Opening = {
  id: string;
  kind: OpeningKind;
  wallSegmentId: string;
  offset: number;
  width: number;
  connects?: [string, string];
};

export type RectilinearPartitionGraph = {
  faces: Record<string, RoomFace>;
  walls: Record<string, WallSegment>;
  entryPoint: Point;
  buildableEnvelope: Rect;
  unit: Unit;
  eps: number;
};
