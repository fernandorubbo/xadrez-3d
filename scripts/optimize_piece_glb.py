"""
Optimize a SAM-3D reconstructed .glb chess piece for lightweight browser rendering (even without a GPU).

Usage:
  blender --background --python scripts/optimize_piece_glb.py -- \
    --in raw_mesh.glb --out public/themes/harry-potter/models/w_king.glb \
    --target-tris 4500 --tex-size 512 --yaw-deg 0
"""
import argparse
import math
import os
import sys
import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="inp", required=True)
    p.add_argument("--out", dest="out", required=True)
    p.add_argument("--target-tris", type=int, default=4500)
    p.add_argument("--tex-size", type=int, default=1024)
    p.add_argument("--jpeg-quality", type=int, default=88)
    p.add_argument("--yaw-deg", type=float, default=0.0)
    return p.parse_args(argv)


def tri_count(obj):
    deps = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(deps)
    mesh = ev.to_mesh()
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    ev.to_mesh_clear()
    return n


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)

    bpy.ops.import_scene.gltf(filepath=args.inp)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh found in {args.inp}")

    # Apply transforms and join all meshes cleanly
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = "ChessPiece"

    # Unparent if nested under an empty
    if obj.parent:
        mat = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = mat
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Optional yaw alignment around Blender Z-up
    if abs(args.yaw_deg) > 0.01:
        obj.rotation_euler[2] += math.radians(args.yaw_deg)
        bpy.ops.object.transform_apply(rotation=True)

    # Compute world-space vertex bounds; center X/Y using bottom 12% pedestal so weapons don't offset the base
    verts = [v.co.copy() for v in obj.data.vertices]
    zs = [v.z for v in verts]
    min_z, max_z = min(zs), max(zs)
    height = max(1e-4, max_z - min_z)

    base_verts = [v for v in verts if v.z <= min_z + height * 0.12]
    if len(base_verts) < 10:
        base_verts = verts
    cx = (min(v.x for v in base_verts) + max(v.x for v in base_verts)) * 0.5
    cy = (min(v.y for v in base_verts) + max(v.y for v in base_verts)) * 0.5

    # Shift to origin & normalize total height to 1.0 unit
    scale = 1.0 / height
    for v in obj.data.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - min_z) * scale
    obj.data.update()

    # Weld split glTF UV-seam vertices and ensure consistent outward normals before decimation
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Clamp extreme roughness/metallic so baked textures read vividly without an HDRI
    for mat in obj.data.materials:
        if not mat or not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                if not node.inputs["Metallic"].is_linked:
                    node.inputs["Metallic"].default_value = min(0.25, node.inputs["Metallic"].default_value)
                if not node.inputs["Roughness"].is_linked:
                    node.inputs["Roughness"].default_value = max(0.45, node.inputs["Roughness"].default_value)

    # Decimate while respecting UV island seams (delimit={"UV"}) and keeping at least 13% of
    # raw triangles so dense multi-island meshes (like Hagrid's coat) don't stretch into dark gutters.
    before_tris = tri_count(obj)
    effective_target = max(args.target_tris, int(before_tris * 0.13))
    if before_tris > effective_target:
        ratio = max(0.02, min(0.95, effective_target / float(before_tris)))
        mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.delimit = {"UV"}
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)

    obj.data.validate(verbose=False)
    bpy.ops.object.shade_smooth()
    after_tris = tri_count(obj)

    # Downscale embedded textures for fast loading & low VRAM
    for img in bpy.data.images:
        if img.size[0] > 0 and img.size[1] > 0:
            w, h = img.size[0], img.size[1]
            if max(w, h) > args.tex_size:
                if w >= h:
                    nw, nh = args.tex_size, max(64, int(h * args.tex_size / w))
                else:
                    nh, nw = args.tex_size, max(64, int(w * args.tex_size / h))
                img.scale(nw, nh)
                img.pack()

    # Remove leftover empties/lights/cameras
    for o in list(bpy.context.scene.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    export_kwargs = dict(
        filepath=args.out,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    try:
        bpy.ops.export_scene.gltf(export_image_format="JPEG", export_jpeg_quality=args.jpeg_quality, **export_kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(export_image_format="WEBP", **export_kwargs)

    size_kb = os.path.getsize(args.out) / 1024.0
    print(f"OPTIMIZED: {args.out} | tris {before_tris} -> {after_tris} | {size_kb:.1f} KB")


if __name__ == "__main__":
    main()
