import {
  checkins,
  clientInjuries,
  clientProfileChanges,
  clientProfiles,
  clients,
  type Db,
  files,
  foodLogs,
  foodPhotos,
  hireRequests,
  invitations,
  memberships,
  messages,
  orgs,
  parqResponses,
  proProfiles,
  proStats,
  reviewReports,
  reviews,
  riskSignals,
  user,
} from "@easygym/db"
import { and, eq, inArray, ne, or, sql } from "drizzle-orm"
import { uuidv7 } from "uuidv7"
import { removeAvatar } from "../lib/avatar"
import type { Storage } from "../storage"
import { closeAllStaffAssignments } from "./assignments"
import { refreshRating } from "./reviews"

export const DELETED_NAME = "Cuenta eliminada"

/** Tablas que se van con la cuenta (Better Auth las borra en cascada): no pasan a la cuenta anónima. */
const GOES_WITH_ACCOUNT = new Set(["session", "account", "devices", "notification_prefs", "notifications"])

export type OwnedOrg = { id: string; name: string }

export async function ownedOrgs(db: Db, userId: string): Promise<OwnedOrg[]> {
  return db
    .select({ id: orgs.id, name: orgs.name })
    .from(memberships)
    .innerJoin(orgs, eq(orgs.id, memberships.orgId))
    .where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")))
    .orderBy(orgs.name)
}

export const OWNS_ORGS_MESSAGE = "Antes de eliminar tu cuenta, pasa la organización a otra persona o elimínala."

/**
 * Se corre justo antes de que Better Auth borre la fila del usuario (`POST /api/auth/delete-user`).
 *
 * El historial (entrenamientos, comidas, medidas, mensajes de texto, rutinas y dietas creadas, revisiones)
 * pasa a una cuenta nueva "Cuenta eliminada" sin correo ni contraseña, así la organización lo conserva
 * anónimo. Antes se borra lo personal: foto de perfil, fotos del cuerpo y de comidas, fotos que mandó en mensajes,
 * invitaciones pendientes. Como cliente queda inactivo; como equipo sale de las organizaciones y sus
 * clientes quedan sin asignar. Después Better Auth borra el usuario original (sesiones, contraseña,
 * dispositivos, avisos y preferencias se van en cascada).
 *
 * Quien es dueño de alguna organización no llega aquí: la API responde 409 antes (ver `auth.ts`).
 */
