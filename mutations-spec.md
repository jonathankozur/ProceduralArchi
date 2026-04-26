# Especificación Técnica: Mutaciones del Motor AGES

> **Documento hijo de** `gemini-code-1777043733602.md`.
> **Alcance:** definición algorítmica de cada mutación que opera sobre `RectilinearPartitionGraph`.
> **Contrato:** toda mutación recibe un grafo válido y produce o bien un grafo válido, o bien una propuesta rechazada antes de llegar al criterio Metropolis.

Este documento **no** redefine el modelo ni las invariantes. Esas viven en el documento padre, §2. Acá se detalla **cómo** cada mutación se implementa, qué precondiciones chequea, qué invariantes preserva, qué casos borde puede encontrar y cómo se testea.

La regla principal es simple: una mutación que rompería invariantes no se aplica. Se descarta como propuesta y el SA pide otra. Nunca se entra al criterio Metropolis con un grafo inválido.

---

## 0. Notación y utilidades compartidas

### 0.1 Tipos base

Se reutilizan los tipos del documento padre (§2.1): `Point`, `Rect`, `WallSegment`, `RoomFace`, `Opening`, `RectilinearPartitionGraph`.

Se añaden tipos operativos:

```typescript
type MutationType =
  | 'WALL_SHIFT'
  | 'SWAP_ROOM_LABELS'
  | 'SPLIT_ROOM'
  | 'MERGE_SPLIT_LOCAL'
  | 'INSERT_CORRIDOR_FACE'
  | 'DOOR_CANDIDATE_MOVE';

type MutationProposal =
  | { ok: true; type: MutationType; apply: (g: RectilinearPartitionGraph) => RectilinearPartitionGraph; describe: () => string }
  | { ok: false; type: MutationType; reason: RejectReason };

type RejectReason =
  | 'NO_CANDIDATE'              // no existe objeto sobre el cual mutar
  | 'BOUND_VIOLATION'           // romperia minWallLength / minDimension
  | 'INVARIANT_VIOLATION'       // rompe una invariante de §2.2 del padre
  | 'POLICY_VIOLATION'          // rompe ConnectionPolicy, MUST_NOT_CONNECT, etc.
  | 'DEGENERATE_GEOMETRY'       // cara o muro de área/longitud cero
  | 'UNSUPPORTED_GEOMETRY'       // ej. corredor en L en MVP, cara no rectangular sin descomposición
  | 'NOT_IMPLEMENTED_IN_VERSION';
```

### 0.2 Interfaz común de una mutación

Toda mutación implementa:

```typescript
interface Mutation {
  type: MutationType;
  propose(
    graph: RectilinearPartitionGraph,
    rng: Rng,
    config: EngineConfig,
    policy: ConnectionPolicy,
  ): MutationProposal;
}
```

Nótese la separación entre **proponer** (puro, no muta el grafo) y **aplicar** (que el SA ejecuta solo si el Metropolis acepta). Esto permite probar la propuesta sin clonar el grafo completo.

### 0.3 Utilidades geométricas asumidas

Se asume disponible una librería interna mínima:

```typescript
function sharedSegment(a: RoomFace, b: RoomFace, graph: RectilinearPartitionGraph): WallSegment | null;
function faceRect(face: RoomFace, graph: RectilinearPartitionGraph): Rect;
function neighborsOf(face: RoomFace, graph: RectilinearPartitionGraph): RoomFace[];
function wallsParallelTo(axis: 'X' | 'Y', face: RoomFace, graph: RectilinearPartitionGraph): WallSegment[];
function snapToGrid(value: number, eps: number): number;
function isExteriorWall(wall: WallSegment): boolean;
function canonicalFaceId(graph: RectilinearPartitionGraph): string;  // contador determinístico
function canonicalWallId(graph: RectilinearPartitionGraph): string;
function isEffectiveExteriorWall(wall: WallSegment, graph: RectilinearPartitionGraph): boolean;
function rectangularDecomposition(face: RoomFace, graph: RectilinearPartitionGraph): Rect[]; // V1.1+
```

Todas son determinísticas y no consumen `rng`.

### 0.4 Invariantes compartidas (referencia al padre)

Las 11 invariantes de §2.2 del documento padre aplican a toda mutación. Se abrevian acá:

1. Cobertura del envelope sin gaps ni solapes.
2. Muros interiores con exactamente dos caras vecinas (`negativeSideFaceId` y `positiveSideFaceId`).
3. Muros exteriores con exactamente una cara vecina.
4. Boundary cerrado y CCW por cara.
5. Coordenadas en metros.
6. `opening.offset + opening.width ≤ length(wall)`.
7. Puertas exteriores solo en el muro de `entryPoint`.
8. Ventanas solo en muros `effective exterior` según el documento padre §2.3.
9. No hay operaciones de movimiento de caja independiente; todas pasan por estas mutaciones.
10. Muros con longitud ≥ `minWallLength`.
11. En MVP, caras rectangulares con ancho y profundidad ≥ `minDimension`; caras no rectangulares requieren descomposición rectangular y son V1.1+.

Después de cada mutación aplicada exitosamente, en modo `STRICT` se corre `assertPartitionInvariants` y debe devolver lista vacía.

### 0.5 Reglas de selección de mutación

