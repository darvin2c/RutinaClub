# Despliegue a producción

Rutina Club se publica igual que odentIA y gestorIA (repo `darvin2c/sallca`, `docs/deployment.md`):
la API corre en el VPS del dueño, como un proyecto de OpenShip con su propio Compose, y entra
por Cloudflare Tunnel. Las pantallas están en Cloudflare.

| Dirección | Qué es | Dónde corre |
| --- | --- | --- |
| `https://api.rutinaclub.com` | API (Hono + Better Auth + Postgres) | VPS, servicio `api` del stack, por el túnel |
| `https://app.rutinaclub.com` | Panel del gym (`apps/web`, SPA) | Cloudflare Pages, proyecto `rutinaclub-panel` |
| `https://rutinaclub.com` (y `www`) | Web de marketing (`apps/site`, estática) | Cloudflare Pages, proyecto `rutinaclub-site` |
| App Android | `apps/mobile`, con `API_URL=https://api.rutinaclub.com` | APK firmado desde GitHub Actions |

## Qué hay en el repositorio

- `Dockerfile`: imagen de la API y del servicio `migrate`. No incluye el panel, la web ni la app.
- `compose.prod.yaml`, en la raíz, con nombre `rutinaclub-prod`:
  - `postgres`: Postgres 18 con volumen `pgdata`.
  - `migrate`: migraciones y catálogo de ejercicios, alimentos, platos e intercambios. Termina y la API espera a que acabe.
  - `api`: con volumen `uploads` y la carpeta de secretos montada de solo lectura.
  - `tunnel`: cloudflared.
  - `backup`: respaldo diario de la base y de `uploads`, comprobado y subido a R2 (`infra/backup/`).
- `infra/prod/.env.example`: todas las variables de producción, con qué es cada una.
- `.github/workflows/ci.yml`:
  - el job `docker` arma la imagen y levanta Postgres, `migrate` y la API en cada PR;
  - en un push a `main` con todo en verde, `deploy-api` despliega en OpenShip y después `deploy-pages` publica el panel y la web.
  - Sin su configuración en GitHub, los dos jobs de despliegue no hacen nada.
- `.github/workflows/android-release.yml`: APK de producción firmado con la llave del dueño. Se lanza a mano.
- `apps/web/public/_redirects` (vuelta a `index.html` para las rutas del panel). El `_headers` del panel no se escribe a mano: lo genera el build (`apps/web/vite.cabeceras.ts`), y el del sitio lo genera `apps/site/scripts/cabeceras.mjs`.

## Puertos del VPS

Solo loopback, y sin chocar con lo que ya corre: el panel de OpenShip usa 3001, odentIA 3101 y
gestorIA 3201. **Rutina Club: API en `127.0.0.1:3301`** (8787 dentro del contenedor).

- Ese puerto es solo una vuelta atrás. La entrada pública es el túnel, que entrega
  `api.rutinaclub.com` a `http://api:8787` por la red del stack.
- Postgres no publica puerto y es solo de Rutina Club: no se comparte con odentIA.

## Lo que guarda datos

- **`pgdata`**: la base.
- **`uploads`**: los archivos en `/data/uploads`, es decir, fotos de perfil, logos, fotos de comidas, check-ins y mensajes. No están en la base.
- **`backups`**: los respaldos locales de los últimos 7 días (ver «Respaldos»).
- Un despliegue no debe borrar ni reemplazar ninguno de los dos.
- **Nunca `docker compose down -v` en producción.**
- **Nunca `seed --demo` en producción**: borra personas y crea las cuentas `demo1234`. `migrate` corre solo el catálogo, que actualiza por clave y no borra nada.

## Cookies, CORS y orígenes

