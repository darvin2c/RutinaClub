# Saca de Z-Anatomy (MuscularSystem100.fbx, CC BY-SA 4.0, Lluís Vinent Juanico y colaboradores; derivado de
# BodyParts3D) solo las mallas que BodyParts3D 4.0 no trae: recto abdominal y dorsal ancho. También exporta el
# pectoral mayor de Z-Anatomy, que build.py usa para encajar estas piezas en el marco de BodyParts3D.
#
#   blender -b --factory-startup --python za_extract.py -- <MuscularSystem100.fbx> <salida dir>

import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1 :]
FBX, OUT = argv[0], argv[1]
WANT = {
    "recto abdominal": ["Rectus abdominis muscle.l", "Rectus abdominis muscle.r"],
    "dorsal ancho": ["Latissimus dorsi muscle.l", "Latissimus dorsi muscle.r"],
    "ref pectoral": [
        f"{p}.{s}"
        for s in ("l", "r")
        for p in (
            "Sternocostal head of pectoralis major muscle",
            "Clavicular head of pectoralis major muscle",
            "(Abdominal part of pectoralis major muscle)",
        )
    ],
}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX)
# (no se borra nada: quitar los padres cambiaría la matriz de mundo de las piezas)
os.makedirs(OUT, exist_ok=True)
for out_name, names in WANT.items():
    # OBJ escrito a mano con coordenadas de mundo: las mallas del FBX cuelgan de padres con escala y las mitades
    # .l van en espejo (escala -1), así que se invierte el orden de sus caras para que las normales miren afuera
    path = os.path.join(OUT, out_name.replace(" ", "_") + ".obj")
    nv, n = 0, 0
    with open(path, "w", encoding="utf-8") as f:
        f.write("# Z-Anatomy (CC BY-SA 4.0), Lluís Vinent Juanico y colaboradores; coordenadas de mundo en metros\n")
        for name in names:
            o = bpy.data.objects[name]
            mw = o.matrix_world
            flip = mw.determinant() < 0
            f.write(f"o {name}\n")
            for v in o.data.vertices:
                c = mw @ v.co
                f.write(f"v {c.x:.6f} {c.y:.6f} {c.z:.6f}\n")
            for poly in o.data.polygons:
                idx = [nv + i + 1 for i in poly.vertices]
                f.write("f " + " ".join(map(str, idx[::-1] if flip else idx)) + "\n")
            nv += len(o.data.vertices)
    print("EXPORTADO", path, nv)
