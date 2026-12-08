# Tarea 06 — API completa (agente de la API)

Lee `docs/SPEC.md` (actualizado: ya no hay MVP) y `docs/ACEPTACION.md`. Implementa y actualiza `docs/API.md` en el mismo PR:

1. **Mensajes en tiempo real**: `GET /api/threads/:clientId/stream` (SSE con `Authorization` o cookie; eventos `message`, `read`), fotos en mensajes (multipart), leído/no leído por persona. Mantén los endpoints actuales.
2. **Notificaciones**: tabla de dispositivos (`POST /api/devices {token, platform}` / `DELETE`), preferencias (`GET/PUT /api/me/notification-prefs`, con hora de recordatorios), envío por FCM HTTP v1 (`FCM_SERVICE_ACCOUNT_JSON`), bandeja `GET /api/notifications` + marcar leídas (para el panel y la app). Eventos de la SPEC §9 y un programador para recordatorios (entrenar, comidas, check-in semanal, membresía por vencer) respetando la zona horaria. Sin credenciales FCM: se guarda en la bandeja y se registra en log (y se informa al supervisor como dependencia de credenciales).
3. **Cuentas**: restablecer contraseña y verificar correo (Better Auth, con plantillas de correo en español con la marca de la organización cuando aplica), cambiar contraseña, cerrar todas las sesiones, eliminar cuenta (anonimiza el historial en las organizaciones).
4. **Avatar 3D**: campo `demo3d: { url, durationS, muscles: string[] } | null` en `Exercise` y servir los `.glb` (los produce la tarea 07; coordina el formato con ese agente vía el supervisor).
5. **Postgres real**: instala un Postgres portable en `C:\src\pgsql` (zip de EnterpriseDB, sin admin), corre migraciones, seed y **toda la suite** contra Postgres además de PGlite; añade un job de CI con servicio postgres.
6. Revisión de robustez: límites de tamaño, paginación en listas (clientes, alimentos, mensajes, entrenamientos), índices, errores en español en todo, rate limit de login.
Pruebas de cada cosa. PR contra `darvin/gym-saas-android-app`.