El SA elige una mutación con probabilidad dada por `config.optimization.mutationWeights`. Si la propuesta es rechazada (`ok: false`), el SA cuenta el intento como iteración fallida, no como movimiento aceptado, y reintenta muestreando otra mutación. Para evitar loops infinitos: máximo `config.optimization.maxProposalsPerStep` intentos por paso (default 10); si todos fallan, el paso es nulo.

---

## 1. `WALL_SHIFT`

### 1.1 Intención

Mover un muro interior axial (horizontal o vertical) en pequeñas cantidades. Es la mutación de refinamiento: no cambia la topología, solo desplaza bordes. Es la que más trabaja durante el SA para ajustar áreas y aspect ratios.

### 1.2 Precondiciones

1. Existe al menos un muro interior (`boundaryType === 'INTERIOR'`).
2. El muro elegido es axial puro (`orientation` definida, no diagonal). Por construcción del grafo, todos los muros son axiales, pero se valida defensivamente.
3. El muro tiene dos caras vecinas bien formadas.

### 1.3 Algoritmo

```typescript
function proposeWallShift(graph, rng, config): MutationProposal {
  const interiorWalls = Object.values(graph.walls).filter(w => w.boundaryType === 'INTERIOR');
  if (interiorWalls.length === 0) return reject('WALL_SHIFT', 'NO_CANDIDATE');

  const wall = pickUniform(interiorWalls, rng);
  const [negativeFace, positiveFace] = resolveNeighbors(wall, graph);

  // Calcular rango de desplazamiento admisible respetando:
  //  - minDimension en ambas caras vecinas
  //  - minWallLength en muros colineales
  //  - no cruzar vértices de muros perpendiculares conectados
  const { min, max } = computeShiftBounds(wall, negativeFace, positiveFace, graph, config);
  if (max - min < config.geometry.eps) {
    return reject('WALL_SHIFT', 'BOUND_VIOLATION');
  }

  // Muestrear desplazamiento gaussiano acotado, escalado por temperatura opcional
  const sigma = (max - min) * 0.25;
  let delta = rng.nextGaussian(0, sigma);
  delta = clamp(delta, min, max);
  delta = snapToGrid(delta, config.geometry.eps);
  if (Math.abs(delta) < config.geometry.eps) {
    return reject('WALL_SHIFT', 'DEGENERATE_GEOMETRY');
  }

  return {
    ok: true,
    type: 'WALL_SHIFT',
    apply: (g) => applyWallShift(g, wall.id, delta),
    describe: () => `WALL_SHIFT wall=${wall.id} delta=${delta.toFixed(4)}`,
  };
}
```

La función `computeShiftBounds` es la parte crítica. Para un muro vertical (`negativeSideFaceId` al oeste, `positiveSideFaceId` al este):

```
min = -( negativeFace.width - minDimension ) + guardCollinear
max =  ( positiveFace.width - minDimension ) - guardCollinear
```

Y análogo intercambiando ejes para muros horizontales. `guardCollinear` es el margen necesario para no reducir ningún muro colineal conectado por debajo de `minWallLength`.

`applyWallShift` actualiza en orden:

1. Coordenadas `from`/`to` del muro desplazado.
2. Coordenadas de los extremos de los muros perpendiculares que tocan ese muro.
3. `boundary` de las caras vecinas (vértices en común se recalculan).
4. Áreas cacheadas de las caras vecinas.
5. `offset` de aberturas sobre muros afectados, si esos muros cambiaron de longitud. Si alguna abertura queda fuera del muro, se marca la propuesta como inválida y se descarta.

### 1.4 Invariantes preservadas

`WALL_SHIFT` preserva topología: no cambia qué cara es vecina de cuál, no crea ni destruye muros, no cambia `boundary` como lista (solo coordenadas de sus vértices).

Invariantes 1, 2, 3, 4, 5, 9 se preservan por construcción. Invariantes 10 y 11 se preservan por los bounds de `computeShiftBounds`. Invariantes 6, 7, 8 se chequean porque una abertura puede quedar fuera de rango si el muro se acorta; si eso ocurre, la propuesta se rechaza.

### 1.5 Casos borde

1. **Muro perpendicular conectado se vuelve más corto que `minWallLength`.** Se resuelve en los bounds; no se muestrea un delta que provoque eso.
2. **Abertura sobre muro colineal afectado queda sin espacio.** Rechazo; es raro en la práctica porque las aberturas se colocan con `minDistanceToCorner`.
3. **Cara vecina tiene `boundary` en forma de L (no rectangular pura).** En MVP se rechaza como `UNSUPPORTED_GEOMETRY`. En V1.1, `WALL_SHIFT` debe operar sobre una descomposición rectangular y considerar todos los vértices colineales, no solo dos.
4. **Muro exterior.** No se considera candidato; se filtra desde el principio.

### 1.6 Testing

- Unit test: un grafo de 2 caras, aplicar `WALL_SHIFT` 1000 veces con distintos deltas, comprobar que en ningún caso rompe invariantes.
- Unit test: delta que intenta violar `minRoomWidth` debe devolver `BOUND_VIOLATION`.
- Property test: tras una serie aleatoria de `WALL_SHIFT`, el área total sigue siendo el área del envelope (conservación).
- Regression test: abertura cerca del borde de un muro se desplaza correctamente cuando el muro se alarga, y provoca rechazo cuando se acorta más allá del `offset`.

---

## 2. `SWAP_ROOM_LABELS`

### 2.1 Intención

