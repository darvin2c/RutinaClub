/**
 * Registra a mano el pago de quien entrena por su cuenta (Yape, transferencia…), mientras no hay pasarela:
 *   docker compose --env-file infra/prod/.env -f compose.prod.yaml exec api node dist/pago-manual.js correo@x.com 1
 *   (1 = un mes más, sumado a lo que ya tenía pagado; 0 = quitar el pago)
 *   (en desarrollo: pnpm --filter @easygym/api exec tsx src/pago-manual.ts correo@x.com 1)
 * Con el pago vigente, «Mi suscripción» dice activa y el entrenador IA vuelve a funcionar.
 */
import { createDbFromEnv, loadRootEnv } from "@easygym/db"
import { recordManualPayment } from "./services/manual-payment"

loadRootEnv()
const [email, monthsArg] = process.argv.slice(2)
const months = Number(monthsArg)
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !Number.isInteger(months) || months < 0 || months > 24) {
  console.log("Uso: node dist/pago-manual.js correo@x.com <meses 0–24>   (0 quita el pago)")
  process.exit(2)
}
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "sin pago")
const handle = createDbFromEnv()
try {
  const r = await recordManualPayment(handle.db, email, months, new Date())
  if (!r.ok) {
    console.log(
      r.reason === "NOT_FOUND"
        ? `✗ No hay ninguna cuenta con ${email}.`
        : `✗ ${email} no tiene espacio personal: solo se cobra a quien entrena por su cuenta.`,
    )
    process.exitCode = 1
  } else {
    console.log(`✓ ${r.name} <${r.email}>: pagado hasta ${day(r.paidUntil)} (antes: ${day(r.before)}).`)
  }
} finally {
  await handle.close()
}
