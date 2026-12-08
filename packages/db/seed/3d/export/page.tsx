// Página del exportador (corre dentro de un checkout fijado de tenset, ver ../tenset.ts).
// Arma la figura de tenset con su movimiento, muestrea cada cuadro del bucle y exporta un GLB con:
// esqueleto animado, morphs correctivos, accesorios animados y la piel partida en materiales muscle_<músculo>.

import { Canvas } from "@react-three/fiber"
import { useEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import {
  AnimationClip,
  type Bone,
  BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  type InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  type SkinnedMesh,
  SRGBColorSpace,
  Vector3,
  VectorKeyframeTrack,
  WebGLRenderer,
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
import { fk } from "../src/motion/fk.ts"
import { boneRotations } from "../src/motion/retarget.ts"
import { customMotion } from "./custom/index.ts"
import { ATLAS_GROUP_TO_MUSCLE, type MeshMuscle } from "./muscles.ts"

export type ExportRequest = {
  key: string
  source: { kind: "tenset"; id: number } | { kind: "custom"; name: string }
  /** músculos a resaltar, el principal primero */
  muscles: MeshMuscle[]
}

export type ExportResult = {
  key: string
  glb: string
  durationS: number
  frames: number
  props: number
  hero: { az: number; elev: number }
}

declare global {
  interface Window {
    exportExercise: (req: ExportRequest) => Promise<ExportResult>
    renderGlb: (glb: string, view: { az: number; elev: number }) => Promise<ReviewShots>
    __ready?: boolean
  }
}

// ---------- apariencia ----------

const LOOK = {
  skin: "#c4cad3", // maniquí neutro, gris azulado claro
  primary: "#ff4f14",
  secondary: "#ffb48c",
  hair: "#2a2c31",
  shorts: "#2f3540",
  eyes: "#1b1d21",
}

function std(name: string, color: string, rough = 0.62, metal = 0): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color(color), roughness: rough, metalness: metal })
  m.name = name
  return m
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

