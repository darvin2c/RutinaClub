# Demostraciones 3D de ejercicios en Rutina Club: estudio de caminos

Fecha: 10 de diciembre de 2026. Solo investigación: no se construyó nada en el repo y no se descargó ningún modelo ni animación. Del catálogo de Mixamo se consultaron solo los nombres, con su buscador público.

> **Punto de partida.** El 8 de diciembre usted canceló las demostraciones 3D. Por eso la ficha del ejercicio de la app hoy no tiene reproductor. Este estudio sirve para decidir si se reabre ese tema, y cómo.

---

## Parte 1. Para el dueño (sin tecnicismos)

### La respuesta corta

1. **Mixamo no alcanza para el catálogo.** De sus 2,011 animaciones, solo unas 20 son de gimnasio. Por nombre, coinciden con **11 de nuestros 194 ejercicios (6 %)** y otros 7 de forma aproximada (no se vieron los clips). No tiene press de banca, peso muerto, remos, dominadas, zancadas, poleas ni máquinas. Además, ninguna animación trae la barra ni la mancuerna en la mano. El otro 90 % habría que animarlo a mano: es el trabajo más caro de todos.
2. **La licencia de Mixamo deja usarlo en una app de pago**, pero con dos condiciones:
   - no se pueden repartir los archivos sueltos. Si el archivo 3D va dentro de la app o en nuestro servidor, queda en zona gris. Si va convertido en video, está claramente permitido;
   - está prohibido usar cualquier cosa de Mixamo para crear, entrenar, probar o mejorar inteligencia artificial. Mostrar los videos en una app que tiene un entrenador de IA no infringe esa regla. Lo que no se puede es dárselos como material a un modelo de IA.
3. **Ya tenemos algo mejor que Mixamo, y es gratis.** El intento anterior (rama `avatar-3d`) se apoyó en **tenset**, una biblioteca abierta de movimientos con licencia CC BY 4.0, que permite uso comercial citando al autor. Trae los movimientos con la barra, el banco y las máquinas ya colocados. Verifiqué que **158 de nuestros 194 ejercicios (81 %)** tienen ahí un movimiento ya hecho: 146 son el mismo ejercicio y 12 son una variante muy cercana, por ejemplo anillas en lugar de TRX. Lo que usted rechazó no fueron los movimientos: fue **el aspecto del cuerpo**.
4. **En la app conviene video (MP4), no 3D en vivo.** El video se ve igual en cualquier celular, pesa poco, permite cambiar la velocidad y alternar dos ángulos, y es lo que más se acerca al acabado de MoveKit. El 3D en vivo dentro de Flutter todavía usa herramientas inmaduras y se vería peor en un Android de gama media. Lo que se pierde es girar la cámara libremente y cambiar el músculo resaltado en el momento.

### Lo que recomiendo, en una frase

Usar los movimientos de **tenset** para 158 ejercicios. Para los 36 que faltan: **openrep** (gratis, CC0) en 3, **Mixamo solo donde encaja** (burpees, saltos de tijera, saltar soga, salto al cajón, trote, gradas) y el resto animado por nosotros. Arreglar el cuerpo écorché y **renderizar todo a video** en nuestra PC. No hace falta comprar nada.

### Qué necesito de usted

| # | Decisión o acción | Por qué |
|---|---|---|
| 1 | Reabrir el tema 3D, sí o no | Hoy está cancelado y la app ya se diseñó sin reproductor. |
| 2 | Aprobar el **piloto de 3 ejercicios** (press de banca, curl y sentadilla) comparados lado a lado con MoveKit | No conviene producir 194 videos sin su visto bueno del aspecto. |
| 3 | Aceptar una línea de créditos ("Movimientos: tenset, © Vladyslav Okuskov, CC BY 4.0" y "BodyParts3D, © DBCLS, CC BY 4.0") en la pantalla Acerca de | Lo exige la licencia gratuita. |
| 4 | Aceptar que los videos se sirvan desde el VPS (alrededor de 0.5 a 1 GB en total) y se guarden en el celular a medida que se ven | No caben dentro de la app. |
| 5 | Si se usa Mixamo para los huecos: crear o usar **su propia cuenta Adobe** (gratis) y aceptar sus términos | La licencia es para quien descarga. Conviene que sea la empresa. |
| 6 | Dejar la PC con la tarjeta gráfica renderizando unos días | El render de 194 ejercicios toma, según mi estimación, de 30 a 130 horas de máquina. Todavía no está medido. |

