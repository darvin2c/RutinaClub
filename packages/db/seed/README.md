# Datos de semilla

`data/` tiene los JSON que carga el seed de `@easygym/db`. Se generan con los scripts de `scripts/`, así que no los edites a mano.

| Archivo | Contenido |
|---|---|
| `data/exercises.json` | 194 ejercicios (`Exercise` de `docs/API.md` sin `id`/`orgId`, más `key`). Textos propios: `source: "easyGym"`, `license: "propio"`. |
| `data/foods.json` | 1 631 alimentos (`Food` sin `id`/`orgId`, más `key`): 1 111 del CSV del INS, 504 preparaciones del grupo S del INS (467 entradas y segundos con `isDish: true`, y 37 refrescos y postres como alimentos) y 16 por receta estándar (15 platos y la avena con leche). En total hay 482 platos. |
| `data/exchange-groups.json` | `[{ key, name, kcal, proteinG, carbsG, fatG }]` por porción de intercambio. La referencia (SMAE) está en `scripts/build-exchange-groups.ts`. |
| `data/dish-catalog.json` | 255 opciones para el clasificador de la foto: `{ key, name, isDish, group }`. `key` es la clave del alimento en `foods.json`. |

Fuente de los alimentos: INS/CENAN, Tablas Peruanas de Composición de Alimentos 2023.

## Comandos (Node 24, sin dependencias)

```sh
node packages/db/seed/scripts/build.ts                # regenera data/*.json
node --test packages/db/seed/scripts/seed-data.test.ts  # valida esquema, rangos y que data/ esté al día
```

## Cómo se arma

- **Ejercicios**: `scripts/exercises/*.ts`, redactados a mano por grupo muscular.
- **Alimentos del INS** (`scripts/ins-foods.ts`): la letra del código da el grupo de intercambio. Si faltan los carbohidratos disponibles (vienen vacíos o en 0), se usan los totales menos la fibra. Los asteriscos de notas al pie se quitan del nombre.
- **Platos del INS** (`scripts/ins-dishes.ts`): se leen de `data/ins/tpca2023-texto.txt` y se promedian las muestras de cada plato. Se descarta la muestra cuyos kJ no cuadran con las kcal o cuyas kcal no salen de sus macros.
- **Recetas** (`scripts/recipes/*.json`): son platos que el INS no trae, como ají de gallina, juane o pan con chicharrón. Se suman sus ingredientes de `foods.json` y se dividen entre el peso cocido (`cookedWeightG`) o, si no se indica, entre la suma de los ingredientes. Llevan `source: "easyGym (receta estándar, ingredientes INS)"`.
- **Coherencia de kcal** (`scripts/kcal-check.ts`): se exige `|4P + 4C + 9G − kcal| ≤ máx(15 %, 15 kcal)`. Los alimentos que no la cumplen se descartan, salvo una lista corta de excepciones documentadas. Esas excepciones vienen de los factores específicos del INS (choclo, ajíes secos, ajos) o del alcohol (vinos). Lo descartado aparece en la salida de `build.ts`.
- **Porciones** (`scripts/portions.ts`): son porciones caseras por grupo, con ajustes según el nombre del alimento. Siempre incluyen `100 g`.
