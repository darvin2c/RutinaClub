# Criterio de aceptación (no hay MVP)

Nada entra a la rama de integración sin pasar **todo** esto, revisado por el supervisor al detalle:

1. **Funciona de punta a punta** contra la API real, con datos reales del seed y con datos creados desde cero (organización nueva vacía).
2. **Cada flujo, cada rol** (owner, admin, trainer, nutritionist, client), incluidos errores: sin red, sesión vencida, permiso denegado, campos inválidos, listas vacías, listas largas (200+), textos largos, fotos pesadas, doble toque, volver atrás a mitad.
3. **Revisión visual pantalla por pantalla**: capturas de todas las pantallas en claro y oscuro, con 2 marcas distintas (una clara y una oscura), en móvil chico (360×640) y grande; panel en 1440 y 390 de ancho. Sin textos cortados, saltos de diseño, ni estados que "parpadeen".
4. **App: experiencia espectacular** (ver `docs/tareas/05-app-ux.md`): video de cada flujo, animaciones fluidas sin tirones (perfilado), háptica, celebraciones. Se juzga a ojo, no con pruebas en verde.
5. **Pruebas automatizadas** de cada flujo (unitarias + e2e/integración) y CI verde.
6. **Sin deudas escondidas**: nada de "pendiente", "TODO", datos simulados ni marcadores visibles para el usuario, salvo lo que depende de credenciales que solo el dueño puede dar (y eso se reporta explícitamente).
7. Lista de lo revisado en la descripción del PR, con los videos y capturas.
