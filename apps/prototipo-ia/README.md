# Prototipo: la app con IA

Prototipo navegable de diseño. **No es código de producción.** HTML, CSS y JS sueltos, sin build: abre `index.html` directo desde el disco.

- `index.html`: todo el prototipo, con las direcciones A y B lado a lado.
- `a.html` y `b.html`: Inicio y Crear con IA en dos direcciones. A, Bandeja: tarjetas y asistente por pasos. B, Mesa de trabajo: pedido libre, mazo de propuestas y hilo.
- El resto sigue la A:
  - `entrada`, `dieta`, `ajuste`, `clientes`, `mensajes`, `plan`: el profesional.
  - `cliente`: el cliente de un profesional.
  - `directo` y `catalogo`: el usuario por su cuenta.
  - `panel`: el panel web de la organización, a 1440.
- `assets/proto.css` y `assets/proto.js`: el sistema compartido (teléfono, barra de estado, barras de abajo, íconos, lenguaje visual de la IA).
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
