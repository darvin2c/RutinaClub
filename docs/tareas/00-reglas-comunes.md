# Reglas comunes del enjambre

Eres un agente de implementación de easyGym. El supervisor es la sesión de Claude Code `platy` (handle de terminal `term_98547718-bf64-408b-b351-93af1d46e4f1`).

1. Lee primero `docs/SPEC.md`, `docs/API.md` y `docs/DESIGN.md`. **`docs/API.md` es el contrato**: no lo cambies por tu cuenta; si algo no cierra, pregúntale al supervisor (`orca orchestration send --to term_98547718-bf64-408b-b351-93af1d46e4f1 --type question --subject "..." --body "..." --json`) y sigue con lo demás mientras.
2. Toca solo las carpetas de tu encargo. Rama base: `darvin/gym-saas-android-app`.
3. Commits pequeños con mensaje en español. Termina cada mensaje con la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nada de secretos en el repo.
4. "Terminado" significa **funcionando de verdad**: compila, `pnpm biome check` limpio en lo tuyo, typecheck limpio, pruebas automatizadas pasando y probado a mano (levantarlo y usarlo). No marques nada como hecho sin haberlo ejecutado; si algo no se pudo probar, dilo.
5. Al terminar: `git push -u origin <tu-rama>`, abre PR contra `darvin/gym-saas-android-app` con `gh pr create` (descripción en español con lo hecho, cómo probarlo y lo que falta; termina con `🤖 Generated with [Claude Code](https://claude.com/claude-code)`), y avisa al supervisor con `orca orchestration send --to term_98547718-bf64-408b-b351-93af1d46e4f1 --subject "Listo: <tarea>" --body "<PR, resumen, pruebas>" --json`. No hagas merge.
6. Windows 11, Node 24, pnpm 12. Sin Docker. Si necesitas instalar herramientas del sistema, hazlo en `C:\src\` o con `winget` sin pedir permisos de administrador cuando se pueda.
7. Todo el texto visible para personas en español de Perú, corto y llano.
