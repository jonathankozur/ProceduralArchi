# Motor de Arquitectura Generativa Estocastica (AGES)

Generador procedural de plantas arquitectonicas mediante Recocido Simulado sobre un grafo de particion rectilinear (`RectilinearPartitionGraph`).

## Documentos

- `gemini-code-1777043733602.md` — especificacion maestra.
- `mutations-spec.md` — especificacion de mutaciones.
- `implementation-plan.md` — plan de implementacion por etapas.

## Comandos

```
npm run typecheck    # Chequeo estatico de tipos (tsc --noEmit)
npm run lint         # Lint sobre src/ y tests/
npm run test         # Corre la suite con vitest
npm run test:watch   # Vitest en modo watch
npm run build        # Bundle con vite
npm run dev          # Dev server con vite
```

## Requisitos

- Node >= 20

## Estado

MVP en construccion. Ver `implementation-plan.md` §4 para tabla de progreso.
