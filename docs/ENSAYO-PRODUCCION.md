# Ensayo general de producción (en local)

**Fecha:** 2026-12-12. **Objetivo:** levantar `compose.prod.yaml` tal como va al VPS, con una base vacía, y recorrer el primer día real:
1. el alta de un gym desde el panel;
2. un profesional que se une desde la app;
3. su primera clienta y el primer plan con IA;
4. el correo de cada paso.

Sin tocar el VPS ni Cloudflare, y sin secretos reales.

**Qué se ensayó:** la base del 2026-12-12 más los PR de seguridad y correo, unidos en local: #88, #89, #90, #91, #92 y #94. Con los seis juntos, la suite de la API pasa (264 pruebas, con mailpit).

## Cómo se levantó

1. **Compose.** Podman en Windows no trae proveedor de Compose. Se usó `docker-compose` v5.8.1, bajado del release oficial con su checksum verificado, apuntado con `PODMAN_COMPOSE_PROVIDER`. En el VPS es `docker compose`.
2. **`infra/prod/.env` de prueba** (está en `.gitignore`):
   - `POSTGRES_PASSWORD` y `BETTER_AUTH_SECRET` generados al azar con `openssl rand`;
   - `PUBLIC_API_URL` y `BETTER_AUTH_URL` en `http://localhost:3301`, `WEB_ORIGIN` en `http://localhost:4173`;
   - `CLIENT_IP_HEADER=cf-connecting-ip`, como en el VPS;
   - `SMTP_URL=smtp://mailpit:1025`;
   - sin claves de IA (modo simulado), sin FCM y `CLOUDFLARE_TUNNEL_TOKEN=ensayo-sin-tunel` (el túnel no se levanta).
3. **Un archivo aparte, solo del ensayo**, que suma `mailpit` a la red del stack, con su interfaz en `127.0.0.1:28025`. `compose.prod.yaml` no se cambió.
4. **Los comandos:**
   ```bash
   C="podman compose -p rutinaclub-ensayo --env-file infra/prod/.env -f compose.prod.yaml -f ensayo.override.yaml"
   $C build api migrate
   $C up -d postgres migrate mailpit api
   ```
5. **El panel:** `VITE_API_URL=http://localhost:3301 pnpm --filter web build` y luego `vite preview --port 4173`. Es el mismo `dist` que va a Pages.

## Resultados

| Paso | Resultado |
|---|---|
| Imagen (Dockerfile del repo) | construye; `dist/` trae `index.js`, `probar-correo.js` y las migraciones |
| Base vacía → `migrate` → `api` | **9 s**. Catálogo: 201 ejercicios, 1631 alimentos (255 en el catálogo de fotos) y 12 grupos de intercambio. `migrate` sale con 0 |
| Arranque de la API | Postgres, IA simulada (lo avisa), push sin FCM (lo avisa), **«Correo: SMTP listo (mailpit)»** |
| Cabeceras en `/api/health` | nosniff, `X-Frame-Options DENY`, CSP `default-src 'none'`, `Referrer-Policy`, `Permissions-Policy`, **HSTS**, `Vary: Origin` |
| **Alta del gym desde el panel** | crear cuenta → «¿Cómo trabajas?» → datos del gym (Bellavista, Callao) → marca azul → invitar a una entrenadora → Reportes con «3 de 5 listos». **Sin respuestas 4xx/5xx ni errores en la consola** |
| Correos del alta | «Confirma tu correo» a la dueña y «Marta Ríos te invita a Gym Ensayo Callao» a la entrenadora, por SMTP |
| **Profesional que se une** | primero con las llamadas de la app: Bearer, sin `Origin` (ver abajo). Abre la invitación pública (200), crea su cuenta (200) y acepta (200) |
| **Profesional desde la app real** (APK de perfil en el emulador, `API_URL=http://10.0.2.2:3301`) | Lucía pega el enlace del correo → la invitación sale **con el color del gym** (azul, elegido en el panel) → «Crear cuenta y unirme» → entra a Inicio de Gym Ensayo Callao |
| **Primer plan con IA desde la app** | la dueña le asigna a Rosa. Lucía escribe «Rutina de 4 dias para Rosa, fuerza y gluteos» → borrador de 4 días con el catálogo real (201 ejercicios) → «Listo para asignar» → desliza → «Rosa ya lo ve». A Rosa le llega el aviso con la nota de Lucía |
| Invitar a la primera clienta | 201. En producción la respuesta trae `link: null`: el enlace solo va por correo, y la clienta lo toma de ahí |
| La clienta se une | crea su cuenta (200) y acepta (200) |
| **Primer plan con IA** | ficha de la clienta (200) → pedir rutina (201) → **borrador v1 en 0,6 s** → aprobar (200) |
| La clienta lo recibe | aviso «Tienes una rutina nueva: Karla Mendoza te asignó Cuerpo completo 3 días», y la rutina en `GET /routines` |
| `probar-correo` dentro del contenedor | ✓ SMTP listo y ✓ los tres correos enviados |
| Log de la API después de todo | **ni la clave de Postgres, ni `BETTER_AUTH_SECRET`, ni un token de enlace** |
| Volver a desplegar (`up --force-recreate migrate api`) | idempotente: el catálogo no se duplica y las cuentas, los gyms y la rutina siguen ahí |