Intercambiar la identidad (`roomInstanceId`, `roomType`, `category`) de dos caras cuya geometría es compatible. No mueve nada; solo reetiqueta. Es la mutación más barata y la que explora el espacio combinatorio de "qué habitación va dónde" sin tocar muros.

### 2.2 Precondiciones

1. Existen al menos dos caras habitables (no `CIRCULATION`, no `EXTERIOR_SPACE`).
2. `ConnectionPolicy` no se rompe tras el swap. Esto puede requerir revalidar puertas existentes sobre los muros compartidos de ambas caras.

*(Nota: Se eliminó el `swapSimilarityThreshold` estricto. El recocido simulado es capaz de penalizar malos swaps a través del `areaFit` en la función de score. Restringir la mutación por tamaño limita la exploración estocástica).*

### 2.3 Algoritmo

```typescript
function proposeSwapLabels(graph, rng, config, policy): MutationProposal {
  const habitable = Object.values(graph.faces)
    .filter(f => f.category !== 'CIRCULATION' && f.category !== 'EXTERIOR_SPACE');
  if (habitable.length < 2) return reject('SWAP_ROOM_LABELS', 'NO_CANDIDATE');

  // Elegir dos caras aleatorias distintas
  const [faceA, faceB] = pickUniformPair(habitable, rng);

  // Chequear que el swap no viole ConnectionPolicy existentes
  if (!policyAllowsSwap(faceA, faceB, graph, policy)) {
    return reject('SWAP_ROOM_LABELS', 'POLICY_VIOLATION');
  }

  return {
    ok: true,
    type: 'SWAP_ROOM_LABELS',
    apply: (g) => applySwap(g, faceA.id, faceB.id),
    describe: () => `SWAP faceA=${faceA.id} faceB=${faceB.id}`,
  };
}
```

`applySwap` intercambia `roomInstanceId`, `roomType`, `category` entre las dos caras. Nada más cambia. Las aberturas existentes permanecen sobre los mismos muros físicos, pero su rol simbólico puede haber cambiado (una puerta que conectaba `LIVING_ROOM` con `BEDROOM` ahora conecta `BEDROOM` con `LIVING_ROOM`; eso es neutro).

`policyAllowsSwap` verifica para cada vecino `V` de `faceA` que la política entre `newTypeA` y el tipo de `V` no sea `FORBIDDEN` si existe una puerta entre ambos. Idem para `faceB`.

### 2.4 Invariantes preservadas

Todas las invariantes geométricas (1–10) son triviales: la geometría no cambia. Invariante 11 tampoco cambia. Lo único que puede romperse es la **política de conexión** si se permite swap sin verificar puertas existentes. Por eso `policyAllowsSwap` es obligatorio.

### 2.5 Casos borde

1. **Habitación con restricción `MUST_CONNECT` a un vecino específico.** Si el swap rompe esa restricción, la propuesta se rechaza.
2. **Habitación con `requiresNaturalLight` y la cara destino no tiene muro exterior.** No se rechaza la mutación: el SA la aceptará o no según el score (`bioclimaticFit` caerá). Esto es intencional; el swap es barato y debe poder probarse aunque empeore el score.
3. **`SHARE_PLUMBING`:** si el par original compartía plenos verticales, el nuevo par puede no. El score `plumbingCompactnessFit` lo reflejará.
4. **Único vecino de una cara es `EXTERIOR_SPACE`.** Swap permitido; `EXTERIOR_SPACE` no tiene reglas de política.

### 2.6 Testing

- Unit test: grafo con dos habitaciones similares, `SWAP_ROOM_LABELS` debe intercambiar correctamente y preservar boundary/walls inalterados.
- Unit test: habitaciones con área muy distinta no se proponen como candidatas.
- Unit test: puertas con conexión `ENCOURAGED` tras el swap permanecen válidas si los nuevos tipos también lo permiten.
- Property test: aplicar `SWAP_ROOM_LABELS` dos veces al mismo par restaura el estado original byte-a-byte.

---

## 3. `SPLIT_ROOM`

### 3.1 Intención

Dividir una cara (habitualmente una demasiado grande respecto a su `targetArea` o una marcada como sobrante) en dos caras rectilineares con un nuevo muro axial. Introduce topología nueva.

### 3.2 Precondiciones

1. Existe una cara elegible: su área supera `splitCandidateFactor * targetArea` (default `1.5`), o es una cara `EXTERIOR_SPACE` con habitación asignable pendiente.
2. Ambas mitades resultantes respetan `minRoomWidth`, `minRoomDepth`, `minWallLength`.
3. Existe una habitación no colocada en el programa que calce, o se permite crear una segunda cara del mismo tipo si la política lo admite (típicamente `CIRCULATION`).

### 3.3 Algoritmo

