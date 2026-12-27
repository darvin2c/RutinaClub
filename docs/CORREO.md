# Correo

La API manda cuatro correos transaccionales, en español y con marca:

| Correo | Cuándo | Marca | Enlace |
|---|---|---|---|
| Confirma tu correo | al crear la cuenta y al pedirlo de nuevo desde la app o el panel | la del gym de la persona, o Rutina Club | `PUBLIC_API_URL/api/auth/verify-email?token=…` (vence en 24 h) |
| Restablece tu contraseña | «Olvidé mi contraseña» | ídem | `WEB_ORIGIN/restablecer?token=…` (vence en 1 h) |
| Te invita a … | invitar por correo y «Reenviar» | la del gym (logo y color) | `WEB_ORIGIN/invitacion/<id>` (vence en 5 días) |
| … ya no está en Rutina Club | el dueño elimina la organización | Rutina Club | el panel |

Las plantillas están en `apps/api/src/mail/templates.ts`: texto plano y HTML de una columna, con 520 px como máximo. Las de Rutina Club llevan la franja naranja y el logo, que sirve el panel en `/marca/…`. Las de un gym llevan su logo y su color. Si el cliente de correo bloquea las imágenes (Outlook lo hace de entrada), el nombre se lee igual con el color de la marca.

## Lo que tiene que hacer el dueño

1. **Un proveedor de SMTP** con el dominio `rutinaclub.com` verificado. Cualquiera sirve: Zoho Mail, Brevo, Amazon SES, Resend, Postmark o Mailgun. Lo que hace falta es su **servidor**, su **puerto** y un **usuario y clave SMTP**, que en algunos es una clave de API.
2. **El DNS en Cloudflare**, con los registros que da el proveedor:
   - **SPF**: un TXT en `rutinaclub.com` con el `include:` del proveedor;
   - **DKIM**: el TXT o CNAME que indique;
   - **DMARC**: un TXT en `_dmarc.rutinaclub.com`. Para empezar basta `v=DMARC1; p=none; rua=mailto:<un correo tuyo>`.

   Sin SPF y DKIM, Gmail y Outlook mandan los correos a spam o los rechazan.
3. **La URL en `infra/prod/.env`**:
   ```
   SMTP_URL=smtps://usuario:clave@smtp.proveedor.com:465
   MAIL_FROM="Rutina Club <no-reply@rutinaclub.com>"
   ```
   - Con el puerto 587 es `smtp://…:587`, que usa STARTTLS.
   - Si el usuario es un correo, su `@` va como `%40`: `smtps://no-reply%40rutinaclub.com:clave@smtp.zoho.com:465`.
   - La clave va tal cual la da el proveedor, aunque tenga `/`, `+`, `=` o `@`: la API la convierte. Si ya viene convertida (`%2F`), también sirve.
4. **La prueba, sin tocar la base:**
   ```
   docker compose --env-file infra/prod/.env -f compose.prod.yaml up -d api
   docker compose --env-file infra/prod/.env -f compose.prod.yaml exec api node dist/probar-correo.js tu@correo.com
   ```
   Revisa la URL, se conecta, comprueba el usuario y manda los tres correos de la cuenta con enlaces de ejemplo. Dice ✓ o ✗ en cada paso. Si llegan a spam, falta SPF o DKIM.

Al arrancar, el log de la API dice una de tres cosas:
- `Correo: SMTP listo (host)`;
- `Correo: el SMTP no responde o rechazó el acceso: …`;
- `Correo: falta SMTP_URL…`.

Una URL mal escrita, o un `MAIL_FROM` que no es un correo, detiene el arranque con un mensaje que dice qué corregir.

## Si el SMTP falla

- **Invitar o reenviar** responde `502 mail_failed`: «Guardamos la invitación, pero el correo no salió. Prueba con «Reenviar» en unos minutos.». La invitación queda en la lista.
- **Crear cuenta y restablecer la contraseña** responden como siempre. Restablecer no dice si la cuenta existe, y la verificación se vuelve a pedir desde la app. El fallo queda en el log: `Correo «…» a … no salió: …`.
- Ningún envío deja colgada una petición: la conexión tiene 10 s de tope y la respuesta del servidor, 20 s.
- El log nunca muestra la clave del SMTP. En producción tampoco muestra el token de los enlaces (`apps/api/src/lib/redact.ts`).

## Probar en local con un SMTP falso (mailpit)

```
podman run -d --rm --name rc-mailpit -p 127.0.0.1:11025:1025 -p 127.0.0.1:18025:8025 docker.io/axllent/mailpit
```

- **La suite de correo de verdad:** desde `apps/api`, `MAILPIT_SMTP=smtp://127.0.0.1:11025 MAILPIT_URL=http://127.0.0.1:18025 pnpm vitest run test/correo-smtp.test.ts`. Recorre la verificación (el enlace confirma la cuenta), la contraseña (el enlace la cambia) y la invitación con la marca del gym más su reenvío. La CI corre lo mismo con mailpit como servicio.
- **La API de desarrollo contra mailpit:** `SMTP_URL=smtp://127.0.0.1:11025` en el `.env` de la raíz.
- **Ver los correos:** en http://127.0.0.1:18025. Su pestaña «HTML Check» da la compatibilidad con los clientes de correo: hoy 87 % completo, y lo que falta, bordes redondeados y `max-width`, se degrada sin romper.
