# Prueba del cuerpo con BodyParts3D 4.0 (DBCLS, CC BY 4.0): solo músculos superficiales, cada uno con su malla real.
# Sin escultura por fórmula: solo mallas de BodyParts3D. La piel real (FJ2810) da cabeza, manos y pies lisos y, bajada
# hasta la superficie de los músculos, la capa interna que tapa las ranuras. Pose: brazos girados en el hombro real.
#
# Lo que BodyParts3D 4.0 no trae (recto abdominal y dorsal ancho) sale de Z-Anatomy (CC BY-SA 4.0, derivado de
# BodyParts3D), extraído antes con za_extract.py y encajado aquí por ICP sobre el pectoral mayor de ambos.
#
#   blender -b --factory-startup --python build.py -- <bp3d dir> <salida dir> [--za <dir de za_extract>]
#
# <bp3d dir> tiene isa_element_parts.txt, partof_element_parts.txt y las carpetas isa/ y partof/ descomprimidas.
# Solo construye y guarda <salida>/cuerpo.blend (escena, luces, cámara y materiales); cada vista se renderiza
# después con render.py en un proceso aparte, para no juntar construcción y render en memoria.

import functools
import math
import os
import sys
import time
from glob import glob

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

print = functools.partial(print, flush=True)
T0 = time.time()


def mem():
    """Memoria en uso del propio Blender (GB)."""
    import ctypes

    class PMC(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("faults", ctypes.c_ulong)]
        _fields_ += [(n, ctypes.c_size_t) for n in ("peak", "ws", "a", "b", "c", "d", "pf", "pfpeak")]

    c = PMC()
    c.cb = ctypes.sizeof(c)
    k32 = ctypes.windll.kernel32
    k32.GetCurrentProcess.restype = ctypes.c_void_p
    ctypes.windll.psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
    ctypes.windll.psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(c), c.cb)
    return f"{c.ws / 2**30:.2f} GB"


def stage(name):
    print(f"ETAPA t={time.time() - T0:4.0f}s {mem()} {name}")
  # el registro sale al momento aunque vaya a un archivo
argv = sys.argv[sys.argv.index("--") + 1 :]
SRC, OUT = argv[0], argv[1]
ZA = argv[argv.index("--za") + 1] if "--za" in argv else None
ATHLETIC = "--atletico" in argv  # prueba de proporciones: solo escalado/traslación de las mallas reales

CLAY = "#9aa3a8"

# Músculos superficiales (nombre base en BodyParts3D; se toman todas sus partes y ambos lados)
SUPERFICIAL = [
    "pectoralis major", "deltoid", "trapezius", "sternocleidomastoid", "serratus anterior", "external oblique",
    "teres major", "infraspinatus muscle", "rhomboid major", "levator scapulae", "splenius capitis",
    "biceps brachii", "brachialis", "triceps brachii", "coracobrachialis", "anconeus",
    "brachioradialis", "extensor carpi radialis longus", "extensor carpi radialis brevis", "extensor carpi ulnaris",
    "extensor digitorum", "extensor digiti minimi", "abductor pollicis longus", "extensor pollicis brevis",
    "flexor carpi radialis", "flexor carpi ulnaris", "palmaris longus", "flexor digitorum superficialis",
    "gluteus maximus", "gluteus medius", "tensor fasciae latae", "sartorius", "rectus femoris", "vastus lateralis",
    "vastus medialis", "gracilis", "adductor longus", "adductor magnus", "pectineus", "biceps femoris",
    "semitendinosus", "semimembranosus", "gastrocnemius", "soleus", "tibialis anterior", "fibularis longus",
    "fibularis brevis", "extensor digitorum longus", "extensor hallucis longus", "calcaneal tendon",
]
NECK = ["scalenus anterior", "scalenus medius", "scalenus posterior", "omohyoid", "sternohyoid", "sternothyroid",
        "supraspinatus", "teres minor"]  # la cintilla iliotibial (fascia, agujereada por la reducción) no va
SKIN_FJ, LINEA_ALBA_FJ = "FJ2810", "FJ1448"  # piel completa del cuerpo; línea alba (no tiene lado)
HEAD_HULL = False  # True: cabeza = envolvente convexa (huevo liso); False: la cara real de la piel, alisada
HEAD_FROM = 1.49  # altura (m sobre la planta) del mentón en la piel de BodyParts3D: de ahí arriba, cabeza lisa
ADDUCT = 7.0  # grados que se acercan los brazos al cuerpo (la pose anatómica los trae abiertos ~15°)
HL = ("pectoralis major", "deltoid", "triceps brachii")  # músculos con material propio, teñible en render.py
LAYER_DEPTH = 0.0015  # la capa interna queda justo bajo las fibras: rellena las ranuras finas (arcilla continua)