```typescript
function proposeSplitRoom(graph, rng, config, program): MutationProposal {
  const candidates = Object.values(graph.faces).filter(f => isSplittable(f, graph, config));
  if (candidates.length === 0) return reject('SPLIT_ROOM', 'NO_CANDIDATE');

  const face = pickWeighted(candidates, f => faceArea(f, graph) / program.targetAreaOf(f), rng);
  const rect = faceRect(face, graph);

  // Elegir eje de corte: el que permita dos mitades de aspecto mas cercano a 1
  const axis = chooseCutAxis(rect, config, rng);
  const minCut = config.geometry.minDimension;
  const span  = (axis === 'X' ? rect.width : rect.height);
  if (span < 2 * minCut) return reject('SPLIT_ROOM', 'BOUND_VIOLATION');

  // Muestrear posicion de corte: gaussiana centrada en 0.5 con sigma pequeña,
  // o uniforme dentro de [minCut, span-minCut]
  const cutOffset = sampleCutOffset(span, minCut, rng);

  // Elegir destino para la nueva cara: habitacion pendiente del programa, o categoria neutra
  const newRoom = chooseNewRoomAssignment(face, program, graph, config);
  if (!newRoom) return reject('SPLIT_ROOM', 'NO_CANDIDATE');

  return {
    ok: true,
    type: 'SPLIT_ROOM',
    apply: (g) => applySplit(g, face.id, axis, cutOffset, newRoom),
    describe: () => `SPLIT face=${face.id} axis=${axis} cut=${cutOffset.toFixed(3)}`,
  };
}
```

`applySplit` es la parte pesada:

1. Crear un nuevo `WallSegment` axial en la posición `cutOffset`. Asignarle `id` vía `canonicalWallId`.
2. Partir los dos muros perpendiculares (arriba/abajo o izquierda/derecha de la cara) en sus vértices nuevos. Esos muros perpendiculares se reemplazan por dos muros cada uno (mitad antes del corte, mitad después). Cada nuevo sub-muro hereda las aberturas que caen en su rango y descarta las que no; si alguna abertura cae exactamente sobre el corte, se rechaza la propuesta (`DEGENERATE_GEOMETRY`).
3. Generar la segunda cara con `canonicalFaceId`. Asignar el tipo/categoría de `newRoom`.
4. Reconstruir `boundary` CCW de las dos caras resultantes.
5. Actualizar `negativeSideFaceId`/`positiveSideFaceId` del nuevo muro (las dos mitades de la cara original) y de los sub-muros perpendiculares afectados.

### 3.4 Invariantes preservadas

1 (cobertura): las dos mitades juntas cubren la cara original, sin cambios en el envelope.
2, 3 (vecinos de muros): el muro nuevo es interior y tiene exactamente dos caras vecinas; los sub-muros perpendiculares mantienen sus vecinos externos o internos según corresponda.
4 (CCW): se reconstruye el boundary explícitamente tras cortar.
9 (solo estas mutaciones): se respeta; el split pasa por acá.
10, 11: validados en las bounds de `sampleCutOffset`.

Las invariantes 6, 7, 8 se revisan sobre las aberturas heredadas. Si el corte intercepta una abertura, rechazo.

### 3.5 Casos borde

1. **Cara en L (no rectangular).** En MVP no ocurre; en V1.1+ sí. El algoritmo debe operar sobre la descomposición rectangular mínima. En la primera versión se restringe `SPLIT_ROOM` a caras rectangulares puras; las no rectangulares se saltan.
2. **Corte intercepta abertura.** Rechazo limpio.
3. **Ninguna habitación pendiente asignable.** Si el programa ya colocó todas las habitaciones, `SPLIT_ROOM` solo puede generar `EXTERIOR_SPACE`. La generación de `CIRCULATION` por `SPLIT_ROOM` queda prohibida: eso le corresponde a `INSERT_CORRIDOR_FACE`. En el default MVP, `SPLIT_ROOM` queda con peso 0 si la inicialización ya colocó todo el programa.
4. **Muro resultante colineal con otros.** Tras el split puede ocurrir que los vértices nuevos sean colineales con muros existentes. Eso está permitido y no introduce `T-junctions` ambiguas porque se explicita en las tablas `negativeSideFaceId`/`positiveSideFaceId`.

### 3.6 Testing

- Unit test: cara 6×4 partida en X con `cut=3` produce dos caras 3×4, muro vertical nuevo de longitud 4, dos pares de sub-muros horizontales de longitud 3.
- Unit test: `cut` menor que `minRoomWidth` se rechaza.
- Unit test: `SPLIT_ROOM` seguido de `MERGE_SPLIT_LOCAL` con los mismos vecinos recupera la topología original (modulo IDs).
- Fuzz test: 10 000 splits aleatorios sobre grafos iniciales diversos, todos los grafos resultantes pasan `assertPartitionInvariants` o son rechazados explícitamente.

---

## 4. `MERGE_SPLIT_LOCAL`

### 4.1 Intención

Fusionar dos caras vecinas en una unión rectilinear y volver a dividirlas, habitualmente perpendicularmente a la dirección original. Sirve para escapar de óptimos locales donde la división axial inicial no favorece al conjunto.

La unión de dos caras vecinas puede ser rectangular (cuando las dos caras son rectangulares con el mismo ancho o la misma altura en el eje compartido) o en L. En MVP nos limitamos al caso **rectangular** (dos caras del mismo ancho en el eje del muro compartido). Si la unión no es rectangular, la propuesta se rechaza como `DEGENERATE_GEOMETRY` en el MVP.

### 4.2 Precondiciones

1. Existen dos caras vecinas `A` y `B` que comparten un muro interior.
2. Su unión es rectangular (MVP).
3. La nueva división perpendicular respeta `minRoomWidth`, `minRoomDepth`, `minWallLength` para ambas mitades.
4. Las aberturas sobre el muro compartido se descartarán con el muro (eso es aceptable si eran puertas entre ambas: la nueva división puede recrearlas en otra posición; ventanas sobre ese muro son imposibles por la invariante 8).

