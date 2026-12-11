# Render de una demostración de easyGym en Blender (Cycles), estilo lámina de anatomía en estudio:
# écorché gris azulado (relieve muscular de tenset desplazado de verdad + fibras), músculo trabajado en rojo con brillo,
# equipo del mismo material y fondo blanco roto infinito con sombras de contacto.
#
# Uso (lo llama render.ts):
#   blender -b --factory-startup --python render.py -- <trabajo.json>
# El JSON trae: glb, mask, height, heightRangeMm, out (carpeta), views [{name, az, elev, width, height}],
# studios (["light", "dark"]), frames (cantidad), fps, samples, stills (cuadros sueltos, opcional) y
# hideEquipment (para revisar el cuerpo solo).

import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

ARGS = json.load(open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8"))

CLAY = ARGS.get("clay", "#a0a6a4")  # gris arcilla neutro (la figura de MoveKit mide ~#858d87 iluminada)
RED = "#e8453c"  # músculo trabajado
STUDIOS = {
    # estilo lámina (MoveKit): blanco roto infinito, sombra de contacto
    "light": {"bg": "#eef0ef", "world": 0.22, "key": 150, "fill": 35, "rim": 160, "rimColor": "#eef3ff"},
    # estilo vitrina: fondo casi negro azulado, principal suave desde arriba y contraluz azul frío, pedestal oscuro
    "dark": {"bg": "#14161c", "world": 0.04, "key": 700, "fill": 45, "rim": 2600, "rimColor": "#5b7cff"},
}
SECONDARY = 0.45  # cuánto rojo llevan los secundarios
EXAGGERATE = 2.2  # el relieve real (0-6 mm) se acentúa para la lectura tipo écorché


def lin(hex_color):
    """sRGB hex → RGBA lineal (los colores de los nodos son lineales)."""
    c = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (*[f(v) for v in c], 1.0)


# ---------- escena ----------

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=ARGS["glb"])

body = None
equipment = []
arm = None
for o in scene.objects:
    if o.type == "ARMATURE":
        arm = o
    elif o.type == "MESH":
        names = [s.material.name for s in o.material_slots if s.material]
        if any(n.startswith("arcilla") for n in names):
            body = o
        elif any(n.startswith("equipo") for n in names):
            equipment.append(o)
if body is None:
    raise SystemExit("no encontré el cuerpo (material arcilla) en el GLB")

# glTF parte los vértices en las costuras de UV: se sueldan, si no el relieve desplazado abre grietas (cuello, etc.)
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.object.mode_set(mode="OBJECT")

dims = body.dimensions
print(f"CUERPO {body.name} dims={tuple(round(d, 3) for d in dims)} vertices={len(body.data.vertices)} equipo={len(equipment)}")


# ---------- materiales ----------


def image(path, non_color=True):
    img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def principled(nt):
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return bsdf, out


def clay_material(name, roughness=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    bsdf, _ = principled(nt)
    bsdf.inputs["Base Color"].default_value = lin(CLAY)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Subsurface Weight"].default_value = 0.06
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.7, 0.6)
    bsdf.inputs["Subsurface Scale"].default_value = 0.006
    bsdf.inputs["Sheen Weight"].default_value = 0.15
    return m, nt, bsdf


