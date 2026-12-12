# Rutina Club en cuatro recorridos

Cuatro videos cortos para el dueño, uno por cada forma de usar Rutina Club. Cada escena lleva un título breve y los tiempos muertos están cortados. No tienen sonido.

Todos se grabaron el 12 de diciembre de 2026, con la app final en el emulador Android (compilación `--profile`), la API local con los modelos reales y el seed de demo (`pnpm db:seed --demo`). El panel web es el de `apps/web` en local. Lo que dice la IA en los videos es lo que respondió en ese momento: no está escrito a mano.

| Video | Duración | Qué muestra |
| --- | --- | --- |
| [a-profesional.mp4](a-profesional.mp4) | 1:06 | La entrenadora le pide a la IA una rutina, la ajusta conversando y la asigna |
| [b-cliente.mp4](b-cliente.mp4) | 1:38 | La clienta recibe la rutina, registra su almuerzo con una foto, pide un cambio y entrena |
| [c-directo.mp4](c-directo.mp4) | 1:51 | Alguien sin gym ni entrenador arma su plan con la IA y después contrata a una entrenadora |
| [d-gym.mp4](d-gym.mp4) | 1:01 | El dueño de un gym lo da de alta en el panel web, pone su marca e invita a un entrenador, que acepta en la app |

## a · Profesional

Karla Mendoza, entrenadora de Gym Titan, arma la rutina de su clienta Sofía.

1. Entra con su cuenta y ve en Inicio el resumen del día: qué clientes envían check-in y quiénes necesitan atención.
2. Le pide a la IA, con sus palabras: «Rutina para Sofía, 3 días en el gym, cuida su rodilla».
3. La IA arma el borrador con la ficha de Sofía y explica qué evitó por la rodilla. Sofía todavía no ve nada.
4. Karla lo ajusta conversando: «Cambia el press de pecho en máquina por uno con mancuernas». La fila cambiada queda marcada y se puede deshacer.
5. «Listo para asignar»: revisa la nota que leerá Sofía (la redactó la IA y la puede editar), elige que empiece hoy y desliza para asignar.

El pedido está escrito porque el emulador no tiene micrófono. En el teléfono, el mismo campo se dicta con el botón del micrófono.

## b · Cliente

Sofía Rojas, clienta de Karla, durante el mismo día.

1. Le llega la rutina que armó Karla, con su nota, y en Hoy ve lo que le toca: Día A.
2. Foto del plato: elige Almuerzo y una foto de la galería. La IA reconoce «Lomo saltado con arroz» con 93 % de seguridad y marca los ingredientes en la foto. Sofía elige la porción y lo registra. Luna le dice cuánto le queda del día.
3. Hoy entrena en casa y no tiene el equipo: pide un cambio («Hoy entreno en casa, solo tengo mancuernas de 6 kg»). Queda «Esperando a Karla». Sofía no ve la propuesta de la IA hasta que Karla decida.
4. Karla lo ve en su mazo «Por aprobar», con el cambio que propuso la IA (Ahora → Propuesta), y lo aprueba con un toque.
5. En Hoy de Sofía aparece «Karla aprobó tu cambio» con su explicación, y el Día A ya viene con mancuernas. Entrena la sesión guiada: marca las series, descansa con la cuenta regresiva y llega al remo con mancuerna que aprobó Karla.

El pedido de cambio va antes de la sesión, no después: la app lo ofrece solo antes de empezar a entrenar, porque cambia la sesión de hoy. Así el video también muestra que lo aprobado ya está en el entrenamiento.

## c · Directo

Camila no tiene gym ni entrenador.

1. Elige «Quiero entrenar por mi cuenta», crea su cuenta y llena su ficha en cinco pasos: objetivo, experiencia, molestias, equipo y comidas.
2. Responde las siete preguntas del PAR-Q. Con un «Sí», la app le pediría el visto bueno de un médico.
3. La IA arma su rutina y su dieta con esa ficha: tres días en casa y 1539 kcal.
4. Le dice a su entrenador IA «hoy solo tengo 20 minutos» y en Hoy le queda un circuito de 15 minutos solo para hoy.
5. Busca un profesional en el catálogo, con su distrito. Abre el perfil de Karla, con sus cifras reales: clientes activos, cuánto tarda en responder y cuánto cumplen sus clientes. La contrata compartiendo su ficha y, si quiere, su historial y su plan.

## d · Gym

El dueño de Gym Andes, en Miraflores.

1. En el panel web crea su cuenta, elige «Tengo un gym» y pone su logo y su color.
2. Invita a Diego como entrenador. A Diego le llega un correo con el enlace.
3. Diego abre el enlace en su teléfono. La invitación ya trae la marca de Gym Andes y su correo, así que solo pone su nombre y una contraseña.
4. Ya es parte de Gym Andes. Su Inicio tiene la marca del gym y, sin clientes todavía, lo primero que le ofrece es invitar al primero.