### 4.3 Algoritmo

```typescript
function proposeMergeSplitLocal(graph, rng, config): MutationProposal {
  const interiorWalls = Object.values(graph.walls).filter(w => w.boundaryType === 'INTERIOR');
  const candidates = interiorWalls.filter(w => unionIsRectangular(w, graph));
  if (candidates.length === 0) return reject('MERGE_SPLIT_LOCAL', 'NO_CANDIDATE');

  const wall = pickUniform(candidates, rng);
  const [faceA, faceB] = resolveNeighbors(wall, graph);

  // Union rectangular
  const unionRect = unionOf(faceA, faceB, graph);

  // Cortar perpendicularmente al muro original
  const newAxis = wall.orientation === 'VERTICAL' ? 'Y' : 'X';
  const minCut = config.geometry.minDimension;
  const span  = (newAxis === 'X' ? unionRect.width : unionRect.height);
  if (span < 2 * minCut) return reject('MERGE_SPLIT_LOCAL', 'BOUND_VIOLATION');

  const cutOffset = sampleCutOffset(span, minCut, rng);

  // Reasignar etiquetas: las dos caras resultantes conservan las identidades de A y B,
  // asignadas a la mitad cuya posicion sea mas consistente con la posicion previa
  const assignment = preserveIdentityAssignment(faceA, faceB, unionRect, newAxis, cutOffset);

  return {
    ok: true,
    type: 'MERGE_SPLIT_LOCAL',
    apply: (g) => applyMergeSplit(g, wall.id, faceA.id, faceB.id, newAxis, cutOffset, assignment),
    describe: () => `MERGE_SPLIT wall=${wall.id} newAxis=${newAxis} cut=${cutOffset.toFixed(3)}`,
  };
}
```

`applyMergeSplit`:

1. Eliminar el muro compartido y sus aberturas.
2. Fusionar los muros colineales de `A` y `B` en los bordes perpendiculares al muro eliminado (donde `A` y `B` se alineaban). Cada par de sub-muros colineales se reemplaza por un único muro.
3. Insertar el nuevo muro perpendicular en `cutOffset`.
4. Partir los bordes afectados por el nuevo muro igual que en `SPLIT_ROOM`.
5. Reconstruir boundaries CCW de las dos caras resultantes.
6. Reasignar `roomInstanceId`/`roomType`/`category` según `assignment`.

### 4.4 Invariantes preservadas

La operación es composición de "merge rectangular" + "split rectangular". Cada paso preserva las mismas invariantes que `SPLIT_ROOM`. Lo delicado es el **estado intermedio**: la función debe aplicarse atómicamente. `applyMergeSplit` opera sobre una copia del grafo (o sobre un buffer transaccional) y recién entonces valida invariantes; si falla, descarta.

### 4.5 Casos borde

1. **Unión en L (no rectangular).** Rechazo en MVP. En V2 se permitirá partir uniones en L con reglas adicionales.
2. **El muro compartido lleva una puerta `MUST_CONNECT`.** Rechazo: no se puede garantizar que la nueva división conserve la conexión, porque las caras resultantes son mitades arbitrarias que pueden no compartir muro. La política dura no se rompe.
3. **Las identidades `A` y `B` no pueden mantenerse coherentemente (área demasiado distinta a la original).** El SA decidirá si acepta; no es razón de rechazo geométrico.
4. **Tras el merge, un vecino externo de `A` o `B` tiene muro colineal no fusionable porque hay un tercer muro en medio.** Rechazo como `DEGENERATE_GEOMETRY`.

### 4.6 Testing

- Unit test: dos caras 3×4 fusionadas y partidas perpendicularmente a `Y=2` producen dos caras 6×2.
- Unit test: unión en L se rechaza limpiamente.
- Unit test: puerta `MUST_CONNECT` sobre muro compartido bloquea la propuesta.
- Property test: `MERGE_SPLIT_LOCAL` aplicado y revertido manualmente produce grafo equivalente módulo IDs; las aberturas que vivían en el muro eliminado no reaparecen (pérdida esperada).

---

## 5. `INSERT_CORRIDOR_FACE` (MVP simple; V1.1 avanzado)

### 5.1 Intención

Introducir una cara `CIRCULATION` como corredor dentro de la partición, absorbiendo área de sus vecinos. Es la mutación que resuelve topología de conectividad cuando `WALL_SHIFT`, `SWAP_ROOM_LABELS` y `MERGE_SPLIT_LOCAL` no alcanzan. Como el MVP exige conectividad dura, esta mutación entra al MVP en modo **corredor recto**.

No es un A\* sobre el espacio libre. Es una mutación que modifica la partición. El A\* corre sobre el **backbone de muros interiores** para decidir la ruta; luego el corredor se instancia como una cara nueva siguiendo esa ruta. En MVP, la ruta aceptada debe ser de un solo tramo axial; rutas con codo quedan para V1.1.

### 5.2 Precondiciones

