# Tarea 07 — Demostraciones 3D de ejercicios, nivel MoveKit, hechas por nosotros

> **CANCELADA por el dueño (2026-12-08).** No se hacen demostraciones 3D. `demo3d` queda `null` y la ficha del ejercicio muestra los pasos sin video. No retomar sin pedido explícito del dueño.

**Rechazado** el primer intento (maniquí liso gris con short negro y músculos pintados como manchas). El dueño lo calificó de pésimo. **La vara es la biblioteca de MoveKit** (https://movekit.com/library), pero con **activos propios**: no se compra, no se copia, no se usa ni un archivo suyo. Mira sus imágenes de muestra solo como referencia de nivel.

## Cómo se ve (obligatorio)
- **Maniquí anatómico tipo écorché**: cuerpo atlético con la musculatura esculpida y definida (pectorales, deltoides, abdominales, serratos, cuádriceps, tendones y fibras visibles), **sin rostro** (cabeza lisa), sin pelo, sin ropa. Un solo material: arcilla/porcelana mate **gris azulado** (≈ `#9aa3a8`–`#b4bcc0`), con oclusión ambiental y algo de subsurface.
- **Músculo trabajado** resaltado con su **forma anatómica real** (máscara por músculo, no por triángulo ni manchas), rojo cálido (≈ `#e8453c`) con textura de fibras y un leve brillo; el principal más intenso, los secundarios más suaves. Bordes limpios que siguen la anatomía.
- **Equipo** (barra, discos, mancuernas, banco, rack, poleas, máquinas) modelado con detalle y del **mismo material** que el cuerpo (estudio monocromático), proporciones reales.
- **Estudio**: fondo **blanco roto infinito** (≈ `#eef0ef`, sin horizonte visible), luz suave de estudio (key grande + relleno + rim), **sombras de contacto** en el piso.
- **Técnica impecable**: agarres que cierran sobre la barra, cero choques (barra-rack, manos-discos), recorrido completo, tempo controlado (≈1 s excéntrica, pausa breve, ≈1 s concéntrica), bucle perfecto, 2–3 repeticiones por clip (4–8 s).

## Cómo se hace
1. **Cuerpo**: consigue o construye un écorché con licencia que permita uso comercial y modificación (CC0 o CC BY; evita CC BY-SA/NC salvo que lo justifiques). Opciones: (a) modelos écorché CC0/CC BY en Sketchfab/Poly Haven/BlenderKit (verifica la licencia de cada uno); (b) Z-Anatomy/BodyParts3D solo si la licencia lo permite para videos comerciales (documenta la conclusión); (c) **esculpirlo**: base MPFB2 (CC0) + definición muscular con mapas de normales/desplazamiento generados en Blender (sculpt por script, atlas anatómico de tenset CC BY 4.0 como guía de regiones). Lo que elijas, **una máscara por músculo** (los 14 del vocabulario + subdivisiones útiles) para el resaltado.
2. **Rig y animación**: rig humanoide; retarget de las animaciones de tenset (CC BY 4.0) y openrep (datos CC0) al cuerpo nuevo; corrige a mano por script lo que falle (IK de manos a la barra, pies al piso). Los ejercicios que no existan en las fuentes se animan por keyframes/IK en Blender.
3. **Render**: Blender (Cycles con denoise; EEVEE solo si iguala la calidad) por línea de comandos, **MP4 H.264 1920×1080 30 fps** (y 1080×1350 vertical para la app), cámara 3/4 alta como vista principal + **vista lateral**; además un **pase de máscara** (video en escala de grises del músculo resaltado) para que la app pueda teñir con el color de la marca si se activa. Póster PNG del primer cuadro por vista. Tamaño objetivo ≤ 2 MB por clip (H.264 CRF ajustado).
4. **Revisión a ojo**: para los mismos 3 ejercicios (press de banca, curl de bíceps, sentadilla) manda al supervisor **los MP4** y una hoja de contacto **al lado de las imágenes de referencia de MoveKit** (en una carpeta temporal fuera del repo, solo para comparar). No produzcas los 194 sin visto bueno.
5. Salida: `packages/db/seed/data/3d/<key>/{front.mp4, side.mp4, front-vertical.mp4, mask-front.mp4, poster-front.png, poster-side.png}` en **Git LFS**; `exercises.json` con `demo3d: { durationS, muscles, angles: ["front","side"] }`. Licencias y atribuciones en `data/3d/LICENCIAS.md`. Scripts reproducibles en `packages/db/seed/3d/`.

Si la máquina no alcanza para renderizar los 194 en un tiempo razonable, dilo con números (segundos por cuadro) y propone opciones (render en la nube, menos muestras + denoise, EEVEE).