# --atletico: proporciones sin esculpir. Solo transformaciones afines de las mallas reales:
SHOULDER_DX = 0.015  # cada brazo (y lo que arrastra del hombro) se separa 1.5 cm hacia fuera
RADIAL = {  # músculos fusiformes: grosor (los dos ejes menores de cada lado) × factor, el largo no cambia
    "deltoid": 1.20, "biceps brachii": 1.25, "brachialis": 1.20, "triceps brachii": 1.20, "coracobrachialis": 1.10,
    "brachioradialis": 1.10, "rectus femoris": 1.12, "vastus lateralis": 1.12, "vastus medialis": 1.12,
    "gastrocnemius": 1.08,
}
THICK = {"pectoralis major": 1.35, "trapezius": 1.20, "latissimus dorsi": 1.15}  # láminas: solo el espesor
WAIST = 0.94  # cintura (franja de ~12 cm alrededor de 1.06 m sobre la planta): ancho × 0.94
NO_REMESH = {"tensor fasciae latae"}  # su malla trae caras internas: el remallado la deja con textura de encaje
VOXEL = 0.002  # remallado por vóxeles de cada músculo (m); ~1 px en el render, 1.5 mm pasaba de 2.4 GB al renderizar
SKIP = ("artery", "vein", "nerve", "branch", "bursa", "sheath", "lymph", "venous", "ligament", "joint", "capsule")


def lin(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1.0)


# ---------- catálogo: concepto → archivos FJ ----------

concepts = {}
for kind in ("partof", "isa"):
    for line in open(os.path.join(SRC, f"{kind}_element_parts.txt"), encoding="utf-8").read().splitlines()[1:]:
        cid, name, fj = line.split("\t")
        concepts.setdefault(name, set()).add(fj)
files = {}
for p in glob(os.path.join(SRC, "*", "*", "*.obj")):
    files.setdefault(os.path.splitext(os.path.basename(p))[0], p)


def lateral(base):
    """Archivos de 'left/right <base>' y de sus partes ('<parte> of left <base>')."""
    out = set()
    for name, fjs in concepts.items():
        if any(s in name for s in SKIP):
            continue
        for side in ("left", "right"):
            if name == f"{side} {base}" or name.endswith(f" of {side} {base}"):
                out |= fjs
    return out


report = []
groups = {}
for base in SUPERFICIAL:
    fjs = lateral(base)
    report.append(f"{base}: {len(fjs)} mallas" if fjs else f"{base}: NO EXISTE en BodyParts3D 4.0")
    groups[base] = fjs
for base in NECK:
    fjs = lateral(base)
    report.append(f"{base}: {len(fjs)} mallas" if fjs else f"{base}: NO EXISTE en BodyParts3D 4.0")
    groups[base] = fjs
groups["linea alba"] = {LINEA_ALBA_FJ}
bone_fjs = {b: concepts.get(b, set()) for side in ("left", "right") for b in (f"{side} humerus", f"{side} radius", f"{side} tibia")}
del concepts


# ---------- importación ----------

bpy.ops.wm.read_factory_settings(use_empty=True)
# sin pila de deshacer: cada operador (importar, unir, aplicar) guardaba una copia de toda la escena
bpy.context.preferences.edit.use_global_undo = False
bpy.context.preferences.edit.undo_steps = 0
scene = bpy.context.scene


def purge():
    """Borra las mallas sin dueño (las que deja cada join/apply/remove); si no, se acumulan en memoria."""
    for coll in (bpy.data.meshes, bpy.data.materials):
        for d in [d for d in coll if d.users == 0]:
            coll.remove(d)


def load(fjs, name):
    objs = []
    for fj in sorted(fjs):
        path = files.get(fj)
        if not path:
            continue
        bpy.ops.wm.obj_import(filepath=path, forward_axis="Y", up_axis="Z", global_scale=0.001)
        objs += list(bpy.context.selected_objects)
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    purge()
    print("CARGADO", name, len(o.data.vertices))
    return o


