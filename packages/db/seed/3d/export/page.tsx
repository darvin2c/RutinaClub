// Página del exportador (corre dentro de un checkout fijado de tenset, ver ../tenset.ts).
// Arma la figura de tenset con su movimiento, muestrea cada cuadro del bucle y exporta un GLB con:
// esqueleto animado, morphs correctivos, accesorios animados con sus materiales, la figura en arcilla y encima la capa
// "resaltado" (máscara de los músculos que trabajan) que la app tiñe con la marca. Ver ../README.md.

import { Canvas } from "@react-three/fiber"
import { useEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import {
  AnimationClip,
  type Bone,
  BufferAttribute,
  type BufferGeometry,
  Group,
  type InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  NumberKeyframeTrack,
  type Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  type SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from "three"
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js"
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js"
import { catalog } from "../src/data/catalog"
import { Correctives } from "../src/features/figure/correctives"
import { gripLocals } from "../src/features/figure/hands"
import { composeMotion, type MotionScene, type Poses } from "../src/features/figure/motion/compose"
import { loadMotionFile } from "../src/features/figure/motion/library"
import { MotionProps, type MotionPropsHandle } from "../src/features/figure/motion/MotionProps"
import { motionSkeleton } from "../src/features/figure/motion/skeleton"
import { Rig } from "../src/features/figure/rig"
import { attachBodyUv } from "../src/features/figure/shorts"
import { bake } from "../src/motion/bake.ts"
import { fk } from "../src/motion/fk.ts"
import { boneRotations } from "../src/motion/retarget.ts"
import { getTemplate, parseParams } from "../src/motion/templates/index.ts"
import { TOUCH_Y } from "../src/motion/templates/press-bench.ts"
import { customMotion } from "./custom/index.ts"
import { clay, equipmentMaterial, HIGHLIGHT, highlightMaterial, MASK_ALPHA, maskTexture } from "./look.ts"
import { ATLAS_GROUP_TO_MUSCLE, type MeshMuscle } from "./muscles.ts"
import "./review.ts"

/** Ajustes de easyGym sobre un movimiento de tenset: se vuelve a hornear su plantilla con estos cambios. */
export type Tweak = {
  /** parámetros de la plantilla que se cambian (p. ej. gripWidth) */
  params?: Record<string, unknown>
  /** press en banco plano: punto de contacto de la barra sobre el torso (m, eje de la columna; tenset usa -0.05) */
  touchY?: number
}

export type ExportRequest = {
  key: string
  source: { kind: "tenset"; id: number; tweak?: Tweak } | { kind: "custom"; name: string }
  /** músculos a resaltar, el principal primero */
  muscles: MeshMuscle[]
  /** dónde arranca el bucle: "top" (contracción, lo de tenset) o "bottom" (posición estirada, p. ej. el curl) */
  start?: "top" | "bottom"
  /** accesorios de tenset que no se exportan (por clave), p. ej. el rack del press de banca */
  hide?: string[]
  /**
   * Para el render en Blender (ver ../blender/render.py): sin short, pelo ni capa de resaltado, sin comprimir, y
   * con los mapas anatómicos (máscara por músculo y altura del relieve) en el espacio UV de la piel.
   */
  forBlender?: boolean
  /** tempo [excéntrica, pausa abajo, concéntrica, pausa arriba] en segundos; obliga a volver a hornear */
  tempo?: [number, number, number, number]
  /** repeticiones seguidas en el clip (por defecto 1) */
  loops?: number
}

export type ExportResult = {
  key: string
  glb: string
  durationS: number
  frames: number
  props: number
  hero: { az: number; elev: number }
  /** fase concéntrica dentro del bucle exportado, en fracción [inicio, fin] (puede dar la vuelta: inicio > fin) */
  concentric: [number, number]
  /** claves de los accesorios que había, para elegir cuáles ocultar */
  propKeys: string[]
  /** solo con forBlender: PNG (data URL) en el espacio UV de la piel */
  maps?: AnatomyMaps
}

export type AnatomyMaps = {
  /** R = músculo principal, G = cualquiera que trabaja (principal o secundario), con bordes suaves */
  mask: string
  /** altura en gris: HEIGHT_RANGE_MM[0]..[1] → 0..255 (relieve muscular de tenset menos surcos entre músculos) */
  height: string
}

/** Rango de la altura codificada en el PNG de relieve, en mm (Blender lo lee con este mismo rango). */
export const HEIGHT_RANGE_MM = [-2, 8] as const

declare global {
  interface Window {
    exportExercise: (req: ExportRequest) => Promise<ExportResult>
    __ready?: boolean
  }
}

// ---------- cuerpo ----------

const BODY_URL = "/models/body.glb"

async function loadBody() {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  return loader.loadAsync(BODY_URL)
}

async function loadRegions(): Promise<{ data: Uint8ClampedArray; size: number }> {
  const img = new Image()
  img.src = "/models/atlas-regions.webp"
  await img.decode()
  const size = img.width
  const c = document.createElement("canvas")
  c.width = c.height = size
  const ctx = c.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("sin canvas 2d")
  ctx.drawImage(img, 0, 0)
  return { data: ctx.getImageData(0, 0, size, size).data, size }
}

type Regions = Awaited<ReturnType<typeof loadRegions>>

const REGION_MUSCLE = new Map<number, MeshMuscle>()
/** grupo anatómico de cada región (las cabezas de un mismo músculo comparten grupo) */
const REGION_GROUP = new Map<number, string>()

const UNTRACKED_GROUP: Record<string, string> = { sartorius: "quads", fibularis: "calves" }

/** Cierre morfológico (dilatar y erosionar R texeles) de un campo binario: tapa rendijas finas entre regiones. */
function close(a: Float32Array, N: number, R: number) {
  const pass = (src: Float32Array, grow: boolean) => {
    const tmp = new Float32Array(N * N)
    const out = new Float32Array(N * N)
    const pick = grow ? Math.max : Math.min
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let v = src[y * N + x] as number
        for (let k = -R; k <= R; k++) v = pick(v, src[y * N + Math.min(N - 1, Math.max(0, x + k))] as number)
        tmp[y * N + x] = v
      }
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let v = tmp[y * N + x] as number
        for (let k = -R; k <= R; k++) v = pick(v, tmp[Math.min(N - 1, Math.max(0, y + k)) * N + x] as number)
        out[y * N + x] = v
      }
    return out
  }
  a.set(pass(pass(a, true), false))
}

