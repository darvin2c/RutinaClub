// Render de revisión: carga el GLB final como lo haría la app y lo pinta con la receta de easyGym (ver ../README.md):
// luz principal cálida + contraluz frío + entorno de estudio, sombra de contacto suave en el piso, resaltado teñido
// con la marca y su brillo pulsando en la fase concéntrica. Saca cuadros sueltos y videos girando la cámara.

import {
  ACESFilmicToneMapping,
  type AnimationClip,
  AnimationMixer,
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  Mesh as MeshCtor,
  type MeshPhysicalMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  type SkinnedMesh,
  SRGBColorSpace,
  Vector3,
  VSMShadowMap,
  WebGLRenderer,
} from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { DEFAULT_BRAND, HIGHLIGHT } from "./look.ts"

export type View = { az: number; elev: number }
export type ReviewShots = { us: number[]; hero: string[]; side: string[] }

declare global {
  interface Window {
    renderGlb: (glb: string, view: View, brands: [string, string]) => Promise<ReviewShots>
    renderTurntable: (glb: string, view: View, brand: string, size: number, loops: number) => Promise<string[]>
  }
}

function fromBase64(b64: string) {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out.buffer
}

let renderer: WebGLRenderer | null = null

function getRenderer(size: number) {
  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.92
    renderer.outputColorSpace = SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = VSMShadowMap
  }
  renderer.setPixelRatio(1)
  renderer.setSize(size, size)
  return renderer
}

/** Fondo de estudio: degradado vertical suave. */
function backdrop(): CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 4
  c.height = 256
  const ctx = c.getContext("2d") as CanvasRenderingContext2D
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, "#f1f1f3")
  g.addColorStop(1, "#d9d9de")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 4, 256)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

/** Mancha de oclusión bajo la figura (sombra de contacto que no depende de la luz). */
function blobTexture(): CanvasTexture {
  const c = document.createElement("canvas")
  c.width = c.height = 128
  const ctx = c.getContext("2d") as CanvasRenderingContext2D
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, "rgba(0,0,0,0.55)")
  g.addColorStop(0.55, "rgba(0,0,0,0.18)")
  g.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  return new CanvasTexture(c)
}

