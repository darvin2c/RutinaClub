# Cuenta del directo (ítem 4)

- **Progreso en la barra.** La barra queda Hoy · Entreno · Comer · Progreso · Coach IA. «Buscar un profesional» pasa al final de Hoy y a Mi cuenta. En una pantalla que no es pestaña (el catálogo), la barra no marca ninguna.
- **Mi suscripción** (`/suscripcion`, desde Mi cuenta), sin montos:
  - prueba: cuántos días quedan y hasta qué fecha;
  - activa;
  - en pausa: el plan sigue siendo suyo y el entrenador IA queda en pausa;
  - sin empezar.
  - El botón «Seguir con mi entrenador IA» abre los planes en la web.
- **El autor del plan.** Ya no dice «Con Ana Torres» siendo ella Ana, sino «Con tu entrenador IA». Vale en Entreno, en la nota del ejercicio y en la nota durante la sesión. Usa `createdBy.kind: 'ai'` (#73) y, sin ese campo, el espacio personal.
- **Textos que suponían un profesional.** Ya no dicen «Tu nutricionista te la asignará», «Tu entrenador te la asignará», «Tu equipo lo revisa» (check-in y Progreso) ni «Tu entrenador lo usa para escribirte por WhatsApp». En su lugar: lo arma tu entrenador IA, y Entreno sin rutina ofrece «Armar mi plan».
- **Entreno a 360 dp con letra al 130 %:** el nombre del ejercicio ya no se pega a la cantidad («inclinado4 × 8–10»).

Archivos:

- `antes.jpg`: el recorrido del cierre del Coach IA. Hoy con «Buscar» en la barra; Entreno «Con Ana Torres».
- `despues-emulador.jpg` y `recorrido-cuenta.mp4`, contra la API local con una cuenta en prueba:
  1. Hoy con «Buscar un profesional».
  2. Entreno sin rutina, con «Armar mi plan».
  3. El plan armado y Entreno «Con tu entrenador IA».
  4. Progreso.
  5. Mi cuenta.
  6. Mi suscripción (14 días).
- `directo-{412,360-130,412-oscuro}.jpg` (de `capturas_test`): Progreso, Entreno, Mi cuenta, y Mi suscripción en prueba y vencida.
