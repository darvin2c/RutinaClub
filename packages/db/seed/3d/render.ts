// Videos de demostración de cada ejercicio (tarea 07): exporta la animación de tenset con los ajustes de easyGym y
// los mapas anatómicos, y la renderiza en Blender (blender/render.py) en vista 3/4 y lateral, con pase de máscara.
// Uso:
//   node packages/db/seed/3d/render.ts --only a,b            # MP4 completos
//   node packages/db/seed/3d/render.ts --only a --test       # 3 cuadros sueltos por vista, a mitad de resolución
//   node packages/db/seed/3d/render.ts --body                # el cuerpo solo, de pie: frente y 3/4, claro y oscuro
// Variables: EASYGYM_BLENDER (por defecto C:/src/blender/blender.exe), EASYGYM_3D_WORK (C:/src/3dsrc/work).

import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { demoMuscles, SOURCES } from "./mapping.ts"
import { openSession } from "./session.ts"
import { here, seedDir } from "./tenset.ts"

type Exercise = { key: string; name: string; primaryMuscle: string; secondaryMuscles: string[] }

const BLENDER = process.env.EASYGYM_BLENDER ?? "C:/src/blender/blender.exe"
const WORK = resolve(process.env.EASYGYM_3D_WORK ?? "C:/src/3dsrc/work")
/** ≈1 s excéntrica, pausa breve, ≈1 s concéntrica, pausa breve arriba */
const TEMPO: [number, number, number, number] = [1.1, 0.25, 1.0, 0.35]
const REPS = 2
const FPS = 30

const args = process.argv.slice(2)
const only = args.includes("--only") ? new Set((args[args.indexOf("--only") + 1] ?? "").split(",")) : null
const test = args.includes("--test")
/** revisión del cuerpo: pose de pie (inicio del curl, brazos extendidos), sin equipo ni resaltado */
const bodyOnly = args.includes("--body")
const BODY_POSE = "curl-biceps-barra"

const exercises: Exercise[] = JSON.parse(readFileSync(resolve(seedDir, "data/exercises.json"), "utf8"))
const todo = exercises.filter((e) => (bodyOnly ? e.key === BODY_POSE : !only || only.has(e.key)))
for (const e of todo) if (!SOURCES[e.key]) throw new Error(`sin fuente de animación: ${e.key}`)

const png = (dataUrl: string) => Buffer.from(dataUrl.split(",")[1] ?? "", "base64")

const { page, close } = await openSession()
const exported: { e: Exercise; dir: string; durationS: number }[] = []
try {
  for (const e of todo) {
    const src = SOURCES[e.key]
    if (!src) continue
    const res = await page.evaluate((req) => window.exportExercise(req), {
      key: e.key,
      source:
        "tenset" in src
          ? { kind: "tenset" as const, id: src.tenset, tweak: src.tweak }
          : { kind: "custom" as const, name: src.custom },
      muscles: bodyOnly ? [] : demoMuscles(e),
      start: src.start,
      hide: src.hide,
      forBlender: true,
      tempo: TEMPO,
      loops: REPS,
    })
    if (!res.maps) throw new Error("el exportador no devolvió los mapas")
    const dir = resolve(WORK, bodyOnly ? "_cuerpo" : e.key)
    mkdirSync(dir, { recursive: true })
    writeFileSync(resolve(dir, "anim.glb"), Buffer.from(res.glb, "base64"))
    writeFileSync(resolve(dir, "mask.png"), png(res.maps.mask))
    writeFileSync(resolve(dir, "height.png"), png(res.maps.height))
    exported.push({ e, dir, durationS: res.durationS * REPS })
    console.log(`${e.key}: exportado (${(res.durationS * REPS).toFixed(2)} s)`)
  }
} finally {
  await close()
}

for (const { e, dir, durationS } of exported) {
  const src = SOURCES[e.key]
  const view = src?.view ?? { az: -35, elev: 0.3 }
  const frames = Math.round(durationS * FPS)
  const k = test ? 0.5 : 1
  const job = {
    glb: resolve(dir, "anim.glb"),
    mask: resolve(dir, "mask.png"),
    height: resolve(dir, "height.png"),
    heightRangeMm: [-2, 8],
    out: resolve(dir, test || bodyOnly ? "prueba" : "cuadros"),
    studios: ["light", "dark"],
    hideEquipment: bodyOnly,
    fps: FPS,
    frames,
    samples: test ? 48 : 64,
    stills: bodyOnly ? [1] : test ? [1, Math.round(frames * 0.2), Math.round(frames * 0.35)] : undefined,
    views: bodyOnly
      ? [
          { name: "frente", az: 0, elev: 0.08, width: 1080, height: 1350 },
          { name: "tres-cuartos", az: -35, elev: 0.12, width: 1080, height: 1350 },
        ]
      : [
          { name: "front", az: view.az, elev: view.elev, width: Math.round(1920 * k), height: Math.round(1350 * k) },
          {
            name: "side",
            az: view.az < 0 ? view.az - 75 : view.az + 75,
            elev: 0.15,
            width: Math.round(1920 * k),
            height: Math.round(1080 * k),
          },
        ],
  }
  const jobFile = resolve(dir, "job.json")
  writeFileSync(jobFile, JSON.stringify(job, null, 2))
  const t0 = Date.now()
  execFileSync(BLENDER, ["-b", "--factory-startup", "--python", resolve(here, "blender/render.py"), "--", jobFile], {
    stdio: ["ignore", "inherit", "inherit"],
  })
  const s = (Date.now() - t0) / 1000
  const n = (job.stills?.length ?? frames) * job.views.length
  console.log(`${e.key}: ${n} cuadros en ${s.toFixed(0)} s (${(s / n).toFixed(2)} s por cuadro)`)
  if (!test && !bodyOnly) encode(e.key, job.out, durationS)
}

/** PNG → MP4 H.264: 3/4 (1920×1080 y vertical 1080×1350 recortados del mismo render), lateral y máscara. */
function encode(key: string, frames: string, _durationS: number) {
  const out = resolve(seedDir, "data/3d", key)
  mkdirSync(out, { recursive: true })
  const ff = (input: string, filter: string, file: string, crf = 23) =>
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-loglevel",
        "error",
        "-framerate",
        String(FPS),
        "-i",
        input,
        "-vf",
        filter,
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        String(crf),
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        file,
      ],
      { stdio: "inherit" },
    )
  const front = resolve(frames, "front/%04d.png")
  ff(front, "crop=1920:1080:0:(ih-1080)/2", resolve(out, "front.mp4"))
  ff(front, "crop=1080:1350:(iw-1080)/2:0", resolve(out, "front-vertical.mp4"))
  ff(resolve(frames, "side/%04d.png"), "null", resolve(out, "side.mp4"))
  const maskDir = resolve(frames, "front/mascara")
  const first = readdirSync(maskDir).sort()[0] ?? ""
  const pattern = first.replace(/\d{4}/, "%04d")
  ff(resolve(maskDir, pattern), "crop=1920:1080:0:(ih-1080)/2,format=gray", resolve(out, "mask-front.mp4"), 28)
  copyFileSync(resolve(frames, "front/0001.png"), resolve(out, "poster-front.png"))
  copyFileSync(resolve(frames, "side/0001.png"), resolve(out, "poster-side.png"))
  if (!existsSync(resolve(out, "front.mp4"))) throw new Error(`no se generó ${key}/front.mp4`)
}
