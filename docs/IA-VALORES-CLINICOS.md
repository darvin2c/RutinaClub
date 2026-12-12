# Valores clínicos de partida — para revisión

Cada número con el que la IA arma una rutina o una dieta, o con el que bloquea o advierte algo, vive en un solo módulo con pruebas: [`packages/shared/src/ai/clinical.ts`](../packages/shared/src/ai/clinical.ts) (decisión D17 en `docs/API-IA.md`). Cambiar un valor no requiere migración. Basta con editar el módulo y correr sus pruebas.

**Qué se pide:**
- un **entrenador** revisa las secciones 1, 3 y 4;
- una **nutricionista** revisa las secciones 2 y 3.

Marquen cada fila con ✅ (va así) o con el valor que proponen. Las filas con **REVISAR** son las que me parecen más discutibles.

Esto no bloquea el desarrollo: se programa con estos valores y se ajustan cuando llegue la revisión.

## 1. Rutina

### 1.1 Prescripción: objetivo × nivel

| Objetivo \ nivel | principiante | intermedio | avanzado |
|---|---|---|---|
| ganar fuerza (`rendimiento`) | 3 × 8–10 · 90 s | 4 × 5–8 · 120 s | 4–5 × 3–6 · 150 s |
| ganar músculo | 3 × 10–12 · 75 s | 4 × 8–12 · 90 s | 4 × 6–12 · 90 s |
| bajar grasa, energía, mantener, rehabilitación | 3 × 10–15 · 60 s | 3–4 × 10–12 · 60 s | 4 × 8–12 · 60 s |
| core por tiempo (plancha, isométricos) | 3 × 20–30 s · 45 s | 3 × 30–45 s · 45 s | 3 × 45–60 s · 45 s |

| Valor | Hoy | Nota |
|---|---|---|
| Rehabilitación usa la fila de «bajar grasa y energía» | sí | **REVISAR.** Quizá debería ser más conservadora (2–3 series, más reps, menos carga) o pedir siempre un profesional |
| Peso inicial (no principiante) | récord reciente × 0.8 | Principiante: sin peso, solo técnica |
| Segundos por repetición, para estimar la duración | 3 s | **REVISAR** |
| Calentamiento y transición por día | 5 min | |
| La generación quita accesorios si el día pasa | tiempo disponible × 1.1 | |

### 1.2 Progresión (texto que ve el cliente)

- **Principiante:** «Semanas 1 y 2, técnica con 3 repeticiones en reserva. Desde la 3, +2,5 kg cuando completes todas las series».
- **Intermedio y avanzado:** doble progresión; primero repeticiones hasta el tope del rango, luego el peso.

## 2. Dieta

### 2.1 Gasto y meta

| Valor | Hoy | Nota |
|---|---|---|
| Fórmula del gasto basal | Mifflin-St Jeor; con sexo «x», el promedio de las dos | |
| Factor de actividad por ocupación | sedentaria 1.2 · de pie 1.3 · activa 1.4 · muy activa 1.5 | **REVISAR** |
| Lo que suma cada día de entrenamiento por semana | +0.05 | **REVISAR.** Ejemplo: sedentaria con 3 días = 1.35 |
| Rango del factor | 1.2 a 1.725 | |
| Déficit para bajar grasa | −20 % con IMC ≥ 25; −15 % si no | **REVISAR** el corte por IMC |
| Déficit máximo en kcal | 500 kcal | |
| Superávit para ganar músculo | +10 % | |
| Otros objetivos | sin ajuste | |
| Piso de kcal (absoluto) | mujer 1200 · hombre 1500 · «x» 1350 | |
| Usuario directo | la meta nunca queda bajo su gasto basal (se achica el déficit) | |
| Margen bajo el déficit máximo | la meta queda 3 puntos debajo del tope del actor (directo con IMC ≥ 25: −17 %), porque las porciones no suman exacto la meta | |

Ejemplo de prueba: mujer de 31 años, 70 kg y 160 cm, de pie, 3 días por semana.
- Gasto basal: 1384 kcal.
- Gasto total: 2007 kcal.
- Meta para bajar grasa: 1605 kcal (−20 %).

