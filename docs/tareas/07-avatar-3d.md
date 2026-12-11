# Tarea 07 — Demostraciones 3D de ejercicios, nivel MoveKit, hechas por nosotros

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

## Estado de la fase 1 (piloto, 11-dic-2026)

Camino aprobado: movimientos de tenset (CC BY 4.0) + cuerpo écorché arreglado + MP4 pre-renderizado en Blender Cycles. Mixamo no se usa en esta fase.

**Hecho**
- Cuerpo: cabeza y cuello lisos, sin rostro. Los dedos cierran sobre la barra o el mango con un contacto "fuera de la superficie" contra la pieza que agarran. En el curl se ocultan los collarines de la mancuerna de tenset (dejaban el mango más corto que un puño).
- Chequeo numérico de cada cuadro (`render.py` con `check`), con el código actual. Los 3 clips pasan:

  | Medida | Resultado |
  |---|---|
  | Dedos dentro del equipo | como máximo 0.8 mm |
  | Pies respecto del piso | ±1 mm |
  | Rodillas | nunca hacia adentro (sentadilla: 3 a 79 mm hacia afuera) |
  | Codos | entre 13° y 140° |

  - El chequeo no mide la barra contra el pecho o el cuello ni la mancuerna contra el muslo: eso se revisa a ojo, a resolución completa, en el punto bajo.
- Resaltado: la máscara del atlas era binaria y el rojo salía como un parche de borde duro. Ahora se multiplica por su propio desenfoque: el músculo queda lleno y cae en un degradado de unos 2 cm hacia el borde, sin pintar a los vecinos.
- Render con un solo Blender a la vez y guarda de memoria (`bp3d/guard.py`):
  - Blender ocupa unos 4.5 GB en el chequeo y hasta 6.5 GB al renderizar.
  - Espera a tener 5.5 GB libres y lo corta si quedan menos de 0.8 GB.
- Cola por lotes reanudable para los 194 (`cola.ts`):
  - salta los ejercicios ya hechos;
  - retoma un clip desde el último cuadro escrito (firma en `cuadros/firma.json`);
  - no vuelve a exportar si ya existe `anim.glb`;
  - se detiene si encuentra `salida-3d/PARAR` o si la guarda corta por memoria;
  - extrapola las horas que faltan.
- Cobertura: 158 ejercicios con movimiento de tenset; 36 sin movimiento (la cola los informa y los salta).

**Cámaras del press (decididas en papel, falta confirmarlas con fotogramas sueltos)**
- 3/4: az -50, elev 0.45, en lugar de -30 / 0.6. La figura queda más grande en el 4:5 y se ve la cabeza.
- Lateral: az -135, elev 0.3, desde la cabecera, en lugar de -110 / 0.45. El disco ya no tapa el pecho.
- El cálculo está en `mapping.ts`.

**Curl alterno con mancuernas: aviso para el dueño**
- `curl-alterno-mancuernas` usa tenset 711, que es el curl con mancuernas **simultáneo**: los dos brazos suben a la vez.
- En el catálogo no hay una clave de curl simultáneo con mancuernas, así que hoy el video no muestra lo que dice el nombre.
- Opciones:
  - (a) alternar en Blender: desfasar medio ciclo el brazo izquierdo y renderizar dos repeticiones;
  - (b) agregar al catálogo "curl con mancuernas" simultáneo y usar este clip ahí;
  - (c) aceptarlo con la nota.
- El piloto lo muestra tal cual. Recomiendo (a) antes de producir los 194.

**Costo**
- 6.6 s por cuadro a 64 muestras (RTX 5070, 1080×1350). Una repetición de ~2.9 s son 87 cuadros por vista.
- 194 × 2 vistas × 87 cuadros × 6.6 s ≈ **62 h de solo render**, más la exportación, la escena y la espera de memoria.
- `cola.ts` mide el tiempo de reloj real por ejercicio y ajusta la cuenta.

**Pendiente (en pausa hasta que haya memoria libre)**
- Fotogramas sueltos de las cámaras nuevas y del resaltado en degradado.
- Render completo de 3 clips × 2 vistas.
- Revisión cuadro a cuadro y hoja lado a lado con MoveKit (solo interna, no se publica).

Los MP4 van en `salida-3d/`, fuera de git.
