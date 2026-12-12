# Entrenador IA del directo, de punta a punta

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
