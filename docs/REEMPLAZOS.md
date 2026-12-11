# Reemplazos de ejercicios: tabla de revisión

Generada con `REEMPLAZOS_MD=../../docs/REEMPLAZOS.md pnpm --filter @easygym/shared test swap` a partir del catálogo
real y la regla de `packages/shared/src/ai/swap.ts`:

- **Regla dura:** el reemplazo trabaja el mismo músculo principal con el mismo patrón de movimiento y le sirve al
  cliente (equipo, nivel, lesiones, impacto). Si no hay ninguno, se propone quitar el ejercicio; no se inventa.
- **Orden:** primero el equipo que el cliente dijo tener, luego sin equipo, luego la misma familia («Sentadilla …»)
  y el nivel más parecido. En los pedidos del cliente, Jev elige entre los 5 primeros con el texto del pedido.

Filas: los 30 ejercicios que más salen en 32 rutinas generadas (4 objetivos × 2 niveles × 2 a 5 días, en gimnasio).
«—»: en ese caso el ejercicio no se cambia. Se muestra el primer reemplazo y el siguiente.

| # | Ejercicio | Músculo · patrón | Veces | En casa, solo mancuernas | Sin barra | Dolor de hombro | Solo peso corporal |
|---|---|---|---|---|---|---|---|
| 1 | Sentadilla goblet con mancuerna | cuadriceps · sentadilla | 16 | — | — | — | Sentadilla libre |
| 2 | Press de banca plano con barra | pecho · empuje_h | 16 | Press de banca plano con mancuernas · luego Press inclinado con mancuernas | Press de banca plano con mancuernas · luego Press inclinado con mancuernas | Press de pecho con banda · luego Press de pecho apretando disco | Planchas (flexiones de pecho) · luego Planchas declinadas |
| 3 | Remo sentado en polea baja | espalda · jalon_h | 16 | Remo con mancuerna a una mano · luego Remo con mancuernas en banco inclinado | — | — | Remo invertido |
| 4 | Hiperextensiones en banco romano | espalda · bisagra | 16 | **quitar** (no hay del mismo músculo y patrón) | — | — | **quitar** (no hay del mismo músculo y patrón) |
| 5 | Superman en el piso | espalda · core_estabilidad | 16 | — | — | — | — |
| 6 | Encogimientos con barra | espalda · aislamiento_brazo | 16 | Encogimientos con mancuernas | Encogimientos con mancuernas | — | **quitar** (no hay del mismo músculo y patrón) |
| 7 | Hip thrust en máquina | gluteos · bisagra | 16 | Puente de glúteos · luego Puente de glúteos a una pierna | — | — | Puente de glúteos · luego Puente de glúteos a una pierna |
| 8 | Press de hombros con mancuernas sentado | hombros · empuje_v | 16 | — | — | **quitar** (no hay del mismo músculo y patrón) | Planchas en pica |
| 9 | Jalón al pecho | espalda · jalon_v | 16 | Dominadas con agarre supino | — | Jalón unilateral en polea alta | Dominadas con agarre supino |
| 10 | Zancadas caminando | cuadriceps · zancada | 16 | — | — | — | — |
| 11 | Bicicleta abdominal | abdomen · core_rotacion | 16 | — | — | — | — |
| 12 | Elevación de talones de pie en máquina | pantorrillas · gemelo | 16 | Elevación de talones con mancuernas · luego Elevación de talones a una pierna en escalón | — | — | Elevación de talones a una pierna en escalón |
| 13 | Extensión de cuádriceps | cuadriceps · aislamiento_pierna | 16 | **quitar** (no hay del mismo músculo y patrón) | — | — | **quitar** (no hay del mismo músculo y patrón) |
| 14 | Sentadilla con barra | cuadriceps · sentadilla | 16 | Sentadilla goblet con mancuerna · luego Sentadilla con mancuernas | Sentadilla hack · luego Sentadilla goblet con mancuerna | — | Sentadilla libre |
| 15 | Press de banca inclinado con barra | pecho · empuje_h | 16 | Press de banca plano con mancuernas · luego Press inclinado con mancuernas | Press inclinado en máquina Smith · luego Press de banca plano con mancuernas | Press de pecho con banda · luego Press de pecho apretando disco | Planchas declinadas · luego Planchas (flexiones de pecho) |
| 16 | Remo con barra inclinado | espalda · jalon_h | 16 | Remo con mancuerna a una mano · luego Remo con mancuernas en banco inclinado | Remo sentado en polea baja · luego Remo con mancuerna a una mano | — | Remo invertido |
| 17 | Hip thrust con barra | gluteos · bisagra | 16 | Puente de glúteos a una pierna · luego Puente de glúteos | Hip thrust en máquina · luego Puente de glúteos a una pierna | — | Puente de glúteos a una pierna · luego Puente de glúteos |
| 18 | Plancha con toque de hombro | abdomen · core_estabilidad | 16 | — | — | Plancha · luego Crunch abdominal | — |
| 19 | Elevaciones laterales en polea | hombros · aislamiento_brazo | 16 | Elevaciones laterales con mancuernas · luego Elevaciones frontales con mancuernas | — | **quitar** (no hay del mismo músculo y patrón) | **quitar** (no hay del mismo músculo y patrón) |
| 20 | Puente de glúteos a una pierna | gluteos · bisagra | 16 | — | — | — | — |
| 21 | Press militar con barra | hombros · empuje_v | 16 | Press Arnold · luego Press de hombros con mancuernas sentado | Press Arnold · luego Press de hombros en máquina Smith | **quitar** (no hay del mismo músculo y patrón) | Planchas en pica |
| 22 | Pullover con mancuerna | pecho · jalon_v | 16 | — | — | **quitar** (no hay del mismo músculo y patrón) | **quitar** (no hay del mismo músculo y patrón) |
| 23 | Zancadas con mancuernas | cuadriceps · zancada | 16 | — | — | — | Zancadas caminando |
| 24 | Leñador en polea | abdomen · core_rotacion | 16 | Bicicleta abdominal | — | — | Bicicleta abdominal |
| 25 | Elevación de talones en prensa | pantorrillas · gemelo | 16 | Elevación de talones con mancuernas · luego Elevación de talones a una pierna en escalón | — | — | Elevación de talones a una pierna en escalón |
| 26 | Sentadilla con mancuernas | cuadriceps · sentadilla | 12 | — | — | — | Sentadilla libre |
| 27 | Press de banca plano con mancuernas | pecho · empuje_h | 12 | — | — | Press de pecho con banda · luego Press de pecho apretando disco | Planchas (flexiones de pecho) · luego Planchas declinadas |
| 28 | Jalón con agarre cerrado (triángulo) | espalda · jalon_v | 12 | Dominadas con agarre supino | — | Jalón unilateral en polea alta | Dominadas con agarre supino |
| 29 | Crunch abdominal | abdomen · core_estabilidad | 12 | — | — | — | — |
| 30 | Sentadilla hack | cuadriceps · sentadilla | 12 | Sentadilla goblet con mancuerna · luego Sentadilla con mancuernas | — | — | Sentadilla libre |

## Para revisar

- **Dominadas en casa.** En el catálogo, las dominadas son «peso corporal», pero necesitan una barra fija. En
  casa con mancuernas, el jalón pasa a «Dominadas con agarre supino». ¿Se marca el equipo como «otro» (barra
  fija) para que en casa se proponga quitar el jalón?
- **Dolor de hombro y empujes de pecho.** El press de pecho con banda pasa el filtro porque su carga de hombro
  está bajo el umbral (2). Revisar con un entrenador si en dolor de hombro conviene quitar todo empuje.
- **Lo que se quita.** «Hiperextensiones en banco romano» y «Extensión de cuádriceps» no tienen par en casa con
  mancuernas: se proponen quitar. Si se quiere un par, hay que agregarlo al catálogo (mismo músculo y patrón).
- **Catálogo nuevo:** «Sentadilla goblet con mancuerna» y «Sentadilla con mancuernas» (antes, con solo
  mancuernas, las sentadillas caían a «Sentadilla libre»).
