/**
 * Una respuesta a «lo que falta» (§4.4) o un dato del pedido libre con `saveToProfile` (§4.3) se guarda en la
 * ficha con historial, como `profesional`. Mismas validaciones que `PATCH /api/clients/:id/profile`.
 */
import type { Joint } from "@easygym/shared/api-ia-types"
import type { Deps } from "../deps"
import { invalid, parseWith } from "../lib/http"
import { addInjury, patchProfile, profilePatchSchema } from "./profile"

const JOINTS: Joint[] = ["rodilla", "espalda_baja", "hombro", "codo", "muneca", "cadera", "tobillo", "cuello"]

export async function applyProfileAnswer(
  deps: Deps,
  clientId: string,
  field: string,
  value: unknown,
  byUserId: string,
) {
  const by = { userId: byUserId, source: "profesional" as const }
  if (field === "injuries") {
    const list = Array.isArray(value) ? value : []
    const joints = list.filter((j): j is Joint => JOINTS.includes(j as Joint))
    if (list.length !== joints.length) throw invalid("Revisa las articulaciones.")
    if (!joints.length) return patchProfile(deps.db, clientId, { injuriesAnswered: true }, by)
    for (const joint of joints)
      await addInjury(
        deps.db,
        clientId,
        { joint, description: "Anotada al pedir el plan" },
        { userId: byUserId, source: "profesional" },
      )
    return
  }
  // Un número escrito como texto («68») vale igual.
  const numeric = ["daysPerWeek", "sessionMinutes", "weightKg", "heightCm", "targetWeightKg"]
  const v =
    numeric.includes(field) && typeof value === "string" && value.trim() ? Number(value.replace(",", ".")) : value
  const patch = parseWith(profilePatchSchema, {
    [field]: field === "equipment" ? { notes: null, ...(v as object) } : v,
  })
  if (!Object.keys(patch).length) throw invalid("Ese dato no es de la ficha.")
  await patchProfile(deps.db, clientId, patch, by)
}
