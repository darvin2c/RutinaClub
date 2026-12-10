# Tarea 05 — Rediseño de experiencia de la app (`apps/mobile`)

El dueño del producto vio la app y la calificó de **pésima**: "cajas de los 80". Tiene razón. La app funciona, pero parece un catálogo de Material por defecto: tarjetas planas, cero movimiento, cero profundidad, cero emoción. Elegimos Flutter **para que la experiencia sea espectacularmente animada y se vea excelente**. Esa es la vara ahora. Lo funcional se conserva (no rompas la API, el modo sin red ni las pruebas); lo visual y el movimiento se rehacen.

## Referencias de nivel (estudia cómo se sienten, no las copies)
Apple Fitness+ / Actividad (anillos vivos), Whoop, Oura, Strava, Nike Training Club, Ladder, Future, Revolut (transiciones y números), Duolingo (celebración), Things 3 (detalle). Busca en Dribbble/Mobbin "fitness app" de 2025-2026 y anota en `apps/mobile/docs/ux/referencias.md` qué tomas de cada una.

## Principios
1. **Todo se mueve con intención**: nada aparece de golpe. Entradas escalonadas (stagger 40–60 ms), física de resortes (`SpringSimulation`, no curvas lineales), 60/120 fps sin jank (perfila con DevTools; nada > 16 ms por frame en un emulador decente).
2. **Profundidad y materia**: capas, sombras suaves de color, desenfoque (`BackdropFilter`) en la barra inferior flotante y hojas, degradados ricos generados desde la marca (no planos), ruido/grano sutil, luz. Modo oscuro de primera, que se vea premium.
3. **Tipografía con carácter**: números grandes y gruesos (display 56–72 px, `tabular figures`), jerarquía dramática, menos texto.
4. **Momentos memorables** (aquí se gana o se pierde):
   - **Anillo de calorías** con `CustomPainter`: degradado cónico de la marca, punta con brillo, se llena animado con resorte al entrar y cuando se registra comida; macros como mini anillos o barras que crecen.
   - **Contadores animados** (los números ruedan, estilo odómetro).
   - **Tarjeta del entrenamiento de hoy**: héroe con degradado/malla animada de la marca, parallax al hacer scroll, `Hero` hacia la sesión.
   - **Sesión de entrenamiento**: cada serie se completa con gesto (deslizar o mantener) + háptica + animación de check; **descanso a pantalla completa** con anillo que respira y cuenta regresiva grande; **récord personal** con celebración (confeti/partículas + háptica fuerte).
   - **Fin del entrenamiento**: resumen celebratorio (volumen, tiempo, récords) con números que ruedan y animación tipo medalla.
   - **Foto del plato**: escaneo animado sobre la foto (barrido de luz), las cajas aparecen dibujándose, la tarjeta del resultado sube como hoja con resorte, las kcal ruedan.
   - **Racha**: llama animada (Rive o Lottie) que crece con la racha.
   - **Cambio de organización**: transición de color fluida de toda la app (interpolar la paleta, no salto).
5. **Navegación**: barra inferior flotante con desenfoque e indicador que se desliza con resorte; transiciones de página con `animations` (shared axis / container transform), `Hero` entre lista y detalle.
6. **Carga y vacío**: shimmer/skeletons con la forma real, estados vacíos ilustrados y animados (Lottie/Rive con licencia libre; cita la fuente), nunca un spinner solo.
7. **Háptica** en cada acción significativa (`HapticFeedback`), sonido opcional sutil al completar.
8. **Accesibilidad**: respeta "reducir movimiento" (`MediaQuery.disableAnimations`), contraste de la paleta, tamaños táctiles ≥ 48.

Paquetes sugeridos: `flutter_animate`, `animations`, `rive` y/o `lottie`, `shimmer`, `confetti` o partículas propias, `sensors_plus` (parallax opcional). Usa el sistema de marca existente (`brand_palette.dart`), extendiéndolo con degradados y tonos derivados.

## Proceso (obligatorio)
1. **Primero dirección visual**: rehace **Hoy** y **Sesión de entrenamiento** completas, graba video del emulador (`adb shell screenrecord`) y conviértelo a GIF/MP4 en `apps/mobile/docs/ux/`. Envía al supervisor los archivos y para hasta recibir el visto bueno (sigue investigando referencias mientras).
2. Con el visto bueno, aplica el mismo lenguaje a todas las pantallas: entrar, organizaciones, Comer, Foto del plato, Progreso (gráficos animados con `fl_chart` personalizado), check-in, Mensajes, Perfil.
3. Al final: video de recorrido completo (2–3 min) en claro y oscuro, con dos marcas distintas, y capturas nuevas. `flutter analyze` limpio, todas las pruebas verdes (actualiza los widget tests), APK debug, perfil de rendimiento sin jank documentado en `docs/ux/rendimiento.md`.
4. PR nuevo contra `darvin/gym-saas-android-app` y aviso al supervisor.