export async function anonymizeBeforeDelete(
  db: Db,
  storage: Storage,
  u: { id: string; email: string; image?: string | null },
  log: (m: string) => void,
): Promise<{ ghostId: string }> {
  const sentPhotos = await db
    .select({ keys: messages.photoKeys })
    .from(messages)
    .where(and(eq(messages.authorId, u.id), sql`jsonb_array_length(${messages.photoKeys}) > 0`))
  const personal = await db
    .select({ key: files.key })
    .from(files)
    .where(and(eq(files.clientId, u.id), inArray(files.kind, ["checkin_photo", "food_photo"])))
  // Su espacio `personal` (usuario directo) no tiene a nadie más: se borra entero, con sus archivos.
  const personalOrgs = (
    await db
      .select({ id: orgs.id })
      .from(memberships)
      .innerJoin(orgs, eq(orgs.id, memberships.orgId))
      .where(and(eq(memberships.userId, u.id), eq(orgs.kind, "personal")))
  ).map((o) => o.id)
  const personalFiles = personalOrgs.length
    ? await db.select({ key: files.key }).from(files).where(inArray(files.orgId, personalOrgs))
    : []
  const keys = [
    ...new Set([
      ...personal.map((f) => f.key),
      ...sentPhotos.flatMap((m) => m.keys),
      ...personalFiles.map((f) => f.key),
    ]),
  ]

  // Columnas que apuntan a `user.id` (se leen del catálogo de Postgres para no olvidar tablas nuevas).
  const fkRows = await db.execute<{ tbl: string; col: string }>(sql`
    select c.conrelid::regclass::text as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.contype = 'f' and c.confrelid = '"user"'::regclass`)
  const fks = (Array.isArray(fkRows) ? fkRows : (fkRows as { rows: { tbl: string; col: string }[] }).rows)
    .map((r) => ({ table: r.tbl.replace(/^"|"$/g, ""), column: r.col }))
    .filter((r) => !GOES_WITH_ACCOUNT.has(r.table))

  // Catálogo (§17.3): las reseñas que escribió se borran y a quien las recibió se le recalcula el rating.
  const rated = (await db.select({ id: reviews.professionalId }).from(reviews).where(eq(reviews.authorId, u.id))).map(
    (r) => r.id,
  )
  const ghostId = uuidv7()
  await db.transaction(async (tx) => {
    // Catálogo: solicitudes (enviadas o recibidas), reseñas escritas y recibidas, reportes y el perfil público.
    await tx.delete(hireRequests).where(or(eq(hireRequests.fromUserId, u.id), eq(hireRequests.toUserId, u.id)))
    await tx.delete(reviews).where(or(eq(reviews.authorId, u.id), eq(reviews.professionalId, u.id)))
    await tx.delete(reviewReports).where(eq(reviewReports.reporterId, u.id))
    await tx.delete(proStats).where(eq(proStats.userId, u.id))
    await tx.delete(proProfiles).where(eq(proProfiles.userId, u.id))
    if (personalOrgs.length) await tx.delete(orgs).where(inArray(orgs.id, personalOrgs))
    // Datos de salud de la persona (ficha, lesiones, señales de riesgo, PAR-Q): se borran, no pasan a la anónima.
    await tx.delete(clientProfileChanges).where(eq(clientProfileChanges.userId, u.id))
    await tx.delete(clientInjuries).where(eq(clientInjuries.userId, u.id))
    await tx.delete(riskSignals).where(eq(riskSignals.userId, u.id))
    await tx.delete(parqResponses).where(eq(parqResponses.userId, u.id))
    await tx.delete(clientProfiles).where(eq(clientProfiles.userId, u.id))
    // Equipo: sale de las organizaciones y sus clientes quedan sin asignar (el historial queda, a nombre anónimo).
    await closeAllStaffAssignments(tx, u.id)
    await tx.update(clients).set({ trainerId: null }).where(eq(clients.trainerId, u.id))
    await tx.update(clients).set({ nutritionistId: null }).where(eq(clients.nutritionistId, u.id))
    await tx.delete(memberships).where(and(eq(memberships.userId, u.id), ne(memberships.role, "client")))
    // Cliente: inactivo, sin fecha de fin.
    await tx.update(clients).set({ status: "inactive", endsAt: null }).where(eq(clients.userId, u.id))
    // Fotos personales fuera.
    await tx.update(checkins).set({ photoKeys: [] }).where(eq(checkins.clientId, u.id))
    await tx.update(foodLogs).set({ photoKey: null }).where(eq(foodLogs.clientId, u.id))
    await tx.delete(foodPhotos).where(eq(foodPhotos.clientId, u.id))
    await tx.update(messages).set({ photoKeys: [] }).where(eq(messages.authorId, u.id))
    if (keys.length) await tx.delete(files).where(inArray(files.key, keys))
    await tx
      .update(invitations)
      .set({ status: "canceled" })
      .where(and(eq(invitations.email, u.email), eq(invitations.status, "pending")))

    // El historial pasa a la cuenta anónima.
    await tx.insert(user).values({
      id: ghostId,
      name: DELETED_NAME,
      email: `eliminada-${ghostId.toLowerCase()}@rutinaclub.invalid`,
      emailVerified: false,
      deletedAt: new Date(),
    })
    for (const fk of fks)
      await tx.execute(
        sql`update ${sql.identifier(fk.table)} set ${sql.identifier(fk.column)} = ${ghostId} where ${sql.identifier(fk.column)} = ${u.id}`,
      )
    await tx.update(files).set({ clientId: ghostId }).where(eq(files.clientId, u.id))
  })
  for (const id of new Set(rated)) await refreshRating({ db, now: () => new Date() }, id).catch(() => {})
  for (const key of keys) await storage.delete(key).catch(() => {})
  await removeAvatar(storage, u.image).catch(() => {})
  log(`Cuenta eliminada: ${u.id} (historial anónimo en ${ghostId})`)
  return { ghostId }
}