## Capturas

| Panel: datos del gym | Panel: Reportes al terminar el alta |
|---|---|
| ![](ensayo/panel-datos-gym.webp) | ![](ensayo/panel-reportes.webp) |

| App: la invitación, con la marca del gym | Inicio sin clientes | Borrador de la IA | Asignado |
|---|---|---|---|
| ![](ensayo/app-invitacion.webp) | ![](ensayo/app-inicio-sin-clientes.webp) | ![](ensayo/app-borrador-ia.webp) | ![](ensayo/app-asignado.webp) |

## Lo que falló o se encontró

1. **Los comandos de Compose «a mano» sin `--env-file` fallan.** Pasaba en `DESPLIEGUE.md` (Registros) y en la primera versión de `CORREO.md`. Sin el archivo, Compose no puede interpolar `${DATABASE_URL:?…}` ni `${CLOUDFLARE_TUNNEL_TOKEN:?…}`. En el VPS no hay `.env` en la raíz, así que el dueño se lo habría topado al primer `logs`. **Arreglado** en este PR (DESPLIEGUE.md) y en #94 (CORREO.md, `.env.example`, `probar-correo`).
2. **El log de inicio decía `API de Rutina Club en http://localhost:8787`**, que es la dirección dentro del contenedor. Confunde al revisar el VPS. **Arreglado:** ahora dice el puerto y la dirección pública.
3. **La app en el emulador, en dos tiempos.** El primer intento de compilar el APK, y el `vite preview`, los detuvo el sistema por falta de memoria: el emulador y Gradle los estaba usando el agente de la app. Mientras tanto, el paso se hizo con las mismas llamadas HTTP de la app. Cuando el emulador quedó libre se repitió con la app de verdad, y funcionó entero.
   - Se usó el APK de **perfil** con `--dart-define=API_URL=http://10.0.2.2:3301`: el release no admite http, y en producción la API va por https.
   - Se vio algo para el agente de la app: **con 0 clientes, Inicio dice «Todo al día · Tus clientes tienen su plan…»**, que no es cierto. Ese vacío ya lo está cambiando.
4. **No es un fallo, pero conviene saberlo: `fetch` de Node se ve como un navegador.** Manda `sec-fetch-mode: cors`, así que sin `Origin` better-auth responde `403 MISSING_OR_NULL_ORIGIN`. La app (dart:io) no manda esas cabeceras y entra sin problema. Para scripts contra producción: `node:http`, o `Origin` igual a `WEB_ORIGIN`.
5. **Para el agente web** (fuera de la API):
   - El `_headers` del panel en Pages no tiene `Content-Security-Policy` ni HSTS.
   - En el último paso del alta, dos avisos se apilan en la esquina («Marca guardada» queda debajo de «Invitación enviada»).
6. **Sin probar aquí:**
   - el túnel de Cloudflare, que necesita la clave real;
   - push con FCM, que necesita la cuenta de servicio;
   - la IA real, porque se ensayó en modo simulado, sin claves;
   - el SMTP real del dueño, que se prueba con `probar-correo` el día que ponga `SMTP_URL` ([CORREO.md](CORREO.md)).

## Para repetirlo

Los scripts del ensayo son tres:
- el del panel: Playwright, con capturas de cada paso;
- el del profesional: `node:http`, como la app;
- el archivo con mailpit.

Usan rutas temporales y no viven en el repo. La receta de arriba alcanza para rehacerlos. Para limpiar:

```bash
podman compose -p rutinaclub-ensayo --env-file infra/prod/.env -f compose.prod.yaml down -v
rm infra/prod/.env
```