def soft_mask(img, radius):
    """La máscara del atlas es binaria y en el render se ve como un parche de borde duro. Se multiplica por su
    propio desenfoque: dentro del músculo queda lleno y cae en degradado hacia el borde, sin derramarse fuera
    (fuera de la máscara sigue en 0, así que no pinta músculos vecinos ni otras islas del UV)."""
    import numpy as np

    if radius <= 0:
        return img
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)

    def box(a, r, axis):
        c = np.cumsum(np.pad(a, [(r + 1, r) if i == axis else (0, 0) for i in range(a.ndim)], mode="edge"), axis=axis)
        hi = np.take(c, range(2 * r + 1, c.shape[axis]), axis=axis)
        lo = np.take(c, range(0, c.shape[axis] - 2 * r - 1), axis=axis)
        return (hi - lo) / (2 * r + 1)

    for ch in (0, 1):
        a = px[:, :, ch]
        b = a
        for _ in range(3):  # tres cajas ≈ gaussiana
            b = box(box(b, radius // 2, 0), radius // 2, 1)
        # el desenfoque vale 0.5 en el borde: ×1.25 deja el interior lleno y un degradado de ~2 cm hacia el borde
        px[:, :, ch] = a * np.clip(b * 1.25, 0, 1)
    out = bpy.data.images.new("mascara_suave", w, h, alpha=True, float_buffer=True)
    out.colorspace_settings.name = "Non-Color"
    out.pixels.foreach_set(px.ravel())

    print(f"MASCARA suavizada r={radius}px")
    return out


def body_material():
    m, nt, bsdf = clay_material("ecorche")
    L = nt.links
    uv = nt.nodes.new("ShaderNodeUVMap")
    uv.uv_map = body.data.uv_layers[0].name

    def tex(path):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image(path)
        t.interpolation = "Cubic"
        L.new(uv.outputs["UV"], t.inputs["Vector"])
        return t

    mask = tex(ARGS["mask"])
    mask.image = soft_mask(mask.image, ARGS.get("maskSoft", 40))
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    L.new(mask.outputs["Color"], sep.inputs["Color"])
    # h = max(principal, secundario × SECONDARY)
    sec = nt.nodes.new("ShaderNodeMath")
    sec.operation = "MULTIPLY"
    sec.inputs[1].default_value = SECONDARY
    L.new(sep.outputs["Green"], sec.inputs[0])
    h = nt.nodes.new("ShaderNodeMath")
    h.operation = "MAXIMUM"
    L.new(sep.outputs["Red"], h.inputs[0])
    L.new(sec.outputs["Value"], h.inputs[1])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = lin(CLAY)
    mix.inputs["B"].default_value = lin(RED)
    L.new(h.outputs["Value"], mix.inputs["Factor"])
    L.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    rough = nt.nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.6
    rough.inputs["To Max"].default_value = 0.42
    L.new(h.outputs["Value"], rough.inputs["Value"])
    L.new(rough.outputs["Result"], bsdf.inputs["Roughness"])

    # brillo: el principal emite más (el compositor lo convierte en halo), los secundarios apenas
    gl2 = nt.nodes.new("ShaderNodeMath")
    gl2.operation = "MULTIPLY_ADD"
    gl2.inputs[1].default_value = ARGS.get("glow", 0.6)  # principal
    L.new(sep.outputs["Red"], gl2.inputs[0])
    sec2 = nt.nodes.new("ShaderNodeMath")
    sec2.operation = "MULTIPLY"
    sec2.inputs[1].default_value = 0.3
    L.new(sec.outputs["Value"], sec2.inputs[0])
    L.new(sec2.outputs["Value"], gl2.inputs[2])  # secundarios: casi sin brillo
    bsdf.inputs["Emission Color"].default_value = lin(RED)
    L.new(gl2.outputs["Value"], bsdf.inputs["Emission Strength"])

    # relieve fino como bump (superficie lisa satinada: sin estrías de fibra, que se ven como ruido)
    hgt = tex(ARGS["height"])
    bump = nt.nodes.new("ShaderNodeBump")
    relieve = nt.nodes.new("ShaderNodeAttribute")
    relieve.attribute_name = "relieve"
    bs = nt.nodes.new("ShaderNodeMath")
    bs.operation = "MULTIPLY"
    bs.inputs[1].default_value = 0.3
    L.new(relieve.outputs["Fac"], bs.inputs[0])
    L.new(bs.outputs["Value"], bump.inputs["Strength"])
    bump.inputs["Distance"].default_value = 0.004
    L.new(hgt.outputs["Color"], bump.inputs["Height"])
    L.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # pase de máscara (AOV) para teñir con la marca en la app
    aov = nt.nodes.new("ShaderNodeOutputAOV")
    aov.aov_name = "mascara"
    L.new(h.outputs["Value"], aov.inputs["Value"])
    return m


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


assign(body, body_material())
eq_mat, _, _ = clay_material("equipo", roughness=0.5)
for o in equipment:
    assign(o, eq_mat)
    if ARGS.get("hideEquipment"):
        o.hide_render = True
if ARGS.get("hideEquipment"):
    equipment = []


def same_dims(o, dims, tol=0.002):
    return all(abs(a - b) < tol for a, b in zip(sorted(o.dimensions), sorted(dims)))


# piezas que se ocultan por medidas (p. ej. los collarines de la mancuerna de tenset, que dejan el mango más corto
# que un puño y hacen que meñique e índice los rocen)
for o in list(equipment):
    if any(same_dims(o, d) for d in ARGS.get("hidePieces", [])):
        o.hide_render = True
        equipment.remove(o)
        print(f"OCULTA {o.name} {tuple(round(x, 3) for x in o.dimensions)}")


# ---------- forma: cabeza lisa, subdivisión y relieve desplazado ----------

def weights(names):
    """Suma de pesos de los grupos de vértices dados, por vértice."""
    idx = {body.vertex_groups[n].index for n in names if n in body.vertex_groups}
    w = [0.0] * len(body.data.vertices)
    for v in body.data.vertices:
        for g in v.groups:
            if g.group in idx:
                w[v.index] += g.weight
    return w


def athletic_proportions():
    """V de atleta en la pose de reposo: cintura más estrecha y pecho/dorsales más anchos, solo en el torso (por peso
    de la columna, así los brazos no se tocan). Se mueve también cada shape key (guardan posiciones absolutas)."""
    vs = body.data.vertices
    torso = weights(["spine01", "spine02", "spine03", "spine04", "spine05"])
    zs = [v.co.z for v in vs]
    z0, H = min(zs), max(zs) - min(zs)
    band_y = {}
    for v in vs:
        if torso[v.index] > 0.5:
            b = round((v.co.z - z0) / H * 50)
            band_y.setdefault(b, []).append(v.co.y)
    deltas = {}
    for v in vs:
        t = min(1.0, torso[v.index])
        if t <= 0:
            continue
        zr = (v.co.z - z0) / H
        s = 1 - 0.08 * math.exp(-(((zr - 0.6) / 0.05) ** 2))
        k = 1 + (s - 1) * t
        ys = band_y.get(round(zr * 50))
        cy = sum(ys) / len(ys) if ys else 0.0
        deltas[v.index] = Vector((v.co.x * (k - 1), (v.co.y - cy) * (k - 1), 0))
    move(deltas)


def move(deltas):
    """Mueve vértices en reposo, y en cada shape key (guardan posiciones absolutas)."""
    vs = body.data.vertices
    keys = body.data.shape_keys.key_blocks if body.data.shape_keys else []
    for i, d in deltas.items():
        vs[i].co += d
        for kb in keys:
            kb.data[i].co += d


def axis_center(idx, z, ws, band=0.01):
    """Centro (x, y) de los vértices `idx` cercanos a la altura z."""
    vs = body.data.vertices
    near = [vs[i].co for i in idx if abs(vs[i].co.z - z) < band]
    if not near:
        return None
    return Vector((sum(p.x for p in near) / len(near), sum(p.y for p in near) / len(near), z))


def sculpt():
    """Retoques de proporción sobre la malla en reposo: cuello más grueso y corto, trapecios que unan cuello y
    hombros, y gemelos con volumen (sobre todo hacia atrás). El frente del cuerpo es -Y."""
    vs = body.data.vertices
    neck = weights(["neck01", "neck02", "neck03"])
    head = weights(["head"])
    deltas = {}

    def add(i, d):
        deltas[i] = deltas.get(i, Vector()) + d

    # cuello: engrosar alrededor de su eje y bajar la cabeza ~2.5 cm (el cuello se comprime)
    nidx = [v.index for v in vs if neck[v.index] > 0.3]
    nz = [vs[i].co.z for i in nidx]
    zb, zt = min(nz), max(nz)
    for v in vs:
        w = min(1.0, neck[v.index])
        if w > 0:
            c = axis_center(nidx, v.co.z, None, 0.015)
            if c:
                r = v.co - c
                r.z = 0
                add(v.index, r * 0.2 * w)
        t = (v.co.z - zb) / max(1e-6, zt - zb)
        if t > 0 and (neck[v.index] > 0 or head[v.index] > 0):
            k = min(1.0, t)
            add(v.index, Vector((0, 0, -0.025 * k * k * (3 - 2 * k))))

    # trapecio: loma entre la base del cuello y el acromion, más marcada por detrás
    shoulder_z = zb - 0.01
    for v in vs:
        ax = abs(v.co.x)
        if 0.03 < ax < 0.2 and v.normal.z > 0.2:
            g = math.exp(-(((ax - 0.085) / 0.05) ** 2)) * math.exp(-(((v.co.z - shoulder_z) / 0.05) ** 2))
            back = 1.0 if v.co.y > 0.02 else 0.55
            add(v.index, Vector((0, 0.004 * back * g, 0.022 * back * g)))

    # gemelos: volumen en el tercio alto de la pierna, sobre todo atrás
    for side in ("L", "R"):
        legw = weights([f"lowerleg01_{side}", f"lowerleg02_{side}"])
        lidx = [v.index for v in vs if legw[v.index] > 0.5]
        if not lidx:
            continue
        lz = [vs[i].co.z for i in lidx]
        z0, z1 = min(lz), max(lz)
        for i in lidx:
            v = vs[i]
            t = (v.co.z - z0) / (z1 - z0)
            bump = math.exp(-(((t - 0.68) / 0.18) ** 2))
            c = axis_center(lidx, v.co.z, None, 0.012)
            if not c:
                continue
            r = v.co - c
            r.z = 0
            rl = r.length or 1
            back = max(0.0, r.y / rl)
            add(i, r * bump * (0.06 + 0.22 * back) * min(1.0, legw[i]))
    move(deltas)


def smooth_head():
    """Cabeza ovalada lisa, sin rostro: los vértices de la cabeza se proyectan sobre un elipsoide ajustado a ella
    (Shrinkwrap pesado por el grupo 'head', así el cuello hace la transición)."""
    hw = weights(["head"])
    pts = [v.co for v in body.data.vertices if hw[v.index] > 0.9]
    if not pts:
        return None
    lo_ = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi_ = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (lo_ + hi_) / 2
    size = hi_ - lo_
    # sin orejas ni nariz: más angosto que la caja, centrado un poco hacia atrás (el frente es -Y)
    radii = Vector((size.x * 0.45, size.y * 0.5, size.z * 0.43))
    c.y += size.y * 0.04
    c.z += size.z * 0.02
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=1, location=body.matrix_world @ c)
    egg = bpy.context.active_object
    egg.name = "cabeza_ovalada"
    egg.scale = radii
    egg.hide_render = True
    egg.hide_viewport = True
    return egg


def faceless_head():
    """Cabeza de maniquí sin rostro, horneada una sola vez en la malla en reposo (y en cada shape key):
    1) una copia del cuerpo se remalla en vóxeles y se suaviza fuerte: el molde (cráneo, mandíbula y cuello, sin nariz,
       labios, párpados ni orejas);
    2) se borra la geometría que queda por dentro del molde (bolsa de la boca, cuencas de los ojos) y se tapan huecos;
    3) cada vértice de la cabeza se lleva al molde según su peso del grupo "head" (el cuello hace la transición) y se
       relaja sobre él para que los rellenos no queden arrugados."""
    from mathutils.bvhtree import BVHTree

    tmp = bpy.data.objects.new("cabeza_molde", body.data.copy())
    scene.collection.objects.link(tmp)
    tmp.shape_key_clear()
    rm = tmp.modifiers.new("vox", "REMESH")
    rm.mode = "VOXEL"
    rm.voxel_size = ARGS.get("headVoxel", 0.009)
    sm = tmp.modifiers.new("lisa", "SMOOTH")
    sm.factor = 1.0
    sm.iterations = ARGS.get("headSmooth", 40)
    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(tmp.evaluated_get(dg), dg)
    bpy.data.objects.remove(tmp)

    def edit(fn):
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = body
        body.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        fn()
        bpy.ops.object.mode_set(mode="OBJECT")

    hw = weights(["head"])
    vs = body.data.vertices
    deep = 0
    for f in body.data.polygons:
        f.select = False
    for e in body.data.edges:
        e.select = False
    for v in vs:
        v.select = False
        if hw[v.index] > 0.8:
            hit, nrm, _, dist = tree.find_nearest(v.co)
            if hit is not None and (v.co - hit).dot(nrm) < -ARGS.get("headDeep", 0.005):
                v.select = True
                deep += 1

    edit(lambda: bpy.ops.mesh.delete(type="VERT"))

    # tapar ojos y boca con triángulos subdivididos: así el relleno tiene vértices propios que se relajan sobre el molde
    # (un relleno solo de borde corta la curva de la cara y deja una línea)
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(body.data)
    holes = [e for e in bm.edges if e.is_boundary]
    filled = bmesh.ops.holes_fill(bm, edges=holes, sides=0)["faces"]
    tri = bmesh.ops.triangulate(bm, faces=filled, quad_method="BEAUTY", ngon_method="BEAUTY")["faces"]
    edges = list({e for f in tri for e in f.edges})
    bmesh.ops.subdivide_edges(bm, edges=edges, cuts=2, use_grid_fill=True)
    bmesh.ops.beautify_fill(bm, faces=[f for f in bm.faces if f.select] or [], edges=[])
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()

    hw = weights(["head"])
    nw = weights(["neck03"])
    vs = body.data.vertices
    pos = {}
    wt = {}
    for v in vs:
        w = min(1.0, hw[v.index] + 0.5 * nw[v.index])
        if w <= 0.02:
            continue
        hit = tree.find_nearest(v.co)[0]
        if hit is None:
            continue
        wt[v.index] = w * w * (3 - 2 * w)
        pos[v.index] = v.co + (hit - v.co) * wt[v.index]
    nb = {i: [] for i in pos}
    for e in body.data.edges:
        a, b = e.vertices
        if a in nb and b in nb:
            nb[a].append(b)
            nb[b].append(a)
    for _ in range(ARGS.get("headRelax", 25)):
        new = {}
        for i, p in pos.items():
            if wt[i] < 0.9 or not nb[i]:
                new[i] = p
                continue
            avg = sum((pos[j] for j in nb[i]), Vector()) / len(nb[i])
            hit = tree.find_nearest(p * 0.3 + avg * 0.7)[0]
            new[i] = hit if hit is not None else p
        pos = new
    move({i: p - vs[i].co for i, p in pos.items()})
    # sin relieve muscular en la cabeza (el mapa trae rasgos de la cara) y que el cuello lo recupere de a poco
    g = body.vertex_groups.new(name="relieve")
    attr = body.data.color_attributes.new("relieve", "FLOAT_COLOR", "POINT")
    for v in vs:
        k = 1.0 - min(1.0, hw[v.index] + 0.6 * nw[v.index])
        attr.data[v.index].color = (k, k, k, 1.0)
        if k > 0:
            g.add([v.index], k, "REPLACE")
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(body.data)
    open_edges = [e for e in bm.edges if not e.is_manifold and hw[e.verts[0].index] > 0.5]
    wire = [e for e in bm.edges if e.is_wire and hw[e.verts[0].index] > 0.5]
    print(f"CABEZA bordes abiertos={len(open_edges)} sueltos={len(wire)} " + str([len(e.link_faces) for e in open_edges[:20]]))
    bm.free()
    print(f"CABEZA {deep} vertices interiores borrados, {len(pos)} llevados a la cabeza lisa")


athletic_proportions()
sculpt()
if ARGS.get("shapeKeysOff") and body.data.shape_keys:
    body.data.shape_keys.use_relative = True
    for kb in body.data.shape_keys.key_blocks[1:]:
        kb.mute = True
mods = body.modifiers
armature_mod = next((m for m in mods if m.type == "ARMATURE"), None)
egg = smooth_head() if ARGS.get("head") == "egg" else None
if not egg:
    faceless_head()
if egg:
    sw = mods.new("cabeza_lisa", "SHRINKWRAP")
    sw.target = egg
    sw.wrap_method = "NEAREST_SURFACEPOINT"
    sw.vertex_group = "head"
    sm = mods.new("cabeza_suave", "SMOOTH")
    sm.factor = 0.6
    sm.iterations = 6
    sm.vertex_group = "head"
sub = mods.new("subdivision", "SUBSURF")
sub.levels = 1
sub.render_levels = 2
tex = bpy.data.textures.new("relieve", "IMAGE")
tex.image = image(ARGS["height"])
tex.extension = "EXTEND"
disp = mods.new("relieve", "DISPLACE")
disp.texture = tex
disp.texture_coords = "UV"
disp.uv_layer = body.data.uv_layers[0].name
disp.direction = "NORMAL"
if "relieve" in body.vertex_groups:
    disp.vertex_group = "relieve"
lo, hi = ARGS["heightRangeMm"]
disp.mid_level = (0 - lo) / (hi - lo)
disp.strength = (hi - lo) / 1000 * ARGS.get("exaggerate", EXAGGERATE)
# orden: cabeza (reposo) → armature → suavizado correctivo (quita las arrugas que el skinning lineal deja en
# hombro y pecho al bajar los brazos) → subdivisión → relieve (desplazado ya sobre la pose)
if armature_mod:
    i = list(mods).index(armature_mod)
    mods.move(i, len([m for m in mods if m.type in ("SHRINKWRAP", "SMOOTH", "LAPLACIANSMOOTH")]))
    cs = mods.new("correctivo", "CORRECTIVE_SMOOTH")
    cs.smooth_type = "LENGTH_WEIGHTED"
    cs.iterations = ARGS.get("corrective", 12)
    cs.factor = 0.5
    cs.rest_source = "ORCO"
    cs.use_only_smooth = False
    mods.move(len(mods) - 1, list(mods).index(armature_mod) + 1)
    armature_mod.use_deform_preserve_volume = bool(ARGS.get("dqs", False))
    if ARGS.get("noCorrective"):
        cs.show_render = cs.show_viewport = False
if ARGS.get("noDisplace"):
    disp.show_render = disp.show_viewport = False


def finger_contact():
    """Dedos que no entran en lo que agarran: cada mano lleva un Shrinkwrap "fuera de la superficie" contra la pieza
    de equipo más cercana a su palma en el cuadro 1 (barra, mango), solo en las falanges, después del esqueleto y
    antes de la subdivisión. Sin esto, la punta de algún dedo se hunde unos mm en la barra al bloquear arriba."""
    from mathutils.bvhtree import BVHTree

    if not equipment or not armature_mod:
        return
    scene.frame_set(1)
    dg = bpy.context.evaluated_depsgraph_get()
    trees = []
    for o in equipment:
        e = o.evaluated_get(dg)
        trees.append(BVHTree.FromPolygons([e.matrix_world @ v.co for v in e.data.vertices], [p.vertices for p in e.data.polygons]))
    for side in "LR":
        palm = arm.matrix_world @ arm.pose.bones[f"finger3-1_{side}"].head
        best = min(((t.find_nearest(palm, 0.15), k) for k, t in enumerate(trees)), key=lambda x: x[0][3] if x[0][0] is not None else 9)
        if best[0][0] is None:
            continue
        target = equipment[best[1]]
        w = weights([f"finger{f}-{k}_{side}" for f in range(1, 6) for k in (2, 3)])
        g = body.vertex_groups.new(name=f"contacto_{side}")
        for i, x in enumerate(w):
            if x > 0.05:
                g.add([i], min(1.0, x), "REPLACE")
        sw = mods.new(f"contacto_{side}", "SHRINKWRAP")
        sw.target = target
        sw.wrap_method = "NEAREST_SURFACEPOINT"
        sw.wrap_mode = "OUTSIDE_SURFACE"
        sw.offset = 0.0008
        sw.vertex_group = g.name
        mods.move(len(mods) - 1, list(mods).index(mods["subdivision"]))
        print(f"CONTACTO {side} contra {target.name} {tuple(round(x, 3) for x in target.dimensions)} a {best[0][3] * 1000:.0f} mm")


if not ARGS.get("noContact"):
    finger_contact()
print("MODIFICADORES", [m.name for m in mods])


# ---------- tiempo ----------

scene.render.fps = ARGS["fps"]
scene.frame_start = 1
scene.frame_end = ARGS["frames"]


# ---------- piso, fondo y luces ----------

dg = bpy.context.evaluated_depsgraph_get()


def world_points(step=4):
    pts = []
    for f in range(1, ARGS["frames"] + 1, step):
        scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        for o in [body, *equipment]:
            ev = o.evaluated_get(dg)
            for c in ev.bound_box:
                pts.append(ev.matrix_world @ Vector(c))
    scene.frame_set(1)
    return pts


PTS = world_points()
floor_z = min(p.z for p in PTS)
center = sum(PTS, Vector()) / len(PTS)

bpy.ops.mesh.primitive_plane_add(size=60, location=(center.x, center.y, floor_z))
floor = bpy.context.active_object
floor.name = "piso"
floor.is_shadow_catcher = True

# pedestal del estudio oscuro: disco bajo, mate, apenas más claro que el fondo
radius = max(max(abs(p.x - center.x) for p in PTS), max(abs(p.y - center.y) for p in PTS)) * 1.15 + 0.15
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=radius, depth=0.06, location=(center.x, center.y, floor_z - 0.03))
pedestal = bpy.context.active_object
pedestal.name = "pedestal"
pm = bpy.data.materials.new("pedestal")
pm.use_nodes = True
pb = pm.node_tree.nodes["Principled BSDF"]
pb.inputs["Base Color"].default_value = lin("#1b1e26")
pb.inputs["Roughness"].default_value = 0.7
pedestal.data.materials.append(pm)
bpy.ops.object.shade_smooth()