def coords(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def set_coords(o, a):
    o.data.vertices.foreach_set("co", a.ravel())
    o.data.update()


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


stage("músculos")
muscles = {}
for base, fjs in groups.items():
    if fjs:
        muscles[base] = load(fjs, base)


def load_path(path, name, scale=1.0):
    bpy.ops.wm.obj_import(filepath=path, forward_axis="Y", up_axis="Z", global_scale=scale)
    objs = list(bpy.context.selected_objects)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


def rigid(a, b):
    """Giro y traslación (R, t) que llevan los puntos a sobre b por mínimos cuadrados (Kabsch)."""
    ma, mb = a.mean(0), b.mean(0)
    A, B = a - ma, b - mb
    U, D, Vt = np.linalg.svd(B.T @ A / len(a))
    S = np.eye(3)
    if np.linalg.det(U) * np.linalg.det(Vt) < 0:
        S[2, 2] = -1
    R = U @ S @ Vt
    return R, mb - R @ ma


if ZA:
    # encaje Z-Anatomy → BodyParts3D: ICP rígido del pectoral de Z-Anatomy sobre el de BodyParts3D. Ambos están en
    # metros y Z-Anatomy deriva de BodyParts3D, así que la escala es 1 (dejarla libre la hacía derivar a 2)
    ref = load_path(os.path.join(ZA, "ref_pectoral.obj"), "ref")
    a = coords(ref)
    bpy.data.objects.remove(ref)
    b = coords(muscles["pectoralis major"])
    bm = bmesh.new()
    bm.from_mesh(muscles["pectoralis major"].data)
    ptree = BVHTree.FromBMesh(bm)
    bm.free()
    print("CAJA PECTORAL bp3d", np.round(b.min(0), 3), np.round(b.max(0), 3), "za", np.round(a.min(0), 3), np.round(a.max(0), 3))
    s = 1.0
    R, t = np.eye(3), (b.max(0) + b.min(0)) / 2 - (a.max(0) + a.min(0)) / 2
    for it in range(30):
        pa = (R @ a.T).T + t
        q = np.array([ptree.find_nearest(Vector(v))[0] for v in pa])
        R, t = rigid(a, q)
    pa = (R @ a.T).T + t
    rms = float(np.sqrt(((pa - np.array([ptree.find_nearest(Vector(v))[0] for v in pa])) ** 2).sum(1).mean()))
    ang = math.degrees(math.acos(np.clip((np.trace(R) - 1) / 2, -1, 1)))
    print("ENCAJE Z-ANATOMY giro°", round(ang, 2), "traslación", np.round(t, 4), "RMS mm", round(rms * 1000, 2))
    report.append(f"encaje Z-Anatomy→BodyParts3D: giro {ang:.2f}°, RMS {rms * 1000:.2f} mm sobre el pectoral mayor")
    for fname, name in (("recto_abdominal.obj", "rectus abdominis"), ("dorsal_ancho.obj", "latissimus dorsi")):
        o = load_path(os.path.join(ZA, fname), name)
        set_coords(o, (R @ coords(o).T).T + t)
        muscles[name] = o
        report.append(f"{name}: Z-Anatomy (CC BY-SA 4.0), {len(o.data.vertices)} vértices")

stage("piel")
skin = load({SKIN_FJ}, "piel")
# une las dos mitades de la piel, solo en la línea media: soldar en todo el cuerpo cosía la yema de los dedos al
# muslo (se tocan en BodyParts3D) y al girar el brazo salía una varilla de piel estirada
bm = bmesh.new()
bm.from_mesh(skin.data)
mid = [v for v in bm.verts if abs(v.co.x) < 0.01]
nv = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=mid, dist=0.0008)
print("PIEL soldada en la línea media", nv - len(bm.verts), "vértices")
bm.to_mesh(skin.data)
bm.free()
# la piel de BodyParts3D es un sólido de ~1.7 mm (superficie exterior e interior unidas en ojos, boca, etc.): por
# eso salían ranuras oscuras en los ojos y las normales "al revés". Se queda solo la superficie exterior: cada
# vértice busca su gemelo al otro lado del grosor, y de los dos es interior el que está más cerca de los músculos.
# Los orificios que quedan (ojos, boca, orejas) se cierran.
bm = bmesh.new()
bm.from_mesh(skin.data)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
vol0 = bm.calc_volume(signed=True)
stree = BVHTree.FromBMesh(bm)
mtrees, mlo, mhi = [], [], []
for o0 in muscles.values():
    bmm = bmesh.new()
    bmm.from_mesh(o0.data)
    mtrees.append(BVHTree.FromBMesh(bmm))
    bmm.free()
    c = coords(o0)
    mlo.append(c.min(0))
    mhi.append(c.max(0))
mlo, mhi = np.array(mlo), np.array(mhi)


def muscle_dist(v):
    p = np.array(v)
    d = np.linalg.norm(np.maximum(0, np.maximum(mlo - p, p - mhi)), axis=1)
    best = 1e9
    for k in np.argsort(d):
        if d[k] > best:
            break
        r = mtrees[k].find_nearest(v, best)
        if r[0] is not None:
            best = min(best, r[3])
    return best


inner = []
for v in bm.verts:
    n = v.normal
    h, _, _, dh = stree.ray_cast(v.co - n * 1e-5, -n, 0.005)
    if h is not None and muscle_dist(v.co) < muscle_dist(h) - 0.0002:
        inner.append(v)
del mtrees
bmesh.ops.delete(bm, geom=inner, context="VERTS")
# donde se tocaban las dos superficies quedan aristas con 3+ caras y abanicos sueltos: se quitan y se cierran los
# bordes, en varias pasadas; luego se queda solo la pieza principal
filled = []
for _ in range(6):
    bad = {v for e in bm.edges if len(e.link_faces) > 2 or not e.link_faces for v in e.verts}
    bad |= {v for v in bm.verts if not v.link_faces}
    if bad:
        bmesh.ops.delete(bm, geom=list(bad), context="VERTS")
    f = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)["faces"]
    filled += [x for x in f if x.is_valid]
    if not bad and not f:
        break
bmesh.ops.triangulate(bm, faces=[f for f in filled if f.is_valid])
bm.faces.ensure_lookup_table()
seen, islands = set(), []
for f0 in bm.faces:
    if f0.index in seen:
        continue
    isl, stack = [], [f0]
    seen.add(f0.index)
    while stack:
        f = stack.pop()
        isl.append(f)
        for e in f.edges:
            for g in e.link_faces:
                if g.index not in seen:
                    seen.add(g.index)
                    stack.append(g)
    islands.append(isl)
islands.sort(key=len, reverse=True)
bmesh.ops.delete(bm, geom=[f for isl in islands[1:] for f in isl], context="FACES")
for _ in range(4):
    bad = {v for e in bm.edges if len(e.link_faces) > 2 or not e.link_faces for v in e.verts}
    bad |= {v for v in bm.verts if not v.link_faces}
    # vértices en "pajarita" (dos abanicos unidos por un solo vértice): impiden cerrar el borde
    bad |= {v for v in bm.verts if v.is_boundary and sum(1 for e in v.link_edges if e.is_boundary) > 2}
    if bad:
        bmesh.ops.delete(bm, geom=list(bad), context="VERTS")
    f = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)["faces"]
    bmesh.ops.triangulate(bm, faces=f)