async function loadAtlasMeta() {
  const meta = (await (await fetch("/models/atlas.json")).json()) as {
    regions: { index: number; group: string | null; untracked?: string }[]
  }
  for (const r of meta.regions) {
    // sartorio y peroneos no tienen grupo en tenset: se pintan con su vecino (muslo anterior, pierna), si no quedan
    // franjas grises cruzando el músculo resaltado
    const group = r.group ?? (r.untracked ? UNTRACKED_GROUP[r.untracked] : undefined) ?? null
    if (group) REGION_GROUP.set(r.index, group)
    const m = group ? ATLAS_GROUP_TO_MUSCLE[group] : undefined
    if (m) REGION_MUSCLE.set(r.index, m)
  }
}

function muscleAt(reg: Regions, u: number, v: number): MeshMuscle | null {
  const x = Math.min(reg.size - 1, Math.max(0, Math.floor(u * reg.size)))
  const y = Math.min(reg.size - 1, Math.max(0, Math.floor(v * reg.size)))
  const idx = reg.data[(y * reg.size + x) * 4] ?? 0
  return REGION_MUSCLE.get(idx) ?? null
}

const TEX = 1024

/** Desenfoque de caja separable (3 pasadas ≈ gaussiano) de un campo N×N, en el lugar. */
function blur(a: Float32Array, N: number, R: number) {
  const b = new Float32Array(N * N)
  const w = 2 * R + 1
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < N; y++) {
      const row = y * N
      let acc = 0
      for (let x = -R; x <= R; x++) acc += a[row + Math.min(N - 1, Math.max(0, x))] as number
      for (let x = 0; x < N; x++) {
        b[row + x] = acc / w
        acc += (a[row + Math.min(N - 1, x + R + 1)] as number) - (a[row + Math.max(0, x - R)] as number)
      }
    }
    for (let x = 0; x < N; x++) {
      let acc = 0
      for (let y = -R; y <= R; y++) acc += b[Math.min(N - 1, Math.max(0, y)) * N + x] as number
      for (let y = 0; y < N; y++) {
        a[y * N + x] = acc / w
        acc += (b[Math.min(N - 1, y + R + 1) * N + x] as number) - (b[Math.max(0, y - R) * N + x] as number)
      }
    }
  }
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/**
 * Máscara de músculos del ejercicio en el espacio UV de la piel, desde el atlas de regiones (2048 px, contornos
 * anatómicos de BodyParts3D): blanco con alfa 1 en el principal y MASK_ALPHA.secondary en los secundarios. El
 * contorno se suaviza (desenfoque y escalón suave: el atlas proyectado trae serruchos de unos texeles) y se reduce
 * a 1024 px con filtrado, así el borde sale limpio y antialiasado.
 */
