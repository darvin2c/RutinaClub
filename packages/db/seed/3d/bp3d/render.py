# Renderiza UNA vista del cuerpo.blend que deja build.py. Un proceso por vista: así nunca hay dos renders ni la
# construcción en memoria a la vez.
#
#   blender -b <cuerpo.blend> --python render.py -- <vista> <estudio> <salida.png> [--highlight] [--samples N] [--debug]
#
#   vista: frente | tres-cuartos     estudio: claro | oscuro
#   --highlight  tiñe pectoral mayor (principal) y deltoides (secundario)
#   --debug      pinta la capa interna de azul, para ver qué es relleno y qué es músculo
#   --solo-piel  oculta los músculos

import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
VIEW, STUDIO, OUT = argv[0], argv[1], argv[2]
HIGHLIGHT = "--highlight" in argv
DEBUG = "--debug" in argv
SAMPLES = int(argv[argv.index("--samples") + 1]) if "--samples" in argv else 96
RES = int(argv[argv.index("--scale") + 1]) if "--scale" in argv else 100

CLAY, RED = "#9aa3a8", "#e8453c"
HL = {"pectoralis major": 1.0, "deltoid": 0.5}  # principal / secundario
STUDIOS = {
    "claro": {"bg": "#eef0ef", "world": 0.25, "key": 160, "fill": 45, "rim": 140, "rimColor": "#eef3ff"},
    "oscuro": {"bg": "#14161c", "world": 0.03, "key": 380, "fill": 25, "rim": 900, "rimColor": "#5b7cff"},
}
VIEWS = {"frente": (0, 0.08), "tres-cuartos": (-35, 0.12)}


def lin(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1.0)


scene = bpy.context.scene
st = STUDIOS[STUDIO]
dark = STUDIO == "oscuro"

# materiales: resaltado (teñido por mezcla hacia rojo + algo de emisión) y diagnóstico de la capa
for mat in bpy.data.materials:
    if not mat.name.startswith("resaltado_"):
        continue
    w = HL.get(mat.name[len("resaltado_") :], 0.0) if HIGHLIGHT else 0.0
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = [lin(CLAY)[i] * (1 - w) + lin(RED)[i] * w for i in range(3)] + [1]
    b.inputs["Roughness"].default_value = 0.55 - 0.12 * w
    b.inputs["Emission Color"].default_value = lin(RED)
    b.inputs["Emission Strength"].default_value = 0.9 * w
if "--solo-piel" in argv:  # diagnóstico: solo la piel / capa interna
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name not in ("piel", "suelo", "pedestal"):
            o.hide_render = True
if "--colores" in argv:  # diagnóstico: un color plano (emisión) por objeto, para saber qué malla es cada cosa
    import random

    random.seed(1)
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name not in ("suelo", "pedestal"):
            col = (random.random(), random.random(), random.random(), 1)
            m = bpy.data.materials.new("c_" + o.name)
            m.use_nodes = True
            nt = m.node_tree
            nt.nodes.clear()
            em = nt.nodes.new("ShaderNodeEmission")
            em.inputs["Color"].default_value = col
            outn = nt.nodes.new("ShaderNodeOutputMaterial")
            nt.links.new(em.outputs[0], outn.inputs[0])
            o.data.materials.clear()
            o.data.materials.append(m)
            print("COLOR", o.name, [round(c, 4) for c in col[:3]])
if DEBUG:
    bpy.data.materials["piel"].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = lin("#4a7bd8")

# fondo y luces del estudio
bg = scene.world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = lin(st["bg"])
bg.inputs["Strength"].default_value = st["world"]
key, fill = bpy.data.objects["principal"], bpy.data.objects["relleno"]
rim, rim2 = bpy.data.objects["contraluz"], bpy.data.objects["contraluz2"]
key.data.energy, fill.data.energy = st["key"], st["fill"]
for r, k in ((rim, 1.0), (rim2, 0.85)):
    r.data.energy = st["rim"] * k
    r.data.color = lin(st["rimColor"])[:3]
bpy.data.objects["pedestal"].hide_render = not dark
bpy.data.objects["suelo"].hide_render = dark
scene.render.film_transparent = not dark

# cámara y luces relativas a la vista
lo, hi = Vector(scene["lo"]), Vector(scene["hi"])
center = (lo + hi) / 2
fs = scene["front_sign"]
cam = scene.camera


def aim(o, t):
    o.rotation_euler = (t - o.location).to_track_quat("-Z", "Y").to_euler()


az, elev = VIEWS[VIEW]
a = math.radians(az)
d = Vector((math.sin(a) * -fs, math.cos(a) * fs, elev)).normalized()
H = hi.z - lo.z
dist = (H / 0.86) / 2 / math.tan(cam.data.angle_y / 2) + 0.15
cam.location = center + d * dist
aim(cam, center)
right = cam.matrix_world.to_quaternion() @ Vector((1, 0, 0))
flat = Vector((d.x, d.y, 0)).normalized()
key.location = center + flat * 3.2 - right * 2.6 + Vector((0, 0, 4.0))
fill.location = center + flat * 4.0 + right * 3.5 + Vector((0, 0, 1.2))
rim.location = center - flat * 2.6 + right * 2.2 + Vector((0, 0, 1.6))
rim2.location = center - flat * 2.6 - right * 2.2 + Vector((0, 0, 1.6))
for l in (key, fill):
    aim(l, center)
for l in (rim, rim2):
    aim(l, center + Vector((0, 0, 0.2)))

# Cycles con poca memoria: GPU OptiX, sin datos persistentes, teselas de 1024, denoiser OptiX
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.refresh_devices()
for dv in prefs.devices:
    dv.use = dv.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPTIX"
scene.cycles.use_auto_tile = True
scene.cycles.tile_size = 1024
scene.render.use_persistent_data = False
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x, scene.render.resolution_y = 1080, 1350
scene.render.resolution_percentage = RES
scene.render.image_settings.file_format = "PNG"

# composición: bloom leve del resaltado y fondo plano detrás del cuerpo
ng = bpy.data.node_groups.new("comp", "CompositorNodeTree")
scene.compositing_node_group = ng
ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
rl = ng.nodes.new("CompositorNodeRLayers")
glare = ng.nodes.new("CompositorNodeGlare")
glare.inputs["Type"].default_value = "Bloom"
glare.inputs["Threshold"].default_value = 1.0
glare.inputs["Strength"].default_value = 0.5
bgc = ng.nodes.new("CompositorNodeRGB")
bgc.outputs[0].default_value = lin(st["bg"])
over = ng.nodes.new("CompositorNodeAlphaOver")
gout = ng.nodes.new("NodeGroupOutput")
ng.links.new(rl.outputs["Image"], glare.inputs["Image"])
ng.links.new(bgc.outputs[0], over.inputs["Background"])
ng.links.new(glare.outputs["Image"], over.inputs["Foreground"])
ng.links.new(over.outputs["Image"], gout.inputs[0])

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDER", OUT)
