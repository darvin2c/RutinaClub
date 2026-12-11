# Licencias y atribución de las demostraciones 3D

Los videos de ejercicios (`render.ts` → `blender/render.py`) se hacen con material de terceros que **exige atribución**. La app y la web deben mostrar estos créditos en "Acerca de" (o junto al reproductor):

> Movimientos y figura base: **tenset**, © 2026 Vladyslav Okuskov, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — https://github.com/vladokuskov/tenset
> Contornos musculares: **BodyParts3D**, © The Database Center for Life Science (DBCLS), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
> Modificado por Rutina Club: cuerpo écorché sin rostro, materiales, iluminación, tempo y render en video.

| Fuente | Qué se usa | Licencia | Obligación |
|---|---|---|---|
| tenset (commit `1b6b6b0`, ver `tenset.ts`) | movimientos horneados y sus plantillas, figura `body.glb`, agarres, equipo, mapa de relieve y atlas de regiones | Datos y medios CC BY 4.0; código MIT (solo herramienta de compilación, no se distribuye) | Atribuir, enlazar la licencia e indicar que hubo cambios |
| BodyParts3D (a través del atlas de regiones de tenset) | contornos de cada músculo para la máscara roja | CC BY 4.0 (los OBJ de 2013 aún dicen CC BY-SA 2.1 JP; el licenciante cambió a CC BY 4.0) | Atribuir; sin aval de DBCLS |
| MakeHuman / MPFB2 (la figura de tenset sale de aquí) | malla base, esqueleto y pesos | CC0 1.0 | Ninguna (se agradece) |
| Blender, FFmpeg/x264 | herramientas | GPL | No alcanza a los archivos producidos |

**No se usa:** Mixamo (fase 1), ExerciseDB, Gym visual ni derivados, ni ningún archivo de MoveKit. Las capturas públicas de MoveKit se usan solo como referencia de revisión interna, fuera del repo (`C:/src/3dsrc/movekit-ref`), y no se publican.

**Z-Anatomy** (CC BY-SA 4.0) no entra en ningún video: el experimento de `bp3d/` que lo leía quedó fuera del commit.
