import type { Config } from "../config"
import type { Storage } from "../storage"

/**
 * Foto de perfil: es de la persona, no de una organización, así que no va en `files`. Se guarda en
 * `avatars/<userId>/<id>.jpg` y `user.image` lleva su URL (`/api/avatars/<userId>/<id>.jpg`).
 */
const FILE = /^[0-9a-z-]{8,64}\.jpg$/i

export const avatarKey = (userId: string, file: string) => `avatars/${userId}/${file}`

export const avatarUrl = (config: Config, key: string) => `${config.publicUrl}/api/${key}`

export const isAvatarFile = (file: string) => FILE.test(file)

/** La clave en el storage de una URL de `user.image`, si es una foto subida aquí. */
export function avatarKeyOf(image: string | null | undefined): string | null {
  if (!image) return null
  const m = /\/api\/avatars\/([^/?#]+)\/([^/?#]+)$/.exec(image)
  if (!m || !isAvatarFile(m[2] as string)) return null
  return avatarKey(decodeURIComponent(m[1] as string), m[2] as string)
}

export async function removeAvatar(storage: Storage, image: string | null | undefined) {
  const key = avatarKeyOf(image)
  if (key) await storage.delete(key)
}
