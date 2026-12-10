import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"

/** Guardado de archivos. Hoy en disco (`.data/uploads`); mañana S3/R2 con la misma interfaz. */
export interface Storage {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>
  get(key: string): Promise<Uint8Array | null>
  delete(key: string): Promise<void>
}

export class LocalStorage implements Storage {
  private readonly root: string
  constructor(root: string) {
    this.root = resolve(root)
  }
  private pathOf(key: string) {
    const full = resolve(join(this.root, key))
    if (!full.startsWith(this.root + sep)) throw new Error("Clave de archivo inválida")
    return full
  }
  async put(key: string, data: Uint8Array) {
    const path = this.pathOf(key)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
  async get(key: string) {
    try {
      return new Uint8Array(await readFile(this.pathOf(key)))
    } catch {
      return null
    }
  }
  async delete(key: string) {
    await rm(this.pathOf(key), { force: true })
  }
}

/** En memoria, para pruebas. */
export class MemoryStorage implements Storage {
  readonly files = new Map<string, Uint8Array>()
  async put(key: string, data: Uint8Array) {
    this.files.set(key, data)
  }
  async get(key: string) {
    return this.files.get(key) ?? null
  }
  async delete(key: string) {
    this.files.delete(key)
  }
}
