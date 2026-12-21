"""
Add a lightweight, identity-aligned procedural skeletal Armature (SkinnedMesh) to our
optimized .glb chess pieces so Three.js can animate real weapon swings, torso twists,
head tracking, mount rearing, and tower surges while keeping the pedestal 100% flat.

All bones are created strictly vertical (+Z up, roll=0 in Blender) so glTF exports every
bone with identical local axes (+Y up, +Z forward, +X character-left, -X character-right):
  - rotation.x > 0 : pitch forward (chop down / lean forward)
  - rotation.x < 0 : pitch backward (raise weapon overhead / lean back / rear horse up)
  - rotation.y > 0 : turn left (follow-through of a right-hand slash)
  - rotation.y < 0 : turn right (wind-up of a right-hand slash)

Usage:
  blender --background --python scripts/rig_piece_glb.py -- --all
  blender --background --python scripts/rig_piece_glb.py -- --only hp:w:p,rop:w:p --preview-dir /tmp/rig
"""
import argparse
import json
import math
import os
import subprocess
import sys
import tempfile
import bpy
from mathutils import Euler, Vector

WS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANCHORS_JS = os.path.join(WS, "src", "scene", "weaponAnchors.js")
THEME_MAP = {"hp": "harry-potter", "rop": "aneis-do-poder", "lotr": "senhor-dos-aneis"}

# Relaxed idle arm tuck (degrees) for wide-arm v2 poses so neighbors never clip on rank 1.
# +Z lowers ArmR (-X) toward the hip; -Z lowers ArmL (+X) toward the hip.
WIDE_REST_R = {"armR": [10, 6, 36]}
WIDE_REST_BOTH = {"armR": [10, 6, 34], "armL": [8, -12, -26]}
WIDE_REST_SPEAR = {"armR": [4, 10, 12]}

