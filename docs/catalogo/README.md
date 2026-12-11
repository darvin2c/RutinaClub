# Datos de seguridad del catálogo — para revisión

La IA solo elige ejercicios y alimentos que pasan los filtros de seguridad (docs/API-IA.md §5.1 y §5.6). Para eso cada ítem del catálogo necesita datos que hoy no tenía:
- **ejercicios:** patrón de movimiento, carga por articulación, impacto, si va por tiempo, postura y peso libre;
- **alimentos:** alérgenos, si sirve para un plan, dieta, comidas y porción inicial.

| Archivo | Qué es |
|---|---|
| [`ejercicios-seguridad.csv`](ejercicios-seguridad.csv) | 194 ejercicios, uno por fila |
| [`alimentos-seguridad.csv`](alimentos-seguridad.csv) | 1631 alimentos y platos, uno por fila |
| `packages/db/seed/data/exercise-safety.json` y `food-safety.json` | Los mismos datos, como los lee la semilla. Una prueba exige que estén completos y sean válidos |

## Cómo se hicieron

1. **Reglas.**
   - Ejercicios: una carga articular típica por patrón; por ejemplo, la sentadilla carga 3 la rodilla, 2 la cadera y 2 la espalda baja.
   - Alimentos: el grupo, palabras del nombre (leche, trigo, maní, huevo, sillao…) y, en los 16 platos con receta estándar, los alérgenos de sus ingredientes.
2. **Pasada de IA, ítem por ítem.**
   - Ejercicios: patrón, postura y ajustes de carga uno por uno; por ejemplo, el press francés carga 3 el codo y el remo con barra inclinado carga 3 la espalda baja.
   - Platos peruanos sin receta (466): lo que lleva cada familia de platos; por ejemplo, a la huancaína lleva queso y galleta, el chaufa lleva huevo y sillao, el chupe leche y huevo, la ocopa maní.
3. **Revisión de errores** con listas cruzadas: lácteos fuera de su grupo, mariscos que no lo eran («compota», «cereal mixto»), carnes que salían vegetarianas, y otros.

**Columna `duda`:** lo que conviene mirar primero. Son 32 ejercicios y 242 alimentos.

## Qué se pide

- **Un entrenador:**
  - revisa el patrón y las cargas de `ejercicios-seguridad.csv`;
  - la escala de carga es 0 nada, 1 leve, 2 moderada, 3 alta;
  - **desde 2** se excluye con una lesión en esa articulación.
- **Una nutricionista:**
  - revisa los alérgenos y la columna `planner` de `alimentos-seguridad.csv`;
  - para alérgenos, la regla es la prudencia: ante la duda, se marca.

Corrijan el CSV (o anoten al lado) y yo paso los cambios al JSON.

## Decisiones tomadas (para vetar)

- **Los platos no entran al generador** (`planner = no`).
  - El generador arma cada comida con alimentos por grupo (cereal + proteína + verdura…) y resuelve porciones; un plato ocupa la comida entera.
  - Los platos siguen para registrar lo que se comió y para que el profesional los ponga a mano.
  - Una estructura «almuerzo = un plato» puede venir después.
- **Platos y dieta:** un plato sin receta solo es vegetariano si está en una lista revisada. Ante la duda, no lo es.
- **Aceites refinados:** el de soya no se marca soya. Los de maní y de pescado sí, por prudencia.
- **Avena:** se marca gluten por la contaminación habitual.
- **Leche sin lactosa:** no lleva el alérgeno lactosa (sí es lácteo).
- **Fuera del plan** (`planner = no`):
  - crudos de carne con versión cocida;
  - vísceras poco comunes y carnes silvestres;
  - embutidos;
  - frituras envasadas;
  - fórmulas infantiles;
  - especias y condimentos (también ajíes, rocoto y maíz morado);
  - bebidas azucaradas y con alcohol;
  - azúcar refinada.
- **Lo que queda apto para planes, por grupo:**

| Grupo | Aptos |
|---|---|
| cereales | 144 |
| frutas | 136 |
| verduras | 89 |
| pescados | 87 |
| leguminosas | 82 |
| tubérculos | 70 |
| carnes | 41 |
| grasas | 38 |
| lácteos | 34 |
| bebidas | 8 |
| huevos | 6 |
| azúcares | 6 |

  Ninguno pasa de 200, así que todo cabe en una pregunta de Jev.