---

## Parte 2. Evidencia y detalle técnico

### 2.1 Qué se logró y qué falló en la rama `avatar-3d`

Fuente: `git log` de la rama y los archivos del worktree `claude-work-datos`.

- **c495843**: exportador desde tenset, con 3 ejercicios de prueba en GLB (621 a 708 KB cada uno, con equipo) y una hoja de contacto.
  - El resaltado se hacía con máscaras del atlas anatómico.
  - El aspecto, en tiempo real, era según la tarea 07 un "maniquí liso gris con short negro y músculos pintados como manchas". **Es el que usted calificó de "pésimo".** La hoja de contacto actual (`revision/hoja-de-contacto.png`) se regeneró en el commit siguiente y conserva ese estilo de maniquí en tiempo real.
- **22d5a3e**: se reescribió la tarea 07 (`docs/tareas/07-avatar-3d.md`) con la vara de MoveKit:
  - écorché sin rostro, rojo `#e8453c`, equipo del mismo material y estudio blanco roto;
  - MP4 en 3/4 y lateral, más un pase de máscara.
- **77e75c6**: técnica corregida. El press baja al pecho bajo, el curl arranca desde abajo y los agarres quedan cerrados.
- **8858d17** y cambios sin confirmar en `render.py`: render en **Blender Cycles**. El écorché toma el relieve muscular de tenset desplazado de verdad, con estudios claro y oscuro.
- **Estado real al detenerse:**
  - Cuerpo Cycles: va por buen camino en torso, brazos y piernas. Pero las **manos salen deformadas** (dedos retorcidos) y la cabeza y el cuello se ven raros. Lo vi en `C:/src/3dsrc/revision/cuerpo/tres-cuartos.jpg`.
  - Una prueba con músculos de **BodyParts3D** quedó rota: le faltan las piernas y la columna es una pieza sólida (`revision/bodyparts3d/frente-claro-resaltado.png`).
  - No se llegó a producir **ningún MP4 final**.
  - De los 36 movimientos propios (`custom/`), **no se escribió ninguno**: solo existe el registro vacío.
- **Conclusión:** la parte difícil (los movimientos con equipo y técnica correcta) ya existe para el 81 %. Lo que falló fue el **cuerpo y el acabado**. Mixamo no arregla eso, porque sus personajes tampoco son écorchés con músculos separados.

### 2.2 Licencia de Mixamo, con fuentes oficiales

