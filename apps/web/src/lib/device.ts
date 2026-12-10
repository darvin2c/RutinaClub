/** Nombre corto y llano del dispositivo de una sesión, a partir de su user agent. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? ""
  if (!ua) return "Dispositivo desconocido"
  if (/^Dart\/|easyGym|Rutina ?Club/i.test(ua))
    return /iPhone|iOS/i.test(ua) ? "App Rutina Club en iPhone" : "App Rutina Club en Android"
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iPhone"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "Mac"
          : /Linux/.test(ua)
            ? "Linux"
            : null
  if (browser && os) return `${browser} en ${os}`
  return browser ?? os ?? "Otro dispositivo"
}