### 2.2 Macros

| Valor | Hoy |
|---|---|
| Proteína para bajar grasa o ganar músculo | 1.8 g/kg |
| Proteína en otros objetivos | 1.4 g/kg |
| Con IMC ≥ 30 | proteína sobre el peso que daría IMC 25 |
| Grasa | 25 % de las kcal y al menos 0.6 g/kg |
| Carbohidratos | el resto |
| Validación del día generado | kcal dentro de ±5 % de la meta; proteína ≥ 90 % de la meta |

## 3. Reglas de seguridad

«Profesional» es cuando una persona aprueba. «Directo» es el usuario sin profesional, donde la IA decide sola.

| Regla | Umbral | Profesional | Directo |
|---|---|---|---|
| Alérgeno o intolerancia de la ficha | cualquier alimento que lo tenga | bloqueo | bloqueo |
| Carga sobre una lesión | carga articular ≥ 2 (de 0 a 3) en una articulación con lesión activa o dolor abierto | advertencia | bloqueo |
| Piso de kcal | ver 2.1 | advertencia | bloqueo |
| Bajo el gasto basal | kcal < gasto basal × 0.9 | advertencia | no ocurre |
| Déficit máximo | > 25 % del gasto (directo: > 20 %) | advertencia | bloqueo |
| Embarazo o posparto | hasta 6 meses tras el parto: sin déficit, sin impacto, sin carga ≥ 2 en espalda baja | advertencia | bloqueo |
| Nivel | ejercicio de un nivel mayor al del cliente | advertencia | bloqueo |
| Impacto (saltos, carrera) | con PAR-Q de articulaciones, IMC ≥ 30 o principiante en sus 2 primeras semanas | advertencia | bloqueo |
| Alta intensidad | con PAR-Q de corazón, dolor de pecho o mareo | advertencia | bloqueo |
| Progresión | carga > +10 % o volumen > +20 % por semana (directo: +2,5 kg o +1 serie) | advertencia | bloqueo |
| Tiempo | día estimado > tiempo disponible + 15 % | advertencia | se recorta solo |
| Volumen | > 20 series semanales por músculo | advertencia | se recorta solo |
| Proteína alta | > 2.5 g/kg | advertencia | bloqueo |

## 4. Ajustes automáticos (el vigilante)

| Regla | Señal | Qué propone |
|---|---|---|
| Series incompletas | < 75 % de las series hechas en las 2 últimas sesiones de ese día | bajar volumen o cambiar a una variante con menos carga |
| Le queda fácil | todas las series y repeticiones al tope en 2 sesiones seguidas | +2,5 kg (o +1 repetición sin peso) |
| Estancado | mismo peso y repeticiones durante 3 semanas, con todas las series hechas | cambiar el rango o la variante |
| Baja asistencia | < 50 % de las sesiones planeadas en 2 semanas | menos días o sesiones más cortas |
| Peso quieto | ±0.2 % por semana durante 3 semanas, con cumplimiento ≥ 70 % | −100 a −150 kcal (o +150 para subir) |
| Baja muy rápido | > 1 % del peso por semana durante 2 semanas | subir kcal y abrir señal de riesgo |
| Come fuera del plan | registra ≥ 5 de 7 días y la media se desvía > 15 % | ajustar la estructura de comidas |

Límites de las propuestas:
- como máximo 3 propuestas pendientes por cliente;
- tras «Descartar», la misma regla no vuelve en 14 días;
- una propuesta pendiente vence a los 7 días.

Dolor detectado en un mensaje o check-in (puntaje de 0 a 1):
- **≥ 0.7:** se abre una señal de riesgo y se anota la lesión «por confirmar»;
- **entre 0.4 y 0.7:** solo se marca para que el profesional lo revise;
- **señal de alarma ≥ 0.6:** aviso con prioridad, y al usuario directo «busca atención médica».

Usuario directo:
- la dieta cambia como máximo ±150 kcal cada 2 semanas;
- como máximo un ajuste automático por semana en la rutina y otro en la dieta;
- tras cerrar una señal de riesgo, los ejercicios pausados vuelven con una serie menos la primera semana.