function bakeMask(reg: Regions, muscles: MeshMuscle[]): HTMLCanvasElement {
  const N = reg.size
  const kind = new Map<number, number>()
  for (const [idx, m] of REGION_MUSCLE) {
    const k = muscles.indexOf(m)
    if (k >= 0) kind.set(idx, k === 0 ? 1 : 2)
  }
  const prim = new Float32Array(N * N)
  const any = new Float32Array(N * N)
  for (let p = 0; p < N * N; p++) {
    const c = kind.get(reg.data[p * 4] ?? 0) ?? 0
    prim[p] = c === 1 ? 1 : 0
    any[p] = c > 0 ? 1 : 0
  }
  blur(prim, N, 5)
  blur(any, N, 5)
  const big = document.createElement("canvas")
  big.width = big.height = N
  const bctx = big.getContext("2d") as CanvasRenderingContext2D
  const img = bctx.createImageData(N, N)
  for (let p = 0; p < N * N; p++) {
    const a = Math.max(
      MASK_ALPHA.primary * smoothstep(0.42, 0.58, prim[p] as number),
      MASK_ALPHA.secondary * smoothstep(0.42, 0.58, any[p] as number),
    )
    img.data[p * 4] = 255
    img.data[p * 4 + 1] = 255
    img.data[p * 4 + 2] = 255
    img.data[p * 4 + 3] = Math.round(a * 255)
  }
  bctx.putImageData(img, 0, 0)
  const out = document.createElement("canvas")
  out.width = out.height = TEX
  const octx = out.getContext("2d") as CanvasRenderingContext2D
  octx.imageSmoothingEnabled = true
  octx.imageSmoothingQuality = "high"
  octx.drawImage(big, 0, 0, TEX, TEX)
  return out
}

let reliefCache: Uint8ClampedArray | null = null

async function loadRelief(size: number): Promise<Uint8ClampedArray> {
  if (reliefCache) return reliefCache
  const img = new Image()
  img.src = "/models/atlas-relief.webp"
  await img.decode()
  const c = document.createElement("canvas")
  c.width = c.height = size
  const ctx = c.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D
  ctx.drawImage(img, 0, 0, size, size)
  reliefCache = ctx.getImageData(0, 0, size, size).data
  return reliefCache
}

function toPng(N: number, fill: (p: number, px: Uint8ClampedArray) => void): string {
  const c = document.createElement("canvas")
  c.width = c.height = N
  const ctx = c.getContext("2d") as CanvasRenderingContext2D
  const img = ctx.createImageData(N, N)
  for (let p = 0; p < N * N; p++) fill(p, img.data)
  ctx.putImageData(img, 0, 0)
  return c.toDataURL("image/png")
}

/**
 * Mapas para el écorché en Blender, a 2048 px:
 * - máscara: los músculos que trabajan con su contorno anatómico (atlas de regiones), suavizado y antialiasado;
 * - altura: el relieve muscular del atlas de tenset (0-6 mm) y surcos de ~1.4 mm donde se tocan dos regiones
 *   distintas, que separan cada músculo como en una lámina de anatomía.
 */
