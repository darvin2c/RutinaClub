# Marca Check en el panel y los correos

Capturas tomadas con `pnpm revision e2e/revision/panel-marca.spec.ts`, contra la API real con la semilla demo. Cada pantalla tiene cuatro capturas: `<pantalla>-<ancho>-<tema>.jpg`, en 1440 y 390 px, claro y oscuro.

| # | Pantalla |
|---|---|
| 01–03 | Entrar: vacía, con aviso (contraseña nueva) y con error |
| 04 | Crear cuenta |
| 05–06 | Olvidé mi contraseña y enlace enviado |
| 07–08 | Nueva contraseña, con enlace y sin enlace |
| 09–10 | Correo confirmado y enlace vencido |
| 11–16 | Invitación: pendiente («Soy nuevo»), «Ya tengo cuenta», cancelada, no encontrada, aceptada y con otra cuenta abierta |
| 17 | Crear organización |
| 18 | Menú con el logo (en 390, abierto) |
| 19 | Clientes: los colores de estado dentro del panel, con el color del gym |

Los correos están como HTML y como captura a 600 y 390 px (`2x-correo-*`). Van solo en claro: declaran `color-scheme: light`, y la franja naranja con el logo grafito se lee igual si el cliente de correo los oscurece.

| # | Correo |
|---|---|
| 20 | Restablecer contraseña, de Rutina Club (sin gym) |
| 21 | Confirmar correo, de Rutina Club |
| 22 | Organización eliminada |
| 23 | Invitación de un gym |
| 24 | Restablecer contraseña, de un gym |