- `app.rutinaclub.com` y `api.rutinaclub.com` son el mismo sitio (`rutinaclub.com`). Por eso la cookie de sesión de la API viaja en los `fetch` del panel (`credentials: "include"`) y en los `<img>` de fotos sin configuración extra.
- Better Auth la emite como `__Secure-better-auth.session_token; HttpOnly; Secure; SameSite=Lax`, sin `Domain` (solo `api.`). Lo comprobé con `PUBLIC_API_URL=https://api.rutinaclub.com`.
- `WEB_ORIGIN=https://app.rutinaclub.com` es el único origen permitido por CORS y por Better Auth. Otro origen recibe 403 `INVALID_ORIGIN`.
- La web de marketing no llama a la API. Solo enlaza a `https://app.rutinaclub.com/crear-cuenta`.
- La app Android usa `Authorization: Bearer` (no cookies), así que CORS no la afecta.
- Detrás del túnel, la IP real de quien pide viene en `CF-Connecting-IP`. Para eso está `CLIENT_IP_HEADER=cf-connecting-ip`: los límites de intentos de `/api/auth` la usan, y nunca una `X-Forwarded-For` que mande el cliente.

## Paso a paso, la primera vez

### 1. Cloudflare: zona y túnel

1. La zona `rutinaclub.com` debe estar en la cuenta de Cloudflare del dueño, con sus DNS en Cloudflare.
2. En **Networking › Tunnels › Create a tunnel**, tipo Cloudflared, crear uno llamado `rutinaclub`.
   - Del comando de instalación solo se usa la clave (el `--token`). Va en `CLOUDFLARE_TUNNEL_TOKEN`.
   - Quien tenga la clave recibe las visitas de la API: no copiarla fuera de OpenShip y, si se filtra, renovarla.
3. En el túnel, **Published application routes**:
   - `api.rutinaclub.com` → `http://api:8787`.
   - Cloudflare crea el CNAME con proxy.
   - Límites del plan gratuito: 100 MB por petición y 100 s por respuesta. Los avisos en vivo (SSE) mandan un latido cada 25 s, así que no se cortan.

### 2. La llave de Firebase (push)

```bash
python3 -c 'import json,sys;print(json.dumps(json.load(open(sys.argv[1])),separators=(",",":")))' fcm-service-account.json \
  | ssh vps 'IFS= read -r v; ~/.openship/bin/openship --local project env set <id> --set "FCM_SERVICE_ACCOUNT_JSON=$v" --secret'
```

- Es el JSON de la cuenta de servicio del proyecto de Firebase de la app, en una sola línea.
- Va como secreto de OpenShip: la instancia no permite montar carpetas del VPS (`OPENSHIP_ALLOW_HOST_BIND_MOUNTS` apagado), y prenderlo afectaría a todos los proyectos.
- Vacía, no hay push: los avisos quedan en la bandeja.
- Si el JSON no tiene `project_id`, `client_email` y `private_key`, la API no arranca. Es a propósito, para que no se pierda el push en silencio.

### 3. OpenShip: el proyecto

1. Crear el proyecto `rutinaclub` desde el repo `darvin2c/RutinaClub`, rama `main`.
   - `composePath=compose.prod.yaml` y el directorio raíz vacío.
   - No importar una copia del compose con los valores ya puestos.
2. En el entorno **production del proyecto**, las variables de `infra/prod/.env.example`.
   - Generar las claves una vez con `openssl rand -hex 32` y conservarlas.
   - `POSTGRES_PASSWORD` solo con letras y números, porque va dentro de `DATABASE_URL`.
   - Las variables nuevas necesitan **Apply/refresh**; un restart sigue con las anteriores.
3. **Auto-deploy por push: desactivado.** El único disparador automático es el job `deploy-api` del CI, después de las pruebas.
4. **No exponer dominios en OpenShip.** `api.rutinaclub.com` es una ruta del túnel. Exponerlo reabre la entrada directa al servidor y permite falsificar `CF-Connecting-IP`.
5. Un token de despliegue con `project:<id>:read,write` y `github_repository:darvin2c/RutinaClub:read`. Tiene caducidad: renovarlo antes de que venza.

### 4. Primer despliegue de la API

Con el token en GitHub (paso 6) basta un push a `main`. A mano:

```bash
openship deploy --project <id> --branch main --env production --watch
```

Comprobar:

- `migrate` termina con código 0 y su registro dice `Ejercicios: 194 … Alimentos: 1631 …`.
- La API escribe `API de Rutina Club escuchando en el puerto 8787 · https://api.rutinaclub.com (base de datos: postgres)`.
  - Con `DATABASE_URL` vacía no arranca: `Falta DATABASE_URL`. Nunca cae a PGlite.