async function anatomyMaps(reg: Regions, muscles: MeshMuscle[]): Promise<AnatomyMaps> {
  const N = reg.size
  const kind = new Map<number, number>()
  for (const [idx, m] of REGION_MUSCLE) {
    const k = muscles.indexOf(m)
    if (k >= 0) kind.set(idx, k === 0 ? 1 : 2)
  }
  const prim = new Float32Array(N * N)
  const any = new Float32Array(N * N)
  const edge = new Float32Array(N * N)
  /** surco entre regiones: hondo entre músculos distintos, apenas insinuado entre cabezas del mismo músculo */
  const groove = (a: number, b: number) => {
    if (!a || !b || a === b) return 0
    const ga = REGION_GROUP.get(a)
    return ga && ga === REGION_GROUP.get(b) ? 0.3 : 1
  }
  const id = (x: number, y: number) => reg.data[(y * N + x) * 4] ?? 0
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const p = y * N + x
      const r = id(x, y)
      const c = kind.get(r) ?? 0
      prim[p] = c === 1 ? 1 : 0
      any[p] = c > 0 ? 1 : 0
      const rx = id(Math.min(N - 1, x + 1), y)
      const ry = id(x, Math.min(N - 1, y + 1))
      edge[p] = Math.max(groove(r, rx), groove(r, ry))
    }
  close(prim, N, 6)
  close(any, N, 6)
  blur(prim, N, 4)
  blur(any, N, 4)
  blur(edge, N, 2)
  const relief = await loadRelief(N)
  // el relieve trae arrugas finas (pectoral alto, serratos) que en arcilla lisa se leen como ruido: se suaviza
  const rel = new Float32Array(N * N)
  for (let p = 0; p < N * N; p++) rel[p] = relief[p * 4] ?? 0
  blur(rel, N, 3)
  const [lo, hi] = HEIGHT_RANGE_MM
  const mask = toPng(N, (p, d) => {
    d[p * 4] = Math.round(255 * smoothstep(0.35, 0.65, prim[p] as number))
    d[p * 4 + 1] = Math.round(255 * smoothstep(0.35, 0.65, any[p] as number))
    d[p * 4 + 2] = 0
    d[p * 4 + 3] = 255
  })
  const height = toPng(N, (p, d) => {
    const mm = ((rel[p] as number) / 255) * 6 - 1.4 * Math.min(1, (edge[p] as number) * 2.2)
    const v = Math.round((255 * (mm - lo)) / (hi - lo))
    d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = Math.min(255, Math.max(0, v))
    d[p * 4 + 3] = 255
  })
  return { mask, height }
}

/** Músculos que el short tapa: lo demás (abdomen, espalda en la pretina) se trata como hueco. */
const UNDER_SHORTS = new Set<MeshMuscle>(["gluteos", "cuadriceps", "isquiotibiales", "aductores"])

/**
 * Máscara del short por vértice (alfa de COLOR_0, blanco): donde cubre un músculo que trabaja. Los huecos sin región
 * (cadera, entrepierna) toman el músculo vecino, se suaviza por mayoría y luego el alfa se promedia con los vecinos
 * para que el borde no siga los triángulos.
 */