async function loadAtlasMeta() {
  const meta = (await (await fetch("/models/atlas.json")).json()) as {
    regions: { index: number; group: string | null }[]
  }
  for (const r of meta.regions) {
    const m = r.group ? ATLAS_GROUP_TO_MUSCLE[r.group] : undefined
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

/**
 * Textura de piel del ejercicio, horneada desde el atlas de regiones (2048 px, contornos anatómicos de BodyParts3D):
 * gris de maniquí y los músculos que trabajan en naranja (principal) o durazno (secundarios). Se arma a 2048 y se
 * reduce a 1024 con suavizado, así los bordes salen limpios en vez de seguir los triángulos de la malla.
 */
function bakeSkin(reg: Regions, muscles: MeshMuscle[]): CanvasTexture {
  const rgb = (hex: string) =>
    [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  const skin = rgb(LOOK.skin)
  const prim = rgb(LOOK.primary)
  const sec = rgb(LOOK.secondary)
  // máscaras por clase (principal / secundario) y suavizado del contorno: desenfoque de caja (3 pasadas ≈ gaussiano)
  // y umbral al 50 %. El atlas viene de proyectar BodyParts3D y sus bordes son serruchos de unos pocos texeles.
  const N = reg.size
  const cls = new Uint8Array(N * N)
  const kind = new Map<number, number>()
  for (const [idx, m] of REGION_MUSCLE) {
    const k = muscles.indexOf(m)
    if (k >= 0) kind.set(idx, k === 0 ? 1 : 2)
  }
  for (let p = 0; p < N * N; p++) cls[p] = kind.get(reg.data[p * 4] ?? 0) ?? 0
  const smooth = (want: (c: number) => boolean) => {
    const a = new Float32Array(N * N)
    for (let p = 0; p < N * N; p++) a[p] = want(cls[p] as number) ? 1 : 0
    const b = new Float32Array(N * N)
    const R = 5
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < N; y++) {
        let acc = 0
        const row = y * N
        for (let x = -R; x <= R; x++) acc += a[row + Math.min(N - 1, Math.max(0, x))] as number
        for (let x = 0; x < N; x++) {
          b[row + x] = acc / (2 * R + 1)
          acc += (a[row + Math.min(N - 1, x + R + 1)] as number) - (a[row + Math.max(0, x - R)] as number)
        }
      }
      for (let x = 0; x < N; x++) {
        let acc = 0
        for (let y = -R; y <= R; y++) acc += b[Math.min(N - 1, Math.max(0, y)) * N + x] as number
        for (let y = 0; y < N; y++) {
          a[y * N + x] = acc / (2 * R + 1)
          acc += (b[Math.min(N - 1, y + R + 1) * N + x] as number) - (b[Math.max(0, y - R) * N + x] as number)
        }
      }
    }
    return a
  }
  const any = smooth((c) => c > 0)
  const primM = smooth((c) => c === 1)
  const big = document.createElement("canvas")
  big.width = big.height = N
  const bctx = big.getContext("2d") as CanvasRenderingContext2D
  const img = bctx.createImageData(N, N)
  for (let p = 0; p < N * N; p++) {
    const c = (primM[p] as number) >= 0.5 ? prim : (any[p] as number) >= 0.5 ? sec : skin
    img.data[p * 4] = c[0]
    img.data[p * 4 + 1] = c[1]
    img.data[p * 4 + 2] = c[2]
    img.data[p * 4 + 3] = 255
  }
  bctx.putImageData(img, 0, 0)
  const out = document.createElement("canvas")
  out.width = out.height = TEX
  const octx = out.getContext("2d") as CanvasRenderingContext2D
  octx.imageSmoothingEnabled = true
  octx.imageSmoothingQuality = "high"
  octx.drawImage(big, 0, 0, TEX, TEX)
  const tex = new CanvasTexture(out)
  tex.flipY = false // UV de glTF
  tex.colorSpace = SRGBColorSpace
  tex.name = "piel"
  return tex
}

/**
 * Colores por vértice del short: donde cubre un músculo que trabaja se tiñe de ese color; el resto es tela.
 * Los huecos sin región (cadera, entrepierna) toman el músculo vecino y se suaviza por mayoría, para que no salgan
 * parches sueltos. El color se interpola entre vértices: bordes suaves, sin dientes de sierra.
 */
function shortsColors(mesh: SkinnedMesh, uvAttr: BufferAttribute, reg: Regions, muscles: MeshMuscle[]) {
  const geo = mesh.geometry
  const index = geo.getIndex()
  if (!index) throw new Error(`${mesh.name} sin índice`)
  // el short solo tapa cadera y muslo: lo que el atlas marque como abdomen o espalda en la pretina se trata como hueco,
  // si no saldría una franja en el borde (o la tela tapando el muslo, al propagarse hacia abajo)
  const under = new Set<MeshMuscle>(["gluteos", "cuadriceps", "isquiotibiales", "aductores"])
  let label: (MeshMuscle | null)[] = []
  for (let i = 0; i < uvAttr.count; i++) {
    const m = muscleAt(reg, uvAttr.getX(i), uvAttr.getY(i))
    label.push(m && under.has(m) ? m : null)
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
  const cloth = new Color(LOOK.shorts)
  const prim = new Color(LOOK.primary)
  const sec = new Color(LOOK.secondary)
  const col = new Float32Array(label.length * 3)
  label.forEach((l, v) => {
    const k = l ? muscles.indexOf(l) : -1
    const c = k === 0 ? prim : k > 0 ? sec : cloth
    col.set([c.r, c.g, c.b], v * 3) // Color guarda lineal: es lo que espera COLOR_0
  })
  geo.setAttribute("color", new BufferAttribute(col, 3))
  const m = std("short", "#ffffff", 0.8)
  m.vertexColors = true
  mesh.material = m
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
    const file = await loadMotionFile(req.source.id)
    scene = composeMotion(ex, file.motion, skel)
  } else {
    const c = customMotion(req.source.name, skel)
    scene = composeMotion(c.exercise, c.baked, skel)
    if (c.extra) {
      extraRoot = c.extra.root
      extra = c.extra.update
    }
  }
  return { skel, scene, extra, extraRoot }
}

window.exportExercise = async (req) => {
  bodyCache ??= await loadBody()
  if (!regionsCache) {
    await loadAtlasMeta()
    regionsCache = await loadRegions()
  }
  const { skel, scene, extra, extraRoot } = await buildScene(req)

  // figura
  const figure = cloneSkinned(bodyCache.scene)
  attachBodyUv(figure)
  const rig = new Rig(figure)
  const correctives = Correctives.fromScene(rig, figure, true)
  const skinTex = bakeSkin(regionsCache as Regions, req.muscles)
  figure.traverse((o) => {
    const mesh = o as SkinnedMesh
    if (!mesh.isSkinnedMesh) return
    const name = (mesh.material as Material).name
    mesh.geometry = mesh.geometry.clone()
    if (name === "skin") {
      const m = std("piel", "#ffffff")
      m.map = skinTex
      mesh.material = m
    } else if (name === "shorts") {
      shortsColors(mesh, mesh.geometry.getAttribute("bodyUv") as BufferAttribute, regionsCache as Regions, req.muscles)
    } else if (name === "hair") mesh.material = std("pelo", LOOK.hair, 0.7)
    else if (name === "eyes") mesh.material = std("ojos", LOOK.eyes, 0.3)
    mesh.geometry.deleteAttribute("bodyUv")
    if (name !== "shorts") mesh.geometry.deleteAttribute("color")
    mesh.frustumCulled = false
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

  let layout = -1
  for (let i = 0; i <= n; i++) {
    const u = (i % n) / n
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

  // escena de salida
  const out = new Scene()
  out.name = req.key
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
      const src = p.mat as MeshStandardMaterial
      mat = std(
        `equipo_${propMats.size}`,
        `#${src.color?.getHexString?.() ?? "888888"}`,
        src.roughness ?? 0.5,
        src.metalness ?? 0,
      )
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
  const clip = new AnimationClip("bucle", dur, tracks)

  // reponer la pose del primer cuadro para que el GLB abra en el inicio del bucle
  const exporter = new GLTFExporter()
  const glb = (await exporter.parseAsync(out, { binary: true, animations: [clip], onlyVisible: true })) as ArrayBuffer
  host.render(null)
  return { key: req.key, glb: toBase64(glb), durationS: dur, frames: n, props: pieces.length, hero: scene.hero }
}

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf)
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function fromBase64(b64: string) {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out.buffer
}

// ---------- render de revisión: carga el GLB final (como lo haría la app) y saca cuadros ----------

let reviewRenderer: WebGLRenderer | null = null

export type ReviewShots = { us: number[]; hero: string[]; side: string[] }

/** Puntos de muestra de la figura y del equipo en el instante actual (para encuadre y para medir el recorrido). */
function samplePoints(root: Object3D, out: Vector3[]) {
  out.length = 0
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    const sm = o as SkinnedMesh
    if (sm.isSkinnedMesh) {
      const count = sm.geometry.getAttribute("position").count
      for (let i = 0; i < count; i += 53) out.push(sm.getVertexPosition(i, new Vector3()).applyMatrix4(sm.matrixWorld))
    } else if ((o as Mesh).isMesh) {
      const m = o as Mesh
      m.geometry.computeBoundingBox()
      const bb = m.geometry.boundingBox
      if (!bb) return
      for (let k = 0; k < 8; k++)
        out.push(
          new Vector3(
            k & 1 ? bb.max.x : bb.min.x,
            k & 2 ? bb.max.y : bb.min.y,
            k & 4 ? bb.max.z : bb.min.z,
          ).applyMatrix4(m.matrixWorld),
        )
    }
  })
}

/**
 * Carga el GLB final (como lo haría la app) y saca cuadros de revisión: inicio del bucle, mitad del recorrido y el
 * punto más alejado del inicio (el otro extremo del movimiento), desde la vista principal y de perfil.
 */
window.renderGlb = async (glb, view) => {
  const { AnimationMixer } = await import("three")
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = await loader.parseAsync(fromBase64(glb), "")
  const size = 480
  reviewRenderer ??= new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  const renderer = reviewRenderer
  renderer.setPixelRatio(1)
  renderer.setSize(size, size)
  renderer.setClearColor(0xffffff, 1)
  const scene = new Scene()
  scene.add(gltf.scene)
  scene.add(new HemisphereLight(0xffffff, 0x8a8f99, 1.6))
  const sun = new DirectionalLight(0xffffff, 2.2)
  scene.add(sun)
  scene.add(sun.target)
  const mixer = new AnimationMixer(gltf.scene)
  const clip = gltf.animations[0]
  if (!clip) throw new Error("GLB sin animación")
  mixer.clipAction(clip).play()

  // recorrido: 48 muestras del bucle; se guarda la nube de puntos de cada una
  const N = 48
  const clouds: Vector3[][] = []
  for (let k = 0; k < N; k++) {
    mixer.setTime((k / N) * clip.duration)
    const pts: Vector3[] = []
    samplePoints(gltf.scene, pts)
    clouds.push(pts)
  }
  const first = clouds[0] as Vector3[]
  let far = 0
  let farD = -1
  clouds.forEach((pts, k) => {
    let d = 0
    for (let i = 0; i < pts.length; i++) d += (pts[i] as Vector3).distanceToSquared(first[i] as Vector3)
    if (d > farD) [far, farD] = [k, d]
  })
  const us = [0, far / 2 / N, far / N]
  const all = clouds.flat()
  const center = new Vector3()
  for (const p of all) center.add(p)
  center.divideScalar(all.length)

  const cam = new PerspectiveCamera(28, 1, 0.05, 80)
  const shoot = (az: number, elev: number) => {
    const a = (az * Math.PI) / 180
    const dir = new Vector3(Math.sin(a), elev, Math.cos(a)).normalize()
    const ndc = new Vector3()
    const bounds = () => {
      cam.updateMatrixWorld(true)
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity
      for (const p of all) {
        ndc.copy(p).project(cam)
        minX = Math.min(minX, ndc.x)
        maxX = Math.max(maxX, ndc.x)
        minY = Math.min(minY, ndc.y)
        maxY = Math.max(maxY, ndc.y)
      }
      return { minX, maxX, minY, maxY }
    }
    // encuadre ajustado: se mueve la cámara hasta que toda la nube del bucle entra centrada con 6 % de margen
    const target = center.clone()
    let dist = 3
    for (let it = 0; it < 5; it++) {
      cam.position.copy(target).addScaledVector(dir, dist)
      cam.lookAt(target)
      const b = bounds()
      const depth = ndc.copy(target).project(cam).z
      const mid = new Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, depth).unproject(cam)
      target.copy(mid)
      dist *= Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2 / 0.88
    }
    cam.position.copy(target).addScaledVector(dir, dist)
    cam.lookAt(target)
    sun.position.copy(cam.position).add(new Vector3(1.5, 3, 0))
    sun.target.position.copy(target)
    return us.map((u) => {
      mixer.setTime(u * clip.duration)
      renderer.render(scene, cam)
      return renderer.domElement.toDataURL("image/png")
    })
  }
  const hero = shoot(view.az, view.elev)
  // perfil (65°, para que los discos no tapen el cuerpo), del lado de la vista principal: ahí se juzga la técnica
  const az = ((((view.az + 180) % 360) + 360) % 360) - 180
  const side = shoot(az < 0 ? -65 : 65, 0.12)
  return { us, hero, side }
}

window.__ready = true
