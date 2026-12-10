# Lighthouse, móvil

Lighthouse 12 (perfil móvil por defecto de `@lhci/cli` 0.15) sobre el build estático (`pnpm --filter @easygym/site build`), 10 de diciembre de 2026. Lo corre CI en cada PR (`apps/site/lighthouserc.json`) y deja todos los reportes como artefacto `lighthouse`.

Términos, privacidad y 404 llevan `noindex` a propósito: por eso su SEO marca 63 y CI no lo exige ahí.

| Página | Rendimiento | Accesibilidad | Buenas prácticas | SEO |
|---|---|---|---|---|
| / | 95 | 100 | 100 | 100 |
| /404 | 98 | 100 | 100 | 63 |
| /contacto | 98 | 100 | 100 | 100 |
| /creditos | 98 | 100 | 100 | 100 |
| /entrenadores | 98 | 100 | 100 | 100 |
| /funciones | 98 | 100 | 100 | 100 |
| /funciones/equipo | 98 | 100 | 100 | 100 |
| /funciones/mensajes | 98 | 100 | 100 | 100 |
| /funciones/nutricion | 98 | 100 | 100 | 100 |
| /funciones/progreso | 98 | 100 | 100 | 100 |
| /funciones/rutinas | 98 | 100 | 100 | 100 |
| /funciones/tu-marca | 98 | 100 | 100 | 100 |
| /gimnasios | 98 | 100 | 100 | 100 |
| /guias | 99 | 100 | 100 | 100 |
| /guias/como-armar-una-rutina | 98 | 100 | 100 | 100 |
| /guias/seguimiento-de-clientes | 99 | 100 | 100 | 100 |
| /guias/tablas-peruanas-de-alimentos | 98 | 100 | 100 | 100 |
| /planes | 98 | 100 | 100 | 100 |
| /preguntas | 98 | 100 | 100 | 100 |
| /privacidad | 98 | 100 | 100 | 63 |
| /terminos | 99 | 100 | 100 | 63 |

El reporte completo de la portada está en [inicio.html](inicio.html).
