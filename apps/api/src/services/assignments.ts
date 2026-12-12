import { clientAssignments, type Db, type Discipline } from "@easygym/db"
import { and, eq, isNull } from "drizzle-orm"

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0]

/**
 * Lleva el historial de asignaciones cliente ↔ profesional (`client_assignments`): cierra la vigente de esa
 * disciplina y abre la nueva si cambió. Sirve para puntuar tras 2 semanas y para los reportes.
 */
export async function recordAssignment(
  db: Db | Tx,
  orgId: string,
  clientId: string,
  discipline: Discipline,
  staffId: string | null,
  now = new Date(),
) {
  const open = await db
    .select()
    .from(clientAssignments)
    .where(
      and(
        eq(clientAssignments.orgId, orgId),
        eq(clientAssignments.clientId, clientId),
        eq(clientAssignments.discipline, discipline),
        isNull(clientAssignments.to),
      ),
    )
  if (open.length === 1 && open[0]?.staffId === staffId) return
  for (const row of open) await db.update(clientAssignments).set({ to: now }).where(eq(clientAssignments.id, row.id))
  if (staffId) await db.insert(clientAssignments).values({ orgId, clientId, staffId, discipline, from: now })
}

/** El profesional sale del espacio (o deja una disciplina): se cierran sus asignaciones abiertas. */
export async function closeStaffAssignments(
  db: Db | Tx,
  orgId: string,
  staffId: string,
  discipline?: Discipline,
  now = new Date(),
) {
  await db
    .update(clientAssignments)
    .set({ to: now })
    .where(
      and(
        eq(clientAssignments.orgId, orgId),
        eq(clientAssignments.staffId, staffId),
        isNull(clientAssignments.to),
        discipline ? eq(clientAssignments.discipline, discipline) : undefined,
      ),
    )
}

/** La cuenta se elimina: se cierran todas sus asignaciones abiertas, como profesional, en todos los espacios. */
export async function closeAllStaffAssignments(db: Db | Tx, staffId: string, now = new Date()) {
  await db
    .update(clientAssignments)
    .set({ to: now })
    .where(and(eq(clientAssignments.staffId, staffId), isNull(clientAssignments.to)))
}
