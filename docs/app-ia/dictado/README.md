# Dictado real

Antes, el micrófono escribía siempre el mismo pedido de muestra (FakeDictation), dijeras lo que dijeras, incluso en la app de producción. Ahora usa el reconocimiento de voz del teléfono (`speech_to_text`, SpeechRecognizer en Android) en español: es-PE si está, y si no otro español.

Lo usan la hoja «Te escucho…» del pedido del profesional, el hilo y el chat del entrenador IA del directo. La demo del prototipo (`DEMO_FASE4`) sigue con el pedido de Sofía escrito solo.

Cada problema tiene su salida:

| Problema | Qué dice | Salida |
| --- | --- | --- |
| Sin permiso | Necesito el micrófono (y dónde activarlo en Ajustes) | Volver a intentar (vuelve a pedir el permiso) |
| Sin dictado en el teléfono | Este teléfono no tiene dictado | Escribirlo |
| Silencio o ruido | No te escuché | Volver a intentar |
| Sin red | Sin conexión para dictar | Volver a intentar |

El permiso del micrófono se pide al tocar «Dictar», no al abrir la app.

`dictado-emulador.mp4` y `dictado-emulador.jpg` son del emulador, con el reconocimiento de Google, en este orden:

1. Se pide el permiso.
2. «No permitir» lleva a «Necesito el micrófono».
3. Volver a intentar y permitir lleva a «Te escucho…», con el micrófono activo.
4. Sin hablar, aparece «No te escuché».

Que reconozca palabras de verdad hay que verlo en un teléfono con alguien hablando: el emulador no tiene quién hable.