world = bpy.data.worlds.new("estudio")
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
scene.world = world


def area(name, size):
    d = bpy.data.lights.new(name, "AREA")
    d.size = size
    o = bpy.data.objects.new(name, d)
    scene.collection.objects.link(o)
    return o


key = area("principal", 3.5)
fill = area("relleno", 5.0)
rim = area("contraluz", 1.6)
rim2 = area("contraluz2", 1.6)


def set_studio(name):
    st = STUDIOS[name]
    bg.inputs["Color"].default_value = lin(st["bg"])
    bg.inputs["Strength"].default_value = st["world"]
    key.data.energy, key.data.color = st["key"], lin("#fff6ee")[:3]
    fill.data.energy, fill.data.color = st["fill"], lin("#f2f6ff")[:3]
    rim.data.energy, rim.data.color = st["rim"], lin(st["rimColor"])[:3]
    # dos contraluces detrás, uno a cada lado: recortan toda la silueta (hombros, brazos, piernas)
    rim2.data.energy, rim2.data.color = st["rim"] * 0.85, lin(st["rimColor"])[:3]
    dark = name == "dark"
    pedestal.hide_render = not dark
    floor.hide_render = dark
    # en el oscuro se ve el fondo real (mundo); en el claro, el piso atrapa sombras y el compositor pone el blanco
    scene.render.film_transparent = not dark
    bgc.outputs[0].default_value = lin(st["bg"])