# Per-piece rig profiles tuned to our 24 normalized (height=1.0, Z-up, -Y front, -X right) GLBs.
# weapon: 'R' (free right-hand weapon), 'L' (free left-hand), 'both' (dual/claws), 'front' (two-handed/across-chest), 'none'
# tip_mode: 'farthest' (from shoulder) | 'highest' (top tip of vertical spear/staff/cane/lantern) | 'top_center' (tower spire)
PIECE_RIGS = {
    # --- Harry Potter: White (Ordem de Hogwarts) ---
    "hp:w:k": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.44, sh_z=0.69, sh_x=0.11, head_z=0.77, cape_y=0.02, arm_r_z_min=0.48, tip_mode="farthest", rest=WIDE_REST_R),
    "hp:w:q": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.46, sh_z=0.71, sh_x=0.105, head_z=0.79, cape_y=0.02, arm_r_z_min=0.48, arm_l_z_min=0.44, tip_mode="farthest", off_tip="farthest", rest=WIDE_REST_BOTH),
    "hp:w:b": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.45, sh_z=0.69, sh_x=0.105, head_z=0.76, cape_y=0.02, arm_r_z_min=0.46, tip_mode="farthest", rest=WIDE_REST_R),
    "hp:w:n": dict(kind="mounted",  weapon="R",     ped_z=0.14, rider_z=0.58, sh_z=0.73, sh_x=0.075, rider_y_min=-0.04, arm_x_max=0.22, tip_mode="highest"),
    "hp:w:r": dict(kind="humanoid", weapon="R",     ped_z=0.15, waist_z=0.44, sh_z=0.67, sh_x=0.145, head_z=0.76, cape_y=0.02, arm_r_z_min=0.42, arm_l_z_min=0.40, tip_mode="highest", off_tip="farthest", rest=WIDE_REST_BOTH),
    "hp:w:r_tower": dict(kind="tower", weapon="none", file="w_r_tower.glb", ped_z=0.14, crown_z=0.68, tip_mode="top_center"),
    "hp:w:p": dict(kind="humanoid", weapon="R",     ped_z=0.14, waist_z=0.40, sh_z=0.61, sh_x=0.125, head_z=0.72, cape_y=0.04, arm_r_z_min=0.38, arm_l_z_min=0.36, tip_mode="highest", off_tip="farthest", rest=WIDE_REST_BOTH),

    # --- Harry Potter: Black (Legião das Trevas) ---
    "hp:b:k": dict(kind="humanoid", weapon="L",     ped_z=0.11, waist_z=0.46, sh_z=0.71, sh_x=0.11, head_z=0.80, cape_y=0.01, arm_l_z_min=0.46, tip_mode="farthest", rest={"armL": [10, -6, -40]}),
    "hp:b:q": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.47, sh_z=0.72, sh_x=0.105, head_z=0.80, cape_y=0.01, arm_r_z_min=0.46, arm_l_z_min=0.46, tip_mode="highest", off_tip="farthest", rest={"armR": [10, 6, 36], "armL": [8, -10, -32]}),
    "hp:b:b": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.46, sh_z=0.71, sh_x=0.11, head_z=0.80, cape_y=0.00, arm_r_z_min=0.40, arm_l_z_min=0.38, tip_mode="highest", off_tip="farthest", rest={}),
    "hp:b:n": dict(kind="mounted",  weapon="R",     ped_z=0.14, rider_z=0.52, sh_z=0.69, sh_x=0.075, rider_y_min=-0.05, tip_mode="highest"),
    "hp:b:r": dict(kind="tower",    weapon="none",  ped_z=0.14, crown_z=0.66, tip_mode="top_center"),
    "hp:b:p": dict(kind="humanoid", weapon="both",  ped_z=0.16, waist_z=0.40, sh_z=0.62, sh_x=0.11, head_z=0.70, cape_y=0.02, arm_r_z_min=0.38, arm_l_z_min=0.38, float_spine=True, tip_mode="farthest"),

    # --- Os Anéis de Poder: White (Povos Livres) ---
    "rop:w:k": dict(kind="humanoid", weapon="R",    ped_z=0.10, waist_z=0.46, sh_z=0.72, sh_x=0.115, head_z=0.80, cape_y=-0.01, arm_r_z_min=0.48, tip_mode="highest", rest={}),
    "rop:w:q": dict(kind="humanoid", weapon="R",    ped_z=0.11, waist_z=0.47, sh_z=0.72, sh_x=0.105, head_z=0.80, cape_y=0.01, arm_r_z_min=0.46, tip_mode="highest", rest=WIDE_REST_R),
    "rop:w:b": dict(kind="humanoid", weapon="R",    ped_z=0.11, waist_z=0.46, sh_z=0.69, sh_x=0.115, head_z=0.77, cape_y=0.01, arm_r_z_min=0.42, arm_l_z_min=0.44, tip_mode="highest", off_tip="farthest", rest=WIDE_REST_BOTH),
    "rop:w:n": dict(kind="mounted",  weapon="R",    ped_z=0.14, rider_z=0.56, sh_z=0.72, sh_x=0.08, rider_y_min=-0.04, tip_mode="highest"),
    "rop:w:r": dict(kind="tower",    weapon="none", ped_z=0.14, crown_z=0.70, tip_mode="top_center"),
    "rop:w:p": dict(kind="humanoid", weapon="R",    ped_z=0.14, waist_z=0.38, sh_z=0.60, sh_x=0.13, head_z=0.72, cape_y=0.02, arm_r_z_min=0.42, tip_mode="highest"),

    # --- Os Anéis de Poder: Black (Forças de Sauron) ---
    "rop:b:k": dict(kind="humanoid", weapon="front", ped_z=0.10, waist_z=0.46, sh_z=0.71, sh_x=0.12, head_z=0.79, cape_y=0.00, tip_mode="farthest"),
    "rop:b:q": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.46, sh_z=0.70, sh_x=0.11, head_z=0.79, cape_y=0.01, arm_r_z_min=0.46, rigid_r=(0.135, 0.0, 0.12, -0.072), tip_mode="highest", rest=WIDE_REST_SPEAR),
    "rop:b:b": dict(kind="humanoid", weapon="R",     ped_z=0.11, waist_z=0.45, sh_z=0.69, sh_x=0.115, head_z=0.78, cape_y=0.04, arm_r_z_min=0.14, rigid_r=(0.18, 0.0, 0.14, 0.10), tip_mode="farthest", rest=WIDE_REST_R),
    "rop:b:n": dict(kind="mounted",  weapon="R",     ped_z=0.15, rider_z=0.49, sh_z=0.68, sh_x=0.08, rider_y_min=-0.02, tip_mode="highest"),
    "rop:b:r": dict(kind="tower",    weapon="none",  ped_z=0.14, crown_z=0.68, tip_mode="top_center"),
    "rop:b:p": dict(kind="humanoid", weapon="R",     ped_z=0.17, waist_z=0.38, sh_z=0.58, sh_x=0.145, head_z=0.69, cape_y=0.03, arm_r_z_min=0.28, tip_mode="farthest"),

    # --- O Senhor dos Anéis: White (Sociedade do Anel) ---
    "lotr:w:k":       dict(kind="humanoid", weapon="R",    ped_z=0.10, waist_z=0.45, sh_z=0.71, sh_x=0.115, head_z=0.80, cape_y=0.01, arm_r_z_min=0.42, arm_l_z_min=0.42, tip_mode="highest", off_tip="farthest", rest={"armL": [18, -28, -46]}),
    "lotr:w:q":       dict(kind="humanoid", weapon="R",    ped_z=0.10, waist_z=0.46, sh_z=0.72, sh_x=0.105, head_z=0.80, cape_y=0.01, arm_r_z_min=0.46, tip_mode="highest", rest={"armR": [18, 28, 48]}),
    "lotr:w:b":       dict(kind="humanoid", weapon="R",    ped_z=0.10, waist_z=0.46, sh_z=0.71, sh_x=0.115, head_z=0.79, cape_y=0.01, arm_r_z_min=0.44, tip_mode="highest", rest={"armR": [18, 24, 46]}),
    "lotr:w:n":       dict(kind="mounted",  weapon="R",    ped_z=0.14, rider_z=0.56, sh_z=0.72, sh_x=0.08, rider_y_min=-0.04, tip_mode="highest"),
    "lotr:w:r_tower": dict(kind="tower",    weapon="none", file="w_r_tower.glb", ped_z=0.14, crown_z=0.68, tip_mode="top_center"),
    "lotr:w:r_ent":   dict(kind="humanoid", weapon="R",    file="w_r_ent.glb", ped_z=0.14, waist_z=0.42, sh_z=0.66, sh_x=0.15, head_z=0.75, cape_y=0.02, arm_r_z_min=0.38, arm_l_z_min=0.38, tip_mode="farthest", off_tip="farthest", rest={}),
    "lotr:w:p":       dict(kind="humanoid", weapon="R",    ped_z=0.14, waist_z=0.40, sh_z=0.60, sh_x=0.125, head_z=0.72, cape_y=0.02, arm_r_z_min=0.38, arm_l_z_min=0.36, tip_mode="highest", off_tip="farthest", rest=WIDE_REST_SPEAR),
    "lotr:w:p_sam":   dict(kind="humanoid", weapon="L",    file="w_p_sam.glb", ped_z=0.14, waist_z=0.40, sh_z=0.60, sh_x=0.13, head_z=0.72, cape_y=0.03, arm_r_z_min=0.36, arm_l_z_min=0.36, tip_mode="highest", off_tip="farthest", rest={"armL": [20, -16, -48], "armR": [14, 16, 38]}),

    # --- O Senhor dos Anéis: Black (Sombras de Mordor) ---
    "lotr:b:k":       dict(kind="humanoid", weapon="R",    ped_z=0.10, waist_z=0.45, sh_z=0.70, sh_x=0.115, head_z=0.79, cape_y=0.01, arm_r_z_min=0.42, arm_l_z_min=0.40, tip_mode="highest", off_tip="farthest", rest={"armR": [20, 26, 48], "armL": [12, -16, -36]}),
    "lotr:b:q":       dict(kind="humanoid", weapon="R",    ped_z=0.12, waist_z=0.44, sh_z=0.68, sh_x=0.14, head_z=0.78, cape_y=0.00, arm_r_z_min=0.40, tip_mode="highest", rest=WIDE_REST_R),
    "lotr:b:b":       dict(kind="humanoid", weapon="R",    ped_z=0.10, waist_z=0.46, sh_z=0.70, sh_x=0.11, head_z=0.79, cape_y=0.01, arm_r_z_min=0.42, tip_mode="highest", rest=WIDE_REST_R),
    "lotr:b:n":       dict(kind="mounted",  weapon="R",    ped_z=0.14, rider_z=0.55, sh_z=0.71, sh_x=0.08, rider_y_min=-0.04, tip_mode="highest"),
    "lotr:b:r":       dict(kind="tower",    weapon="none", ped_z=0.14, crown_z=0.68, tip_mode="top_center"),
    "lotr:b:p":       dict(kind="humanoid", weapon="R",    ped_z=0.15, waist_z=0.38, sh_z=0.58, sh_x=0.135, head_z=0.70, cape_y=0.03, arm_r_z_min=0.34, arm_l_z_min=0.34, tip_mode="highest", off_tip="farthest", rest=WIDE_REST_BOTH),
    "lotr:b:p_gollum":dict(kind="humanoid", weapon="R",    file="b_p_gollum.glb", ped_z=0.22, waist_z=0.44, sh_z=0.64, sh_x=0.12, head_z=0.74, cape_y=0.02, arm_r_z_min=0.38, tip_mode="farthest", rest={}),
}


