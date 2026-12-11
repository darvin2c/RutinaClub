// Videos de demostración de cada ejercicio (tarea 07, fase 1): exporta la animación de tenset con los ajustes de
// easyGym y los mapas anatómicos, y la renderiza en Blender Cycles (blender/render.py): vista 3/4 y lateral a
// 1080×1350, una repetición en bucle perfecto, pase de máscara por vista y póster JPG.
// Uso:
//   node packages/db/seed/3d/render.ts --only a,b                 # exporta y renderiza los clips completos
//   node packages/db/seed/3d/render.ts --only a --stills 1,30,60  # solo esos cuadros (revisión rápida)
//   node packages/db/seed/3d/render.ts --only a --skip-export      # reusa anim.glb y los mapas ya exportados
//   node packages/db/seed/3d/render.ts --body                     # el cuerpo solo, de pie
// Variables: EASYGYM_BLENDER (C:/src/blender/blender.exe), EASYGYM_3D_WORK (C:/src/3dsrc/work) y
// EASYGYM_3D_OUT (salida-3d/ en la raíz del worktree, fuera de git: los MP4 no se versionan).

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { resolve } from "node:path"
import { demoMuscles, SOURCES } from "./mapping.ts"
import { here, seedDir } from "./tenset.ts"

type Exercise = { key: string; name: string; primaryMuscle: string; secondaryMuscles: string[] }

const BLENDER = process.env.EASYGYM_BLENDER ?? "C:/src/blender/blender.exe"
const WORK = resolve(process.env.EASYGYM_3D_WORK ?? "C:/src/3dsrc/work")
const OUT = resolve(process.env.EASYGYM_3D_OUT ?? resolve(seedDir, "../../../salida-3d"))
/** ≈1.2 s excéntrica, pausa breve abajo, ≈1 s concéntrica, pausa breve arriba */
const TEMPO: [number, number, number, number] = [1.2, 0.3, 1.0, 0.4]
const FPS = 30
const W = 1080
const H = 1350
/** límite por clip (encargo): 2 MB */
const MAX_BYTES = 2 * 1024 * 1024

const args = process.argv.slice(2)
const arg = (name: string) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? "") : null)
const only = arg("--only") ? new Set((arg("--only") ?? "").split(",")) : null
const stills = arg("--stills")
  ?.split(",")
  .map(Number)
  .filter((n) => n > 0)
/** tramo de cuadros del clip final (a-b): se renderiza en cuadros/ sin codificar; --encode-only junta y codifica */
const range = arg("--range")?.split("-").map(Number) as [number, number] | undefined
const encodeOnly = args.includes("--encode-only")
/** descarta los cuadros ya hechos aunque la firma coincida */
const fresh = args.includes("--fresh")
const skipExport = args.includes("--skip-export") || !!range || encodeOnly
const samples = Number(arg("--samples") ?? 64)
const viewsArg = arg("--views")?.split(",")
/** revisión del cuerpo: pose de pie (inicio del curl, brazos extendidos), sin equipo ni resaltado */
const bodyOnly = args.includes("--body")
const BODY_POSE = "curl-biceps-barra"

const exercises: Exercise[] = JSON.parse(readFileSync(resolve(seedDir, "data/exercises.json"), "utf8"))
const todo = exercises.filter((e) => (bodyOnly ? e.key === BODY_POSE : !only || only.has(e.key)))
for (const e of todo) if (!SOURCES[e.key]) throw new Error(`sin fuente de animación: ${e.key}`)
if (!todo.length) throw new Error("ningún ejercicio coincide con --only")

const png = (dataUrl: string) => Buffer.from(dataUrl.split(",")[1] ?? "", "base64")
const workDir = (e: Exercise) => resolve(WORK, bodyOnly ? "_cuerpo" : e.key)

