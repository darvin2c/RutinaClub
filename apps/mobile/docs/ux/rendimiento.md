# Rendimiento

Cómo se midió, qué salió y qué falta verificar. Todo es modo **profile**, contra la API real con el seed demo, en el único emulador del equipo.

## Cómo medir

```
flutter drive --profile --no-dds --driver=test_driver/perf_driver.dart \
  --target=integration_test/perf_test.dart --dart-define=API_URL=http://10.0.2.2:8787
```

- `integration_test/perf_test.dart` recorre los momentos con más movimiento con la app de verdad. La política de cuadros es "fully live": los cuadros salen solos, como en el teléfono.
- Cada momento se graba con `watchPerformance`.
- Los resultados quedan en `build/integration_response_data.json`.
- `--no-dds` hace falta para que la prueba pueda leer la línea de tiempo.
- Deja una sesión de entrenamiento empezada en la demo de Lucía.

`flutter drive` instala la app de prueba encima de la normal (mismo paquete). Después hay que volver a instalar el APK normal y entrar de nuevo.

## Equipo

- **Emulador:** Android 16, 1080 × 2340, 440 dpi, renderizador Impeller (OpenGL ES).
- **GPU:** la del anfitrión (RTX 5070 Laptop), a través del traductor de OpenGL del emulador (`ro.hardware.egl=emulation`).

## Resultados

Tiempos por cuadro en milisegundos. El presupuesto a 60 fps es 16,7 ms.

- **Construir** es el hilo de la interfaz (Dart): widgets, layout y grabar el dibujo.
- **Rasterizar** es el hilo de la GPU: convertir ese dibujo en píxeles.

| Momento | Cuadros | Construir prom. | Construir p90 | Construir p99 | Rasterizar prom. | Rasterizar p50 | Rasterizar p90 | Rasterizar p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Línea base**: pantalla vacía con un indicador girando | 122 | 1,1 | 0,9 | 22,0 | **23,2** | 23,0 | 40,1 | 51,2 |
| Entrada a Hoy (esqueleto, cascada, anillo, números) | 77 | 0,8 | 0,9 | 1,7 | 26,2 | 24,4 | 42,6 | 47,0 |
| Scroll de Hoy (parallax, barra con vidrio) | 241 | 1,0 | 1,2 | 15,9 | 28,7 | 29,4 | 42,2 | 51,0 |
| Cambio de organización (paleta interpolada, claro ↔ oscuro) | 118 | 2,4 | 4,5 | 20,6 | 37,1 | 33,8 | 55,1 | 116,9 |
| Pestañas (indicador con resorte y entradas) | 166 | 1,8 | 3,4 | 11,3 | 37,7 | 34,7 | 65,4 | 87,9 |
| Avisos (entrada, cascada y vuelta) | 71 | 1,2 | 1,3 | 12,5 | 30,1 | 27,9 | 43,8 | 63,7 |
| Ficha del ejercicio (hoja, malla viva, scroll) | 139 | 0,6 | 1,0 | 4,8 | 28,4 | 28,6 | 42,6 | 66,8 |
| Sesión: Hero, completar una serie deslizándola, descanso | 203 | 1,4 | 2,2 | 14,5 | 31,9 | 32,2 | 47,2 | 68,7 |

La tabla es una corrida. Entre corridas los promedios de rasterizar se mueven hasta ±5 ms y los p99, más; el orden entre escenas se mantiene.

- En la corrida siguiente la línea base dio 25,2 ms.
- El cambio de organización dio 42,0 ms, y las pestañas 41,2 ms.

### Qué dicen los números

1. **El hilo de la interfaz está holgado.** En todas las escenas el p90 de construir está entre 0,9 y 4,5 ms, muy por debajo de 16 ms.
   - Los peores cuadros de construir (20–29 ms) son cuadros sueltos: el primer cuadro de una pantalla nueva o la llegada de datos.
   - La línea base también tiene uno de 22 ms, así que parte es ruido del emulador.
2. **En este emulador ninguna app Flutter baja de 16 ms al rasterizar.** La línea base, una pantalla vacía con un indicador, ya promedia 23 ms con p90 de 40 ms.
   - Ese es el costo de traducir cada cuadro a la GPU del anfitrión, no de la app.
   - Por eso no se puede afirmar "nada > 16 ms" con este equipo. La regla de la tarea pide "un emulador decente"; este no lo es para medir la GPU.
3. **Sobre ese piso, lo que la app agrega:**
   - Hoy, scroll, Avisos y la ficha cuestan 3–7 ms más que la línea base en promedio. Mallas, vidrio y cascadas no pesan.
   - **Cambio de organización y pestañas** cuestan ~14 ms más.
     - En el cambio de organización la paleta se interpola en toda la app y cada cuadro vuelve a dibujar todas las pantallas.
     - En las pestañas conviven dos pantallas durante la transición, con el desenfoque de la barra encima.
     - Son los dos momentos con picos (p99 de 88–117 ms). Son los primeros que hay que mirar en un teléfono real.

### Arreglado al medir

- **Grano de la malla:** cada cuadro de la malla viva redibujaba 2200 puntos redondos.
  - Ahora el grano se dibuja una vez en una imagen de 128 × 128 (a 3×) y se repite con un `ImageShader`: una sola textura por cuadro.
  - Además el grano y el contenido de la tarjeta van en su propia capa, para que la malla no vuelva a grabar textos y botones en cada cuadro.
  - En el emulador no se nota (el piso manda). En un teléfono es GPU que no se gasta.
- **Error suelto al cerrar un flujo en vivo:** al salir de Mensajes, la cancelación del pedido del chat en vivo (`DioException [request cancelled]`) llegaba sin dueño. La prueba lo detectó como error no capturado.
  - Ahora se cancela el pedido y la suscripción recibe el error y lo descarta.
  - Mismo arreglo en los avisos en vivo.
- **El APK de release no compilaba** desde que entró Firebase.
  - El lint "vital" de Android se caía analizando el Kotlin de `firebase_core` con JDK 17: usa `List.removeLast`, que es de JDK 21.
  - Se apagó solo ese lint en release (`android/app/build.gradle.kts`, con la razón al lado). Con JDK 21 se puede volver a encender.

## Arranque y tamaño

- **Arranque en frío** hasta el primer cuadro (`am start -W`, profile, con la sesión guardada): 1,8–2,2 s en tres corridas.
  - Incluye iniciar Firebase, que tiene un tope de 5 s: si falla, la app sigue sin push.
- **APK release arm64:** 20,8 MB (`flutter build apk --release --target-platform android-arm64 --analyze-size`).
  - Motor y código Dart AOT: 19 MB. Dentro del Dart: Flutter 2 MB, Material 1 MB, la app 0,9 MB.
  - Recursos: 192 KB. Java/Kotlin (`classes.dex`, con Firebase): 653 KB.
- El APK profile con las tres arquitecturas pesa 84,6 MB; no es lo que se publica.

## Pendiente

- **Medir en un teléfono real de gama media** con `flutter drive --profile` y el mismo `perf_test.dart`. Es la única forma de confirmar el objetivo de < 16 ms al rasterizar. Prioridad: cambio de organización y pestañas.
- Si en el teléfono esos dos momentos pasan de 16 ms, grabar su línea de tiempo con DevTools para ver qué capa pesa. Los candidatos son:
  - el desenfoque de la barra mientras dos pantallas se cruzan, que se puede bajar durante la transición;
  - durante el cambio de organización, volver a dibujar la malla con cada paso de la paleta.
