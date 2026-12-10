// Copia los íconos de la marca (@easygym/brand/web) a public/ antes de dev y build.
// Así la web no guarda copias a mano: si la marca cambia, la web la toma al construir.
import { copyFile, mkdir, readdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const sitio = join(dirname(fileURLToPath(import.meta.url)), "..")
const origen = join(sitio, "node_modules/@easygym/brand/web")
const destino = join(sitio, "public")
await mkdir(destino, { recursive: true })
for (const f of await readdir(origen)) await copyFile(join(origen, f), join(destino, f))
console.log("marca: íconos copiados a public/")