- Con FCM: `Push: FCM del proyecto <id>.`.
- El túnel aparece **Healthy** y `curl https://api.rutinaclub.com/api/health` responde `{"ok":true}`.
- `curl --resolve api.rutinaclub.com:443:<IP del VPS> https://api.rutinaclub.com/api/health` **no** llega a Rutina Club.

### 5. Cloudflare Pages: el panel y la web

Los dos proyectos se publican desde el CI con Direct Upload (`wrangler pages deploy`). Pages no
compila el repo: el monorepo usa pnpm 12 y el panel necesita `VITE_API_URL` de producción.

1. Los proyectos los crea el CI la primera vez (`deploy-pages`, paso «Crear los proyectos de Pages si faltan»), con producción en `main` y **sin dominios**; si ya existen, no los toca. A mano sería:
   ```bash
   npx wrangler pages project create rutinaclub-panel --production-branch main
   npx wrangler pages project create rutinaclub-site --production-branch main
   ```
   Hasta conectar los dominios, se ven en `https://rutinaclub-panel.pages.dev` y `https://rutinaclub-site.pages.dev`. El panel ya apunta a `https://api.rutinaclub.com`: no entra hasta que la API esté publicada y sirva a `app.rutinaclub.com`.
2. **Custom domains** (solo con el visto bueno del dueño; el CI nunca los conecta):
   - `rutinaclub-panel` → `app.rutinaclub.com`.
   - `rutinaclub-site` → `rutinaclub.com` y `www.rutinaclub.com`.
   - Para que `www` lleve a la raíz, una regla de redirección: Rules › Redirect Rules, `www.rutinaclub.com/*` → `https://rutinaclub.com/${1}`, 301.
3. El panel se arma con `VITE_API_URL=https://api.rutinaclub.com`, sin `VITE_MOCK` y sin `mockServiceWorker.js`.
   - `_redirects` sirve `index.html` en las rutas profundas que abren los correos: `/invitacion/:id`, `/restablecer?token=…` y `/correo-verificado`.
   - `_headers` (generado en el build) pone caché larga a `/assets/*`, HSTS y una Content-Security-Policy estricta: scripts propios más el del tema por su hash, y `connect-src`/`img-src` con el origen de `VITE_API_URL` (fetch, Better Auth, el SSE y los archivos). Para probarla: `pnpm --filter @easygym/web e2e:csp` contra `vite preview`, que manda las mismas cabeceras e imprime cada violación.
4. De `apps/site` se publican solo los HTML, CSS, `site.js`, el favicon, `fonts/` e `img/`. Quedan fuera el README, los scripts y las capturas de revisión.

### 6. GitHub: variables y secretos

| Dónde | Nombre | Valor |
| --- | --- | --- |
| Variable | `OPENSHIP_URL` | Origen HTTPS del panel de OpenShip, por ejemplo `https://ops.darvincotrina.com` |
| Variable | `OPENSHIP_PROJECT_ID` | Id del proyecto `rutinaclub` en OpenShip |
| Secreto | `OPENSHIP_DEPLOY_TOKEN` | El token del paso 3.5 |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | Id de la cuenta de Cloudflare |
| Secreto | `CLOUDFLARE_API_TOKEN` | Token con «Account › Cloudflare Pages › Edit», solo esa cuenta |
| Entorno `android-distribution` › secreto | `ANDROID_KEYSTORE_BASE64` | El `.jks` en base64 |
| Entorno `android-distribution` › secreto | `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_PASSWORD` | Claves del `.jks` |
| Entorno `android-distribution` › variable | `ANDROID_KEY_ALIAS` | Alias de la llave |
| Entorno `android-distribution` › variable | `ANDROID_CERT_SHA256` | SHA-256 del certificado, sin `:` |

El despliegue automático corre en push a **`main`**. Hoy el trabajo se integra en
`darvin/gym-saas-android-app`: hay que unirla a `main` para desplegar.

### 7. La app Android de producción

