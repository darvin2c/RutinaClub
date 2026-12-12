# Entrenador IA del directo, de punta a punta

## Recorrido completo (cierre, con #67 en la base)

`recorrido-directo.mp4` (4:40), contra la API local con modelos reales y una cuenta nueva:

1. Crear la cuenta y llenar la ficha. Objetivo: bajar grasa. Nivel: «Entreno a veces». En casa, con mancuernas y banda; 3 días de 40 minutos.
2. El PAR-Q («Antes de empezar, tu salud»), con todo en No.
3. «Armar mi plan»: los pasos en vivo y, unos 3 s después, «Tu plan está listo» con la rutina y la dieta.
4. Ver en Entreno.
5. «Hoy solo tengo 20 minutos»: el circuito de solo hoy en el chat, en Hoy y en Entreno («5 ejercicios · 20 min»).
6. La prueba vencida: el chat en pausa con «Seguir con mi entrenador IA», y Hoy que sigue entrenable.

`recorrido-directo.jpg` tiene un cuadro por paso.

`estados/entrenador-{412,360-130,412-oscuro}.jpg` muestra cuatro estados: armando, listo, a medias y en pausa. Salen de `capturas_test`.

## Primera versión (#69)

Recorrido real en el emulador. La API local corre con los modelos reales (TypeSafe y OpenAI, sin simulado) y una usuaria nueva: bajar grasa, en casa con mancuernas y banda, 3 días de 40 minutos.

- `recorrido-coach.mp4`:
  1. Ficha lista.
  2. «Armar mi plan»: el botón muestra que trabaja.
  3. El chat con los pasos y «Tu plan está listo» (rutina y dieta).
  4. Ver en Entreno.
  5. «Hoy solo tengo 20 minutos»: el circuito de solo hoy.
  6. La prueba vencida: el chat en pausa con «Seguir con mi entrenador IA» y Hoy que sigue entrenable.
- `plan-listo.jpg`:
  - Antes: «Armar mi plan» abría el chat vacío, con un aviso genérico, y no se veía nada del plan.
  - Después: los pasos con su check y la rutina y la dieta, con a dónde ir a verlas.
- `plan-se-corta.jpg`:
  - Antes: tres minutos después, el chat seguía en blanco.
  - Después: dice qué quedó listo y deja «Volver a intentar».
- `hoy-circuito.jpg`: el cambio de solo hoy. La cantidad va a su ancho y el nombre usa el resto, en vez de partir los nombres en tres líneas.
- `prueba-vencida.jpg` y `prueba-vencida-hoy.jpg`: la prueba vencida. Antes no existía.

El plan completo (rutina y dieta) necesita la API de #67. Sin ese PR, la dieta falla por `max_tokens_exceeded` de Jev y la app muestra «No terminé tu plan» con lo que sí quedó.