1. Existe al menos una cara habitable no conectada al `entryPoint` vía el grafo de circulación.
2. El A\* sobre backbone encontró ruta desde la zona conectada hasta la zona aislada. En MVP, esa ruta debe ser recta; si contiene codos se rechaza como `UNSUPPORTED_GEOMETRY`. *(Nota crítica: Para no romper el `RectilinearPartitionGraph` creando geometrías en L en los vecinos, la inserción del corredor en MVP debe extenderse ortogonalmente a lo largo de cortes existentes. Insertar "a medias" genera polígonos complejos).*
3. El corredor resultante tiene ancho configurado `config.topologyRepair.corridorWidth` y cabe en la geometría local sin violar `minDimension` en los vecinos que donarán área.
4. La donación de área no deja a ningún vecino por debajo de `minArea` (si ocurre, se intenta redistribuir con `WALL_SHIFT` localizado hasta `config.topologyRepair.maxRepairAttempts`; si aun así falla, rechazo).

### 5.3 Algoritmo

```typescript
function proposeInsertCorridorFace(graph, rng, config, program, policy): MutationProposal {
  const circulationGraph = buildCirculationGraph(graph, policy);
  const disconnected = facesUnreachableFromEntry(graph, circulationGraph);
  if (disconnected.length === 0) return reject('INSERT_CORRIDOR_FACE', 'NO_CANDIDATE');

  // Elegir una cara aislada (priorizar la mas central o la de mayor area)
  const target = pickWeighted(disconnected, f => faceArea(f, graph), rng);

  // A* sobre backbone de muros interiores elegibles
  const backbone = buildInteriorWallBackbone(graph, config);
  const path = aStarOnBackbone(backbone, target, graph, config);
  if (!path) return reject('INSERT_CORRIDOR_FACE', 'NO_CANDIDATE');

  if (config.version === 'MVP' && !isSingleStraightSegment(path)) {
    return reject('INSERT_CORRIDOR_FACE', 'UNSUPPORTED_GEOMETRY');
  }

  // Instanciar cara CIRCULATION como tira rectilinear a lo largo del path
  const strip = corridorStripFromPath(path, config.topologyRepair.corridorWidth);
  const feasibility = checkNeighborsCanDonate(strip, graph, config, program);
  if (!feasibility.ok) return reject('INSERT_CORRIDOR_FACE', 'BOUND_VIOLATION');

  return {
    ok: true,
    type: 'INSERT_CORRIDOR_FACE',
    apply: (g) => applyInsertCorridor(g, strip, feasibility.donations),
    describe: () => `INSERT_CORRIDOR target=${target.id} length=${path.length}`,
  };
}
```

`applyInsertCorridor` es la mutación más compleja del catálogo:

1. Para cada cara vecina que donará área al corredor, aplicar un `WALL_SHIFT` local equivalente: desplazar el muro compartido hacia el interior del vecino en `corridorWidth / 2` (si la cara dona por un lado) o `corridorWidth` (si dona todo el ancho). En MVP, todas las caras resultantes deben seguir siendo rectangulares.
2. Crear la cara `CIRCULATION` con `category: 'CIRCULATION'`, `roomType: 'CIRCULATION'`.
3. Construir los muros que delimitan el corredor. Algunos son muros existentes desplazados (reutilizados), otros son muros nuevos en los extremos del corredor.
4. Insertar puertas candidatas en los muros compartidos entre el corredor y sus vecinos. Cada puerta respeta `ConnectionPolicy`; si la política es `FORBIDDEN`, no se inserta puerta ahí (eso puede dejar la cara aislada todavía; el SA lo penalizará).
5. Reconstruir boundaries CCW de todas las caras tocadas.
6. Validar invariantes; si falla, abortar la aplicación y devolver el grafo original.

### 5.4 Invariantes preservadas

La mutación es una composición de `WALL_SHIFT` localizados + inserción topológica controlada. Preserva todas las invariantes si cada paso se valida. En MVP, además preserva que todas las caras sean rectangulares. En V1.1, si se permite una cara en L, debe registrar su descomposición rectangular antes de pasar invariantes.

### 5.5 Casos borde

1. **Corredor en L (path con un codo).** Rechazado en MVP como `UNSUPPORTED_GEOMETRY`. Permitido recién en V1.1, donde se instancia con descomposición rectangular interna para scoring de aspecto.
2. **Cara vecina ya es mínima.** No puede donar; el A\* debe evitarla (costo infinito).
3. **Dos caras aisladas comparten vecino.** Un solo corredor puede conectar ambas si el A\* encuentra ruta común; es la solución óptima.
4. **Path cruza el `LIVING_ROOM`.** Prohibido por regla de diseño: un corredor no puede atravesar la sala. Costo infinito en A\* para muros del `LIVING_ROOM`.
5. **Cara `EXTERIOR_SPACE` en el camino.** Se permite si la cara resultante mantiene semántica de `effective exterior` para las habitaciones vecinas. Eso típicamente reduce el score de compacidad, pero es legítimo.

### 5.6 Testing

- Unit test: grafo con dos caras no conectadas por política, `INSERT_CORRIDOR_FACE` rechaza o inserta corredor válido.
- Unit test: el corredor recto instanciado en MVP pasa todas las invariantes y conserva caras rectangulares.
- Integration test: tras `INSERT_CORRIDOR_FACE`, `facesUnreachableFromEntry` devuelve lista vacía o una lista estrictamente menor; si devuelve la misma, la propuesta debe considerarse sin utilidad y rechazarse.
- Regression test: un layout donde el corredor óptimo cruza el `LIVING_ROOM` debe producir otra ruta o, si no hay ruta alternativa, la mutación se rechaza.

---

