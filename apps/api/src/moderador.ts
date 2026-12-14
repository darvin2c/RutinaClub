/**
 * Quién modera las reseñas del catálogo (el equipo de Rutina Club, `platformRole = "staff"`):
 *   docker compose --env-file infra/prod/.env -f compose.prod.yaml exec api node dist/moderador.js correo@x.com
 *   … node dist/moderador.js --quitar correo@x.com
 *   … node dist/moderador.js --lista
 *   (en desarrollo: pnpm --filter @easygym/api exec tsx src/moderador.ts …)
 * La cuenta ya tiene que existir: primero se registra en la app o el panel con ese correo.
 * Al entrar al panel sin gym ni espacio propio va directo a «Revisión de reseñas».
 */
import { createDbFromEnv, loadRootEnv } from "@easygym/db"
import { listPlatformStaff, setPlatformStaff } from "./services/platform-staff"

loadRootEnv()
const args = process.argv.slice(2)
const remove = args.includes("--quitar")
const list = args.includes("--lista")
const email = args.find((a) => !a.startsWith("--"))
if (!list && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
  console.log("Uso: node dist/moderador.js [--quitar] correo@x.com   |   node dist/moderador.js --lista")
  process.exit(2)
}
const handle = createDbFromEnv()
try {
  if (list) {
    const staff = await listPlatformStaff(handle.db)
    console.log(staff.length ? staff.map((s) => `· ${s.name} <${s.email}>`).join("\n") : "Nadie modera todavía.")
  } else {
    const r = await setPlatformStaff(handle.db, email as string, !remove)
    if (!r.ok) {
      console.log(`✗ No hay ninguna cuenta con ${email}. Que se registre primero en la app o el panel.`)
      process.exitCode = 1
    } else if (r.was === r.now) {
      console.log(`= ${r.name} <${r.email}> ${r.now ? "ya moderaba" : "no moderaba"}: no cambió nada.`)
    } else {
      console.log(
        r.now
          ? `✓ ${r.name} <${r.email}> ahora modera las reseñas (panel › Revisión de reseñas).`
          : `✓ ${r.name} <${r.email}> ya no modera.`,
      )
    }
  }
} finally {
  await handle.close()
}
