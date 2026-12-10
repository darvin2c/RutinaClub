import type { Role } from "./api-types"

export type Section =
  | "inicio"
  | "clientes"
  | "rutinas"
  | "ejercicios"
  | "dietas"
  | "alimentos"
  | "mensajes"
  | "equipo"
  | "marca"
  | "ajustes"

const STAFF: Role[] = ["owner", "admin", "trainer", "nutritionist"]
const MANAGERS: Role[] = ["owner", "admin"]

export const isStaff = (role: Role | null | undefined) => !!role && STAFF.includes(role)
export const isManager = (role: Role | null | undefined) => !!role && MANAGERS.includes(role)

/** Qué secciones ve cada rol en el menú (matriz de docs/API.md). */
export function canSee(role: Role | null | undefined, section: Section): boolean {
  if (!isStaff(role)) return false
  if (section === "equipo" || section === "marca" || section === "ajustes") return isManager(role)
  return true
}

/** Rutinas y ejercicios propios: owner, admin, trainer. El nutricionista solo ve. */
export const canEditRoutines = (role: Role | null | undefined) =>
  role === "owner" || role === "admin" || role === "trainer"

/** Dietas y alimentos: owner, admin, nutricionista; el entrenador si el cliente no tiene nutricionista (lo decide la API). */
export const canEditDiets = (role: Role | null | undefined) =>
  role === "owner" || role === "admin" || role === "nutritionist" || role === "trainer"

export const canSeeBilling = isManager

/** Roles que cada uno puede invitar. */
export function invitableRoles(role: Role | null | undefined): Role[] {
  if (role === "owner") return ["admin", "trainer", "nutritionist", "client", "owner"]
  if (role === "admin") return ["admin", "trainer", "nutritionist", "client"]
  if (role === "trainer" || role === "nutritionist") return ["client"]
  return []
}

/** owner/admin cambian datos de membresía y asignaciones; el resto solo objetivo, notas y datos físicos. */
export const canManageClient = isManager