# respaldo: los bordes que holes_fill no acepta (lazos que se tocan) se recorren y se tapan en abanico a su centro
used, fans = set(), 0
for e0 in [e for e in bm.edges if e.is_boundary]:
    if e0 in used:
        continue
    loop, v, e = [e0.verts[0]], e0.verts[1], e0
    used.add(e0)
    while v is not loop[0] and len(loop) < 2000:
        loop.append(v)
        nxt = [x for x in v.link_edges if x.is_boundary and x not in used]
        if not nxt:
            break
        e = nxt[0]
        used.add(e)
        v = e.other_vert(v)
    ext = max((a.co - b.co).length for a in loop[:: max(1, len(loop) // 12)] for b in loop) if loop else 0
    if len(loop) >= 3 and ext < 0.05:  # (la órbita mide ~4 cm)
        c = bm.verts.new(sum((x.co for x in loop), Vector()) / len(loop))
        for a, b in zip(loop, loop[1:] + loop[:1]):
            if a is not b and not bm.faces.get((a, b, c)):
                try:
                    bm.faces.new((a, b, c))
                except ValueError:
                    pass
        fans += 1
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
if bm.calc_volume(signed=True) < 0:
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
print("PIEL tapas en abanico", fans)
print("PIEL bordes abiertos que quedan", sum(1 for e in bm.edges if e.is_boundary), "piezas sueltas quitadas", len(islands) - 1)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
if bm.calc_volume(signed=True) < 0:
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
print(f"PIEL: {len(inner)} vértices de la superficie interior quitados, {len(filled)} orificios cerrados; "
      f"volumen {vol0 * 1000:.1f} → {bm.calc_volume(signed=True) * 1000:.1f} litros")
bm.to_mesh(skin.data)
bm.free()
stage("cabeza")

# cabeza: la piel de la cabeza se lleva a su propia envolvente convexa (tapa órbitas, boca y orejas); el alisado
# de la cabeza (más abajo) reparte los vértices que caen juntos en la envolvente. Sin remallado por vóxeles: la piel
# de BodyParts3D no es un volumen cerrado y el remallado la dejaba como un encaje (y se comía la cabeza).
p = coords(skin)
zr = p[:, 2] - p[:, 2].min()
hw = smoothstep(HEAD_FROM - 0.02, HEAD_FROM + 0.02, zr)
bm = bmesh.new()
for v in p[(zr > HEAD_FROM) & (np.abs(p[:, 0]) < 0.095)]:
    bm.verts.new(Vector(v))
hull = bmesh.ops.convex_hull(bm, input=bm.verts)
for g in hull["geom_interior"] + hull["geom_unused"]:
    if isinstance(g, bmesh.types.BMVert) and g.is_valid:
        bm.verts.remove(g)
htree = BVHTree.FromBMesh(bm)
if HEAD_HULL:
    for i in np.nonzero(hw > 0)[0]:
        q, _, _, _ = htree.find_nearest(Vector(p[i]))
        p[i] = p[i] * (1 - hw[i]) + np.array(q) * hw[i]
    set_coords(skin, p)
stage("densificar piel")
# la piel de BodyParts3D es gruesa (aristas de ~1 cm en el tronco): un corte, para que la capa interna pueda bajar
# a las ranuras entre músculos en vez de pasar por encima
bm = bmesh.new()
bm.from_mesh(skin.data)
bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
bmesh.ops.triangulate(bm, faces=bm.faces[:])
bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=False)
bm.to_mesh(skin.data)
bm.free()
print("PIEL densificada", len(skin.data.vertices), mem())

# articulaciones reales (de los huesos): centro de la cabeza del húmero, codo y muñeca
stage("articulaciones")
joints = {}
for side in ("left", "right"):
    hum_o, rad_o = load(bone_fjs[f"{side} humerus"], "húmero"), load(bone_fjs[f"{side} radius"], "radio")
    hum, rad = coords(hum_o), coords(rad_o)
    bpy.data.objects.remove(hum_o)
    bpy.data.objects.remove(rad_o)
    purge()
    S = hum[hum[:, 2] > hum[:, 2].max() - 0.03].mean(0)
    E = hum[hum[:, 2] < hum[:, 2].min() + 0.03].mean(0)
    W = rad[rad[:, 2] < rad[:, 2].min() + 0.02].mean(0)
    joints[1 if S[0] > 0 else -1] = (S, E, W)

# tobillos (extremo distal de la tibia)
ankles = {}
for side in ("left", "right"):
    tib_o = load(bone_fjs[f"{side} tibia"], "tibia")
    tib = coords(tib_o)
    bpy.data.objects.remove(tib_o)
    purge()
    A = tib[tib[:, 2] < tib[:, 2].min() + 0.02].mean(0)
    ankles[1 if A[0] > 0 else -1] = A

skin_rest = coords(skin)
z0 = skin_rest[:, 2].min()
H = skin_rest[:, 2].max() - z0
print("ALTURA", round(H, 3), "ARTICULACIONES", {k: [tuple(np.round(p, 3)) for p in v] for k, v in joints.items()})

# hueco entre brazo y tronco/muslo por cortes de 1 cm de la piel: bajo la axila el brazo es lo que queda fuera.
# Solo vale un hueco junto al borde interno del brazo (eje hombro-codo-muñeca-dedos); los cortes sin hueco se
# interpolan, y la axila es el tope del tramo continuo que sube desde la muñeca.
gap, armpit = {}, {}
for side in (1, -1):
    S, E, W = joints[side]
    F = W + (W - E) / np.linalg.norm(W - E) * 0.2
    chain = np.array([S, E, W, F])
    xs = skin_rest[:, 0] * side
    k_lo, k_hi = int(np.ceil((F[2] - z0) / 0.01)), int((S[2] - z0) / 0.01)
    found = {}
    for k in range(k_lo, k_hi + 1):
        z = z0 + k * 0.01
        xc = np.interp(z, chain[::-1, 2], chain[::-1, 0]) * side
        sl = np.sort(xs[(np.abs(skin_rest[:, 2] - z) < 0.005) & (xs > 0.03)])
        if len(sl) < 4:
            continue
        d = np.diff(sl)
        mid = (sl[:-1] + sl[1:]) / 2
        ok = (d > 0.006) & (mid > xc - 0.10) & (mid < xc - 0.015)
        if ok.any():
            i = int(np.argmax(np.where(ok, d, 0)))
            found[k] = mid[i]
    k_w = int(round((W[2] - z0) / 0.01))
    top, miss = k_w, 0
    for k in range(k_w, k_hi + 1):
        if k in found:
            top, miss = k, 0
        else:
            miss += 1
            if miss > 3:
                break
    ks = np.array(sorted(k for k in found if k <= top))
    gap[side] = {k: float(np.interp(k, ks, [found[j] for j in ks])) for k in range(k_lo - 2, top + 1)}
    armpit[side] = z0 + top * 0.01
print("AXILA", {s: round(v - z0, 3) for s, v in armpit.items()})


def arm_weight(p, side):
    """Peso 0..1 de pertenencia al brazo de cada vértice, en la pose de reposo."""
    S, E, W = joints[side]
    a = (E - S) / np.linalg.norm(E - S)
    t = (p - S) @ a
    F = W + (W - E) / np.linalg.norm(W - E) * 0.2

    def segdist(A, B):
        ab = B - A
        u = np.clip(((p - A) @ ab) / (ab @ ab), 0, 1)
        return np.linalg.norm(p - (A + u[:, None] * ab), axis=1)

    r = np.minimum(np.minimum(segdist(S, E), segdist(E, W)), segdist(W, F))
    w = smoothstep(-0.03, 0.05, t) * (1 - smoothstep(0.09, 0.13, r))
    k = np.round((p[:, 2] - z0) / 0.01).astype(int)
    k_top = int(round((armpit[side] - z0) / 0.01))
    bx = np.array([gap[side].get(int(min(kk, k_top)), np.inf) for kk in k])
    under = (p[:, 0] * side > bx).astype(float)
    # bajo la axila manda el hueco; encima, la distancia al hombro; 5 cm de transición entre ambos
    f = smoothstep(armpit[side], armpit[side] + 0.05, p[:, 2])
    # bajo la axila manda el hueco, pero sin pasar de 13 cm del eje (si no, una tira del muslo seguía a la mano)
    w = w * f + under * (1 - smoothstep(0.09, 0.13, r)) * (1 - f)
    return w * (p[:, 0] * side > 0)


def pose(p):
    """Acerca los brazos al cuerpo: giro alrededor del eje antero-posterior del hombro, ponderado."""
    out = p.copy()
    for side in (1, -1):
        S = joints[side][0]
        w = arm_weight(p, side)
        th = np.radians(ADDUCT) * side * w
        d = p - S
        c, s = np.cos(th), np.sin(th)
        nx = d[:, 0] * c + d[:, 2] * s
        nz = -d[:, 0] * s + d[:, 2] * c
        m = w > 0
        out[m, 0] = S[0] + nx[m]
        out[m, 2] = S[2] + nz[m]
        if ATHLETIC:
            out[:, 0] += side * SHOULDER_DX * w
    if ATHLETIC:
        g = np.exp(-(((p[:, 2] - z0 - 1.06) / 0.07) ** 2)) * (1 - np.maximum(arm_weight(p, 1), arm_weight(p, -1)))
        out[:, 0] *= 1 - (1 - WAIST) * g
    return out


def scale_axes(c, k, axes):
    """Escala c (n×3) alrededor de su centroide, solo en los ejes principales indicados (0 = el mayor)."""
    m = c.mean(0)
    _, _, vt = np.linalg.svd(c - m, full_matrices=False)
    local = (c - m) @ vt.T
    for a in axes:
        local[:, a] *= k
    return local @ vt + m


# pertenencia de la piel (reposo): cuerpo = capa interna pegada a las fibras; cabeza, manos y pies = piel lisa
zr = skin_rest[:, 2] - z0
body = (1 - smoothstep(HEAD_FROM - 0.04, HEAD_FROM, zr)) * smoothstep(0.06, 0.11, zr)
for side in (1, -1):
    W = joints[side][2]
    wa = arm_weight(skin_rest, side)
    body *= 1 - wa * (1 - smoothstep(W[2] - 0.01, W[2] + 0.03, skin_rest[:, 2]))
head_w = smoothstep(HEAD_FROM - 0.02, HEAD_FROM + 0.03, zr)

# los tendones de los músculos del antebrazo y de la pierna siguen dentro de la mano y del pie y asomaban por la piel
# lisa (rayas en dedos y empeine): se corta cada músculo 1.2 cm más allá de la muñeca y 1 cm bajo el tobillo
stage("corte de tendones")
for name, o in muscles.items():
    c = coords(o)
    kill = np.zeros(len(c), bool)
    for side in (1, -1):
        S, E, W = joints[side]
        a = (W - E) / np.linalg.norm(W - E)
        kill |= ((c - W) @ a > 0.012) & (c[:, 0] * side > 0.15)
        A = ankles[side]
        kill |= (c[:, 2] < A[2] - 0.01) & (np.abs(c[:, 0] - A[0]) < 0.09)
    if kill.any():
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.nonzero(kill)[0]], context="VERTS")
        # se tapa el corte: un tubo abierto se agujerea al remallar (manchas negras en tobillos y espinillas)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bm.to_mesh(o.data)
        bm.free()
        print(f"CORTE {name}: {int(kill.sum())} vértices más allá de muñeca/tobillo")
