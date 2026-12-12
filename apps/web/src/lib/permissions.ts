import type { OrgKind, Role } from "./api-types"

/**
 * Secciones del panel (docs/API-IA.md §12 y §13): Reportes y Equipo para el gimnasio; Marca y Ajustes para quien
 * administra el espacio. El trabajo con clientes (rutinas, dietas, mensajes, check-ins) vive en la app.
 */
export type Section = "reportes" | "equipo" | "marca" | "ajustes"

const STAFF: Role[] = ["owner", "admin", "trainer", "nutritionist"]
const MANAGERS: Role[] = ["owner", "admin"]

export const isStaff = (role: Role | null | undefined) => !!role && STAFF.includes(role)
export const isManager = (role: Role | null | undefined) => !!role && MANAGERS.includes(role)

/** Qué secciones ve cada rol según el tipo de espacio (la API da 403 a lo demás). */
export function canSee(role: Role | null | undefined, kind: OrgKind | null | undefined, section: Section): boolean {
  if (!isManager(role)) return false
  if (section === "reportes" || section === "equipo") return kind === "gym"
  return kind === "gym" || kind === "trainer"
}

/** «Usuarios de tu cuenta» (`/api/billing/*`): dueño o administrador de un gimnasio o de un espacio de profesional. */
export const canSeeBilling = (role: Role | null | undefined, kind: OrgKind | null | undefined) =>
  isManager(role) && (kind === "gym" || kind === "trainer")

/** Desde el panel solo se invita al equipo: los clientes se invitan desde la app. */
export function invitableRoles(role: Role | null | undefined): Role[] {
  if (role === "owner") return ["trainer", "nutritionist", "admin", "owner"]
  if (role === "admin") return ["trainer", "nutritionist", "admin"]
  return []
}