## 6. `DOOR_CANDIDATE_MOVE` (V1.1)

### 6.1 Intención

Durante el SA, cuando las puertas aún son "candidatas" (no consolidadas), mover una puerta candidata a lo largo del muro compartido entre dos caras para optimizar `doorViabilityFit`, `circulationFit` y `privacyFit`. En MVP, las puertas se derivan en Etapa 3 (consolidación); en V1.1 pasan a ser parte del estado optimizado.

### 6.2 Precondiciones

1. Existe al menos una puerta candidata. El estado de V1.1 incluye una lista `doorCandidates: Opening[]` separada de las aberturas fijas.
2. El muro sobre el que vive la puerta sigue existiendo tras eventuales mutaciones previas.
3. Hay suficiente rango de offset disponible: `wall.length - doorWidth - 2 * minDistanceToCorner > eps`.

### 6.3 Algoritmo

```typescript
function proposeDoorCandidateMove(graph, rng, config): MutationProposal {
  const candidates = doorCandidatesOf(graph);
  if (candidates.length === 0) return reject('DOOR_CANDIDATE_MOVE', 'NO_CANDIDATE');

  const door = pickUniform(candidates, rng);
  const wall = graph.walls[door.wallSegmentId];
  const margin = config.openings.minDistanceToCorner;
  const wallLen = wallLength(wall);
  const minOffset = margin;
  const maxOffset = wallLen - door.width - margin;
  if (maxOffset - minOffset < config.geometry.eps) {
    return reject('DOOR_CANDIDATE_MOVE', 'BOUND_VIOLATION');
  }

  const sigma = (maxOffset - minOffset) * 0.25;
  let newOffset = door.offset + rng.nextGaussian(0, sigma);
  newOffset = clamp(newOffset, minOffset, maxOffset);
  newOffset = snapToGrid(newOffset, config.geometry.eps);

  return {
    ok: true,
    type: 'DOOR_CANDIDATE_MOVE',
    apply: (g) => applyDoorMove(g, door.id, newOffset),
    describe: () => `DOOR_MOVE door=${door.id} offset=${newOffset.toFixed(3)}`,
  };
}
```

`applyDoorMove` actualiza el campo `offset` del `Opening`. Nada más cambia.

### 6.4 Invariantes preservadas

Todas las invariantes geométricas triviales. La invariante 6 (abertura dentro del muro) se garantiza por los bounds. Las invariantes 7 y 8 (puertas interiores y ventanas exteriores) no se ven afectadas: la mutación no cambia el tipo ni el muro de la abertura.

### 6.5 Casos borde

1. **Puerta candidata sobre muro que fue modificado por `WALL_SHIFT` en el paso previo.** El muro puede haberse acortado; los bounds dinámicos detectan esto y pueden rechazar la propuesta.
2. **Dos puertas en el mismo muro.** El MVP no soporta dos puertas en el mismo muro, así que no ocurre. Si en V2 se permite, los bounds deben excluir un rango alrededor de la otra puerta.
3. **Puerta `MUST_CONNECT`:** la mutación está permitida; la política exige que exista, no en qué posición.

### 6.6 Testing

- Unit test: puerta candidata en muro de 4m con margen 0.25m y ancho 0.9m tiene rango `[0.25, 2.85]`; mover fuera de rango se rechaza.
- Unit test: mover puerta a offset exacto del borde (`margin`) no rompe invariante 6.
- Property test: tras `DOOR_CANDIDATE_MOVE` el `doorViabilityFit` no depende del offset (es viabilidad binaria), pero `circulationFit` puede variar porque cambia la longitud de recorridos.

---

## 7. Modos comunes de falla

### 7.1 Propuestas inválidas que el SA genera con frecuencia

1. **Movimientos sobre muros de longitud mínima.** `WALL_SHIFT` y `MERGE_SPLIT_LOCAL` requieren margen; muros apretados saturan el rechazo. Mitigación: `WALL_SHIFT` con sigma adaptado al rango real, no global.
2. **Splits sobre caras ya pequeñas.** Cuando una cara ha sido dividida varias veces, no queda margen. Mitigación: `isSplittable` ya filtra por `targetArea`; se confía en el SA.
3. **Inserciones de corredor que requieren donación imposible.** Mitigación: A\* ponderado por capacidad de donación, más realista que usar solo distancia.
4. **Swaps que violan `MUST_CONNECT`.** Mitigación: `policyAllowsSwap` estricta antes del Metropolis.

### 7.2 Bugs típicos en implementación

1. **IDs no canónicos.** Usar `Math.random()` o UUIDs rompe determinismo. Siempre `canonicalFaceId`/`canonicalWallId` con contadores derivados del estado.
2. **Orden de iteración de `Object.keys`.** No es determinístico en algunos motores. Siempre `Object.keys(obj).sort()` antes de iterar.
3. **Aberturas huérfanas tras `SPLIT_ROOM` o `MERGE_SPLIT_LOCAL`.** Un muro partido en dos puede dejar aberturas cuyo `wallSegmentId` ya no existe. Validar explícitamente.
4. **Mutación aplicada sin clonar.** La función `apply` debe producir un grafo nuevo (o un grafo modificado por un buffer transaccional que se commitea al final). Nunca mutar el grafo actual si el Metropolis puede rechazar el candidato.
5. **Coordenadas con error de punto flotante acumulado.** Tras muchas `WALL_SHIFT` las coordenadas derivan. `snapToGrid(_, eps)` en cada `apply` mitiga.