function shortsMask(geo: BufferGeometry, uvAttr: BufferAttribute, reg: Regions, muscles: MeshMuscle[]) {
  const index = geo.getIndex()
  if (!index) throw new Error("short sin índice")
  let label: (MeshMuscle | null)[] = []
  for (let i = 0; i < uvAttr.count; i++) {
    const m = muscleAt(reg, uvAttr.getX(i), uvAttr.getY(i))
    label.push(m && UNDER_SHORTS.has(m) ? m : null)
  }
  const near: Set<number>[] = label.map(() => new Set<number>())
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t),
      b = index.getX(t + 1),
      c = index.getX(t + 2)
    near[a]?.add(b).add(c)
    near[b]?.add(a).add(c)
    near[c]?.add(a).add(b)
  }
  for (let it = 0; it < 64 && label.includes(null); it++) {
    label = label.map((own, v) => {
      if (own) return own
      const count = new Map<MeshMuscle, number>()
      for (const w of near[v] ?? []) {
        const l = label[w]
        if (l) count.set(l, (count.get(l) ?? 0) + 1)
      }
      let best: MeshMuscle | null = null
      for (const [l, n] of count) if (!best || n > (count.get(best) ?? 0)) best = l
      return best
    })
  }
  for (let it = 0; it < 6; it++) {
    label = label.map((own, v) => {
      const count = new Map<MeshMuscle | null, number>([[own, 1]])
      for (const w of near[v] ?? []) count.set(label[w] ?? null, (count.get(label[w] ?? null) ?? 0) + 1)
      let best = own
      let bestN = 0
      for (const [l, n] of count) if (n > bestN) [best, bestN] = [l, n]
      return bestN * 2 > (near[v]?.size ?? 0) + 1 ? best : own
    })
  }
  let alpha = label.map((l) => {
    const k = l ? muscles.indexOf(l) : -1
    return k === 0 ? MASK_ALPHA.primary : k > 0 ? MASK_ALPHA.secondary : 0
  })
  for (let it = 0; it < 5; it++)
    alpha = alpha.map((a, v) => {
      let sum = a
      for (const w of near[v] ?? []) sum += alpha[w] as number
      return sum / ((near[v]?.size ?? 0) + 1)
    })
  const col = new Float32Array(label.length * 4)
  alpha.forEach((a, v) => {
    col.set([1, 1, 1, a], v * 4)
  })
  geo.setAttribute("color", new BufferAttribute(col, 4))
}

/** La misma geometría dos veces: la arcilla (opaca) y encima la capa de resaltado (transparente). */
function withHighlight(mesh: SkinnedMesh, base: Material, hl: Material) {
  const geo = mesh.geometry
  const count = (geo.getIndex() as BufferAttribute).count
  geo.clearGroups()
  geo.addGroup(0, count, 0)
  geo.addGroup(0, count, 1)
  mesh.material = [base, hl]
}

// ---------- accesorios montados con React (Bench y Dumbbell son componentes) ----------

function PropsHost({ scene, onReady }: { scene: MotionScene; onReady: (h: MotionPropsHandle, root: Group) => void }) {
  const handle = useRef<MotionPropsHandle>(null)
  const root = useRef<Group>(null)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (handle.current && root.current) onReady(handle.current, root.current)
    })
    return () => cancelAnimationFrame(id)
  }, [onReady])
  return (
    <group ref={root}>
      <MotionProps ref={handle} props={scene.props} />
    </group>
  )
}

const host = createRoot(document.getElementById("root") as HTMLElement)

function mountProps(scene: MotionScene): Promise<{ handle: MotionPropsHandle; root: Group }> {
  return new Promise((resolve) => {
    host.render(
      <Canvas key={Math.random()} frameloop="demand" gl={{ preserveDrawingBuffer: false }}>
        <PropsHost scene={scene} onReady={(handle, root) => resolve({ handle, root })} />
      </Canvas>,
    )
  })
}

// ---------- muestreo y exportación ----------

type Sampled = { obj: Object3D; pos: number[]; rot: number[]; scl: number[] }

const tmp = { p: new Vector3(), q: new Quaternion(), s: new Vector3(), m: new Matrix4() }

function varies(a: number[], stride: number, eps: number) {
  for (let i = stride; i < a.length; i++) if (Math.abs((a[i] as number) - (a[i % stride] as number)) > eps) return true
  return false
}

let bodyCache: Awaited<ReturnType<typeof loadBody>> | null = null
let regionsCache: Regions | null = null