stage("pose")
for o in muscles.values():
    set_coords(o, pose(coords(o)))
skin_posed = pose(skin_rest)
if ATHLETIC:
    for name, k in [*RADIAL.items(), *THICK.items()]:
        o = muscles.get(name)
        if not o:
            continue
        c = coords(o)
        for side in (1, -1):  # cada objeto trae los dos lados: cada lado sobre su propio eje
            m = c[:, 0] * side > 0
            if m.sum() > 10:
                c[m] = scale_axes(c[m], k, (1, 2) if name in RADIAL else (2,))
        set_coords(o, c)
    report.append(f"ATLÉTICO: hombros +{SHOULDER_DX * 100:.1f} cm por lado, cintura ×{WAIST}, grosor {RADIAL}, "
                  f"espesor {THICK}")

# cada músculo se remalla por vóxeles (es un volumen cerrado, a diferencia de la piel): funde las piezas que lo
# forman (cabezas, porciones) sin costuras, quita los pliegues y facetas de la reducción del 99 % y deja una malla
# uniforme de VOXEL mm. Las piezas más finas que dos vóxeles se dejan como están (el remallado las agujerearía).
# Luego normales hacia fuera (la capa interna se mete en contra de la normal; con normales invertidas quedaba 4 mm
# POR FUERA del músculo) y un alisado leve que borra el escalonado de los vóxeles.