| Pregunta | Respuesta | Fuente |
|---|---|---|
| ¿Uso comercial en una app de pago? | **Sí.** "You can use both characters and animations royalty free for personal, commercial, and non-profit projects", con ejemplos como ilustraciones, impresión 3D, películas y videojuegos. | FAQ oficial de Adobe: [helpx.adobe.com/creative-cloud/faq/mixamo-faq.html](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html). Leída en la [copia de Wayback del 7-dic-2026](https://web.archive.org/web/20261207132729/https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html), porque Adobe bloquea la lectura automática. |
| ¿Qué tipo de material es? | **Interpretación mía** (Adobe no lo dice expresamente para Mixamo): encajan como "Content Files", es decir, "Adobe assets provided as part of the Services and Software". Dan una licencia **personal, no exclusiva e intransferible** "to use the Content Files to create your end use". La "End Use" es "the derivative application or product authored by you". | [Adobe General Terms of Use, §3.6](https://www.adobe.com/legal/terms.html) (vigentes desde el 3-oct-2025) |
| ¿Distribuir los GLB dentro de la app o servirlos desde nuestro servidor? | **Zona gris.** Los términos dicen "You may reproduce and distribute Content Files only in connection with your End Use" y "under no circumstances can you distribute the Content Files on a stand-alone basis, outside of the End Use". Un GLB dentro del APK se usa "en conexión" con la app. Pero cualquiera puede extraerlo del APK o bajarlo de la URL del servidor como archivo suelto, y eso se parece a repartirlo "stand-alone". Ninguna fuente oficial resuelve el caso. El FAQ comunitario (no oficial) dice "the only thing you can't do is distribute the raw character and animation files". **Un MP4 renderizado está claramente dentro de lo permitido** (equivale a "films"). | Mismos §3.6. [Post comunitario de 2022, no oficial](https://community.adobe.com/questions-696/mixamo-faq-licensing-royalties-ownership-eula-and-tos-589400). |
| ¿Restricción de IA? | **Sí, y es amplia.** Cita textual: "You will not, and will not instruct or allow third parties to, use the Services or Software (or any content, data, output, or other information received or derived from the Services or Software) to directly or indirectly create, train, test, or otherwise improve any machine learning algorithms or artificial intelligence systems, including, but not limited to, any architectures, models, or weights." | [Mixamo Additional Terms (23-jun-2021)](https://wwwimages2.adobe.com/content/dam/cc/en/legal/servicetou/Mixamo-Addl-Terms-en_US-20210623.pdf) y [General Terms §17](https://www.adobe.com/legal/terms.html) |
| ¿Atribución? | No es obligatoria. | FAQ comunitario (no oficial) |

**Implicaciones para Rutina Club:**
- Ningún clip, pose o dato derivado de Mixamo puede usarse para crear, entrenar, ajustar o evaluar un modelo de IA. Mostrarle el video al usuario en una app que tiene IA no es eso, y está permitido.
- Tampoco se pueden comparar contra Mixamo los resultados de un generador de movimiento por IA ("test" está prohibido).
- Por eso conviene marcar en los metadatos qué videos vienen de Mixamo y mantenerlos fuera de cualquier canal de IA.
- La licencia es "personal" del que descarga. La cuenta debe ser la de la empresa o la del dueño, no la de un tercero.
- Aparte: tenset prohíbe Mixamo en *su* proyecto. Es una política interna de ellos, no evidencia legal, y no nos obliga.

### 2.3 Cobertura de Mixamo sobre los 194 ejercicios

**Método.**
- Consulté el buscador público de Mixamo (`/api/v1/products`, solo metadatos JSON).
- Resultado: 2,484 entradas, 2,011 animaciones únicas.
- Filtré por términos de ejercicio (squat, curl, press, row, deadlift, bench, lunge, pull up, crunch, plank, kettlebell, rope, treadmill, etc.).
- **Animaciones de gimnasio que existen:**
  - Air Squat, Air Squat Bent Arms, Back Squat, Overhead Squat y Pistol;
  - Bicep Curl, Push Up, Jump Push Up, Plank, Situps, Bicycle Crunch y Circle Crunch;
  - Burpee, Jumping Jacks, Jumping Rope y Box Jump;
  - Kettlebell Swing, Snatch y Sumo High Pull;
  - además, caminar, trotar, subir escaleras, colgarse y trepar soga.
- **No existen** (cero resultados): bench, deadlift, row, lunge, pull up, dip, dumbbell, barbell, treadmill, bike ni ningún ejercicio en polea o máquina.

**Por ejercicio.** Las coincidencias son **por nombre y descripción**, sin ver el clip. "Exacto" quiere decir que el nombre es el mismo ejercicio; "aprox." quiere decir que es una variante que habría que corregir a mano.

| Ejercicio del catálogo | Animación de Mixamo | Calidad del encaje | Falta el objeto |
|---|---|---|---|
| sentadilla-libre | Air Squat | exacto | no |
| sentadilla-con-barra | Back Squat | exacto | **barra** |
| sentadilla-pistola | Pistol | exacto | no |
| planchas-flexiones-de-pecho | Push Up | exacto | no |
| plancha | Plank | exacto | no |
| bicicleta-abdominal | Bicycle Crunch | exacto | no |
| burpees | Burpee | exacto | no |
| saltos-de-tijera | Jumping Jacks | exacto | no |
| saltar-soga | Jumping Rope | exacto | **soga** |
| saltos-al-cajon | Box Jump | exacto | **cajón** |
| swing-con-kettlebell | Kettlebell Swing | exacto | **kettlebell** |
| curl (uno de los curls de pie) | Bicep Curl | aprox. (no se pudo confirmar si es con barra o mancuerna sin ver el clip) | **barra o mancuerna** |
| crunch-abdominal | Situps | aprox. (abdominal completo, no crunch) | no |
| sentadilla-goblet-con-kettlebell | Air Squat Bent Arms | aprox. | **kettlebell** |
| trote-en-faja | jog o run en el sitio | aprox. | **faja** |
| caminata-inclinada-en-faja | Walking | aprox. | **faja inclinada** |
| escaladora-de-gradas | Ascending Stairs | aprox. | **máquina** |
| colgarse-barra | Hanging Idle | aprox. | **barra fija** |
| cargada-de-potencia | (Snatch es otro levantamiento) | no sirve | n/a |
| los otros 176 | n/a | **sin animación** | n/a |

**Por grupo de equipo** (exacto + aproximado sobre el total del grupo):

| Equipo | Ejercicios | Con Mixamo |
|---|---|---|
| barra | 25 | 1–2 |
| mancuernas | 31 | 0–1 |
| máquina | 33 | 0–3 (cardio, aproximados) |
| polea | 23 | 0 |
| peso corporal | 32 | 7–9 |
| banco | 7 | 0 |
| kettlebell | 12 | 1–2 |
| banda | 10 | 0 |
| otro | 21 | 2 |
| **Total** | **194** | **11 exactos (6 %) + 7 aprox. (4 %) ≈ 18 (9 %)** |

**Comparación con tenset.** Hay **158 de 194 (81 %)** ya mapeados en `packages/db/seed/3d/mapping.ts`.
- Verifiqué que los 155 ids distintos usados (3 se reutilizan) tienen movimiento horneado en el commit fijado de tenset (`src/features/figure/motion/baked`, con 298 archivos).
- Con el mismo criterio que para Mixamo: **146 son el mismo ejercicio y 12 son una variante** anotada en `mapping.ts`. Ejemplos: anillas por TRX, barra Z por barra recta, curl 21 mostrado como curl completo, hip thrust en Smith en lugar de la máquina. Es decir: tenset 75 % exacto + 6 % aproximado, contra Mixamo 6 % + 4 %.
- Faltan 36: cardio en máquinas, kettlebell, trineo, llanta, wall ball, cargada, turco, agarres y algunos de banda.
- **Mixamo cubre justamente 4 de esos 36 de forma exacta** (burpees, saltos de tijera, saltar soga y salto al cajón) **y 4 de forma aproximada** (trote, caminata en faja, gradas y colgarse). Ahí está su valor real: tapar huecos, no ser la base.

### 2.4 Calidad de técnica de Mixamo

- **No vi los clips** (son binarios y la consigna era no descargar). Lo que sigue se basa en los nombres y descripciones de Mixamo, en el FAQ y en cómo funciona Mixamo. Hay que confirmarlo mirando los clips en mixamo.com.
- Mixamo es captura de movimiento **pensada para videojuegos**: transiciones "Start/End … From Fitness Idle", repeticiones al ritmo del actor y sin un tempo controlado de 1 s / pausa / 1 s.
- **No hay ejercicios con carga externa** salvo Back Squat, Kettlebell Swing, Snatch y Sumo High Pull. En todos ellos el actor **agarra el aire**: Mixamo no entrega objetos.
- **El problema del agarre:**
  - para poner una barra hay que modelarla, pegarla a un hueso de la mano y forzar la otra mano con IK para que no se separe ni atraviese la barra;
  - hay que cerrar los dedos sobre el agarre, porque las poses de mano de Mixamo no están hechas para el diámetro de una barra;
  - en tenset todo esto ya está resuelto (agarres, colisiones y sitios de mano por implemento; ver `docs/FAMILIES.md` de tenset).
- **Personajes.** Los de Mixamo (X Bot, Y Bot, etc.) no son écorchés y no tienen músculos separados, así que no sirven para resaltar.
  - Se podría subir nuestro propio cuerpo al auto-rigger. Sus requisitos: humanoide, pose neutra, malla limpia y sin piezas sueltas ([FAQ](https://web.archive.org/web/20261207132729/https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html)).
  - El esqueleto y los pesos generados también serían "Content Files" de Adobe, con las mismas restricciones.

### 2.5 Cómo mostrarlo en Flutter

La app usa Flutter con Dart `^3.14.2` (la imagen de pruebas es 3.50.2) y hoy no tiene `video_player` ni webview. El contrato `docs/API.md` (líneas 117-121) **ya define `demo3d` con `videoUrl`, `verticalVideoUrl`, `maskUrl` y `posterUrl`**: el camino de video ya está previsto.

| Opción | Cómo funciona | Estado | Peso y rendimiento (gama media) | ¿Resaltar un músculo? |
|---|---|---|---|---|
| [`model_viewer_plus`](https://pub.dev/packages/model_viewer_plus) 1.10.0 | `<model-viewer>` de Google dentro de un WebView | Maduro pero con un año sin publicar. Pide minSdk 24 y tráfico cleartext a localhost. El propio paquete avisa de "render quality may be low on some mobile devices". | Paquete liviano (usa el WebView del sistema), pero WebGL en WebView consume bastante memoria. *No medido.* | Solo vía JS con la API de materiales de model-viewer (*no verificada*), y el modelo debe tener cada músculo como material o malla aparte. |
| [`flutter_scene`](https://pub.dev/packages/flutter_scene) 0.24.6 | Motor 3D nativo sobre Impeller / Flutter GPU | Pre-1.0, "evolving quickly" y con cambios incompatibles entre versiones menores. Exige Flutter ≥3.47 y activar Flutter GPU en el manifest. | Nativo, sin WebView. Rendimiento en Android medio *no medido* (Flutter GPU es reciente). | Sí: materiales PBR y shaders propios (`.fmat`). Se puede pintar con una máscara por músculo. |
| [`three_js`](https://pub.dev/packages/three_js) 0.3.0 (Dart) | Port de three.js sobre ANGLE | Pre-1.0, editor no verificado. Lista de fallos conocidos en Android (morph targets, RGBE). No documenta animación con esqueleto. | *No medido.* Riesgo alto. | En teoría sí. En la práctica, sin garantías. |
| [`thermion_flutter`](https://pub.dev/packages/thermion_flutter) 0.8.0 | Filament (el motor PBR de Google) | Activo, pre-1.0. Soporta glTF, esqueleto y morph. | La librería nativa pesa varios MB (5.7–7.8 MB en Linux según su página). Compilar materiales en el equipo suma 8–45 MB. | Sí, con materiales propios. |
| **Video MP4** con [`video_player`](https://pub.dev/packages/video_player) (oficial de Flutter; tiene [`setPlaybackSpeed` y `setLooping`](https://pub.dev/documentation/video_player/latest/video_player/VideoPlayerController-class.html)) | Clip prerenderizado en Blender | Estable, oficial. | Decodificación por hardware: fluido en cualquier Android. Unos 1–2 MB por clip (meta de la tarea 07: ≤2 MB). | Fijo en el render (rojo). Para teñirlo con el color de la marca está el pase de máscara, pero exige un shader de composición. |

**Video frente a 3D en vivo, honestamente:**

| | Video MP4 | 3D en vivo (GLB) |
|---|---|---|
| Calidad visual | **La de Cycles**: sombras suaves, oclusión, subsurface. Es lo único que se acerca a MoveKit. | En tiempo real, en un celular medio: claramente inferior. Fue el aspecto rechazado. |
| Velocidad 0.5× / 1× | Sí (`setPlaybackSpeed`) | Sí |
| Ángulos | 2 o 3 fijos (3/4, lateral, vertical) | Libres (girar con el dedo) |
| Músculo resaltado | Fijo por clip (o teñible con máscara) | Cambiable en vivo |
| Peso | ~1–2 MB × clip × ángulo. Unos 0.5–1 GB en servidor; el usuario baja solo lo que mira y queda en caché para entrenar sin red. | ~0.6–0.7 MB por ejercicio con equipo (medido en `meta.json`). Menos si se comparte un solo cuerpo. |
| Licencia con Mixamo | **Claramente permitido** | Zona gris (archivo extraíble) |
| Riesgo técnico | Bajo | Alto (paquetes pre-1.0, Flutter GPU nuevo) |
| Costo de producción | Horas de render (ver 2.7) | Sin render, pero el cuerpo y los materiales deben verse bien en el celular, y eso es más difícil |

**Web (panel y Astro).** Ahí sí es razonable 3D en vivo con Three.js / React Three Fiber, o con `<model-viewer>`: tenset mismo está hecho en R3F. **Pero solo con material de tenset o propio, nunca con GLB de Mixamo servidos al navegador.**

### 2.6 Otras fuentes con licencia comercial (sin ExerciseDB, Gym visual ni derivados)

| Fuente | Qué aporta | Licencia | ¿Apta? |
|---|---|---|---|
| **tenset** ([github.com/vladokuskov/tenset](https://github.com/vladokuskov/tenset), [demo](https://tenset-app.vercel.app)) | ~300 ejercicios con movimiento, equipo, agarres y mapas de músculos. Ya integrado en la rama. | Código MIT. Datos, cuerpo y movimientos **CC BY 4.0** (`ATTRIBUTION.md`). | **Sí, es la base.** Exige atribución. |
| **openrep** ([github.com/s1n7ax/openrep](https://github.com/s1n7ax/openrep)) | 320 animaciones en JSON por fotogramas clave (≥2 poses por repetición). Más simples que las de tenset. Cubren 3 de nuestros 36 huecos: `air-bike` (bicicleta de aire), `upright-barbell-row` (remo al mentón) y `windmills` (molino). | **CC0** para animaciones, ejercicios y rutinas (`docs/data-format.md`). El código es GPL-3.0. Sus fichas de ejercicios y fotos vienen de free-exercise-db (Unlicense), que tenset prohíbe en su proyecto. | Sí para las animaciones, revisando su calidad. No usar sus fotos ni sus textos. |
| **MPFB2 / MakeHuman** ([github](https://github.com/makehumancommunity/mpfb2)) | Cuerpo base, esqueleto y pesos (el cuerpo de tenset sale de aquí) | **CC0** (citado en el `ATTRIBUTION.md` de tenset) | Sí |
| **BodyParts3D** ([DBCLS](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/)) | Músculos 3D separados (útiles para máscaras) | **CC BY 4.0** según el licenciante. Los OBJ de 2013 aún dicen CC BY-SA 2.1 JP en la cabecera (nota de tenset). | Sí, con atribución. Nuestra prueba quedó incompleta. |
| **Z-Anatomy** ([github](https://github.com/Z-Anatomy)) | Anatomía completa | **CC BY-SA 4.0**: lo confirma el `LICENSE.txt` de la copia local en `C:/src/3dsrc/zanatomy`. **Obliga a compartir igual** lo derivado. | No recomendado |
| **CMU Mocap** ([mocap.cs.cmu.edu](https://mocap.cs.cmu.edu/)) | Captura de movimiento libre: casi solo saltos de tijera, estiramientos, yoga y algo de "weight lifting" | Textual: "You may include this data in commercially-sold products, but you may not resell this data directly, even in converted form" y "may be copied, modified, or redistributed without permission" ([FAQ](https://mocap.cs.cmu.edu/faqs.php)) | Sí, pero aporta poco de gimnasio. Las versiones FBX de terceros pueden tener otra licencia (por ejemplo [CC BY-NC](https://data.4tu.nl/datasets/0448aab2-3332-449f-a8e2-d208cb58c7df)). |
| **AMASS** ([licencia](https://amass.is.tue.mpg.de/license.html)) | Gran base de movimiento (y base de HumanML3D) | **No comercial**: "Any other use, in particular any use for commercial purposes, is prohibited". También prohíbe entrenar modelos para uso comercial. Las licencias de SMPL y HumanML3D no se leyeron. | **No.** Tampoco los generadores entrenados con AMASS (la mayoría de los modelos académicos de texto a movimiento). |
| **NVIDIA Kimodo** ([README](https://raw.githubusercontent.com/nv-tlabs/kimodo/58e781898b3d7e328a676a75d3e338c45dce3ad9/README.md)) | Texto a movimiento de código abierto, entrenado con 700 h de mocap "commercially-friendly" (Bones Rigplay) | Variantes SOMA y G1 bajo [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/): "Models are commercially usable" y "NVIDIA claims no ownership rights in outputs". La variante SMPL-X es solo para investigación. | **Sí, como borrador** para los 25 huecos que nadie cubre. Genera solo el cuerpo, sin equipo, y la técnica de gimnasio no está probada. Hay que retargetear del esqueleto SOMA al nuestro y pulir en Blender. Necesita GPU (*no probado*). |
| **HY-Motion 1.0** (Tencent) | Texto a movimiento | Licencia comunitaria propia. Según un [issue del repo](https://github.com/Tencent-Hunyuan/HY-Motion-1.0/issues/49), excluye UE, Reino Unido y Corea del Sur. *Texto de la licencia no leído.* | Dudosa. tenset la prohíbe en su proyecto. |
| **Rokoko Text-to-Motion** ([página](https://www.rokoko.com/products/studio/text-to-motion)) | Texto a movimiento | Uso comercial permitido, pero solo para usuarios de prueba o de pago | No (el dueño no compra) |
| Paquetes de Fab o Unity Asset Store (barbell, dumbbell, calisthenics) | Cientos de ejercicios con barra y mancuernas | De pago | No (no se compra) |

### 2.7 Esfuerzo y costo de cada camino (sin comprar nada)

Las cifras de días son **estimaciones**: nadie ha medido todavía cuánto toma animar o renderizar un ejercicio en este proyecto.

**Render** (igual para los caminos con video):
- 162 cuadros por clip (2 repeticiones, unos 5.4 s a 30 fps), 2 ángulos más vertical y máscara;
- Cycles a 64 muestras con denoise, 1080×1350, en la RTX 5070 Laptop de la PC;
- unos 490 cuadros en color por ejercicio (3/4, lateral y vertical; la máscara es casi gratis). Con un estimado de 1–4 s por cuadro, son unos 8–32 min por ejercicio y **~30–130 horas de máquina para 194**;
- el primer paso del piloto es medirlo.

| Camino | Qué hay que hacer | Esfuerzo estimado | Costo en dinero | Riesgos |
|---|---|---|---|---|
| **A. Mixamo como base** (propuesta del dueño) | Bajar ~18 animaciones; rigear nuestro cuerpo en el auto-rigger; modelar todo el equipo; fijar agarres con IK; **animar a mano unos 176 ejercicios** con técnica correcta; render. | 176 × 0.5–1.5 días ≈ **90–260 días-persona**, más render | 0 | Zona gris de licencia si se envían GLB. Restricción de IA. Técnica de juego, no de gimnasio. Es el camino más largo. |
| **B. tenset + cuerpo arreglado + MP4** (recomendado) | Arreglar manos, cabeza y cuello del écorché; resaltado por músculo; render de 158; escribir 36 movimientos propios. | Cuerpo y acabado: 5–10 días. 36 movimientos: 25–45 días (menos con Mixamo y Kimodo). Integrar el video en la app: 2–3 días. Render: ~30–130 h de máquina. | 0 (VPS existente para servir) | El aspecto debe pasar su revisión. Atribución CC BY obligatoria. |
| **C. tenset + 3D en vivo en la app** | Lo de B (sin render) más un visor 3D en Flutter (flutter_scene o thermion), con materiales y máscara en el celular | B − render + 10–20 días de visor y ajuste de rendimiento | 0 | Paquetes pre-1.0. Calidad visual menor que el video. Hay que probar en gama media. |
| **D. Todo con IA de texto a movimiento** (Kimodo) | Generar 194; colocar equipo y agarres; pulir técnica a mano | Similar a A: la limpieza domina | 0 | Calidad de gimnasio sin probar. Hace falta GPU y montaje. |

---

## Parte 3. Recomendación: camino B, por fases

**Fase 0. Decisión (usted, 1 día).** Reabrir o no el 3D. Si se reabre, la ficha del ejercicio vuelve a tener un espacio para el video, que el contrato ya tiene previsto.

**Fase 1. Piloto de aspecto** (unos 1–2 semanas, sin publicar nada):
- arreglar el écorché de Cycles: manos (pose de agarre, pesos), cabeza lisa y cuello;
- máscara por músculo limpia (tenset ya trae los mapas; BodyParts3D solo si hace falta más detalle);
- renderizar press de banca, curl y sentadilla en 3/4 y lateral, y **medir los segundos por cuadro**;
- entregarle una hoja lado a lado con MoveKit. **No se avanza sin su visto bueno.**

**Fase 2. Producción de los 158 de tenset** (unos 2–3 semanas, la mayor parte render desatendido):
- MP4 H.264 de ≤2 MB por clip, con póster y pase de máscara;
- se suben al VPS bajo `/media/3d/<clave>/`;
- en la app: `video_player` con bucle, botones 0.5× y 1×, alternar 3/4 y lateral, caché local para entrenar sin red, y créditos CC BY.

**Fase 3. Los 36 que faltan** (unos 4–8 semanas):
- **openrep** (CC0) para bicicleta de aire, remo al mentón y molino, revisando su calidad.
- **Mixamo** para burpees, saltos de tijera, saltar soga y salto al cajón, más trote, caminata en faja, gradas y colgarse como base corregida:
  - retarget a nuestro cuerpo;
  - equipo modelado por nosotros;
  - **solo salen en video**, nunca como GLB;
  - marcados como `source: mixamo` y excluidos de toda tubería de IA;
- el resto (kettlebell, trineo, llanta, wall ball, cargada, turco, agarres, bandas, máquinas de cardio):
  - con el sistema de plantillas de tenset;
  - opcionalmente con **Kimodo** como borrador de movimiento;
  - pulidos a mano.

**Fase 4 (opcional, después).** Visor 3D interactivo en la **web** (panel o Astro) con R3F y el material propio o de tenset (CC BY, distribuible). En la app, reevaluar `flutter_scene` cuando llegue a 1.0.

**Lo que descarto y por qué:**
- **Mixamo como base:** cubre el 9 % y obligaría a animar a mano el 91 %.
- **GLB de Mixamo en app o servidor:** riesgo de licencia que no hace falta correr.
- **AMASS y lo entrenado con él:** no comercial.
- **Paquetes de pago:** el dueño no compra.
- **ExerciseDB, Gym visual y derivados:** prohibidos en el proyecto.

---

### Lo que no se verificó (para no dar nada por hecho)

- La técnica real de los clips de Mixamo (no se vieron): las coincidencias son por nombre.
- La calidad de las animaciones de openrep.
- La API de materiales de `<model-viewer>` para resaltar un músculo (no se leyó su documentación) y el backend ExoPlayer de `video_player` (su documentación confirma `setPlaybackSpeed` y `setLooping`, pero no nombra el backend de Android).
- Si el "Bicep Curl" de Mixamo es con barra o con mancuerna.
- Los tiempos de render reales.
- El FPS y la memoria de cada visor 3D en un Android de gama media.
- El peso exacto en el APK de flutter_scene y thermion.
- El texto completo de la licencia de HY-Motion, y las de SMPL y HumanML3D.
- La calidad de Kimodo en ejercicios de gimnasio.
- Si un GLB de Mixamo enviado dentro de la app cuenta como distribución "stand-alone": Adobe no lo aclara. Solo una consulta escrita a Adobe lo resolvería.