### 7.3 Síntomas observables

1. Score oscilante sin converger: la temperatura es demasiado alta o alguna mutación de topología grande está siendo aceptada con frecuencia irreal.
2. Grafo visualmente correcto pero `assertPartitionInvariants` detecta violación 2 o 3: muros compartidos con `negativeSideFaceId === positiveSideFaceId` por olvido de actualizar tras mutación.
3. Determinismo roto: el test de "dos corridas misma seed" diverge. Causas típicas: iteración no ordenada, uso de `Math.random`, un worker con seed no derivada.
4. Corredor atraviesa pared estructural: `buildInteriorWallBackbone` incluyó muros que no debía.

---

## 8. Estrategia de testing por mutación

### 8.1 Tipos de test obligatorios

Cada mutación debe tener:

1. **Unit tests**: inputs manuales con outputs esperados. Al menos un caso feliz y un caso de rechazo por cada `RejectReason` aplicable.
2. **Invariant tests**: aplicar la mutación sobre fixtures variados; tras aplicar, `assertPartitionInvariants(STRICT)` debe retornar `[]`.
3. **Property tests** (via `fast-check` o similar): generar grafos aleatorios, aplicar la mutación 1000 veces, verificar que todas las instancias válidas preservan invariantes y todas las inválidas son rechazadas explícitamente.
4. **Determinism tests**: misma seed + mismo grafo + misma config ⇒ misma propuesta y mismo grafo resultante.
5. **Reversibility tests** (donde aplica): mutaciones con inversa (`WALL_SHIFT` con `-delta`, `SWAP_ROOM_LABELS` dos veces) deben restaurar el estado.

### 8.2 Fixtures mínimos recomendados

Mantener en `fixtures/partitions/`:

- `single-room.json`: una sola cara que ocupa el envelope.
- `two-rooms-vertical.json`: dos caras separadas por muro vertical.
- `three-rooms-L.json`: partición de tres caras, una vecina de las otras dos.
- `treemap-5-rooms.json`: output típico del `TREEMAP` inicial.
- `corridor-required.json`: grafo donde una cara queda aislada si no hay corredor (para V1.1).
- `min-dimensions-tight.json`: grafo donde muchos muros están cerca de `minWallLength`.

Cada fixture trae su grafo y una lista de mutaciones válidas e inválidas para el test suite.

### 8.3 Métricas de calidad de mutaciones

Durante tuning del motor, recolectar:

- Tasa de propuestas aceptadas por el criterio Metropolis (por mutación).
- Tasa de propuestas rechazadas antes de Metropolis (por `RejectReason`, por mutación).
- Impacto promedio sobre score total por mutación aceptada.

Si una mutación tiene tasa de rechazo > 90% durante todo el run, hay un problema en su muestreo (demasiado ambicioso). Si tiene impacto promedio cercano a cero, quizá no está contribuyendo y se puede bajar su peso.

---

## 9. Resumen operativo

| Mutación | Versión | Cambia topología | Requiere rechequeo de política | Puede perder aberturas |
|---|---|---|---|---|
| `WALL_SHIFT` | MVP | No | No | Si muro se acorta más que `offset` |
| `SWAP_ROOM_LABELS` | MVP | No | Sí | No |
| `SPLIT_ROOM` | MVP | Sí | Parcial (nueva cara) | Si abertura cae en el corte |
| `MERGE_SPLIT_LOCAL` | MVP | Sí | Sí | Aberturas del muro eliminado |
| `INSERT_CORRIDOR_FACE` | MVP simple / V1.1 avanzado | Sí | Sí | No (puertas se regeneran) |
| `DOOR_CANDIDATE_MOVE` | V1.1 | No | No | No |

Las mutaciones MVP efectivas por defecto son `WALL_SHIFT`, `SWAP_ROOM_LABELS`, `MERGE_SPLIT_LOCAL` e `INSERT_CORRIDOR_FACE` en modo recto. `SPLIT_ROOM` existe en el catálogo MVP, pero se desactiva por defecto cuando la inicialización ya colocó todas las habitaciones. `INSERT_CORRIDOR_FACE` es obligatoria si la validación mantiene conectividad dura. `DOOR_CANDIDATE_MOVE` es refinamiento V1.1 que importa cuando el score de circulación depende de rutas específicas, no solo de conectividad binaria.

---

## 10. Relación con el documento padre

Este documento implementa operacionalmente lo que el documento padre declara en §4 Etapa 2. Cuando el padre diga "el SA utiliza la mutación X", este documento especifica qué significa aplicar X, qué rechazos pueden ocurrir y cómo se testea.

Cambios en la lista de mutaciones (añadir o quitar) requieren sincronización con:

- Documento padre, §4 Etapa 2 (tabla de mutaciones).
- Documento padre, §13 `EngineConfig.optimization.mutationWeights`.
- Fixtures y tests de este documento.
- El `MutationType` union en tipos compartidos.

No se permite que el código tenga una mutación que no esté en esta especificación, ni que esta especificación declare una mutación que el código no implemente. La coherencia entre ambos documentos y el código es responsabilidad del desarrollador que agregue o quite mutaciones; hay un test de meta-consistencia en la suite que enumera `MutationType` y verifica contra una lista declarada en este documento.