if (!skipExport) {
  const { openSession } = await import("./session.ts")
  const { page, close } = await openSession()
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
        // el principal y a lo sumo dos secundarios: más rojo que eso ya no dice qué trabaja
        muscles: bodyOnly ? [] : demoMuscles(e).slice(0, 3),
        start: src.start,
        hide: src.hide,
        forBlender: true,
        tempo: TEMPO,
        loops: 1,
      })
      if (!res.maps) throw new Error("el exportador no devolvió los mapas")
      const dir = workDir(e)
      mkdirSync(dir, { recursive: true })
      writeFileSync(resolve(dir, "anim.glb"), Buffer.from(res.glb, "base64"))
      writeFileSync(resolve(dir, "mask.png"), png(res.maps.mask))
      writeFileSync(resolve(dir, "height.png"), png(res.maps.height))
      writeFileSync(resolve(dir, "export.json"), JSON.stringify({ durationS: res.durationS, frames: res.frames }))
      console.log(`${e.key}: exportado (${res.durationS.toFixed(2)} s, ${res.frames} cuadros de tenset)`)
    }
  } finally {
    await close()
  }
}

for (const e of todo) {
  const src = SOURCES[e.key]
  const dir = workDir(e)
  const { durationS } = JSON.parse(readFileSync(resolve(dir, "export.json"), "utf8")) as { durationS: number }
  const view = src?.view ?? { az: -35, elev: 0.3 }
  // una repetición: el último cuadro es el anterior al primero (el bucle no repite el cuadro 1)
  const frames = Math.round(durationS * FPS)
  const sideAz = src?.sideAz ?? (view.az < 0 ? view.az - 55 : view.az + 55)
  const allViews = bodyOnly
    ? [
        { name: "frente", az: 0, elev: 0.08, width: W, height: H },
        { name: "tres-cuartos", az: -35, elev: 0.12, width: W, height: H },
      ]
    : [
        { name: "front", az: view.az, elev: view.elev, width: W, height: H },
        { name: "side", az: sideAz, elev: src?.sideElev ?? 0.12, width: W, height: H },
      ]
  const views = viewsArg ? allViews.filter((v) => viewsArg.includes(v.name)) : allViews
  const job = {
    glb: resolve(dir, "anim.glb"),
    mask: resolve(dir, "mask.png"),
    height: resolve(dir, "height.png"),
    heightRangeMm: [-2, 8],
    out: resolve(dir, stills || bodyOnly ? "prueba" : "cuadros"),
    range,
    studios: ["light"],
    hideEquipment: bodyOnly,
    hidePieces: src?.hidePieces ?? [],
    fps: FPS,
    frames,
    durationS,
    samples,
    stills: bodyOnly
      ? [1]
      : (stills ?? (range ? Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i) : undefined)),
    views,
    timings: resolve(
      dir,
      stills ? "tiempos-prueba.json" : range ? `tiempos-${range[0]}-${range[1]}.json` : "tiempos.json",
    ),
  }
  if (encodeOnly) {
    // junta los tiempos de los tramos y codifica
    const parts = readdirSync(dir).filter((f) => /^tiempos-\d+-\d+\.json$/.test(f))
    const perFrame = parts.flatMap(
      (f) => (JSON.parse(readFileSync(resolve(dir, f), "utf8")) as { perFrame: number[] }).perFrame,
    )
    if (perFrame.length)
      writeFileSync(resolve(dir, "tiempos.json"), JSON.stringify({ samples, frames, views: views.length, perFrame }))
    encode(
      e.key,
      resolve(dir, "cuadros"),
      views.map((v) => v.name),
    )
    continue
  }
  // clip completo: reanuda los cuadros ya hechos, salvo que haya cambiado algo que los invalide (render.py, la
  // animación, la cámara, las muestras o el ejercicio). La firma queda en cuadros/firma.json.
  if (!stills && !bodyOnly) {
    const firma = JSON.stringify({
      renderPy: createHash("sha1")
        .update(readFileSync(resolve(here, "blender/render.py")))
        .digest("hex"),
      glb: createHash("sha1").update(readFileSync(job.glb)).digest("hex"),
      mask: createHash("sha1").update(readFileSync(job.mask)).digest("hex"),
      views,
      frames,
      samples,
      hidePieces: job.hidePieces,
    })
    const firmaFile = resolve(job.out, "firma.json")
    if (fresh || !existsSync(firmaFile) || readFileSync(firmaFile, "utf8") !== firma) {
      if (existsSync(job.out)) console.log(`${e.key}: cuadros viejos descartados (cambió la firma)`)
      rmSync(job.out, { recursive: true, force: true })
      // los tiempos de tramos viejos falsearían el promedio de --encode-only
      for (const f of readdirSync(dir)) if (/^tiempos-\d+-\d+\.json$/.test(f)) rmSync(resolve(dir, f))
    }
    mkdirSync(job.out, { recursive: true })
    writeFileSync(firmaFile, firma)
    Object.assign(job, { resume: !fresh })
  }
  const jobFile = resolve(dir, "job.json")
  writeFileSync(jobFile, JSON.stringify(job, null, 2))
  // la PC está corta de memoria: un solo Blender a la vez y solo con RAM libre de sobra (bp3d/guard.py espera
  // ≥5.5 GB: Blender llega a ~4.5 GB y lo corta si baja de 0.8 GB)
  while (/blender\.exe/i.test(execFileSync("tasklist", ["/FI", "IMAGENAME eq blender.exe"], { encoding: "latin1" })))
    execFileSync("powershell", ["-NoProfile", "-c", "Start-Sleep 5"])
  const t0 = Date.now()
  execFileSync(
    "python",
    [
      resolve(here, "bp3d/guard.py"),
      "--wait-gb",
      "5.5",
      "--min-gb",
      "0.8",
      "--",
      BLENDER,
      "-b",
      "--factory-startup",
      "--python",
      resolve(here, "blender/render.py"),
      "--",
      jobFile,
    ],
    { stdio: ["ignore", "inherit", "inherit"] },
  )
  console.log(`${e.key}: ${((Date.now() - t0) / 1000).toFixed(0)} s de reloj (espera de memoria, escena y render)`)
  const t = JSON.parse(readFileSync(job.timings, "utf8")) as { perFrame: number[] }
  const avg = t.perFrame.reduce((a, b) => a + b, 0) / Math.max(1, t.perFrame.length)
  console.log(`${e.key}: ${t.perFrame.length} cuadros nuevos, ${avg.toFixed(2)} s por cuadro (solo render)`)
  if (!stills && !range && !bodyOnly)
    encode(
      e.key,
      job.out,
      views.map((v) => v.name),
    )
}