def orient_outward(bm):
    """Normales hacia fuera en cada pieza suelta, por el signo de su volumen. recalc_face_normals no basta: en el
    pectoral, deltoides, trapecio y otros dejaba piezas enteras al revés."""
    bm.faces.ensure_lookup_table()
    seen, flipped = set(), 0
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        island, stack = [], [f0]
        seen.add(f0.index)
        while stack:
            f = stack.pop()
            island.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in seen:
                        seen.add(g.index)
                        stack.append(g)
        bmesh.ops.recalc_face_normals(bm, faces=island)
        vol = 0.0
        for f in island:
            v = [l.vert.co for l in f.loops]
            for k in range(1, len(v) - 1):
                vol += v[0].dot(v[k].cross(v[k + 1]))
        if vol < 0:
            bmesh.ops.reverse_faces(bm, faces=island)
            flipped += 1
    return flipped


total = 0
for name, o in muscles.items():
    nv0 = len(o.data.vertices)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    orient_outward(bm)
    thick = 2 * bm.calc_volume(signed=True) / max(sum(f.calc_area() for f in bm.faces), 1e-9)
    bm.free()
    remeshed = bool(thick > 2.2 * VOXEL) and name not in NO_REMESH  # una lámina más fina se agujerea al remallar (salía como encaje)
    if remeshed:
        before = o.data.copy()
        area0 = sum(f.area for f in before.polygons)
        o.data.remesh_voxel_size = VOXEL
        o.data.remesh_voxel_adaptivity = 0
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.voxel_remesh()
        ratio = sum(f.area for f in o.data.polygons) / max(area0, 1e-9)
        if ratio > 1.35:  # el remallado la dejó como encaje (más superficie que la original): se descarta
            junk = o.data
            o.data = before
            bpy.data.meshes.remove(junk)
            remeshed = False
            print(f"  {name}: remallado descartado (área ×{ratio:.2f})")
        else:
            bpy.data.meshes.remove(before)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    flipped = orient_outward(bm)
    for _ in range(2):
        bmesh.ops.smooth_vert(bm, verts=bm.verts[:], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(o.data)
    bm.free()
    o.data.shade_smooth()
    purge()
    total += len(o.data.polygons)
    print(f"REMALLA {name}: {nv0} → {len(o.data.vertices)} vért. {'vóxel' if remeshed else 'sin remallar (fino)'}, "
          f"grosor medio {thick * 1000:.1f} mm, {flipped} piezas volteadas, {mem()}")
print("CARAS MÚSCULO", total)

# el oblicuo externo de BodyParts3D trae su aponeurosis, una lámina que llega a la línea media por delante del recto
# (y que la reducción dejó agujereada): se quitan de su malla los vértices que están por fuera del recto y a menos de
# 15 mm de él, para que el recto se vea como en una lámina écorché
if "rectus abdominis" in muscles and "external oblique" in muscles:
    bm = bmesh.new()
    bm.from_mesh(muscles["rectus abdominis"].data)
    rtree = BVHTree.FromBMesh(bm)
    bm.free()
    eo = muscles["external oblique"]
    bm = bmesh.new()
    bm.from_mesh(eo.data)
    cut = []
    for v in bm.verts:
        q, n, _, dist = rtree.find_nearest(v.co, 0.015)
        if q is not None and (v.co - q).dot(n) > 0:
            cut.append(v)
    bmesh.ops.delete(bm, geom=cut, context="VERTS")
    bm.to_mesh(eo.data)
    bm.free()
    print("APONEUROSIS quitada", len(cut), "vértices del oblicuo externo")
    report.append(f"external oblique: sin la aponeurosis delante del recto ({len(cut)} vértices)")

# capa interna: cada vértice del tronco y miembros baja hasta la superficie más cercana de los músculos,
# LAYER_DEPTH por debajo. En la ingle no hay músculo debajo que sostenga la capa (salía una placa): ahí se usa la
# piel real metida 8 mm hacia dentro, que conserva la forma redonda del pubis.
stage("bvh")
# un BVH por músculo (uno solo con 2 M caras desde listas de Python pasaba de 1.5 GB); cada consulta mira solo los
# músculos cuya caja está a menos de 6 cm del punto
trees, boxes = [], []
for o0 in muscles.values():
    bm = bmesh.new()
    bm.from_mesh(o0.data)
    trees.append(BVHTree.FromBMesh(bm))
    bm.free()
    c = coords(o0)
    boxes.append((c.min(0), c.max(0)))
blo, bhi = np.array([b[0] for b in boxes]), np.array([b[1] for b in boxes])
print("BVH listo", mem())


class Nearest:
    def find_nearest(self, v):
        p = np.array(v)
        d = np.linalg.norm(np.maximum(0, np.maximum(blo - p, p - bhi)), axis=1)
        best = (None, None, None, 1e9)
        for k in np.argsort(d):
            if d[k] > min(best[3], 0.06):
                break
            r = trees[k].find_nearest(v, best[3])
            if r[0] is not None and r[3] < best[3]:
                best = r
        return best


tree = Nearest()

set_coords(skin, skin_posed)  # normales de la piel ya en pose
skin_n = np.empty(len(skin.data.vertices) * 3)
skin.data.vertices.foreach_get("normal", skin_n)
skin_n = skin_n.reshape(-1, 3)

zr_p = skin_posed[:, 2] - z0
# ingle: la zona del pubis entre los muslos (sin músculo que sostenga la capa)
groin = smoothstep(0.09, 0.06, np.abs(skin_posed[:, 0])) * smoothstep(0.70, 0.78, zr_p) * (1 - smoothstep(0.84, 0.88, zr_p))
# la capa solo se pega a un músculo que está DEBAJO de la piel: cerca y con su normal mirando hacia fuera como la
# de la piel. Si lo más cercano es el borde lateral de un músculo vecino (esternón entre los pectorales, tibia,
# rótula, tobillo) la capa salía arrugada contra ese borde: ahí sigue la piel real metida 6 mm
out = skin_posed.copy()
under = np.zeros(len(out))
for i in np.nonzero(body > 0)[0]:
    q, n, _, dist = tree.find_nearest(Vector(skin_posed[i]))
    shrunk = skin_posed[i] - skin_n[i] * 0.006
    if q is None:
        tgt = shrunk
    else:
        under[i] = (1 - smoothstep(0.010, 0.022, dist)) * smoothstep(0.2, 0.6, float(np.dot(n, skin_n[i])))
        tgt = np.array(q - n * LAYER_DEPTH) * under[i] + shrunk * (1 - under[i])
    tgt = tgt * (1 - groin[i]) + (skin_posed[i] - skin_n[i] * 0.008) * groin[i]
    out[i] = skin_posed[i] * (1 - body[i]) + tgt * body[i]
stage("alisado")

edges = np.empty(len(skin.data.edges) * 2, dtype=np.int64)
skin.data.edges.foreach_get("vertices", edges)
edges = edges.reshape(-1, 2)
deg = np.bincount(edges.ravel(), minlength=len(out)).astype(float)


def laplacian(p, w, factor, iterations):
    """Alisado de Laplace ponderado por vértice (w 0..1), solo sobre las aristas que tocan la zona."""
    act = np.nonzero(w > 0)[0]
    if not len(act):
        return p
    m = (w[edges[:, 0]] > 0) | (w[edges[:, 1]] > 0)
    e = edges[m]
    n_v = len(p)
    wf = (factor * w)[act][:, None]
    for _ in range(iterations):
        avg = np.stack([np.bincount(e[:, 0], p[e[:, 1], k], n_v) + np.bincount(e[:, 1], p[e[:, 0], k], n_v)
                        for k in range(3)], 1)[act] / np.maximum(deg[act], 1)[:, None]
        p[act] += (avg - p[act]) * wf
    return p


def repush(p, w):
    """Todo vértice que quede a menos de LAYER_DEPTH bajo la superficie de las fibras que tiene encima (no las de un
    borde lateral) se vuelve a meter."""
    n_push = 0
    for i in np.nonzero(w > 0.02)[0]:
        q, n, _, _ = tree.find_nearest(Vector(p[i]))
        if q is None or float(np.dot(n, skin_n[i])) < 0.3:
            continue
        d = float(np.dot(p[i] - np.array(q), np.array(n)))
        if d > -LAYER_DEPTH:
            p[i] = p[i] - np.array(n) * (d + LAYER_DEPTH) * w[i]
            n_push += 1
    return n_push


# alisado proyectado: alisar y volver a meter bajo las fibras, varias rondas. Alisar solo rellenaba las ranuras
# (tapaba el relieve del deltoides y del brazo); re-meter solo dejaba esquirlas (vecinos empujados hacia músculos
# distintos). Alternando, la capa converge a una superficie lisa que queda siempre por debajo de las fibras.
# La ingle no se re-mete: ahí manda la piel real metida 8 mm y muy alisada (se funden los genitales).
push_w = np.minimum(1.0, body * 1.5) * (1 - groin)
out = laplacian(out, body, 0.6, 6)
for r in range(4):
    pushed = repush(out, push_w)
    print(f"CAPA ronda {r}: re-metidos {pushed}", mem())
    out = laplacian(out, body * (1 - groin), 0.5, 3)
    out = laplacian(out, groin, 1.0, 10)
pushed = repush(out, push_w)
print("CAPA final re-metidos", pushed)
# cabeza: muchas pasadas desenredan los pliegues de párpados y labios que la envolvente dejó del revés (salían como
# ranuras oscuras en los ojos); después se vuelve a llevar a la envolvente, que el alisado encoge
if HEAD_HULL:
    out = laplacian(out, head_w, 1.0, 300)
    for i in np.nonzero(head_w > 0)[0]:
        q, _, _, _ = htree.find_nearest(Vector(out[i]))
        out[i] = out[i] * (1 - head_w[i]) + np.array(q) * head_w[i]
    out = laplacian(out, head_w, 0.5, 10)
else:  # la cara real (ya sin orificios): solo se suavizan párpados, labios y orejas
    out = laplacian(out, head_w, 0.5, 12)
set_coords(skin, out)
skin.data.shade_smooth()

stage("escena")
lo = Vector(out.min(0))
hi = Vector(out.max(0))
center = (lo + hi) / 2
print("CAJA", tuple(round(v, 3) for v in lo), tuple(round(v, 3) for v in hi))
# frente del cuerpo: el lado con el pectoral
pec = muscles.get("pectoralis major")
front_sign = -1
if pec:
    py = sum((pec.matrix_world @ Vector(c)).y for c in pec.bound_box) / 8
    front_sign = -1 if py < center.y else 1
print("FRENTE", "-Y" if front_sign < 0 else "+Y")


# ---------- material ----------


def clay(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(CLAY)
    b.inputs["Roughness"].default_value = 0.55
    b.inputs["Subsurface Weight"].default_value = 0.06
    b.inputs["Subsurface Radius"].default_value = (1.0, 0.7, 0.6)
    b.inputs["Subsurface Scale"].default_value = 0.006
    b.inputs["Sheen Weight"].default_value = 0.15
    return m


base_mat = clay("arcilla")
skin_mat = clay("piel")  # misma arcilla; render.py --debug la pinta de azul para ver qué es capa y qué es músculo
for name, o in [*muscles.items(), ("piel", skin)]:
    o.data.materials.clear()
    o.data.materials.append(clay(f"resaltado_{name}") if name in HL else (skin_mat if o is skin else base_mat))


# ---------- estudio (render.py pone fondo, luces y cámara de cada vista) ----------

bpy.ops.mesh.primitive_plane_add(size=60, location=(center.x, center.y, lo.z))
floor = bpy.context.active_object
floor.name = "suelo"
floor.is_shadow_catcher = True
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=0.55, depth=0.06, location=(center.x, center.y, lo.z - 0.03))
ped = bpy.context.active_object
ped.name = "pedestal"
pm = bpy.data.materials.new("pedestal")
pm.use_nodes = True
pm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = lin("#1b1e26")
pm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.7
ped.data.materials.append(pm)

world = bpy.data.worlds.new("estudio")
world.use_nodes = True
scene.world = world
for name, size in (("principal", 3.5), ("relleno", 5), ("contraluz", 1.6), ("contraluz2", 1.6)):
    d = bpy.data.lights.new(name, "AREA")
    d.size = size
    scene.collection.objects.link(bpy.data.objects.new(name, d))
cam_data = bpy.data.cameras.new("camara")
cam_data.lens = 50
cam_data.sensor_fit = "VERTICAL"
cam = bpy.data.objects.new("camara", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
scene["front_sign"] = front_sign
scene["lo"], scene["hi"] = list(lo), list(hi)

stage("guardar")
os.makedirs(OUT, exist_ok=True)
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "cuerpo.blend"), compress=True)
with open(os.path.join(OUT, "inventario.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(report) + "\n")
    f.write(f"piel: {SKIN_FJ} (cabeza, manos y pies lisos; capa interna bajo las fibras) · línea alba: {LINEA_ALBA_FJ}\n")
print("LISTO")
