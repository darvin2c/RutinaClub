import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { clientAssignments, clientProfiles, createDb, defaultMigrationsFolder, memberships } from "@easygym/db"
import { sql } from "drizzle-orm"
import { afterAll, describe, expect, it } from "vitest"

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

/** Las migraciones hasta la 0003 (antes de la ficha). */
function migrationsBefore0004() {
  const dir = mkdtempSync(join(tmpdir(), "easygym-mig-"))
  dirs.push(dir)
  cpSync(defaultMigrationsFolder, dir, { recursive: true })
  rmSync(join(dir, "0004_cuentas_y_ficha.sql"))
  const journalPath = join(dir, "meta", "_journal.json")
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] }
  journal.entries = journal.entries.filter((e) => e.tag < "0004")
  writeFileSync(journalPath, JSON.stringify(journal))
  return dir
}

describe("migración 0004", () => {
  it("copia lo del cuerpo a la ficha, pone disciplinas y abre las asignaciones actuales", async () => {
    const h = createDb({ memory: true })
    try {
      await h.migrate(migrationsBefore0004())
      const now = sql`now()`
      for (const [id, name] of [
        ["u_owner", "Dueño"],
        ["u_karla", "Karla"],
        ["u_rosa", "Rosa"],
        ["u_sofia", "Sofía"],
      ])
        await h.db.execute(
          sql`insert into "user" (id, name, email, email_verified, created_at, updated_at) values (${id}, ${name}, ${`${id}@t.pe`}, true, ${now}, ${now})`,
        )
      await h.db.execute(sql`insert into orgs (id, name, kind) values ('o1', 'Gym', 'gym'), ('o2', 'Otro', 'gym')`)
      await h.db.execute(
        sql`insert into memberships (id, org_id, user_id, role) values ('m1','o1','u_owner','owner'), ('m2','o1','u_karla','trainer'), ('m3','o1','u_rosa','nutritionist'), ('m4','o1','u_sofia','client'), ('m5','o2','u_sofia','client')`,
      )
      // Sofía está en dos espacios: la ficha toma la fila más reciente.
      await h.db.execute(
        sql`insert into clients (org_id, user_id, status, trainer_id, nutritionist_id, goal, height_cm, sex, created_at)
            values ('o1','u_sofia','active','u_karla','u_rosa','Bajar 4 kg', 160, 'f', now() - interval '30 days'),
                   ('o2','u_sofia','active',null,null,'Ganar fuerza', 161, 'f', now())`,
      )

      await h.migrate()

      const profiles = await h.db.select().from(clientProfiles)
      expect(profiles).toEqual([
        expect.objectContaining({ userId: "u_sofia", goalDetail: "Ganar fuerza", heightCm: 161, sex: "f", goal: null }),
      ])
      const ms = await h.db.select().from(memberships)
      const disc = Object.fromEntries(ms.filter((m) => m.orgId === "o1").map((m) => [m.userId, m.disciplines]))
      expect(disc).toEqual({
        u_owner: ["training", "nutrition"],
        u_karla: ["training"],
        u_rosa: ["nutrition"],
        u_sofia: [],
      })
      const asg = await h.db.select().from(clientAssignments)
      expect(asg.map((a) => [a.orgId, a.clientId, a.staffId, a.discipline, a.to]).sort()).toEqual([
        ["o1", "u_sofia", "u_karla", "training", null],
        ["o1", "u_sofia", "u_rosa", "nutrition", null],
      ])
    } finally {
      await h.close()
    }
  })
})
