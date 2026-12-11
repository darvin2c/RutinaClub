# Reemplazos de ejercicios: tabla de revisión

Generada con `REEMPLAZOS_MD=../../docs/REEMPLAZOS.md pnpm --filter @easygym/shared test swap` a partir del catálogo
real y la regla de `packages/shared/src/ai/swap.ts`:

- **Regla dura:** el reemplazo trabaja el mismo músculo principal y le sirve al cliente (equipo, nivel, lesiones,
  impacto). Primero, el mismo patrón de movimiento. Si no hay, un patrón compatible del mismo músculo, marcado
  _(parecido)_ y dicho en el porqué («parecido, no igual»). Quitar es el último recurso.
- **Dolor:** ⚠ revisa = el reemplazo todavía usa esa articulación (poca carga). Queda, con el aviso `PAIN_REVIEW`
  al profesional; un pedido por dolor nunca se aprueba solo.
- **Orden:** primero el equipo que el cliente dijo tener, luego sin equipo, luego la misma familia («Sentadilla …»)
  y el nivel más parecido. En los pedidos del cliente, Jev elige entre los 5 primeros con el texto del pedido.

Filas: los 30 ejercicios que más salen en 32 rutinas generadas (4 objetivos × 2 niveles × 2 a 5 días, en gimnasio).
«—»: en ese caso el ejercicio no se cambia. Se muestra el primer reemplazo y el siguiente.