async function buildScene(req: ExportRequest) {
  const skel = motionSkeleton()
  let scene: MotionScene
  let extra: ((poses: Poses, u: number) => void) | null = null
  let extraRoot: Group | null = null
  if (req.source.kind === "tenset") {
    const ex = catalog.get(req.source.id)
    if (!ex) throw new Error(`tenset ${req.source.id} no existe`)
    const tw = req.source.tweak ?? (req.tempo ? {} : undefined)
    if (tw) {
      // se vuelve a hornear la plantilla de tenset con los cambios de easyGym (sin tocar su código)
      const base = (await loadMotionFile(req.source.id)).motion
      const template = getTemplate(base.template)
      const params = parseParams(base.template, {
        ...base.params,
        ...tw.params,
        ...(req.tempo ? { tempo: req.tempo } : {}),
      })
      const before = TOUCH_Y.flat
      if (tw.touchY !== undefined) TOUCH_Y.flat = tw.touchY
      try {
        scene = composeMotion(ex, bake(template, params, skel), skel)
      } finally {
        TOUCH_Y.flat = before
      }
    } else scene = composeMotion(ex, (await loadMotionFile(req.source.id)).motion, skel)
  } else {
    const c = customMotion(req.source.name, skel)
    scene = composeMotion(c.exercise, c.baked, skel)
    if (c.extra) {
      extraRoot = c.extra.root
      extra = c.extra.update
    }
  }
  const propKeys = scene.props.map((p) => p.key)
  if (req.hide?.length) {
    const unknown = req.hide.filter((k) => !propKeys.includes(k))
    if (unknown.length)
      throw new Error(`accesorios a ocultar que no existen: ${unknown.join(", ")} (hay: ${propKeys.join(", ")})`)
    scene = { ...scene, props: scene.props.filter((p) => !req.hide?.includes(p.key)) }
  }
  return { skel, scene, extra, extraRoot, propKeys }
}

