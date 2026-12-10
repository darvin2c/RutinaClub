# Prototipo: la app con IA

Prototipo navegable de diseño. **No es código de producción.** HTML, CSS y JS sueltos, sin build: abre `index.html` directo desde el disco.

- `index.html`: todo el prototipo, por persona.
- `profesional.html`: Inicio y Crear con IA en la dirección elegida (B, mesa de trabajo).
  - Se le habla a la IA desde arriba del inicio.
  - Lo pendiente llega en un mazo de a uno.
  - Crear es un hilo con el borrador fijado arriba.
- El mismo lenguaje de hilo se usa en:
  - `dieta`;
  - `ajuste` (la propuesta y el pedido abren su hilo);
  - `mensajes` (respuesta sugerida en borrador);
  - `clientes` (solicitud del catálogo);
  - `directo` (chat con el entrenador IA).
- Otras pantallas:
  - `entrada`, `plan`, `cliente` y `catalogo`;
  - `panel`: el panel web de la organización, a 1440.
- `_descartado/`: la dirección A, con sus capturas, por si se quiere comparar. No está en el índice.
- `assets/proto.css` y `assets/proto.js`: el sistema compartido (teléfono, barra de estado, barras de abajo, íconos, hilo, documento fijado y lenguaje visual de la IA).
- Lenguaje de la IA:
  - cuadrito naranja con etiqueta;
  - regla naranja a la izquierda para lo que escribe la IA;
  - borde punteado para lo que es borrador;
  - ojo tachado para lo que el cliente aún no ve.
- Sin montos en ninguna parte: «Ver planes» o «Prueba gratis».

## Capturas

`capturas/` tiene una imagen por pantalla, más la versión bajada (`-fin`) cuando la pantalla es más alta que el teléfono. Para regenerarlas y revisar que ningún enlace esté roto, corre desde la raíz:

```
node apps/prototipo-ia/scripts/capturas.mjs [archivo.html...]
```

Usa el Playwright de `apps/web` y abre un solo navegador.

En las URLs:
- `?captura` deja solo el teléfono y congela las animaciones;
- `?scroll=fin` baja la pantalla hasta el final.