| # | Ejercicio | Músculo · patrón | Veces | En casa, solo mancuernas | Sin barra | Dolor de hombro | Solo peso corporal |
|---|---|---|---|---|---|---|---|
| 1 | Sentadilla goblet con mancuerna | cuadriceps · sentadilla | 16 | — | — | — | Sentadilla libre · luego Zancadas caminando _(parecido)_ |
| 2 | Press de banca plano con barra | pecho · empuje_h | 16 | Press de banca plano con mancuernas · luego Press inclinado con mancuernas | Press de banca plano con mancuernas · luego Press inclinado con mancuernas | Press de pecho con banda ⚠ revisa · luego Press de pecho apretando disco ⚠ revisa | Planchas (flexiones de pecho) · luego Planchas declinadas |
| 3 | Remo sentado en polea baja | espalda · jalon_h | 16 | Remo con mancuerna a una mano · luego Remo con mancuernas en banco inclinado | — | — | Remo invertido |
| 4 | Hiperextensiones en banco romano | espalda · bisagra | 16 | Extensión lumbar en el piso · luego Superman en el piso _(parecido)_ | — | — | Extensión lumbar en el piso · luego Superman en el piso _(parecido)_ |
| 5 | Superman en el piso | espalda · core_estabilidad | 16 | — | — | — | — |
| 6 | Encogimientos con barra | espalda · aislamiento_brazo | 16 | Encogimientos con mancuernas · luego Remo con mancuerna a una mano _(parecido)_ | Encogimientos con mancuernas · luego Remo sentado en polea baja _(parecido)_ | — | Remo invertido _(parecido)_ |
| 7 | Extensión lumbar en el piso | espalda · bisagra | 16 | — | — | — | — |
| 8 | Press de hombros con mancuernas sentado | hombros · empuje_v | 16 | — | — | **quitar** (no hay del mismo músculo) | Planchas en pica |
| 9 | Pullover en el piso con mancuerna | pecho · jalon_v | 16 | — | — | Planchas con manos en el banco _(parecido)_ ⚠ revisa · luego Press de pecho con banda _(parecido)_ ⚠ revisa | Planchas (flexiones de pecho) _(parecido)_ · luego Planchas declinadas _(parecido)_ |
| 10 | Zancadas caminando | cuadriceps · zancada | 16 | — | — | — | — |
| 11 | Bicicleta abdominal | abdomen · core_rotacion | 16 | — | — | — | — |
| 12 | Elevación de talones de pie en máquina | pantorrillas · gemelo | 16 | Elevación de talones con mancuernas · luego Elevación de talones a una pierna en escalón | — | — | Elevación de talones a una pierna en escalón |
| 13 | Extensión de cuádriceps con banda | cuadriceps · aislamiento_pierna | 16 | Sentadilla goblet con mancuerna _(parecido)_ · luego Sentadilla con mancuernas _(parecido)_ | — | — | Sentadilla libre _(parecido)_ · luego Zancadas caminando _(parecido)_ |
| 14 | Sentadilla con barra | cuadriceps · sentadilla | 16 | Sentadilla goblet con mancuerna · luego Sentadilla con mancuernas | Sentadilla hack · luego Sentadilla goblet con mancuerna | — | Sentadilla libre · luego Zancadas caminando _(parecido)_ |
| 15 | Press de banca inclinado con barra | pecho · empuje_h | 16 | Press de banca plano con mancuernas · luego Press inclinado con mancuernas | Press inclinado en máquina Smith · luego Press de banca plano con mancuernas | Press de pecho con banda ⚠ revisa · luego Press de pecho apretando disco ⚠ revisa | Planchas declinadas · luego Planchas (flexiones de pecho) |
| 16 | Remo con barra inclinado | espalda · jalon_h | 16 | Remo con mancuerna a una mano · luego Remo con mancuernas en banco inclinado | Remo sentado en polea baja · luego Remo con mancuerna a una mano | — | Remo invertido |
| 17 | Hip thrust con barra | gluteos · bisagra | 16 | Puente de glúteos a una pierna · luego Puente de glúteos | Hip thrust en máquina · luego Puente de glúteos a una pierna | — | Puente de glúteos a una pierna · luego Puente de glúteos |
| 18 | Plancha con toque de hombro | abdomen · core_estabilidad | 16 | — | — | Plancha ⚠ revisa · luego Crunch abdominal | — |
| 19 | Elevaciones laterales en polea | hombros · aislamiento_brazo | 16 | Elevaciones laterales con mancuernas · luego Elevaciones frontales con mancuernas | — | Face pull en polea con soga _(parecido)_ ⚠ revisa · luego Pájaros con mancuernas _(parecido)_ ⚠ revisa | Planchas en pica _(parecido)_ |
| 20 | Puente de glúteos a una pierna | gluteos · bisagra | 16 | — | — | — | — |
| 21 | Press militar con barra | hombros · empuje_v | 16 | Press Arnold · luego Press de hombros con mancuernas sentado | Press Arnold · luego Press de hombros en máquina Smith | **quitar** (no hay del mismo músculo) | Planchas en pica |
| 22 | Pullover con mancuerna | pecho · jalon_v | 16 | — | — | Planchas con manos en el banco _(parecido)_ ⚠ revisa · luego Press de pecho con banda _(parecido)_ ⚠ revisa | Planchas declinadas _(parecido)_ · luego Planchas (flexiones de pecho) _(parecido)_ |
| 23 | Sentadilla búlgara con mancuernas | cuadriceps · zancada | 16 | — | — | — | Zancadas caminando · luego Sentadilla libre _(parecido)_ |
| 24 | Leñador en polea | abdomen · core_rotacion | 16 | Bicicleta abdominal · luego Plancha con toque de hombro _(parecido)_ | — | — | Bicicleta abdominal · luego Plancha con toque de hombro _(parecido)_ |
| 25 | Elevación de talones en prensa | pantorrillas · gemelo | 16 | Elevación de talones con mancuernas · luego Elevación de talones a una pierna en escalón | — | — | Elevación de talones a una pierna en escalón |
| 26 | Sentadilla con mancuernas | cuadriceps · sentadilla | 12 | — | — | — | Sentadilla libre · luego Zancadas caminando _(parecido)_ |
| 27 | Press de banca plano con mancuernas | pecho · empuje_h | 12 | — | — | Press de pecho con banda ⚠ revisa · luego Press de pecho apretando disco ⚠ revisa | Planchas (flexiones de pecho) · luego Planchas declinadas |
| 28 | Jalón al pecho | espalda · jalon_v | 12 | Remo con mancuerna a una mano _(parecido)_ · luego Remo con mancuernas en banco inclinado _(parecido)_ | — | Jalón unilateral en polea alta ⚠ revisa · luego Remo sentado en polea baja _(parecido)_ ⚠ revisa | Remo invertido _(parecido)_ |
| 29 | Crunch abdominal | abdomen · core_estabilidad | 12 | — | — | — | — |
| 30 | Sentadilla hack | cuadriceps · sentadilla | 12 | Sentadilla goblet con mancuerna · luego Sentadilla con mancuernas | — | — | Sentadilla libre · luego Zancadas caminando _(parecido)_ |

## Decisiones de la revisión

- **Dominadas** y ejercicios colgados: equipo «otro» (barra fija), no peso corporal; en casa sin ella no se proponen.
- **Dolor de hombro:** los empujes con banda quedan, con aviso «Revisa: dolor de hombro» al profesional.
- **Catálogo nuevo:** sentadilla goblet con mancuerna, sentadilla con mancuernas, sentadilla búlgara con
  mancuernas, sissy squat, extensión de cuádriceps con banda, extensión lumbar en el piso y pullover en el piso
  con mancuerna (las elevaciones laterales con banda ya estaban).