def aim(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()


# ---------- cámara y render ----------

cam_data = bpy.data.cameras.new("camara")
cam_data.lens = 50
cam = bpy.data.objects.new("camara", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.refresh_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.samples = ARGS["samples"]
scene.render.use_persistent_data = True
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPTIX"
scene.cycles.max_bounces = 6
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"

vl = scene.view_layers[0]
aov = vl.aovs.add()
aov.name = "mascara"
aov.type = "VALUE"

# compositor: halo del rojo (bloom), fondo de estudio por detrás y máscara aparte
ng = bpy.data.node_groups.new("easygym", "CompositorNodeTree")
scene.compositing_node_group = ng
ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
rl = ng.nodes.new("CompositorNodeRLayers")
glare = ng.nodes.new("CompositorNodeGlare")
glare.inputs["Type"].default_value = "Bloom"
glare.inputs["Threshold"].default_value = 1.0
glare.inputs["Strength"].default_value = 0.6
glare.inputs["Size"].default_value = 0.5
bgc = ng.nodes.new("CompositorNodeRGB")
bgc.outputs[0].default_value = lin(STUDIOS["light"]["bg"])
over = ng.nodes.new("CompositorNodeAlphaOver")
gout = ng.nodes.new("NodeGroupOutput")
ng.links.new(rl.outputs["Image"], glare.inputs["Image"])
ng.links.new(bgc.outputs[0], over.inputs["Background"])
ng.links.new(glare.outputs["Image"], over.inputs["Foreground"])
ng.links.new(over.outputs["Image"], gout.inputs[0])
fo = ng.nodes.new("CompositorNodeOutputFile")
fo.format.media_type = "IMAGE"
fo.format.file_format = "PNG"
fo.format.color_mode = "BW"
fo.file_output_items.new("FLOAT", "mascara")
ng.links.new(rl.outputs["mascara"], fo.inputs["mascara"])


def frame_camera(view, w, h):
    """Cámara a azimut/elevación (convención de three.js: az 0 = de frente) que encuadra todo el bucle."""
    a = math.radians(view["az"])
    d = Vector((math.sin(a), -math.cos(a), view["elev"])).normalized()
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    pts = PTS
    if view.get("focus"):
        # primer plano de un hueso (p. ej. la mano): cubo de lado 2r alrededor de su cabeza en el cuadro pedido
        scene.frame_set(view.get("frame", 1))
        b = arm.pose.bones[view["focus"]]
        c = arm.matrix_world @ b.head
        r = view.get("radius", 0.12)
        pts = [c + Vector((x, y, z)) for x in (-r, r) for y in (-r, r) for z in (-r, r)]
    elif view.get("band"):
        # primer plano: solo los vértices del cuerpo entre dos alturas (fracción de la estatura)
        ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        ws = [ev.matrix_world @ v.co for i, v in enumerate(ev.data.vertices) if i % 7 == 0]
        z0 = min(q.z for q in ws)
        H = max(q.z for q in ws) - z0
        b0, b1 = view["band"]
        pts = [q for q in ws if z0 + b0 * H <= q.z <= z0 + b1 * H]
    target = sum(pts, Vector()) / len(pts)
    dist = 4.0
    for _ in range(6):
        cam.location = target + d * dist
        aim(cam, target)
        bpy.context.view_layer.update()
        xs, ys = [], []
        for p in pts:
            v = world_to_camera_view(scene, cam, p)
            xs.append(v.x)
            ys.append(v.y)
        # márgenes: 8 % a los lados, 10 % arriba, 12 % abajo (aire para la sombra)
        cx = (min(xs) + max(xs)) / 2
        cy = (min(ys) + max(ys)) / 2
        right = cam.matrix_world.to_quaternion() @ Vector((1, 0, 0))
        up = cam.matrix_world.to_quaternion() @ Vector((0, 1, 0))
        fov_w = 2 * dist * math.tan(cam_data.angle_x / 2) if w >= h else 2 * dist * math.tan(cam_data.angle_y / 2) * w / h
        fov_h = fov_w * h / w
        target = target + right * (cx - 0.5) * fov_w + up * (cy - 0.51) * fov_h
        span = max((max(xs) - min(xs)) / 0.84, (max(ys) - min(ys)) / 0.78)
        dist *= span
    cam.location = target + d * dist
    aim(cam, target)
    # luces relativas a la cámara: principal arriba-izquierda, relleno a la derecha bajo, contraluz detrás
    right = cam.matrix_world.to_quaternion() @ Vector((1, 0, 0))
    flat = Vector((d.x, d.y, 0)).normalized()
    key.location = center + flat * 3.2 - right * 2.6 + Vector((0, 0, 4.0))
    fill.location = center + flat * 4.0 + right * 3.5 + Vector((0, 0, 1.2))
    rim.location = center - flat * 2.6 + right * 2.2 + Vector((0, 0, 1.6))
    rim2.location = center - flat * 2.6 - right * 2.2 + Vector((0, 0, 1.6))
    for l in (key, fill):
        aim(l, center)
    # el contraluz apunta a la espalda/hombros, no al piso: recorta la silueta sin manchar el pedestal
    aim(rim, center + Vector((0, 0, 0.2)))
    aim(rim2, center + Vector((0, 0, 0.2)))


os.makedirs(ARGS["out"], exist_ok=True)
import time


def check():
    """Revisión numérica de cada cuadro (sin render): manos o pies dentro del equipo, pies que flotan o se hunden,
    rodillas hacia adentro y codos imposibles. Escribe check.json en la carpeta de salida."""
    from mathutils.bvhtree import BVHTree

    hand = {s: [i for i, w in enumerate(weights([f"wrist_{s}"] + [f"finger{f}-{k}_{s}" for f in range(1, 6) for k in (1, 2, 3)] + [f"metacarpal{m}_{s}" for m in range(1, 5)])) if w > 0.5] for s in "LR"}
    # falanges medias y distales: si estas entran en la barra se ve; la almohadilla del nudillo queda dentro del puño
    tips = {s: [i for i, w in enumerate(weights([f"finger{f}-{k}_{s}" for f in range(1, 6) for k in (2, 3)])) if w > 0.5] for s in "LR"}
    foot = {s: [i for i, w in enumerate(weights([f"foot_{s}", f"toe1-1_{s}"])) if w > 0.5] for s in "LR"}
    skin = [i for i, w in enumerate(weights([g.name for g in body.vertex_groups if not g.name.startswith(("wrist", "finger", "metacarpal"))])) if w > 0.5]
    for m in body.modifiers:
        if m.type in ("SUBSURF", "DISPLACE"):
            m.show_viewport = False
    rows = []
    P = lambda name: arm.matrix_world @ arm.pose.bones[name].head
    for f in (ARGS.get("checkFrames") or range(1, ARGS["frames"] + 1)):
        scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        ev = body.evaluated_get(dg)
        co = [body.matrix_world @ v.co for v in ev.data.vertices]
        eq = []
        for o in equipment:
            e = o.evaluated_get(dg)
            eq.append(BVHTree.FromPolygons([e.matrix_world @ v.co for v in e.data.vertices], [p.vertices for p in e.data.polygons]))

        half = [min(o.dimensions) / 2 for o in equipment]

        def inside(idx, tag=""):
            worst, who = 0.0, None
            for i in idx:
                for k, t in enumerate(eq):
                    hit, nrm, _, d = t.find_nearest(co[i], 0.05)
                    # más hondo que media pieza no puede estar dentro: es la normal de un borde abierto (mango sin tapa)
                    if hit is not None and (co[i] - hit).dot(nrm) < 0 and worst < d < half[k]:
                        worst, who = d, (i, k)
            if who and ARGS.get("checkVerbose"):
                i, k = who
                v = ev.data.vertices[i] if i < len(ev.data.vertices) else None
                gs = sorted(((body.vertex_groups[g.group].name, round(g.weight, 2)) for g in body.data.vertices[i].groups), key=lambda x: -x[1])[:3]
                print(f"CHEQUEO detalle {tag} vertice {i} grupos {gs} pieza {equipment[k].name} dims {tuple(round(x, 3) for x in equipment[k].dimensions)} prof {worst * 1000:.1f} mm")
            return worst * 1000

        def gap(idx):
            best = 1e9
            for i in idx[::3]:
                for t in eq:
                    hit = t.find_nearest(co[i], 0.2)
                    if hit[0] is not None:
                        best = min(best, hit[3])
            return best * 1000

        row = {"f": f}
        for s in "LR":
            row[f"mano{s}_dentro_mm"] = round(inside(hand[s], "mano" + s), 1)
            row[f"dedos{s}_dentro_mm"] = round(inside(tips[s], "dedos" + s), 1)
            row[f"mano{s}_hueco_mm"] = round(gap(hand[s]), 1)
            row[f"pie{s}_piso_mm"] = round((min(co[i].z for i in foot[s]) - floor_z) * 1000, 1)
            row[f"pie{s}_dentro_mm"] = round(inside(foot[s]), 1)
            ua = P(f"lowerarm01_{s}") - P(f"upperarm01_{s}")
            fa = P(f"wrist_{s}") - P(f"lowerarm01_{s}")
            row[f"codo{s}_grados"] = round(math.degrees(ua.angle(fa)), 1)
            knee, ankle, hip = P(f"lowerleg01_{s}"), P(f"foot_{s}"), P(f"upperleg01_{s}")
            # valgo: la rodilla cae hacia la línea media respecto de la línea cadera-tobillo (en el plano frontal)
            mid = (hip.x + ankle.x) / 2
            out = 1 if ankle.x > 0 else -1
            row[f"rodilla{s}_afuera_mm"] = round((knee.x - mid) * out * 1000, 1)
        rows.append(row)
    json.dump(rows, open(os.path.join(ARGS["out"], "check.json"), "w"), indent=0)
    keys = [k for k in rows[0] if k != "f"]
    for k in keys:
        vals = [r[k] for r in rows]
        print(f"CHEQUEO {k}: min {min(vals)} max {max(vals)}")


if ARGS.get("check"):
    check()
    raise SystemExit(0)

per_frame = []
for studio, view in [(s, v) for s in ARGS.get("studios", ["light"]) for v in ARGS["views"]]:
    set_studio(studio)
    frame_camera(view, view["width"], view["height"])
    base = os.path.join(ARGS["out"], view["name"] + ("" if studio == "light" else "-dark"))
    os.makedirs(base, exist_ok=True)
    fo.directory = os.path.join(base, "mascara")
    frames = ARGS.get("stills") or list(range(1, ARGS["frames"] + 1))
    for f in frames:
        png = os.path.join(base, f"{f:04d}.png")
        # reanudar: un cuadro con su PNG y su máscara ya escritos no se repite (render.ts borra cuadros/ si cambió
        # algo que los invalide: ver firma.json)
        if ARGS.get("resume") and all(
            os.path.exists(p) and os.path.getsize(p) > 0 for p in (png, os.path.join(fo.directory, f"m_{f:04d}_mascara.png"))
        ):
            continue
        scene.frame_set(f)
        fo.file_name = f"m_{f:04d}_"
        scene.render.filepath = png
        t0 = time.perf_counter()
        bpy.ops.render.render(write_still=True)
        per_frame.append(time.perf_counter() - t0)
    print(f"LISTO {view['name']} {studio} {len(frames)} cuadros")
if ARGS.get("timings"):
    json.dump({"samples": ARGS["samples"], "perFrame": per_frame}, open(ARGS["timings"], "w"))