1. La llave de subida se crea una vez y se guarda fuera del repo. Si se pierde, no se pueden publicar actualizaciones de la misma app.
   ```bash
   keytool -genkeypair -keystore rutinaclub.jks -alias rutinaclub -keyalg RSA -keysize 4096 -validity 10000
   keytool -list -v -keystore rutinaclub.jks | grep SHA256   # → ANDROID_CERT_SHA256 (sin ":")
   base64 -w0 rutinaclub.jks                                 # → ANDROID_KEYSTORE_BASE64
   ```
2. Para lanzarlo: **Actions › APK de producción › Run workflow**, con `version_name` (por ejemplo `1.0.0`) y un `version_code` mayor que el último publicado. El flujo:
   - corre `flutter analyze` y `flutter test`;
   - compila con `--dart-define=API_URL=https://api.rutinaclub.com`;
   - vuelve a firmar con la llave del dueño y comprueba el certificado, el paquete `com.rutinaclub.app`, la versión y que la URL de producción quedó dentro;
   - deja el APK como artefacto por 3 días.
3. Para Google Play conviene un AAB y la firma de apps de Play. Queda para cuando se publique en la tienda.

## Sin OpenShip (Compose a mano)

```bash
cp infra/prod/.env.example infra/prod/.env   # rellenar
docker compose --env-file infra/prod/.env -f compose.prod.yaml config --quiet
docker compose --env-file infra/prod/.env -f compose.prod.yaml up -d --build
```

`infra/prod/.env` está fuera de Git y de la imagen.

## Probarlo en local (podman)

El ensayo completo (alta de un gym, profesional, primer plan con IA, correo) está en [ENSAYO-PRODUCCION.md](ENSAYO-PRODUCCION.md). Así se probó este stack el 2026-12-09, con podman 6.1 y `docker-compose` 2.40 como proveedor (`PODMAN_COMPOSE_PROVIDER`).

```bash
cp infra/prod/.env.example infra/prod/.env
# POSTGRES_PASSWORD, DATABASE_URL y BETTER_AUTH_SECRET de prueba;
# BETTER_AUTH_URL y PUBLIC_API_URL=http://localhost:3301; WEB_ORIGIN=http://localhost:3000;
# CLOUDFLARE_TUNNEL_TOKEN=cualquiera (el túnel no se levanta en local)
podman compose --env-file infra/prod/.env -f compose.prod.yaml up -d --build postgres migrate api
curl http://localhost:3301/api/health
cd apps/web && VITE_API_URL=http://localhost:3301 pnpm build
npx wrangler pages dev dist --port 3000     # el panel servido como en Pages (_redirects, _headers)
```

Qué se comprobó:

- `migrate` carga el catálogo y termina en 0. La API arranca con Postgres y lee la llave de FCM de su variable.
- CORS: solo `WEB_ORIGIN`. En HTTPS la cookie sale `__Secure-…; Secure; SameSite=Lax`.
- Una foto subida sigue después de `down` y `up`, gracias al volumen `uploads`.
- Las rutas profundas del panel responden 200.
- El e2e completo del panel (29 pruebas) pasa contra este stack.
  - Para el e2e se usó otro archivo que pone `NODE_ENV=development` y `AUTH_RATE_LIMIT=off`.
  - En producción los límites de intentos y la ocultación del enlace de invitación están activos, y el e2e crea muchas cuentas desde una sola IP.
- El túnel no se probó en local porque necesita una clave real.

## Operación

- **Actualizar:** unir a `main`. El CI prueba, despliega la API y después publica el panel y la web.
- **Registros:** en OpenShip, o `docker compose --env-file infra/prod/.env -f compose.prod.yaml logs -f api`. A mano, cada comando de Compose lleva `--env-file`: sin él falla al interpolar `DATABASE_URL` (visto en el [ensayo](ENSAYO-PRODUCCION.md)).
- **Vuelta atrás de la API:** volver a desplegar el commit anterior (`openship deploy --commit <sha>`). Las migraciones solo agregan, así que la API anterior funciona con la base nueva.
- **Vuelta atrás de Pages:** en el proyecto, Deployments › el anterior › Rollback.
- **Sin el túnel**, como emergencia: exponer `api.rutinaclub.com` en OpenShip hacia el servicio `api` (8787) y poner `CLIENT_IP_HEADER=x-real-ip`. Luego volver al túnel.