/** PNG → MP4 H.264 ≤2 MB por clip (sube el CRF si hace falta), máscara en gris y póster JPG del primer cuadro. */
function encode(key: string, frames: string, views: string[]) {
  const out = resolve(OUT, key)
  mkdirSync(out, { recursive: true })
  const ff = (input: string, file: string, crf: number, gray = false) =>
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
        ...(gray ? ["-vf", "format=gray"] : []),
        "-c:v",
        "libx264",
        "-preset",
        "veryslow",
        "-tune",
        "animation",
        "-crf",
        String(crf),
        "-g",
        String(FPS * 2),
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        file,
      ],
      { stdio: "inherit" },
    )
  for (const v of views) {
    const file = resolve(out, `${v}.mp4`)
    let crf = 16
    for (;;) {
      ff(resolve(frames, v, "%04d.png"), file, crf)
      if (statSync(file).size <= MAX_BYTES || crf >= 30) break
      crf += 2
    }
    console.log(`  ${v}.mp4: ${(statSync(file).size / 1024).toFixed(0)} KB (crf ${crf})`)
    const maskDir = resolve(frames, v, "mascara")
    const first = readdirSync(maskDir).sort()[0] ?? ""
    ff(resolve(maskDir, first.replace(/\d{4}/, "%04d")), resolve(out, `mask-${v}.mp4`), 26, true)
    // hoja de contacto para revisar el bucle cuadro a cuadro: 1 de cada 3 cuadros, numerados
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-framerate",
      String(FPS),
      "-i",
      resolve(frames, v, "%04d.png"),
      "-vf",
      "select='not(mod(n\\,3))',scale=270:-1,drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='%{eif\\:n*3+1\\:d}':x=8:y=8:fontsize=18:fontcolor=black,tile=10x3:padding=4:color=white",
      "-frames:v",
      "1",
      "-q:v",
      "3",
      resolve(out, `hoja-${v}.jpg`),
    ])
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-i",
      resolve(frames, v, "0001.png"),
      "-q:v",
      "3",
      resolve(out, `poster-${v}.jpg`),
    ])
  }
  if (existsSync(resolve(frames, "..", "tiempos.json")))
    copyFileSync(resolve(frames, "..", "tiempos.json"), resolve(out, "tiempos.json"))
  if (!existsSync(resolve(out, "front.mp4"))) throw new Error(`no se generó ${key}/front.mp4`)
}
