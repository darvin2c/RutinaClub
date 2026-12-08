// Checkout fijado de vladokuskov/tenset (código MIT; datos, cuerpo y movimientos CC BY 4.0).
// Se usa como herramienta de compilación: su figura, sus movimientos ya horneados y su compositor de escenas.

import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const TENSET_REPO = "https://github.com/vladokuskov/tenset.git"
export const TENSET_COMMIT = "1b6b6b046a91b71f819d3a78652b57800d68b792"

export const here = dirname(fileURLToPath(import.meta.url))
export const seedDir = resolve(here, "..")
export const outDir = resolve(seedDir, "data/3d")
export const reviewDir = resolve(outDir, "revision")

/** Carpeta del checkout: EASYGYM_TENSET_DIR o C:/src/3dsrc/tenset. */
export const tensetDir = resolve(process.env.EASYGYM_TENSET_DIR ?? "C:/src/3dsrc/tenset")

function git(args: string[], cwd?: string) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim()
}

export function ensureTenset() {
  if (!existsSync(resolve(tensetDir, ".git"))) {
    mkdirSync(dirname(tensetDir), { recursive: true })
    git(["clone", TENSET_REPO, tensetDir])
  }
  const head = git(["rev-parse", "HEAD"], tensetDir)
  if (head !== TENSET_COMMIT) {
    git(["fetch", "--depth", "1", "origin", TENSET_COMMIT], tensetDir)
    git(["checkout", "--detach", TENSET_COMMIT], tensetDir)
  }
  if (!existsSync(resolve(tensetDir, "node_modules"))) {
    execFileSync("pnpm", ["install", "--frozen-lockfile"], { cwd: tensetDir, stdio: "inherit", shell: true })
  }
  // la página del exportador y los movimientos propios se copian dentro del checkout (carpeta easygym/, no versionada allí)
  const dest = resolve(tensetDir, "easygym")
  rmSync(dest, { recursive: true, force: true })
  cpSync(resolve(here, "export"), dest, { recursive: true })
  cpSync(resolve(here, "custom"), resolve(dest, "custom"), { recursive: true })
}