## Respaldos

El servicio `backup` (`infra/backup/respaldo.sh`) hace una vuelta al arrancar y después una cada 24 horas:

1. `pg_dump` de la base (`db-<fecha>.dump`, formato custom).
2. Lo restaura en una base temporal (`rutinaclub_verificacion`), cuenta migraciones y ejercicios y la borra. Si no se puede restaurar, ese respaldo no se guarda y el log dice `ERROR`.
3. Empaqueta `uploads` (`uploads-<fecha>.tar.gz`).
4. Con R2 configurado, sube los dos a `<bucket>/rutinaclub/<fecha>/`.
5. Guarda 7 días en el volumen `backups` y 30 días en R2.

**Configurar R2, una vez (el dueño):**

1. Cloudflare › R2 › Create bucket: `rutinaclub-respaldos`, sin acceso público.
2. R2 › Manage API tokens › Create: permiso «Object Read & Write», solo sobre ese bucket.
3. En el entorno production de OpenShip: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET=rutinaclub-respaldos`. Redesplegar.
4. Revisar el log: `logs backup` tiene que decir «comprobado» y «subido a R2».

**Ver los respaldos:**

```sh
C="docker compose --env-file infra/prod/.env -f compose.prod.yaml"
$C logs --tail 20 backup
$C run --rm --entrypoint ls backup -lh /backups
```

**Restaurar** (solo ante una pérdida real; primero se prueba en una base aparte):

```sh
C="docker compose --env-file infra/prod/.env -f compose.prod.yaml"
F=db-2026-12-20T0300Z.dump            # el respaldo elegido (de /backups o bajado de R2)
# 1. Probar en una base aparte, sin tocar la de producción:
$C exec -T postgres psql -U rutinaclub -d postgres -c 'CREATE DATABASE rutinaclub_prueba'
$C run --rm --entrypoint pg_restore backup --no-owner -d rutinaclub_prueba /backups/$F
# 2. Si está bien, con la API detenida, reemplazar:
$C stop api tunnel
$C run --rm --entrypoint pg_restore backup --no-owner --clean --if-exists -d rutinaclub /backups/$F
$C up -d api tunnel
# Los archivos: el tar.gz del mismo día, dentro del volumen uploads.
```

## Antes de abrir al público

- **Quién modera las reseñas.** Las reseñas retenidas (insultos, teléfonos) esperan a alguien del equipo de Rutina Club. Esa persona se registra en la app o el panel con su correo y después, en el VPS:

  ```sh
  docker compose --env-file infra/prod/.env -f compose.prod.yaml exec api node dist/moderador.js correo@x.com
  # --lista muestra quién modera; --quitar correo@x.com le quita el rol
  ```

  Al entrar al panel sin gym ni espacio propio, va directo a «Revisión de reseñas».
- **Cobrar a quien entrena por su cuenta.** Todavía no hay pasarela. Mientras tanto, un pago recibido a mano (Yape, transferencia) se registra así, y la suscripción queda activa:

  ```sh
  docker compose --env-file infra/prod/.env -f compose.prod.yaml exec api node dist/pago-manual.js correo@x.com 1
  # 1 = un mes más, sumado a lo que ya tenía pagado; 0 = quitar el pago
  ```
- **Correo (SMTP).** Todo está listo: solo falta `SMTP_URL`. Con ella vacía, los correos de verificación, restablecer contraseña e invitación no salen (el log de inicio lo avisa) y en producción la API tampoco devuelve el enlace de invitación. Pasos, proveedores, SPF/DKIM/DMARC y la prueba con `probar-correo` en [CORREO.md](CORREO.md).
- **Respaldos.** El servicio `backup` ya corre con el stack. Falta crear el bucket de R2 y poner sus cuatro variables: sin ellas los respaldos quedan solo en el VPS (ver «Respaldos»).
- **IA:** sin `OPENAI_API_KEY`, la foto del plato y Luna usan el proveedor simulado, y la app lo dice.