/** Puntos de muestra de la figura y del equipo en el instante actual (encuadre y recorrido). */
function samplePoints(root: Object3D, out: Vector3[]) {
  out.length = 0
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (!o.visible) return
    const sm = o as SkinnedMesh
    if (sm.isSkinnedMesh) {
      const count = sm.geometry.getAttribute("position").count
      for (let i = 0; i < count; i += 53) out.push(sm.getVertexPosition(i, new Vector3()).applyMatrix4(sm.matrixWorld))
    } else if ((o as Mesh).isMesh && !o.userData.stage) {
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

type Stage = {
  r: WebGLRenderer
  scene: Scene
  root: Object3D
  mixer: AnimationMixer
  clip: AnimationClip
  key: DirectionalLight
  rim: DirectionalLight
  all: Vector3[]
  center: Vector3
  floorY: number
  /** inicio del bucle, mitad del recorrido y el punto más alejado del inicio */
  us: number[]
  highlights: MeshPhysicalMaterial[]
  concentric: [number, number] | null
}

async function stage(glb: string, size: number): Promise<Stage> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = await loader.parseAsync(fromBase64(glb), "")
  const r = getRenderer(size)
  const scene = new Scene()
  scene.background = backdrop()
  const pm = new PMREMGenerator(r)
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.5
  scene.add(gltf.scene)
  const highlights: MeshPhysicalMaterial[] = []
  gltf.scene.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh) return
    m.castShadow = true
    m.frustumCulled = false
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as Material[])
      if (mat.name.startsWith(HIGHLIGHT)) highlights.push(mat as MeshPhysicalMaterial)
  })
  const info = (gltf.scene.userData?.easygym ?? gltf.scenes?.[0]?.userData?.easygym) as
    | { concentrica?: [number, number] }
    | undefined

  const mixer = new AnimationMixer(gltf.scene)
  const clip = gltf.animations[0]
  if (!clip) throw new Error("GLB sin animación")
  mixer.clipAction(clip).play()

  // recorrido: 48 muestras del bucle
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
  const all = clouds.flat()
  const center = new Vector3()
  let floorY = Infinity
  for (const p of all) {
    center.add(p)
    floorY = Math.min(floorY, p.y)
  }
  center.divideScalar(all.length)

  // luces: principal cálida (da la sombra), contraluz fría que recorta la silueta y un relleno bajo
  const key = new DirectionalLight(new Color("#fff3e6"), 2.3)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.radius = 10
  key.shadow.blurSamples = 20
  key.shadow.bias = -0.0004
  const span = 2.2
  Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.1, far: 20 })
  const rim = new DirectionalLight(new Color("#e3ecff"), 2.6)
  scene.add(key, key.target, rim, rim.target, new HemisphereLight(0xffffff, 0xcfcfd4, 0.3))

  // piso: recibe la sombra de la luz principal y una mancha de contacto fija bajo la figura
  const ground = new MeshCtor(new PlaneGeometry(30, 30), new ShadowMaterial({ opacity: 0.16 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = floorY - 0.002
  ground.receiveShadow = true
  ground.userData.stage = true
  const blob = new MeshCtor(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
  )
  blob.rotation.x = -Math.PI / 2
  blob.position.set(center.x, floorY - 0.001, center.z)
  const foot = all.filter((p) => p.y < floorY + 0.25)
  let rx = 0.3
  let rz = 0.3
  for (const p of foot) {
    rx = Math.max(rx, Math.abs(p.x - center.x))
    rz = Math.max(rz, Math.abs(p.z - center.z))
  }
  blob.scale.set(rx * 2.4, rz * 2.4, 1)
  blob.userData.stage = true
  scene.add(ground, blob)

  return {
    r,
    scene,
    root: gltf.scene,
    mixer,
    clip,
    key,
    rim,
    all,
    center,
    floorY,
    us: [0, far / 2 / N, far / N],
    highlights,
    concentric: info?.concentrica ?? null,
  }
}

/** Brillo del resaltado en el instante u: sube y baja una vez dentro de la fase concéntrica. */
function pulse(st: Stage, u: number): number {
  const c = st.concentric
  if (!c) return 0
  const len = (c[1] - c[0] + 1) % 1 || 1
  const p = (u - c[0] + 1) % 1
  return p < len ? Math.sin((Math.PI * p) / len) : 0
}

function paint(st: Stage, brand: string, u: number) {
  const k = pulse(st, u)
  for (const m of st.highlights) {
    m.color.set(brand)
    m.emissive.set(brand)
    m.emissiveIntensity = 0.55 * k
  }
}

/** Cámara para un azimut: distancia y centro que dejan toda la nube del bucle dentro con 6 % de margen. */
function frame(st: Stage, cam: PerspectiveCamera, view: View) {
  const a = (view.az * Math.PI) / 180
  const dir = new Vector3(Math.sin(a), view.elev, Math.cos(a)).normalize()
  const ndc = new Vector3()
  const target = st.center.clone()
  let dist = 3
  for (let it = 0; it < 5; it++) {
    cam.position.copy(target).addScaledVector(dir, dist)
    cam.lookAt(target)
    cam.updateMatrixWorld(true)
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity
    for (const p of st.all) {
      ndc.copy(p).project(cam)
      minX = Math.min(minX, ndc.x)
      maxX = Math.max(maxX, ndc.x)
      minY = Math.min(minY, ndc.y)
      maxY = Math.max(maxY, ndc.y)
    }
    const depth = ndc.copy(target).project(cam).z
    target.copy(new Vector3((minX + maxX) / 2, (minY + maxY) / 2, depth).unproject(cam))
    dist *= Math.max(maxX - minX, maxY - minY) / 2 / 0.88
  }
  return { target, dist, dir }
}

function place(st: Stage, cam: PerspectiveCamera, target: Vector3, dir: Vector3, dist: number) {
  cam.position.copy(target).addScaledVector(dir, dist)
  cam.lookAt(target)
  // la principal llega desde arriba, adelante y a la izquierda de la cámara; el contraluz desde atrás y arriba
  const right = new Vector3().crossVectors(dir, new Vector3(0, 1, 0)).normalize()
  const flat = new Vector3(dir.x, 0, dir.z).normalize()
  st.key.position
    .copy(st.center)
    .addScaledVector(flat, 1.6)
    .addScaledVector(right, 1.3)
    .add(new Vector3(0, 6, 0))
  st.key.target.position.copy(st.center)
  st.rim.position
    .copy(st.center)
    .addScaledVector(flat, -3)
    .addScaledVector(right, -1.2)
    .add(new Vector3(0, 2.6, 0))
  st.rim.target.position.copy(st.center)
}

function shot(st: Stage, cam: PerspectiveCamera, u: number, brand: string, type = "image/png", q?: number) {
  st.mixer.setTime(u * st.clip.duration)
  paint(st, brand, u)
  st.r.render(st.scene, cam)
  return st.r.domElement.toDataURL(type, q)
}

window.renderGlb = async (glb, view, brands = [DEFAULT_BRAND, DEFAULT_BRAND]) => {
  const st = await stage(glb, 480)
  const cam = new PerspectiveCamera(28, 1, 0.05, 80)
  const take = (v: View, brand: string) => {
    const f = frame(st, cam, v)
    place(st, cam, f.target, f.dir, f.dist)
    return st.us.map((u) => shot(st, cam, u, brand))
  }
  const hero = take(view, brands[0])
  // perfil (65°, para que los discos no tapen el cuerpo), del lado de la vista principal: ahí se juzga la técnica
  const az = ((((view.az + 180) % 360) + 360) % 360) - 180
  const side = take({ az: az < 0 ? -65 : 65, elev: 0.12 }, brands[1])
  return { us: st.us, hero, side }
}

/** Video girando la cámara una vuelta completa mientras el bucle se repite `loops` veces, a 30 cuadros por segundo. */
window.renderTurntable = async (glb, view, brand, size, loops) => {
  const st = await stage(glb, size)
  const cam = new PerspectiveCamera(28, 1, 0.05, 80)
  // encuadre fijo que sirve para todos los ángulos
  let dist = 0
  const target = new Vector3()
  for (let k = 0; k < 12; k++) {
    const f = frame(st, cam, { az: view.az + k * 30, elev: view.elev })
    dist = Math.max(dist, f.dist)
    target.add(f.target)
  }
  target.divideScalar(12)
  const fps = 30
  const total = Math.round(st.clip.duration * loops * fps)
  const frames: string[] = []
  for (let i = 0; i < total; i++) {
    const t = i / fps
    const a = view.az + (360 * i) / total
    const ar = (a * Math.PI) / 180
    const dir = new Vector3(Math.sin(ar), view.elev, Math.cos(ar)).normalize()
    place(st, cam, target, dir, dist * 1.02)
    frames.push(shot(st, cam, (t % st.clip.duration) / st.clip.duration, brand, "image/jpeg", 0.92))
  }
  return frames
}
