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

CLAY = "#a9b1b6"  # gris azulado
RED = "#e8453c"  # músculo trabajado
STUDIOS = {
    # estilo lámina (MoveKit): blanco roto infinito, sombra de contacto
    "light": {"bg": "#eef0ef", "world": 0.3, "key": 300, "fill": 80, "rim": 260, "rimColor": "#eef3ff"},
    # estilo vitrina: fondo casi negro azulado, principal suave desde arriba y contraluz azul frío, pedestal oscuro
    "dark": {"bg": "#14161c", "world": 0.04, "key": 520, "fill": 30, "rim": 1400, "rimColor": "#5b7cff"},
}
SECONDARY = 0.5  # cuánto rojo llevan los secundarios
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
    gl2.inputs[1].default_value = 2.4  # principal
    L.new(sep.outputs["Red"], gl2.inputs[0])
    L.new(sec.outputs["Value"], gl2.inputs[2])  # secundarios: 0.5 × 1
    bsdf.inputs["Emission Color"].default_value = lin(RED)
    L.new(gl2.outputs["Value"], bsdf.inputs["Emission Strength"])

    # relieve fino como bump (superficie lisa satinada: sin estrías de fibra, que se ven como ruido)
    hgt = tex(ARGS["height"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.3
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
        s = 1 - 0.09 * math.exp(-(((zr - 0.6) / 0.05) ** 2)) + 0.05 * math.exp(-(((zr - 0.73) / 0.045) ** 2))
        k = 1 + (s - 1) * t
        ys = band_y.get(round(zr * 50))
        cy = sum(ys) / len(ys) if ys else 0.0
        deltas[v.index] = Vector((v.co.x * (k - 1), (v.co.y - cy) * (k - 1), 0))
    keys = body.data.shape_keys.key_blocks if body.data.shape_keys else []
    for i, d in deltas.items():
        vs[i].co += d
        for kb in keys:
            kb.data[i].co += d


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


athletic_proportions()
mods = body.modifiers
armature_mod = next((m for m in mods if m.type == "ARMATURE"), None)
egg = smooth_head()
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
lo, hi = ARGS["heightRangeMm"]
disp.mid_level = (0 - lo) / (hi - lo)
disp.strength = (hi - lo) / 1000 * EXAGGERATE
# el armature va al final: deforma la malla ya esculpida
if armature_mod:
    mods.move(list(mods).index(armature_mod), len(mods) - 1)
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
rim = area("contraluz", 2.5)


def set_studio(name):
    st = STUDIOS[name]
    bg.inputs["Color"].default_value = lin(st["bg"])
    bg.inputs["Strength"].default_value = st["world"]
    key.data.energy, key.data.color = st["key"], lin("#fff6ee")[:3]
    fill.data.energy, fill.data.color = st["fill"], lin("#f2f6ff")[:3]
    rim.data.energy, rim.data.color = st["rim"], lin(st["rimColor"])[:3]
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
    target = center.copy()
    dist = 4.0
    for _ in range(6):
        cam.location = target + d * dist
        aim(cam, target)
        bpy.context.view_layer.update()
        xs, ys = [], []
        for p in PTS:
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
    rim.location = center - flat * 3.6 + right * 1.4 + Vector((0, 0, 3.6))
    for l in (key, fill):
        aim(l, center)
    # el contraluz apunta a la espalda/hombros, no al piso: recorta la silueta sin manchar el pedestal
    aim(rim, center + Vector((0, 0, 0.35)))


os.makedirs(ARGS["out"], exist_ok=True)
for studio, view in [(s, v) for s in ARGS.get("studios", ["light"]) for v in ARGS["views"]]:
    set_studio(studio)
    frame_camera(view, view["width"], view["height"])
    base = os.path.join(ARGS["out"], view["name"] + ("" if studio == "light" else "-dark"))
    os.makedirs(base, exist_ok=True)
    fo.directory = os.path.join(base, "mascara")
    fo.file_name = "m_"
    frames = ARGS.get("stills") or list(range(1, ARGS["frames"] + 1))
    for f in frames:
        scene.frame_set(f)
        scene.render.filepath = os.path.join(base, f"{f:04d}.png")
        bpy.ops.render.render(write_still=True)
    print(f"LISTO {view['name']} {studio} {len(frames)} cuadros")
