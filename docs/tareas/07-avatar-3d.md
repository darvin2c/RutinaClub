# Tarea 07 — Demostraciones 3D de ejercicios (agente de datos)

Lee `docs/SPEC.md` §3. Objetivo: **cada uno de los 194 ejercicios** de `packages/db/seed/data/exercises.json` con una animación 3D de un avatar (no persona real) que la app muestra en vivo.

1. Estudia a fondo vladokuskov/tenset (CC BY 4.0, código MIT, cuerpo MPFB2 CC0) y s1n7ax/openrep (datos CC0, código GPL: no copies su código). Verifica licencias archivo por archivo y documenta en `data/3d/LICENCIAS.md` (atribución CC BY incluida en la app).
2. Produce un `.glb` por ejercicio (un solo avatar consistente, neutro, estilizado y atractivo; animación en bucle; < 1.5 MB cada uno, Draco/meshopt), con metadatos de músculos para resaltarlos (material o vertex groups por músculo). Mapea cada ejercicio nuestro a su animación; si alguno no existe en las fuentes, créalo (Blender en modo consola en `C:\src\blender` + scripts Python reproducibles en `packages/db/seed/3d/`), nunca lo dejes sin animación.
3. Revisa a ojo cada animación (render de 3 cuadros por ejercicio a PNG en `data/3d/revision/` y una hoja de contacto) — que el movimiento sea correcto y seguro.
4. Salida: `packages/db/seed/data/3d/<key>.glb` (o Git LFS si el total pasa 150 MB) y `exercises.json` con `demo3d`. PR contra `darvin/gym-saas-android-app`.