window.exportExercise = async (req) => {
  bodyCache ??= await loadBody()
  if (!regionsCache) {
    await loadAtlasMeta()
    regionsCache = await loadRegions()
  }
  const { skel, scene, extra, extraRoot, propKeys } = await buildScene(req)

  // figura
  const figure = cloneSkinned(bodyCache.scene)
  attachBodyUv(figure)
  const rig = new Rig(figure)
  const correctives = Correctives.fromScene(rig, figure, true)
  const mask = maskTexture(bakeMask(regionsCache as Regions, req.muscles))
  if (req.forBlender)
    figure.traverse((o) => {
      const mesh = o as SkinnedMesh
      if (!mesh.isSkinnedMesh) return
      const name = (mesh.material as Material).name
      mesh.geometry = mesh.geometry.clone()
      mesh.frustumCulled = false
      if (name === "skin") mesh.material = clay.skin()
      else mesh.visible = false // short, pelo y ojos: el écorché va sin ropa, sin pelo y sin rostro
      mesh.geometry.deleteAttribute("bodyUv")
      mesh.geometry.deleteAttribute("color")
    })
  else
    figure.traverse((o) => {
      const mesh = o as SkinnedMesh
      if (!mesh.isSkinnedMesh) return
      const name = (mesh.material as Material).name
      mesh.geometry = mesh.geometry.clone()
      mesh.frustumCulled = false
      if (name === "skin") withHighlight(mesh, clay.skin(), highlightMaterial(mask))
      else if (name === "shorts") {
        shortsMask(
          mesh.geometry,
          mesh.geometry.getAttribute("bodyUv") as BufferAttribute,
          regionsCache as Regions,
          req.muscles,
        )
        withHighlight(mesh, clay.shorts(), highlightMaterial(null))
      } else if (name === "hair") mesh.material = clay.hair()
      else if (name === "eyes") mesh.visible = false // sin rasgos realistas: la cabeza queda esculpida
      mesh.geometry.deleteAttribute("bodyUv")
      if (name !== "shorts") mesh.geometry.deleteAttribute("color")
    })

  // accesorios
  const { handle, root: propsRoot } = await mountProps(scene)

  // muestreo
  const n = scene.baked.frames
  const dur = scene.baked.duration
  const times: number[] = []
  const bones = new Map<string, Bone>()
  for (const name of Object.keys(skel.data.bones)) {
    const b = rig.bones.get(name)
    if (b) bones.set(name, b)
  }
  const fingers: [Bone, Quaternion][] = []
  for (const g of scene.grips)
    for (const [name, q] of gripLocals(g.solution, g.side)) {
      const b = rig.bones.get(name)
      if (b) fingers.push([b, q])
    }
  const allBones = [...rig.bones.values()]
  const boneRot = new Map<Bone, number[]>(allBones.map((b) => [b, []]))
  const rootPos: number[] = []
  const morphMeshes: Mesh[] = []
  figure.traverse((o) => {
    const m = o as Mesh
    if (m.isMesh && m.morphTargetInfluences?.length) morphMeshes.push(m)
  })
  const morphs = new Map<Mesh, number[]>(morphMeshes.map((m) => [m, []]))

  // piezas de accesorios: cada instancia pasa a ser un Mesh propio con su matriz de mundo por cuadro
  type PropPiece = { src: () => Matrix4; geo: BufferGeometry; mat: Material; samples: Sampled }
  const pieces: PropPiece[] = []
  const collect = () => {
    const found: PropPiece[] = []
    const roots = extraRoot ? [propsRoot, extraRoot] : [propsRoot]
    for (const r of roots) {
      r.updateMatrixWorld(true)
      r.traverse((o) => {
        const im = o as InstancedMesh
        if (im.isInstancedMesh) {
          for (let k = 0; k < im.count; k++) {
            found.push({
              src: () => {
                im.getMatrixAt(k, tmp.m)
                return tmp.m.premultiply(im.matrixWorld)
              },
              geo: im.geometry,
              mat: im.material as Material,
              samples: { obj: im, pos: [], rot: [], scl: [] },
            })
          }
        } else if ((o as Mesh).isMesh) {
          const m = o as Mesh
          found.push({
            src: () => tmp.m.copy(m.matrixWorld),
            geo: m.geometry,
            mat: m.material as Material,
            samples: { obj: m, pos: [], rot: [], scl: [] },
          })
        }
      })
    }
    return found
  }

  // arranque del bucle: tenset empieza a mitad de la pausa arriba (contracción); "bottom" lo corre a mitad de la
  // pausa abajo (posición estirada). Tempo: [excéntrica, pausa abajo, concéntrica, pausa arriba] en segundos.
  const [ecc, pb, con, pt] = scene.baked.tempo
  const T = ecc + pb + con + pt
  const offset = req.start === "bottom" ? (pt / 2 + ecc + pb / 2) / T : 0
  const wrap = (x: number) => x - Math.floor(x)
  const conStart = wrap((pt / 2 + ecc + pb) / T - offset)
  const concentric: [number, number] = [conStart, wrap(conStart + con / T)]
  let layout = -1
  const loops = Math.max(1, Math.round(req.loops ?? 1))
  for (let i = 0; i <= n * loops; i++) {
    const u = wrap(i / n + offset)
    times.push((i / n) * dur)
    const pose = scene.poseAt(u)
    const target = boneRotations(skel, fk(skel, pose.q))
    for (const [name, b] of bones) {
      const q = target.local[name] as number[]
      b.quaternion.set(q[0] as number, q[1] as number, q[2] as number, q[3] as number)
    }
    const r = target.rootPosition
    rig.root.position.set(r[0], r[1], r[2])
    for (const [b, q] of fingers) b.quaternion.copy(q)
    correctives.update()
    const poses = new Map(pose.implements.map((p) => [p.id, p]))
    handle.update(poses)
    extra?.(poses, u)
    for (const b of allBones) (boneRot.get(b) as number[]).push(...b.quaternion.toArray())
    rootPos.push(...rig.root.position.toArray())
    for (const m of morphMeshes) (morphs.get(m) as number[]).push(...(m.morphTargetInfluences as number[]))
    const now = collect()
    if (layout < 0) {
      layout = now.length
      pieces.push(...now)
    } else if (now.length !== layout) throw new Error(`los accesorios cambian de piezas en el cuadro ${i}`)
    else
      now.forEach((p, k) => {
        ;(pieces[k] as PropPiece).src = p.src
      })
    for (const p of pieces) {
      p.src().decompose(tmp.p, tmp.q, tmp.s)
      p.samples.pos.push(...tmp.p.toArray())
      p.samples.rot.push(...tmp.q.toArray())
      p.samples.scl.push(...tmp.s.toArray())
    }
  }

  // la pose de reposo del GLB es el primer cuadro: así los huesos que no se mueven en el bucle (dedos cerrados sobre
  // la barra, por ejemplo) quedan bien aunque no lleven pista de animación
  for (const b of allBones) b.quaternion.fromArray(boneRot.get(b) as number[], 0)
  rig.root.position.fromArray(rootPos, 0)

  // escena de salida
  const out = new Scene()
  out.name = req.key
  out.userData = {
    easygym: {
      ejercicio: req.key,
      musculos: { principal: req.muscles[0], secundarios: req.muscles.slice(1) },
      // la app tiñe con la marca los materiales que empiezan con este nombre y sube su emisivo en la concéntrica
      materialResaltado: HIGHLIGHT,
      concentrica: concentric.map((x) => Math.round(x * 1000) / 1000),
      duracionS: Math.round(dur * 100) / 100,
    },
  }
  figure.name = "avatar"
  out.add(figure)
  const equip = new Group()
  equip.name = "equipo"
  out.add(equip)
  const propMats = new Map<Material, Material>()
  const tracks = []
  for (const [b, values] of boneRot)
    if (varies(values, 4, 1e-5)) tracks.push(new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values))
  tracks.push(new VectorKeyframeTrack(`${rig.root.name}.position`, times, rootPos))
  for (const [m, values] of morphs) {
    // solo se quedan los correctivos que este bucle usa (el resto pesa y no aporta)
    const stride = (m.morphTargetInfluences as number[]).length
    const keep: number[] = []
    for (let k = 0; k < stride; k++) {
      let max = 0
      for (let f = k; f < values.length; f += stride) max = Math.max(max, Math.abs(values[f] as number))
      if (max > 0.01) keep.push(k)
    }
    const geo = m.geometry
    for (const attr of Object.keys(geo.morphAttributes)) {
      geo.morphAttributes[attr] = keep.map(
        (k) => (geo.morphAttributes[attr] as BufferAttribute[])[k] as BufferAttribute,
      )
    }
    const dict = m.morphTargetDictionary ?? {}
    const names = Object.keys(dict).sort((a, b) => (dict[a] as number) - (dict[b] as number))
    m.morphTargetDictionary = Object.fromEntries(keep.map((k, i) => [names[k] ?? `m${k}`, i]))
    m.morphTargetInfluences = keep.map(() => 0)
    if (!keep.length) {
      geo.morphAttributes = {}
      m.morphTargetDictionary = undefined
      m.morphTargetInfluences = undefined
      continue
    }
    const kept: number[] = []
    for (let f = 0; f < values.length; f += stride) for (const k of keep) kept.push(values[f + k] as number)
    m.morphTargetInfluences = kept.slice(0, keep.length)
    tracks.push(new NumberKeyframeTrack(`${m.name}.morphTargetInfluences`, times, kept))
  }
  pieces.forEach((p, k) => {
    let mat = propMats.get(p.mat)
    if (!mat) {
      mat = equipmentMaterial(p.mat, propMats.size)
      propMats.set(p.mat, mat)
    }
    const mesh = new Mesh(p.geo, mat)
    mesh.name = `pieza_${k}`
    const s = p.samples
    mesh.position.fromArray(s.pos)
    mesh.quaternion.fromArray(s.rot)
    mesh.scale.fromArray(s.scl)
    equip.add(mesh)
    if (varies(s.pos, 3, 1e-5)) tracks.push(new VectorKeyframeTrack(`${mesh.name}.position`, times, s.pos))
    if (varies(s.rot, 4, 1e-5)) tracks.push(new QuaternionKeyframeTrack(`${mesh.name}.quaternion`, times, s.rot))
    if (varies(s.scl, 3, 1e-5)) tracks.push(new VectorKeyframeTrack(`${mesh.name}.scale`, times, s.scl))
  })
  const clip = new AnimationClip("bucle", dur * loops, tracks)

  // reponer la pose del primer cuadro para que el GLB abra en el inicio del bucle
  const exporter = new GLTFExporter()
  const glb = (await exporter.parseAsync(out, { binary: true, animations: [clip], onlyVisible: true })) as ArrayBuffer
  host.render(null)
  return {
    key: req.key,
    glb: toBase64(glb),
    durationS: dur,
    frames: n,
    props: pieces.length,
    hero: scene.hero,
    concentric,
    propKeys,
    maps: req.forBlender ? await anatomyMaps(regionsCache as Regions, req.muscles) : undefined,
  }
}

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf)
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

window.__ready = true
