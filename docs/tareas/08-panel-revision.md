# Tarea 08 — Panel: completo y revisado al detalle (agente del panel)

Lee `docs/SPEC.md` (ya no hay MVP) y `docs/ACEPTACION.md`.
1. Integra lo nuevo de la API cuando llegue (el supervisor avisa): mensajes en tiempo real con fotos, bandeja de notificaciones con campana, restablecer contraseña, verificar correo, cambiar contraseña, cerrar sesiones, eliminar cuenta, ejercicios con visor 3D (`<model-viewer>` o three.js) en la biblioteca y en el editor de rutinas, paginación.
2. **Revisión exhaustiva** según `docs/ACEPTACION.md` puntos 1–3: recorre cada pantalla con cada rol, con organización nueva vacía y con la demo; capturas 1440 y 390 en claro y oscuro con dos marcas en `apps/web/docs/revision/`; corrige todo lo que encuentres (lista de hallazgos y su arreglo en `apps/web/docs/revision/hallazgos.md`).
3. Pulido de experiencia dentro del estándar sallca: transiciones suaves, estados de carga con skeletons, optimistic updates, atajos de teclado en tablas, confirmaciones claras, toasts útiles, formularios que no pierden datos.
4. e2e de todos los flujos nuevos. PR contra `darvin/gym-saas-android-app`.