def smoothstep(e0, e1, x):
    if e1 == e0:
        return 1.0 if x >= e1 else 0.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def make_armature(bone_defs):
    """Create identity-aligned vertical bones (head + (0,0,0.08), roll=0)."""
    arm_data = bpy.data.armatures.new("PieceArmature")
    arm = bpy.data.objects.new("PieceArmature", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    for name, head, parent in bone_defs:
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector((head[0], head[1], head[2] + 0.08))
        b.roll = 0.0
        if parent:
            b.parent = eb[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def assign_weights(obj, names, weight_fn):
    obj.vertex_groups.clear()
    vgs = {n: obj.vertex_groups.new(name=n) for n in names}
    for v in obj.data.vertices:
        w = weight_fn(v.co.x, v.co.y, v.co.z)
        tot = sum(w.values())
        if tot <= 1e-6:
            vgs["Root"].add([v.index], 1.0, "REPLACE")
            continue
        for k, val in w.items():
            nv = val / tot
            if nv > 0.002:
                vgs[k].add([v.index], nv, "REPLACE")


def rig_humanoid(obj, cfg):
    ped_z = cfg["ped_z"]
    waist_z = cfg["waist_z"]
    sh_z = cfg["sh_z"]
    sh_x = cfg["sh_x"]
    head_z = cfg["head_z"]
    cape_y = cfg.get("cape_y", 0.05)
    arm_r_z_min = cfg.get("arm_r_z_min", waist_z)
    arm_l_z_min = cfg.get("arm_l_z_min", waist_z)
    rigid_r = cfg.get("rigid_r", None)  # (x_min_at_z0, x_slope_per_z, z_min, y_max)
    float_spine = cfg.get("float_spine", False)

    arm = make_armature([
        ("Root",  (0.0, 0.0, 0.0), None),
        ("Spine", (0.0, 0.0, ped_z + 0.02), "Root"),
        ("Chest", (0.0, 0.0, waist_z), "Spine"),
        ("Head",  (0.0, 0.0, head_z), "Chest"),
        ("ArmR",  (-sh_x, -0.02, sh_z), "Chest"),
        ("ArmL",  (sh_x, -0.02, sh_z), "Chest"),
    ])

    def wfn(x, y, z):
        # Keep free-hanging outer spear/staff/cane/sword shafts 100% rigid on ArmR (zero rubbery bending or cape grab!)
        if rigid_r is not None:
            rx0, rslope, rz_min, ry_max = rigid_r
            if z > rz_min and y < ry_max and (-x > rx0 + rslope * (z - rz_min)):
                return {"ArmR": 1.0}
        w_root = 1.0 - smoothstep(ped_z - 0.015, ped_z + (0.05 if float_spine else 0.06), z)
        rem = 1.0 - w_root

        upper_m = smoothstep(waist_z - 0.08, waist_z + 0.08, z)
        w_spine = rem * (1.0 - upper_m)
        upper = rem * upper_m

        head_x_ok = 1.0 - smoothstep(sh_x * 0.80, sh_x * 1.25, abs(x))
        w_head = upper * smoothstep(head_z - 0.03, head_z + 0.05, z) * head_x_ok
        ta = upper - w_head

        # Strictly exclude rear flowing capes from arm weights
        not_cape = 1.0 - smoothstep(cape_y - 0.02, cape_y + 0.05, y)
        m_r = smoothstep(sh_x - 0.015, sh_x + 0.05, -x) * smoothstep(arm_r_z_min - 0.05, arm_r_z_min + 0.06, z) * not_cape
        m_l = smoothstep(sh_x - 0.015, sh_x + 0.05, x) * smoothstep(arm_l_z_min - 0.05, arm_l_z_min + 0.06, z) * not_cape

        # Allow low-hanging detached-side spear/cane/staff shafts (e.g. Gil-galad, Dweller, Lucius, Adar) to follow the arm cleanly
        extra_r = 0.0
        extra_l = 0.0
        if arm_r_z_min < waist_z and -x > sh_x + 0.055 and z > arm_r_z_min and y < cape_y + 0.01:
            f = smoothstep(sh_x + 0.055, sh_x + 0.10, -x) * smoothstep(arm_r_z_min, arm_r_z_min + 0.04, z) * not_cape
            extra_r = w_spine * f
            w_spine -= extra_r
        if arm_l_z_min < waist_z and x > sh_x + 0.055 and z > arm_l_z_min and y < cape_y + 0.01:
            f = smoothstep(sh_x + 0.055, sh_x + 0.10, x) * smoothstep(arm_l_z_min, arm_l_z_min + 0.04, z) * not_cape
            extra_l = w_spine * f
            w_spine -= extra_l

        w_arm_r = ta * m_r
        w_arm_l = ta * m_l
        s_arm = w_arm_r + w_arm_l
        if s_arm > ta and s_arm > 1e-6:
            f = ta / s_arm
            w_arm_r *= f
            w_arm_l *= f
            s_arm = ta
        w_chest = ta - s_arm
        return {
            "Root": w_root,
            "Spine": w_spine,
            "Chest": w_chest,
            "Head": w_head,
            "ArmR": w_arm_r + extra_r,
            "ArmL": w_arm_l + extra_l,
        }

    assign_weights(obj, ["Root", "Spine", "Chest", "Head", "ArmR", "ArmL"], wfn)
    return arm


def rig_mounted(obj, cfg):
    ped_z = cfg["ped_z"]
    rider_z = cfg["rider_z"]
    sh_z = cfg["sh_z"]
    sh_x = cfg["sh_x"]
    rider_y_min = cfg.get("rider_y_min", -0.04)
    arm_x_max = cfg.get("arm_x_max", 0.99)

    arm = make_armature([
        ("Root",  (0.0, 0.0, 0.0), None),
        ("Mount", (0.0, 0.16, ped_z + 0.03), "Root"),
        ("Chest", (0.0, 0.04, rider_z), "Mount"),
        ("Head",  (0.0, 0.04, 0.81), "Chest"),
        ("ArmR",  (-sh_x, 0.02, sh_z), "Chest"),
        ("ArmL",  (sh_x, 0.02, sh_z), "Chest"),
    ])

    def wfn(x, y, z):
        w_root = 1.0 - smoothstep(ped_z - 0.015, ped_z + 0.055, z)
        rem = 1.0 - w_root
        in_wing_box = 1.0 - smoothstep(arm_x_max - 0.04, arm_x_max + 0.03, abs(x))
        rider_m = smoothstep(rider_z - 0.05, rider_z + 0.07, z) * smoothstep(rider_y_min - 0.06, rider_y_min + 0.02, y) * in_wing_box
        w_mount = rem * (1.0 - rider_m)
        rider = rem * rider_m
        head_x_ok = 1.0 - smoothstep(sh_x * 0.8, sh_x * 1.3, abs(x))
        w_head = rider * smoothstep(0.80, 0.86, z) * head_x_ok
        ra = rider - w_head
        # Raised sword/wand arm often extends forward (y < rider_y_min) and above sh_z (up to z=1.0),
        # while the horse/warg head stays near center (|x| < sh_x) and lower — capture it cleanly!
        in_arm_box = (1.0 - smoothstep(arm_x_max - 0.04, arm_x_max + 0.03, abs(x))) if arm_x_max < 0.9 else 1.0
        arm_z_m = smoothstep(sh_z - 0.08, sh_z + 0.02, z) * in_arm_box
        w_arm_r = rem * smoothstep(sh_x - 0.015, sh_x + 0.045, -x) * arm_z_m
        w_arm_l = rem * smoothstep(sh_x - 0.015, sh_x + 0.045, x) * arm_z_m
        w_arm_r = min(w_arm_r, rem)
        w_arm_l = min(w_arm_l, max(0.0, rem - w_arm_r))
        body_rem = max(0.0, rem - w_arm_r - w_arm_l)
        rider_b = body_rem * rider_m
        w_mount = body_rem * (1.0 - rider_m)
        w_head = rider_b * smoothstep(0.80, 0.86, z) * head_x_ok
        w_chest = max(0.0, rider_b - w_head)
        return {
            "Root": w_root,
            "Mount": w_mount,
            "Chest": w_chest,
            "Head": w_head,
            "ArmR": w_arm_r,
            "ArmL": w_arm_l,
        }

    assign_weights(obj, ["Root", "Mount", "Chest", "Head", "ArmR", "ArmL"], wfn)
    return arm


def rig_tower(obj, cfg):
    ped_z = cfg["ped_z"]
    crown_z = cfg["crown_z"]
    arm = make_armature([
        ("Root",  (0.0, 0.0, 0.0), None),
        ("Spine", (0.0, 0.0, ped_z + 0.02), "Root"),
        ("Chest", (0.0, 0.0, crown_z), "Spine"),
    ])

    def wfn(x, y, z):
        w_root = 1.0 - smoothstep(ped_z - 0.015, ped_z + 0.06, z)
        rem = 1.0 - w_root
        c_m = smoothstep(crown_z - 0.08, crown_z + 0.08, z)
        return {"Root": w_root, "Spine": rem * (1.0 - c_m), "Chest": rem * c_m}

    assign_weights(obj, ["Root", "Spine", "Chest"], wfn)
    return arm


def render_pose_strip(arm, kind, weapon, out_png):
    world = bpy.data.worlds.new("W")
    bpy.context.scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.16, 0.18, 0.23, 1.0)
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    for nm, loc, e in [("K", (2, -3, 3.5), 2.8), ("F", (-3, -1.5, 2), 1.5), ("R", (0, 3, 2.5), 1.4)]:
        ld = bpy.data.lights.new(nm, "SUN"); ld.energy = e
        lo = bpy.data.objects.new(nm, ld); lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 0.5)) - lo.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(lo)
    cd = bpy.data.cameras.new("C"); cd.lens = 55
    cam = bpy.data.objects.new("C", cd)
    cam.location = (1.05, -2.05, 0.92)
    cam.rotation_euler = (Vector((0, 0, 0.50)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(cam)
    sc = bpy.context.scene; sc.camera = cam
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 5
    sc.cycles.use_denoising = False; sc.cycles.max_bounces = 2
    sc.render.resolution_x = 240; sc.render.resolution_y = 280

    # Blender vertical bone (tail=+Z, roll=0) local axes match glTF: +Y up, +Z front, +X char-left!
    # So rotation_euler = (rx pitch forward, ry yaw left, rz roll).
    if kind == "mounted":
        s = -1 if weapon == "L" else 1
        arm_b = "ArmL" if weapon == "L" else "ArmR"
        poses = [
            {},
            {"Mount": (-20, 0, 0), "Chest": (-8, -22 * s, 0), arm_b: (-48, -14 * s, 0)},
            {"Mount": (8, 0, 0), "Chest": (16, 26 * s, 0), arm_b: (56, 18 * s, 0)},
            {"Mount": (-2, 0, 0), "Chest": (5, 10 * s, 0), arm_b: (20, 6 * s, 0)},
        ]
    elif kind == "tower":
        poses = [
            {},
            {"Spine": (-2, -8, 0), "Chest": (-5, -14, 0)},
            {"Spine": (3, 10, 0), "Chest": (7, 16, 0)},
            {},
        ]
    elif weapon == "front":
        poses = [
            {},
            {"Spine": (-5, -14, 0), "Chest": (-10, -34, 0), "Head": (8, 38, 0), "ArmR": (-26, -12, 0), "ArmL": (10, 14, 0)},
            {"Spine": (8, 16, 0), "Chest": (12, 38, 0), "Head": (-10, -40, 0), "ArmR": (32, 18, 0), "ArmL": (-12, -12, 0)},
            {"Spine": (3, 6, 0), "Chest": (4, 14, 0), "Head": (-4, -14, 0), "ArmR": (12, 6, 0), "ArmL": (-4, -4, 0)},
        ]
    elif weapon == "both":
        poses = [
            {},
            {"Spine": (-6, -10, 0), "Chest": (-12, -18, 0), "Head": (10, 20, 0), "ArmR": (-42, -16, 0), "ArmL": (-36, 16, 0)},
            {"Spine": (10, 10, 0), "Chest": (14, 18, 0), "Head": (-10, -18, 0), "ArmR": (48, 18, 0), "ArmL": (46, -18, 0)},
            {"Spine": (3, 4, 0), "Chest": (4, 6, 0), "ArmR": (18, 6, 0), "ArmL": (16, -6, 0)},
        ]
    else:
        s = -1 if weapon == "L" else 1
        wa = "ArmL" if weapon == "L" else "ArmR"
        oa = "ArmR" if weapon == "L" else "ArmL"
        poses = [
            {},
            {"Spine": (-5, -12 * s, 0), "Chest": (-10, -26 * s, 0), "Head": (8, 28 * s, 0), wa: (-56, -16 * s, 0), oa: (12, 16 * s, 0)},
            {"Spine": (8, 14 * s, 0), "Chest": (12, 30 * s, 0), "Head": (-10, -32 * s, 0), wa: (60, 22 * s, 0), oa: (-12, -12 * s, 0)},
            {"Spine": (3, 5 * s, 0), "Chest": (4, 10 * s, 0), "Head": (-4, -12 * s, 0), wa: (22, 8 * s, 0), oa: (-4, -4 * s, 0)},
        ]

    with tempfile.TemporaryDirectory() as td:
        tiles = []
        for idx, pose in enumerate(poses):
            for pb in arm.pose.bones:
                pb.rotation_mode = "XYZ"
                pb.rotation_euler = Euler((0, 0, 0), "XYZ")
            for bn, (rx, ry, rz) in pose.items():
                pb = arm.pose.bones.get(bn)
                if pb:
                    pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
            bpy.context.view_layer.update()
            p = os.path.join(td, f"{idx}.png")
            sc.render.filepath = p
            bpy.ops.render.render(write_still=True)
            tiles.append(p)
        os.makedirs(os.path.dirname(out_png), exist_ok=True)
        subprocess.check_call(["magick", *tiles, "+append", out_png])


def _to_gltf_local(v, head):
    dv = v - head
    return [round(float(dv.x), 4), round(float(dv.z), 4), round(float(-dv.y), 4)]


def compute_bone_tip(obj, arm, bone_name, mode="farthest"):
    """Find the robust weapon-tip vertex weighted to `bone_name` and return glTF bone-local offset."""
    b = arm.data.bones.get(bone_name)
    vg = obj.vertex_groups.get(bone_name)
    if not b or not vg:
        return None
    head = b.head_local
    vgi = vg.index
    if mode == "top_center":
        pts = [v.co for v in obj.data.vertices]
        pts.sort(key=lambda p: p.z, reverse=True)
        top = pts[:max(1, min(12, len(pts)))]
        avg = sum(top, Vector((0, 0, 0))) / len(top)
        return _to_gltf_local(avg, head)

    cands = []
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group == vgi and g.weight >= 0.62:
                cands.append(v.co)
                break
    if not cands:
        return None
    if mode == "highest":
        # Topmost point of a vertical spear/staff/sword/cane (with slight outward preference)
        side = -1.0 if bone_name == "ArmR" else (1.0 if bone_name == "ArmL" else 0.0)
        cands.sort(key=lambda p: p.z + side * p.x * 0.22, reverse=True)
    else:
        cands.sort(key=lambda p: (p - head).length + p.z * 0.08, reverse=True)
    # Average top 6 vertices (skip single outlier) for rock-solid placement
    pick = cands[:min(6, len(cands))]
    avg = sum(pick, Vector((0, 0, 0))) / len(pick)
    return _to_gltf_local(avg, head)


def compute_anchors(obj, arm, cfg):
    kind = cfg["kind"]
    weapon = cfg["weapon"]
    if kind == "tower":
        bone_b, bone_js = "Chest", "chest"
        tip = compute_bone_tip(obj, arm, bone_b, "top_center") or [0.0, 0.28, 0.0]
        base = [tip[0], round(tip[1] * 0.55, 4), tip[2]]
        return {"bone": bone_js, "weapon": weapon, "tip": tip, "base": base, "rest": {}}

    bone_b = "ArmL" if weapon == "L" else ("ArmR" if weapon in ("R", "both") else "Chest")
    bone_js = bone_b[0].lower() + bone_b[1:]
    tip = compute_bone_tip(obj, arm, bone_b, cfg.get("tip_mode", "farthest")) or ([-0.24, 0.08, 0.04] if bone_b == "ArmR" else [0.24, 0.08, 0.04])
    base = [round(c * 0.45, 4) for c in tip]
    out = {"bone": bone_js, "weapon": weapon, "tip": tip, "base": base, "rest": cfg.get("rest", {})}
    if cfg.get("off_tip"):
        ob = "ArmR" if bone_b == "ArmL" else "ArmL"
        ot = compute_bone_tip(obj, arm, ob, cfg["off_tip"])
        if ot:
            out["offBone"] = ob[0].lower() + ob[1:]
            out["offTip"] = ot
    return out


def read_existing_anchors_js():
    import re
    out = {}
    if not os.path.isfile(ANCHORS_JS):
        return out
    with open(ANCHORS_JS, "r", encoding="utf-8") as f:
        for line in f:
            m = re.match(r'^\s*"([^"]+)":\s*(\{.*\}),?\s*$', line)
            if m:
                try:
                    out[m.group(1)] = json.loads(m.group(2))
                except json.JSONDecodeError:
                    pass
    return out


def write_anchors_js(anchors_map, merge=False):
    if merge:
        merged = read_existing_anchors_js()
        merged.update(anchors_map)
        anchors_map = merged
    lines = [
        "// Auto-generated by scripts/rig_piece_glb.py --write-anchors.",
        "// Per-piece local weapon anchor offsets (relative to owning bone in normalized height=1.0 glTF space)",
        "// plus subtle relaxed idle bone rotations (degrees) for wide-arm v2 painted heroes.",
        "export const WEAPON_ANCHORS = {",
        "  default_humanoid: { bone: 'armR', tip: [-0.28, 0.08, 0.06], base: [-0.14, 0.0, 0.03], offBone: 'armL', offTip: [0.18, 0.0, 0.06], rest: {} },",
        "  default_mounted:  { bone: 'armR', tip: [-0.12, 0.22, 0.08], base: [-0.06, 0.08, 0.04], rest: {} },",
        "  default_tower:    { bone: 'chest', tip: [0.0, 0.28, 0.0], base: [0.0, 0.16, 0.0], rest: {} },",
    ]
    for k in sorted(anchors_map.keys()):
        lines.append(f"  {json.dumps(k)}: {json.dumps(anchors_map[k])},")
    lines.append("};")
    lines.append("")
    with open(ANCHORS_JS, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print(f"WROTE {ANCHORS_JS} ({len(anchors_map)} entries)", flush=True)


def process_one(spec, preview_dir=""):
    cfg = PIECE_RIGS[spec]
    ts, c, pt = spec.split(":")
    fname = cfg.get("file", f"{c}_{pt}.glb")
    glb_path = os.path.join(WS, "public", "themes", THEME_MAP[ts], "models", fname)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb_path)

    # Strip any previous armature/empty so this script is 100% idempotent
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    obj = meshes[0]
    if obj.parent:
        mat = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = mat
    obj.modifiers.clear()
    for o in list(bpy.context.scene.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.name = "ChessPiece"

    if cfg["kind"] == "mounted":
        arm = rig_mounted(obj, cfg)
    elif cfg["kind"] == "tower":
        arm = rig_tower(obj, cfg)
    else:
        arm = rig_humanoid(obj, cfg)

    # Limit influences to 4 per vertex for fast glTF WebGL skinning
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)

    anchors = compute_anchors(obj, arm, cfg)

    obj.parent = arm
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm

    # Ensure glTF export packs rest pose (identity) without re-compressing already-encoded JPEGs
    obj.data.validate(verbose=False)
    for im in bpy.data.images:
        im.pack()

    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_skins=True,
        export_all_influences=False,
        export_animations=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_jpeg_quality=88,
    )
    kb = os.path.getsize(glb_path) / 1024.0
    print(f"RIGGED: {spec:8s} ({cfg['kind']}, weapon={cfg['weapon']}) -> {len(arm.data.bones)} bones, tip={anchors['tip']}, {kb:.1f} KB", flush=True)

    if preview_dir:
        out_png = os.path.join(preview_dir, f"{spec.replace(':', '_')}.png")
        render_pose_strip(arm, cfg["kind"], cfg["weapon"], out_png)
    return anchors


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--only", default="")
    ap.add_argument("--preview-dir", default="")
    ap.add_argument("--write-anchors", action="store_true")
    ap.add_argument("--merge-anchors", action="store_true")
    args = ap.parse_args(argv)
    specs = list(PIECE_RIGS.keys()) if args.all else [s.strip() for s in args.only.split(",") if s.strip()]
    anchors_map = {}
    for s in specs:
        anchors_map[s] = process_one(s, args.preview_dir)
    if args.write_anchors or args.merge_anchors:
        write_anchors_js(anchors_map, merge=args.merge_anchors)


if __name__ == "__main__":
    main()
