"""KTM 250 SX (2023) chassis, built 1:1 from published numbers. No KTM graphics.

Run headless (writes the .blend and the web .glb):

    blender -b -P blender/ktm_sx250.py
    blender -b -P blender/ktm_sx250.py -- --render /tmp/ktm   # also renders previews

Units are meters. Bike forward is Blender -Y, up is +Z, rider's left is +X.
glTF export turns that into three.js forward +Z, up +Y, left +X.

Locked numbers (2023 250 SX):
    wheelbase 1493 mm, rake 26.1 deg, triple-clamp offset 22 mm, trail 116 mm,
    seat height 958 mm, ground clearance 359 mm,
    80/100-21 and 110/90-19 tires on 1.60x21 / 2.15x19 rims,
    260 / 220 mm discs, 48 mm USD fork (310 mm travel), shock 300 mm travel,
    520 chain on 13/48 sprockets, 28/22 mm tapered bar.

KTM publishes the clamp offset but not the fork-lug offset. The lug offset here
is whatever makes the published 116 mm trail come out with that clamp offset.

Every part carries custom properties (exported as glTF extras):
    part_id, label, assembly, material, spec, explode
`explode` is in three.js axes [left, up, forward], meters, at explode = 1.
The root empty has an `explode` property (0..1) that drives every part in Blender.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BLEND_OUT = os.path.join(HERE, "ktm_sx250.blend")
GLB_OUT = os.path.join(ROOT, "public", "models", "ktm-sx-250.glb")

# --------------------------------------------------------------------------
# Locked geometry
# --------------------------------------------------------------------------

WHEELBASE = 1.493
RAKE = math.radians(26.1)
TRAIL = 0.116
CLAMP_OFFSET = 0.022
SEAT_HEIGHT = 0.958
GROUND_CLEARANCE = 0.359

FRONT_RIM_R = 0.5334 / 2
REAR_RIM_R = 0.4826 / 2
FRONT_R = FRONT_RIM_R + 0.080 * 1.00
REAR_R = REAR_RIM_R + 0.110 * 0.90

FRONT_AXLE = (WHEELBASE / 2, FRONT_R)
REAR_AXLE = (-WHEELBASE / 2, REAR_R)

CHAIN_PITCH = 0.015875
REAR_TEETH = 48
FRONT_TEETH = 13

SIN_R, COS_R = math.sin(RAKE), math.cos(RAKE)
AXIS_GROUND_F = FRONT_AXLE[0] + TRAIL


def axis_fu(t, off=0.0):
    """Point on the steering axis, t meters up from the ground point, `off` forward of it."""
    return (AXIS_GROUND_F - t * SIN_R + off * COS_R, t * COS_R + off * SIN_R)


_rel = (FRONT_AXLE[0] - AXIS_GROUND_F, FRONT_AXLE[1])
AXLE_T = _rel[0] * -SIN_R + _rel[1] * COS_R
AXLE_OFFSET = _rel[0] * COS_R + _rel[1] * SIN_R
LUG_OFFSET = AXLE_OFFSET - CLAMP_OFFSET

SWINGARM_PIVOT = (-0.170, 0.440)
COUNTERSHAFT = (-0.105, 0.405)
CHAIN_X = 0.080

SHOCK_TOP = (-0.055, 0.770)
SHOCK_BOTTOM = (-0.205, 0.335)


def V(x, f, u):
    return Vector((x, -f, u))


LEFT = Vector((1, 0, 0))
UP = Vector((0, 0, 1))
FWD = Vector((0, -1, 0))
AXIS_DIR = Vector((0, SIN_R, COS_R))
AXIS_N = Vector((0, -COS_R, SIN_R))

# --------------------------------------------------------------------------
# Scene + materials
# --------------------------------------------------------------------------


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


MATERIALS = {}


def material(key, hex_color, metallic=0.0, roughness=0.5, label=None):
    if key in MATERIALS:
        return MATERIALS[key]
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    h = hex_color.lstrip("#")
    rgb = [srgb_to_linear(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4)]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    mat.diffuse_color = (*rgb, 1.0)
    mat["label"] = label or key
    MATERIALS[key] = mat
    return mat


def make_materials():
    material("frame_orange", "#f0620f", 0.35, 0.38, "Powder-coated 25CrMo4 steel")
    material("plastic_orange", "#ff6a00", 0.0, 0.42, "Orange polypropylene")
    material("plastic_white", "#efefea", 0.0, 0.45, "White polypropylene")
    material("plastic_black", "#1b1b1b", 0.0, 0.6, "Black polypropylene")
    material("polyamide", "#2a2a2a", 0.15, 0.55, "Aluminum-reinforced polyamide")
    material("tank", "#d9d4c7", 0.0, 0.35, "Translucent polyethylene")
    material("seat", "#161616", 0.0, 0.85, "High-grip seat cover over foam")
    material("alu", "#c9c9c9", 1.0, 0.32, "Aluminum")
    material("alu_cast", "#b9bbbd", 1.0, 0.45, "Die-cast aluminum")
    material("anodized_orange", "#ff6a13", 0.85, 0.32, "Orange-anodized aluminum")
    material("anodized_black", "#26272a", 0.85, 0.35, "Black-anodized aluminum")
    material("fork_tube", "#3b3d40", 0.95, 0.18, "Coated steel stanchion")
    material("steel", "#9a9a9c", 1.0, 0.35, "Steel")
    material("rotor", "#b8b8b8", 1.0, 0.28, "Stainless steel disc")
    material("chain", "#5b5b5b", 1.0, 0.45, "Steel 520 chain")
    material("rubber", "#121212", 0.0, 0.92, "Rubber")
    material("rim", "#1d1d1d", 0.8, 0.4, "Black-anodized aluminum rim")
    material("engine", "#34363a", 0.75, 0.42, "Cast magnesium / aluminum")
    material("engine_cover", "#4a4d52", 0.8, 0.38, "Cast aluminum cover")
    material("radiator", "#3e3f42", 0.9, 0.5, "Aluminum radiator core")
    material("spring", "#151515", 0.6, 0.4, "Coated spring steel")
    material("caliper", "#202022", 0.7, 0.4, "Brembo caliper")
    material("hose", "#0f0f0f", 0.0, 0.7, "Braided hose")


# --------------------------------------------------------------------------
# Mesh builders (all write into a bmesh)
# --------------------------------------------------------------------------


def lerp_radius(r1, r2, t):
    if isinstance(r1, tuple):
        return tuple(a + (b - a) * t for a, b in zip(r1, r2))
    return r1 + (r2 - r1) * t


def catmull(points, radii=None, steps=6, closed=False):
    pts = [Vector(p) for p in points]
    rs = list(radii) if radii is not None else [0.0] * len(pts)
    if len(pts) < 3:
        return pts, rs
    out_p, out_r = [], []
    n = len(pts)
    seg_count = n if closed else n - 1
    for i in range(seg_count):
        p0 = pts[(i - 1) % n] if closed or i > 0 else pts[0] * 2 - pts[1]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        p3 = pts[(i + 2) % n] if closed or i + 2 < n else p2 * 2 - p1
        r1, r2 = rs[i], rs[(i + 1) % n]
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            p = 0.5 * (
                (2 * p1)
                + (-p0 + p2) * t
                + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
            )
            out_p.append(p)
            out_r.append(lerp_radius(r1, r2, t))
    if not closed:
        out_p.append(pts[-1])
        out_r.append(rs[-1])
    return out_p, out_r


def circle2d(seg, phase=0.0):
    return [(math.cos(phase + 2 * math.pi * i / seg), math.sin(phase + 2 * math.pi * i / seg)) for i in range(seg)]


def rounded_rect2d(w, h, r, seg=4):
    pts = []
    cx, cy = w / 2 - r, h / 2 - r
    for corner, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        start = corner * math.pi / 2
        for i in range(seg + 1):
            a = start + (math.pi / 2) * i / seg
            pts.append((sx * cx + r * math.cos(a), sy * cy + r * math.sin(a)))
    return pts


def frame_at(tangent, hint):
    t = tangent.normalized()
    h = hint.normalized()
    if abs(t.dot(h)) > 0.98:
        h = LEFT if abs(t.dot(LEFT)) < 0.9 else UP
    n = (h - t * t.dot(h)).normalized()
    b = t.cross(n).normalized()
    return t, n, b


def bm_sweep(bm, path, radii, profile=None, hint=UP, caps=True, scale_xy=(1.0, 1.0)):
    """Sweep a closed 2D profile along a polyline. Profile x -> binormal, y -> normal."""
    profile = profile or circle2d(14)
    rings = []
    count = len(path)
    for i, p in enumerate(path):
        if i == 0:
            tan = path[1] - path[0]
        elif i == count - 1:
            tan = path[-1] - path[-2]
        else:
            tan = path[i + 1] - path[i - 1]
        _, n, b = frame_at(tan, hint)
        r = radii[i]
        rx, ry = (r, r) if not isinstance(r, tuple) else r
        ring = [bm.verts.new(p + b * (px * rx * scale_xy[0]) + n * (py * ry * scale_xy[1])) for px, py in profile]
        rings.append(ring)
    m = len(profile)
    for a, b_ in zip(rings, rings[1:]):
        for j in range(m):
            bm.faces.new((a[j], a[(j + 1) % m], b_[(j + 1) % m], b_[j]))
    if caps:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return rings


def bm_tube(bm, points, radius, steps=6, profile=None, hint=UP, radii=None):
    rs = radii if radii is not None else [radius] * len(points)
    path, rr = catmull(points, rs, steps)
    return bm_sweep(bm, path, rr, profile, hint)


def bm_cyl(bm, p0, p1, r, seg=12, hint=None):
    d = (p1 - p0).normalized()
    if hint is None:
        hint = UP if abs(d.dot(UP)) < 0.9 else FWD
    bm_sweep(bm, [p0, p1], [r, r], circle2d(seg), hint)


def bm_lathe(bm, profile, center, seg=48, closed=True, axis="x"):
    """Revolve (radius, axial) points around a lateral axis through `center`."""
    rings = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm.verts.new(center + Vector((ax, r * ca, r * sa))) for r, ax in profile])
    m = len(profile)
    edge_count = m if closed else m - 1
    for i in range(seg):
        a, b = rings[i], rings[(i + 1) % seg]
        for j in range(edge_count):
            k = (j + 1) % m
            bm.faces.new((a[j], b[j], b[k], a[k]))
    return rings


def bm_box(bm, center, size, axes=None):
    ax, ay, az = axes or (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
    sx, sy, sz = (s / 2 for s in size)
    corners = {}
    for ix in (-1, 1):
        for iy in (-1, 1):
            for iz in (-1, 1):
                corners[(ix, iy, iz)] = bm.verts.new(center + ax * (ix * sx) + ay * (iy * sy) + az * (iz * sz))
    c = corners
    for quad in (
        ((-1, -1, -1), (-1, 1, -1), (1, 1, -1), (1, -1, -1)),
        ((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)),
        ((-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)),
        ((-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)),
        ((-1, -1, -1), (-1, -1, 1), (-1, 1, 1), (-1, 1, -1)),
        ((1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)),
    ):
        bm.faces.new([c[q] for q in quad])


def bm_prism(bm, outline, origin, ua, ub, uc, c0, c1):
    """Extrude a 2D outline (in the ua/ub plane) along uc from c0 to c1."""
    bottom = [bm.verts.new(origin + ua * a + ub * b + uc * c0) for a, b in outline]
    top = [bm.verts.new(origin + ua * a + ub * b + uc * c1) for a, b in outline]
    m = len(outline)
    for j in range(m):
        k = (j + 1) % m
        bm.faces.new((bottom[j], bottom[k], top[k], top[j]))
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)


def side_prism(bm, outline_fu, x0, x1):
    """Extrude an outline drawn in side view (forward, up) between two lateral planes."""
    bm_prism(bm, outline_fu, Vector((0, 0, 0)), FWD, UP, LEFT, x0, x1)


def bm_loft(bm, sections, caps=True, closed_sections=True):
    rings = [[bm.verts.new(p) for p in sec] for sec in sections]
    m = len(sections[0])
    edge_count = m if closed_sections else m - 1
    for a, b in zip(rings, rings[1:]):
        for j in range(edge_count):
            k = (j + 1) % m
            bm.faces.new((a[j], a[k], b[k], b[j]))
    if caps and closed_sections:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return rings


def path_sections(path, section_fn):
    """Sections along a side-view path. section_fn(i, s) -> list of (lateral, normal) points."""
    out = []
    count = len(path)
    for i, p in enumerate(path):
        if i == 0:
            tan = path[1] - path[0]
        elif i == count - 1:
            tan = path[-1] - path[-2]
        else:
            tan = path[i + 1] - path[i - 1]
        tan.normalize()
        n = tan.cross(LEFT).normalized()
        if n.z < 0 or (abs(n.z) < 1e-6 and n.y > 0):
            n = -n
        s = i / (count - 1)
        out.append([p + LEFT * a + n * b for a, b in section_fn(i, s)])
    return out


def shell_section(width, drop, thick, seg=14, power=2.4):
    outer, inner = [], []
    for i in range(seg + 1):
        s = -1 + 2 * i / seg
        outer.append((s * width / 2, -drop * abs(s) ** power))
    for a, b in reversed(outer):
        inner.append((a * (1 - thick / max(width, 1e-6)), b - thick))
    return outer + inner


def star2d(teeth, r_tip, r_root):
    pts = []
    for i in range(teeth):
        base = 2 * math.pi * i / teeth
        step = 2 * math.pi / teeth
        pts.append((r_root, base))
        pts.append((r_tip, base + step * 0.3))
        pts.append((r_tip, base + step * 0.5))
        pts.append((r_root, base + step * 0.8))
    return [(r * math.cos(a), r * math.sin(a)) for r, a in pts]


def lateral_disc(bm, outline_polar_xy, center, x0, x1):
    """Flat part in a side-view plane (sprocket, rotor), outline given around (0, 0)."""
    outline = [(a, b) for a, b in outline_polar_xy]
    bm_prism(bm, outline, center, FWD, UP, LEFT, x0, x1)


def lateral_ring(bm, outer_pts, inner_pts, center, x0, x1):
    """Flat ring (outer outline with a hole) between two lateral planes."""
    m = len(outer_pts)
    assert len(inner_pts) == m

    def vert(pt, x):
        return bm.verts.new(center + FWD * pt[0] + UP * pt[1] + LEFT * x)

    o0 = [vert(p, x0) for p in outer_pts]
    o1 = [vert(p, x1) for p in outer_pts]
    i0 = [vert(p, x0) for p in inner_pts]
    i1 = [vert(p, x1) for p in inner_pts]
    for j in range(m):
        k = (j + 1) % m
        bm.faces.new((o0[j], o0[k], o1[k], o1[j]))
        bm.faces.new((i0[k], i0[j], i1[j], i1[k]))
        bm.faces.new((o0[k], o0[j], i0[j], i0[k]))
        bm.faces.new((o1[j], o1[k], i1[k], i1[j]))


# --------------------------------------------------------------------------
# Part registry
# --------------------------------------------------------------------------

PARTS = []
ROOT_OBJ = None
COLLECTIONS = {}


def collection_for(assembly):
    if assembly not in COLLECTIONS:
        col = bpy.data.collections.new(assembly)
        bpy.context.scene.collection.children.link(col)
        COLLECTIONS[assembly] = col
    return COLLECTIONS[assembly]


def apply_modifiers(obj):
    if not obj.modifiers:
        return
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    bpy.data.meshes.remove(old)


def finish_normals(me, sharp_deg):
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    limit = math.radians(sharp_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) != 2 or e.calc_face_angle(0.0) > limit:
            e.smooth = False
    bm.to_mesh(me)
    bm.free()


def add_part(
    bm,
    part_id,
    label,
    assembly,
    mat_key,
    spec,
    explode=(0, 0, 0),
    bevel=0.0,
    subdiv=0,
    solidify=0.0,
    sharp=38,
):
    """explode is (left, forward, up) meters at full explode."""
    me = bpy.data.meshes.new(part_id)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(part_id, me)
    collection_for(assembly).objects.link(obj)
    if solidify:
        mod = obj.modifiers.new("solidify", "SOLIDIFY")
        mod.thickness = solidify
        mod.offset = 0
    if bevel:
        mod = obj.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(35)
    if subdiv:
        mod = obj.modifiers.new("subsurf", "SUBSURF")
        mod.levels = subdiv
        mod.render_levels = subdiv
    apply_modifiers(obj)
    finish_normals(obj.data, sharp)

    verts = obj.data.vertices
    lo = Vector((min(v.co.x for v in verts), min(v.co.y for v in verts), min(v.co.z for v in verts)))
    hi = Vector((max(v.co.x for v in verts), max(v.co.y for v in verts), max(v.co.z for v in verts)))
    center = (lo + hi) / 2
    obj.data.transform(Matrix.Translation(-center))
    obj.location = center
    obj.parent = ROOT_OBJ

    mat = MATERIALS[mat_key]
    obj.data.materials.append(mat)
    lx, fx, ux = explode
    obj["part_id"] = part_id
    obj["label"] = label
    obj["assembly"] = assembly
    obj["material"] = mat["label"]
    obj["spec"] = spec
    obj["explode"] = [float(lx), float(ux), float(fx)]
    size = hi - lo
    obj["size_mm"] = [round(size.x * 1000), round(size.z * 1000), round(size.y * 1000)]

    blender_offset = Vector((lx, -fx, ux))
    for i in range(3):
        fc = obj.driver_add("location", i)
        drv = fc.driver
        drv.type = "SCRIPTED"
        var = drv.variables.new()
        var.name = "e"
        var.type = "SINGLE_PROP"
        var.targets[0].id = ROOT_OBJ
        var.targets[0].data_path = '["explode"]'
        drv.expression = f"{center[i]:.6f}+e*{blender_offset[i]:.6f}"
    PARTS.append(obj)
    return obj


def mirrored(build, part_id, label, *args, explode=(0, 0, 0), **kwargs):
    """Build left (+X) and right (-X) copies. build(bm, side) where side is +1 / -1."""
    for side, tag, name in ((1, "l", "left"), (-1, "r", "right")):
        bm = bmesh.new()
        build(bm, side)
        ex = (explode[0] * side, explode[1], explode[2])
        add_part(bm, f"{part_id}_{tag}", f"{label} ({name})", *args, explode=ex, **kwargs)


# --------------------------------------------------------------------------
# Frame
# --------------------------------------------------------------------------

HEAD_T0, HEAD_T1 = 0.975, 1.160
LOWER_CLAMP_T = (0.925, 0.968)
UPPER_CLAMP_T = (1.168, 1.205)


def ap(t, off=0.0, x=0.0):
    f, u = axis_fu(t, off)
    return V(x, f, u)


def build_frame():
    a = "Frame"

    bm = bmesh.new()
    bm_sweep(bm, [ap(HEAD_T0 - 0.005), ap(HEAD_T1 + 0.005)], [0.029, 0.029], circle2d(20), FWD)
    bm_sweep(bm, [ap(HEAD_T0 - 0.012), ap(HEAD_T0 + 0.006)], [0.033, 0.033], circle2d(20), FWD)
    bm_sweep(bm, [ap(HEAD_T1 - 0.006), ap(HEAD_T1 + 0.012)], [0.033, 0.033], circle2d(20), FWD)
    add_part(
        bm, "frame_steering_head", "Steering head", a, "frame_orange",
        "Forged steering head, 63.9 deg head angle (26.1 deg rake)",
    )

    oval = rounded_rect2d(2.0, 2.0, 0.75, 4)

    def spar(bm, side):
        pts = [
            ap(HEAD_T1 - 0.03, -0.01, 0.022 * side),
            V(0.080 * side, 0.250, 0.955),
            V(0.122 * side, 0.120, 0.905),
            V(0.132 * side, -0.010, 0.835),
            V(0.134 * side, -0.090, 0.745),
            V(0.136 * side, -0.135, 0.620),
            V(0.136 * side, -0.140, 0.500),
            V(0.134 * side, -0.115, 0.400),
            V(0.120 * side, -0.065, 0.395),
        ]
        radii = [(0.022, 0.012)] * 3 + [(0.026, 0.013)] * 3 + [(0.032, 0.013)] * 3
        path, rr = catmull(pts, radii, 8)
        bm_sweep(bm, path, rr, oval, LEFT * side)
        bm_box(
            bm, V(0.136 * side, SWINGARM_PIVOT[0], SWINGARM_PIVOT[1]), (0.014, 0.085, 0.11),
        )
        bm_cyl(bm, V(0.128 * side, *SWINGARM_PIVOT), V(0.146 * side, *SWINGARM_PIVOT), 0.024, 16, UP)

    mirrored(
        spar, "frame_main_spar", "Main frame spar", a, "frame_orange",
        "25CrMo4 oval tube, steering head to swingarm pivot plate", explode=(0.0, 0.0, 0.0),
    )

    bm = bmesh.new()
    pts = [ap(HEAD_T0 + 0.01, 0.0), V(0, 0.435, 0.80), V(0, 0.405, 0.66), V(0, 0.385, 0.585)]
    path, rr = catmull(pts, [0.019, 0.018, 0.017, 0.017], 8)
    bm_sweep(bm, path, rr, circle2d(16), LEFT)
    add_part(
        bm, "frame_downtube", "Down tube", a, "frame_orange",
        "Single front down tube, splits into the twin cradle", explode=(0, 0.32, 0.05),
    )

    def cradle(bm, side):
        pts = [
            V(0.0, 0.385, 0.590),
            V(0.035 * side, 0.372, 0.540),
            V(0.058 * side, 0.335, 0.455),
            V(0.065 * side, 0.270, 0.402),
            V(0.072 * side, 0.120, 0.392),
            V(0.090 * side, -0.010, 0.392),
            V(0.120 * side, -0.065, 0.398),
        ]
        path, rr = catmull(pts, [0.014] * len(pts), 8)
        bm_sweep(bm, path, rr, circle2d(12), UP)

    mirrored(
        cradle, "frame_cradle", "Lower cradle rail", a, "frame_orange",
        "Double-cradle lower rail under the engine", explode=(0.12, 0.0, -0.32),
    )

    bm = bmesh.new()
    sf, su = SHOCK_TOP
    bm_box(bm, V(0, sf + 0.01, su + 0.045), (0.27, 0.07, 0.03))
    bm_box(bm, V(0.02, sf, su + 0.012), (0.012, 0.05, 0.06))
    bm_box(bm, V(-0.02, sf, su + 0.012), (0.012, 0.05, 0.06))
    bm_cyl(bm, V(-0.03, sf, su), V(0.03, sf, su), 0.008, 10, UP)
    add_part(
        bm, "frame_shock_mount", "Upper shock mount", a, "frame_orange",
        "Forged cross member carrying the shock top eye", explode=(0, -0.05, 0.42), bevel=0.003,
    )

    bm = bmesh.new()
    for x in (0.087, -0.087):
        bm_box(bm, V(x, 0.33, 0.50), (0.006, 0.07, 0.09))
        bm_box(bm, V(x, 0.10, 0.70), (0.006, 0.08, 0.10))
    add_part(
        bm, "frame_engine_mounts", "Engine mounts", a, "steel",
        "Front and top engine hanger plates", explode=(0, 0.1, -0.12), bevel=0.002,
    )

    def peg(bm, side):
        x0, x1 = 0.125 * side, 0.235 * side
        f, u = -0.115, 0.415
        bm_box(bm, V((x0 + x1) / 2, f, u), (abs(x1 - x0), 0.055, 0.016))
        for k in range(5):
            xx = x0 + (x1 - x0) * (0.15 + 0.17 * k)
            bm_box(bm, V(xx, f + 0.024, u + 0.012), (0.006, 0.006, 0.012))
            bm_box(bm, V(xx, f - 0.024, u + 0.012), (0.006, 0.006, 0.012))
        bm_cyl(bm, V(0.125 * side, f, u - 0.01), V(0.14 * side, f, u - 0.01), 0.008, 10, UP)

    mirrored(
        peg, "footpeg", "Footpeg", a, "steel",
        "Self-cleaning steel footpeg on a spring-loaded pivot", explode=(0.38, 0.0, 0.0), bevel=0.0015,
    )


# --------------------------------------------------------------------------
# Subframe, airbox, bodywork
# --------------------------------------------------------------------------


def build_subframe_and_body():
    a = "Subframe"

    def subframe(bm, side):
        top = [V(0.115 * side, -0.050, 0.835), V(0.118 * side, -0.25, 0.875), V(0.10 * side, -0.48, 0.895), V(0.085 * side, -0.66, 0.915)]
        path, rr = catmull(top, [(0.018, 0.009)] * 4, 6)
        bm_sweep(bm, path, rr, rounded_rect2d(2.0, 2.0, 0.6, 3), LEFT * side)
        low = [V(0.128 * side, -0.150, 0.640), V(0.120 * side, -0.32, 0.745), V(0.105 * side, -0.48, 0.86)]
        path, rr = catmull(low, [(0.013, 0.008)] * 3, 6)
        bm_sweep(bm, path, rr, rounded_rect2d(2.0, 2.0, 0.6, 3), LEFT * side)

    mirrored(
        subframe, "subframe_side", "Subframe side", a, "polyamide",
        "Hybrid polyamide / aluminum subframe rail", explode=(0.18, -0.38, 0.22),
    )

    bm = bmesh.new()
    path = [V(0, f, 0) for f in (-0.09, -0.16, -0.25, -0.34, -0.42, -0.47)]
    tops = [0.865, 0.88, 0.895, 0.905, 0.91, 0.91]
    bots = [0.66, 0.665, 0.69, 0.73, 0.78, 0.83]
    widths = [0.17, 0.20, 0.21, 0.21, 0.19, 0.15]
    secs = []
    for i, p in enumerate(path):
        w = widths[i]
        loop = [(x, z) for x, z in rounded_rect2d(w, tops[i] - bots[i], 0.025, 3)]
        mid = (tops[i] + bots[i]) / 2
        secs.append([Vector((x, p.y, mid + z)) for x, z in loop])
    bm_loft(bm, secs)
    add_part(
        bm, "airbox", "Airbox", a, "plastic_black",
        "Sealed airbox under the seat, filter from the top", explode=(0, -0.3, 0.32), subdiv=1,
    )

    b = "Bodywork"

    bm = bmesh.new()
    fs = [0.36, 0.30, 0.22, 0.14, 0.06, 0.0]
    secs = []
    for i, f in enumerate(fs):
        s = i / (len(fs) - 1)
        top = 0.955 + 0.02 * math.sin(math.pi * s * 0.9)
        bot = 0.80 if f > 0.1 else 0.83
        w = 0.15 + 0.10 * math.sin(math.pi * min(1, s * 1.2))
        loop = rounded_rect2d(w, top - bot, 0.04, 4)
        secs.append([V(x, f, (top + bot) / 2 + z) for x, z in loop])
    bm_loft(bm, secs)
    add_part(
        bm, "fuel_tank", "Fuel tank", b, "tank",
        "Translucent polyethylene, 7.2 L, fuel pump inside", explode=(0, 0.05, 0.48), subdiv=1,
    )

    bm = bmesh.new()
    pts = [V(0, 0.33, 0.985), V(0, 0.22, 0.972), V(0, 0.08, 0.960), V(0, -0.10, 0.958), V(0, -0.30, 0.957), V(0, -0.50, 0.952), V(0, -0.64, 0.945)]
    path, _ = catmull(pts, None, 4)

    def seat_sec(i, s):
        w = 0.11 + 0.15 * min(1.0, s * 1.9) - 0.04 * max(0.0, s - 0.85) * 6
        h = 0.065 + 0.02 * min(1.0, s * 2)
        rect = rounded_rect2d(w, h, 0.016, 4)
        return [(x, y - h / 2) for x, y in rect]

    secs = path_sections(path, seat_sec)
    bm_loft(bm, secs)
    add_part(
        bm, "seat", "Seat", b, "seat",
        "Flat-profile seat, top at 958 mm unladen", explode=(0, -0.05, 0.62), subdiv=1,
    )

    def shroud(bm, side):
        nf, nu = 18, 10
        f0, f1 = 0.10, 0.52
        grid = []
        for i in range(nf + 1):
            s = i / nf
            f = f0 + (f1 - f0) * s
            top = 0.985 - 0.06 * s * s + 0.02 * math.sin(math.pi * s)
            bot = 0.70 - 0.13 * math.sin(math.pi * min(1, s * 1.15)) + 0.14 * s ** 3
            row = []
            for j in range(nu + 1):
                v = j / nu
                u = bot + (top - bot) * v
                bulge = 0.022 * math.sin(math.pi * s) * math.sin(math.pi * v)
                x = (0.150 + 0.02 * s + bulge - 0.04 * v * v) * side
                row.append(bm.verts.new(V(x, f, u)))
            grid.append(row)
        for i in range(nf):
            for j in range(nu):
                q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
                bm.faces.new(q if side > 0 else tuple(reversed(q)))

    mirrored(
        shroud, "radiator_shroud", "Radiator shroud", b, "plastic_orange",
        "Radiator shroud, graphics removed", explode=(0.42, 0.05, 0.12), solidify=0.004, sharp=60,
    )

    def side_panel(bm, side):
        nf, nu = 16, 8
        f0, f1 = -0.64, -0.17
        grid = []
        for i in range(nf + 1):
            s = i / nf
            f = f1 - (f1 - f0) * s
            top = 0.915 + 0.01 * s
            bot = 0.63 + 0.22 * s ** 1.3
            row = []
            for j in range(nu + 1):
                v = j / nu
                u = bot + (top - bot) * v
                bulge = 0.018 * math.sin(math.pi * s) * math.sin(math.pi * v)
                x = (0.128 + bulge - 0.03 * s) * side
                row.append(bm.verts.new(V(x, f, u)))
            grid.append(row)
        for i in range(nf):
            for j in range(nu):
                q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
                bm.faces.new(tuple(reversed(q)) if side > 0 else q)

    mirrored(
        side_panel, "side_number_plate", "Side number plate", b, "plastic_white",
        "Side panel / number plate, blank", explode=(0.42, -0.1, 0.05), solidify=0.004, sharp=60,
    )

    bm = bmesh.new()
    pts = [V(0, -0.30, 0.915), V(0, -0.50, 0.920), V(0, -0.70, 0.935), V(0, -0.86, 0.965), V(0, -0.97, 1.005)]
    path, _ = catmull(pts, None, 5)

    def rf_sec(i, s):
        w = 0.25 - 0.08 * s ** 1.5
        return shell_section(w, 0.06 - 0.02 * s, 0.004, 16, 2.2)

    bm_loft(bm, path_sections(path, rf_sec))
    add_part(
        bm, "rear_fender", "Rear fender", b, "plastic_orange",
        "Rear fender with integrated tail", explode=(0, -0.42, 0.42), subdiv=1, sharp=70,
    )

    bm = bmesh.new()
    fa_f, fa_u = FRONT_AXLE
    lc_f, lc_u = axis_fu(LOWER_CLAMP_T[0], CLAMP_OFFSET * 0.4)
    pts = [
        V(0, lc_f + 0.02, lc_u - 0.028),
        V(0, lc_f + 0.14, lc_u - 0.045),
        V(0, fa_f + 0.05, fa_u + FRONT_R + 0.06),
        V(0, fa_f + 0.20, fa_u + FRONT_R + 0.025),
        V(0, fa_f + 0.32, fa_u + FRONT_R - 0.05),
        V(0, fa_f + 0.39, fa_u + FRONT_R - 0.10),
    ]
    path, _ = catmull(pts, None, 5)

    def ff_sec(i, s):
        w = 0.15 + 0.03 * math.sin(math.pi * s)
        return shell_section(w, 0.055 * math.sin(math.pi * min(1, 0.15 + s)), 0.004, 16, 2.2)

    bm_loft(bm, path_sections(path, ff_sec))
    add_part(
        bm, "front_fender", "Front fender", b, "plastic_orange",
        "Front fender, bolted under the lower triple clamp", explode=(0, 0.55, 0.12), subdiv=1, sharp=70,
    )

    bm = bmesh.new()
    t_mid = 1.06
    plate_path = [ap(t_mid + d, 0.085 + 0.25 * d * d) for d in (-0.15, -0.075, 0.0, 0.075, 0.13)]

    def plate_sec(i, s):
        w = 0.20 + 0.06 * math.sin(math.pi * s)
        return shell_section(w, -0.03, 0.004, 14, 2.0)

    bm_loft(bm, path_sections(plate_path, plate_sec))
    add_part(
        bm, "front_number_plate", "Front number plate", b, "plastic_white",
        "Front number plate, blank", explode=(0, 0.68, 0.18), subdiv=1, sharp=70,
    )

    bm = bmesh.new()
    gc = GROUND_CLEARANCE
    outline = [(0.335, 0.43), (0.31, gc + 0.012), (0.24, gc), (-0.05, gc), (-0.09, gc + 0.02), (-0.10, 0.40), (0.25, 0.392)]
    side_prism(bm, outline, -0.085, 0.085)
    add_part(
        bm, "skid_plate", "Skid plate", b, "plastic_black",
        "Engine skid plate, sets the 359 mm ground clearance", explode=(0, 0.0, -0.5), bevel=0.008,
    )


# --------------------------------------------------------------------------
# Engine
# --------------------------------------------------------------------------

CRANK = (0.115, 0.485)
CYL_TILT = math.radians(9)
CYL_DIR = (math.sin(CYL_TILT), math.cos(CYL_TILT))


def cyl_point(along, fwd=0.0, x=0.0):
    f = CRANK[0] + CYL_DIR[0] * along + CYL_DIR[1] * fwd
    u = CRANK[1] + CYL_DIR[1] * along - CYL_DIR[0] * fwd
    return V(x, f, u)


def build_engine():
    a = "Engine"

    bm = bmesh.new()
    outline = [
        (0.275, 0.505), (0.262, 0.44), (0.21, 0.418), (0.05, 0.412), (-0.07, 0.425),
        (-0.115, 0.47), (-0.12, 0.54), (-0.085, 0.605), (0.02, 0.625), (0.12, 0.60), (0.22, 0.585),
    ]
    side_prism(bm, outline, -0.078, 0.078)
    add_part(
        bm, "crankcase", "Crankcases", a, "engine",
        "Split crankcases, 5-speed gearbox, 249 cc 2-stroke", explode=(0, 0.08, -0.34), bevel=0.012,
    )

    bm = bmesh.new()
    c = V(0, 0.005, 0.500)
    prof = [(0.0, -0.078), (0.088, -0.078), (0.092, -0.095), (0.085, -0.118), (0.06, -0.128), (0.0, -0.128)]
    bm_lathe(bm, prof, c, 40, closed=True)
    add_part(
        bm, "clutch_cover", "Clutch cover", a, "engine_cover",
        "Covers the wet DDS multi-disc clutch, Brembo hydraulic actuation", explode=(-0.36, 0.0, -0.1),
    )

    bm = bmesh.new()
    c = V(0, 0.165, 0.475)
    prof = [(0.0, 0.078), (0.066, 0.078), (0.068, 0.092), (0.055, 0.106), (0.0, 0.108)]
    bm_lathe(bm, prof, c, 36, closed=True)
    add_part(
        bm, "ignition_cover", "Ignition cover", a, "engine_cover",
        "Covers the stator and flywheel", explode=(0.36, 0.0, -0.1),
    )

    bm = bmesh.new()
    bm_cyl(bm, V(0.055, -0.035, 0.585), V(-0.055, -0.035, 0.585), 0.024, 16, UP)
    add_part(
        bm, "starter_motor", "Starter motor", a, "anodized_black",
        "Electric starter behind the cylinder", explode=(0.0, -0.1, 0.25),
    )

    bm = bmesh.new()
    section = rounded_rect2d(0.135, 0.125, 0.02, 3)
    secs = []
    for along in (0.09, 0.13, 0.17, 0.215):
        secs.append([cyl_point(along, y, x) for x, y in section])
    bm_loft(bm, secs)
    bm_box(bm, cyl_point(0.165, 0.075), (0.09, 0.04, 0.05), (LEFT, FWD, UP))
    add_part(
        bm, "cylinder", "Cylinder", a, "engine",
        "Liquid-cooled cylinder, 66.4 x 72 mm, electronic power valve", explode=(0, 0.08, 0.08), bevel=0.004,
    )

    bm = bmesh.new()
    section = rounded_rect2d(0.13, 0.12, 0.03, 4)
    secs = [[cyl_point(along, y, x) for x, y in section] for along in (0.215, 0.24)]
    small = rounded_rect2d(0.10, 0.09, 0.03, 4)
    secs.append([cyl_point(0.265, y, x) for x, y in small])
    bm_loft(bm, secs)
    bm_cyl(bm, cyl_point(0.262, -0.005), cyl_point(0.30, -0.005), 0.011, 10)
    bm_cyl(bm, cyl_point(0.248, 0.05), cyl_point(0.248, 0.05) + FWD * 0.04, 0.012, 10)
    add_part(
        bm, "cylinder_head", "Cylinder head", a, "engine_cover",
        "Head with spark plug and coolant outlet", explode=(0, 0.08, 0.26), bevel=0.003,
    )

    bm = bmesh.new()
    p0 = cyl_point(0.14, -0.06)
    p1 = p0 + FWD * -0.10 + UP * 0.05
    bm_cyl(bm, p0, p1, 0.026, 16)
    bm_cyl(bm, p1, p1 + FWD * -0.06 + UP * 0.03 + LEFT * 0.03, 0.03, 16)
    add_part(
        bm, "throttle_body", "Throttle body and reed", a, "alu",
        "Keihin EFI throttle body, 39 mm, into the reed block", explode=(0.0, -0.22, 0.2),
    )

    bm = bmesh.new()
    ex = cyl_point(0.15, 0.075)
    pts = [
        ex,
        ex + Vector((-0.005, -0.06, -0.01)),
        V(-0.02, 0.385, 0.53),
        V(-0.05, 0.395, 0.43),
        V(-0.10, 0.34, 0.385),
        V(-0.135, 0.20, 0.42),
        V(-0.150, 0.04, 0.53),
        V(-0.148, -0.10, 0.63),
        V(-0.140, -0.22, 0.70),
        V(-0.135, -0.29, 0.73),
    ]
    radii = [0.019, 0.021, 0.028, 0.038, 0.050, 0.056, 0.054, 0.040, 0.024, 0.017]
    bm_tube(bm, pts, 0.0, 8, circle2d(20), radii=radii)
    add_part(
        bm, "expansion_chamber", "Expansion chamber", a, "steel",
        "Two-stroke expansion chamber, runs down the front and back along the right", explode=(-0.3, 0.32, -0.08),
    )

    bm = bmesh.new()
    s0, s1 = V(-0.133, -0.27, 0.722), V(-0.118, -0.72, 0.868)
    d = (s1 - s0).normalized()
    path = [s0 + d * k for k in (0.0, 0.04, 0.06, 0.40, 0.44, 0.47)]
    radii = [0.018, 0.020, 0.040, 0.041, 0.034, 0.012]
    bm_sweep(bm, path, radii, circle2d(22), UP)
    add_part(
        bm, "silencer", "Silencer", a, "alu",
        "Aluminum silencer, right side", explode=(-0.3, -0.42, 0.05),
    )

    def radiator(bm, side):
        x = 0.112 * side
        bm_box(bm, V(x, 0.29, 0.715), (0.032, 0.17, 0.30), (LEFT, FWD, UP))
        bm_cyl(bm, V(x, 0.29, 0.875), V(x, 0.29, 0.905), 0.012, 10)
        bm_box(bm, V(x, 0.29, 0.555), (0.034, 0.12, 0.02))

    mirrored(
        radiator, "radiator", "Radiator", a, "radiator",
        "Aluminum radiator, either side of the down tube", explode=(0.34, 0.14, 0.0), bevel=0.003,
    )

    bm = bmesh.new()
    hoses = [
        [cyl_point(0.25, 0.05) + FWD * 0.04, V(0.03, 0.27, 0.80), V(0.096, 0.30, 0.87)],
        [cyl_point(0.25, 0.05) + FWD * 0.04, V(-0.03, 0.27, 0.80), V(-0.096, 0.30, 0.87)],
        [V(0.09, 0.27, 0.555), V(0.06, 0.20, 0.50), V(0.07, 0.10, 0.47)],
    ]
    for h in hoses:
        bm_tube(bm, h, 0.009, 8, circle2d(10))
    add_part(
        bm, "coolant_hoses", "Coolant hoses", a, "hose",
        "Radiator to head and water pump", explode=(0, 0.18, 0.15),
    )

    bm = bmesh.new()
    piv = V(0.085, -0.05, 0.395)
    tip = V(0.125, 0.085, 0.425)
    bm_tube(bm, [piv, V(0.105, 0.02, 0.405), tip], 0.007, 6, circle2d(8))
    bm_cyl(bm, tip + LEFT * -0.005, tip + LEFT * 0.04, 0.008, 10, UP)
    add_part(
        bm, "shift_lever", "Shift lever", a, "steel",
        "Forged shift lever, folding tip", explode=(0.32, 0.05, 0.0),
    )


# --------------------------------------------------------------------------
# Front end
# --------------------------------------------------------------------------

FORK_HALF_SPACING = 0.108


def build_front_end():
    a = "Front end"

    samples = []
    for cx, cy, r in ((FORK_HALF_SPACING, CLAMP_OFFSET, 0.041), (-FORK_HALF_SPACING, CLAMP_OFFSET, 0.041), (0.0, -0.004, 0.034)):
        for k in range(32):
            th = 2 * math.pi * k / 32
            samples.append(Vector((cx + r * math.cos(th), cy + r * math.sin(th))))
    clamp_outline = [(p.x, p.y) for p in convex_hull_2d(samples)]

    def clamp_part(t0, t1):
        bm = bmesh.new()
        origin = ap(0.0)
        bm_prism(bm, clamp_outline, origin, LEFT, AXIS_N, AXIS_DIR, t0, t1)
        return bm

    bm = clamp_part(*UPPER_CLAMP_T)
    add_part(
        bm, "upper_triple_clamp", "Upper triple clamp", a, "anodized_orange",
        "CNC-machined, 22 mm offset, hour meter on top", explode=(0, 0.42, 0.48), bevel=0.004,
    )
    bm = clamp_part(*LOWER_CLAMP_T)
    add_part(
        bm, "lower_triple_clamp", "Lower triple clamp", a, "anodized_orange",
        "CNC-machined, 22 mm offset, carries the steering stem", explode=(0, 0.42, 0.06), bevel=0.004,
    )

    bm = bmesh.new()
    bm_cyl(bm, ap(LOWER_CLAMP_T[0] - 0.01), ap(UPPER_CLAMP_T[1] + 0.012), 0.0155, 14, FWD)
    add_part(
        bm, "steering_stem", "Steering stem", a, "steel",
        "Steering stem through the head bearings", explode=(0, 0.42, 0.26),
    )

    top_t = UPPER_CLAMP_T[1] + 0.035

    def fork(bm, side):
        x = FORK_HALF_SPACING * side
        outer0, outer1 = 0.765, top_t
        bm_cyl(bm, ap(outer0, CLAMP_OFFSET, x), ap(outer1, CLAMP_OFFSET, x), 0.0285, 24, FWD)
        bm_cyl(bm, ap(outer0 - 0.012, CLAMP_OFFSET, x), ap(outer0 + 0.012, CLAMP_OFFSET, x), 0.031, 24, FWD)
        bm_cyl(bm, ap(top_t, CLAMP_OFFSET, x), ap(top_t + 0.018, CLAMP_OFFSET, x), 0.02, 18, FWD)

    mirrored(
        fork, "fork_outer_tube", "Fork outer tube", a, "anodized_black",
        "WP XACT 48 mm USD; left leg air spring, right leg damping", explode=(0.26, 0.55, 0.22),
    )

    def fork_inner(bm, side):
        x = FORK_HALF_SPACING * side
        bm_cyl(bm, ap(AXLE_T - 0.01, CLAMP_OFFSET, x), ap(0.83, CLAMP_OFFSET, x), 0.024, 22, FWD)
        lug_c = ap(AXLE_T, CLAMP_OFFSET + LUG_OFFSET * 0.5, x)
        bm_box(bm, lug_c, (0.05, LUG_OFFSET + 0.055, 0.075), (LEFT, AXIS_N, AXIS_DIR))
        bm_cyl(bm, ap(AXLE_T, AXLE_OFFSET, x - 0.026 * side), ap(AXLE_T, AXLE_OFFSET, x + 0.026 * side), 0.022, 16, UP)

    mirrored(
        fork_inner, "fork_inner_tube", "Fork stanchion and axle lug", a, "fork_tube",
        "48 mm stanchion, 310 mm travel", explode=(0.26, 0.55, -0.05), bevel=0.002,
    )

    def guard(bm, side):
        x = FORK_HALF_SPACING * side
        prof = []
        for k in range(13):
            ang = math.radians(-115 + 230 * k / 12)
            prof.append((math.sin(ang) * 0.034, math.cos(ang) * 0.034))
        for k in range(12, -1, -1):
            ang = math.radians(-115 + 230 * k / 12)
            prof.append((math.sin(ang) * 0.030, math.cos(ang) * 0.030))
        path = [ap(t, CLAMP_OFFSET, x) for t in (AXLE_T + 0.05, AXLE_T + 0.2, AXLE_T + 0.33)]
        bm_sweep(bm, path, [1.0, 1.0, 1.0], [(px, py) for px, py in prof], AXIS_N)

    mirrored(
        guard, "fork_guard", "Fork guard", a, "plastic_black",
        "Stanchion guard against roost", explode=(0.36, 0.62, -0.05), sharp=70,
    )

    bm = bmesh.new()
    bm_cyl(bm, ap(AXLE_T, AXLE_OFFSET, 0.135), ap(AXLE_T, AXLE_OFFSET, -0.135), 0.0115, 14, UP)
    add_part(
        bm, "front_axle", "Front axle", a, "steel",
        "Hollow front axle", explode=(0.5, 0.9, 0.0),
    )

    bar_base_f, bar_base_u = axis_fu(UPPER_CLAMP_T[1], -0.005)
    bc = V(0, bar_base_f - 0.012, bar_base_u + 0.042)

    bm = bmesh.new()
    for x in (0.032, -0.032):
        bm_box(bm, V(x, bar_base_f, bar_base_u + 0.02), (0.035, 0.05, 0.04))
    bm_box(bm, V(0, bar_base_f - 0.012, bar_base_u + 0.058), (0.11, 0.045, 0.02))
    add_part(
        bm, "bar_mount", "Handlebar mount", a, "anodized_orange",
        "Topology-optimized, rubber-damped bar clamp", explode=(0, 0.42, 0.72), bevel=0.004,
    )

    half_w = 0.405
    bar_pts = []
    for x in (-half_w, -0.32, -0.22, -0.12, 0.0, 0.12, 0.22, 0.32, half_w):
        ax_ = abs(x)
        rise = 0.0 if ax_ < 0.13 else 0.085 * min(1.0, (ax_ - 0.13) / 0.15) ** 1.2
        back = 0.0 if ax_ < 0.13 else 0.06 * min(1.0, (ax_ - 0.13) / 0.2)
        bar_pts.append(bc + LEFT * x + UP * rise + FWD * (-back))
    radii = [0.011 if abs(p.x) > 0.13 else 0.014 for p in bar_pts]
    bm = bmesh.new()
    path, rr = catmull(bar_pts, radii, 6)
    bm_sweep(bm, path, rr, circle2d(16), UP)
    add_part(
        bm, "handlebar", "Handlebar", a, "alu",
        "Neken aluminum bar, 28 / 22 mm taper, 810 mm wide", explode=(0, 0.42, 0.88),
    )
    grip_end_l, grip_end_r = bar_pts[-1], bar_pts[0]
    grip_dir_l = (bar_pts[-1] - bar_pts[-2]).normalized()

    def grip(bm, side):
        end = grip_end_l if side > 0 else grip_end_r
        dirv = grip_dir_l if side > 0 else Vector((-grip_dir_l.x, grip_dir_l.y, grip_dir_l.z))
        bm_cyl(bm, end - dirv * 0.125, end + dirv * 0.005, 0.0165, 16, UP)

    mirrored(grip, "grip", "Grip", a, "rubber", "Lock-on grip", explode=(0.18, 0.42, 0.88))

    def controls(bm, side):
        end = grip_end_l if side > 0 else grip_end_r
        dirv = grip_dir_l if side > 0 else Vector((-grip_dir_l.x, grip_dir_l.y, grip_dir_l.z))
        perch = end - dirv * 0.16
        bm_box(bm, perch, (0.035, 0.035, 0.035))
        bm_box(bm, perch + UP * 0.03 + FWD * -0.005, (0.04, 0.03, 0.025))
        lever = [perch + FWD * 0.02, perch + FWD * 0.05 + dirv * 0.06 + UP * -0.005, perch + FWD * 0.045 + dirv * 0.16 + UP * -0.015]
        bm_tube(bm, lever, 0.0055, 6, rounded_rect2d(1.0, 2.0, 0.45, 2))

    mirrored(
        controls, "lever_assembly", "Lever and master cylinder", a, "anodized_black",
        "Brembo hydraulic clutch (left) / front brake master (right)", explode=(0.3, 0.5, 0.82), bevel=0.002,
    )

    fa = V(0, *FRONT_AXLE)
    end_r = grip_end_r
    perch_r = end_r - Vector((-grip_dir_l.x, grip_dir_l.y, grip_dir_l.z)) * 0.16
    caliper_ang = math.radians(150)
    cal = fa + LEFT * 0.0 + FWD * (0.105 * math.cos(caliper_ang)) + UP * (0.105 * math.sin(caliper_ang))
    bm = bmesh.new()
    bm_tube(
        bm,
        [
            perch_r + FWD * 0.02,
            ap(1.25, 0.04, -0.12),
            ap(1.12, 0.055, -0.02),
            ap(0.95, 0.06, 0.05),
            ap(0.84, 0.06, 0.112),
            ap(0.62, 0.045, 0.138),
            cal + LEFT * 0.135 + UP * 0.03,
        ],
        0.004, 8, circle2d(8),
    )
    add_part(
        bm, "front_brake_hose", "Front brake hose", a, "hose",
        "Brake line, master cylinder to caliper", explode=(0.35, 0.6, 0.35),
    )


# --------------------------------------------------------------------------
# Wheels
# --------------------------------------------------------------------------


def tire_mesh(bm, center, rim_r, outer_r, width, knob_rows):
    carcass_r = outer_r - 0.013
    h = carcass_r - rim_r
    prof = []
    for k in range(24):
        phi = -math.pi / 2 + 2 * math.pi * k / 24
        c, s = math.cos(phi), math.sin(phi)
        sc = math.copysign(abs(c) ** 0.75, c)
        ss = math.copysign(abs(s) ** 0.85, s)
        r = rim_r + h * (0.5 + 0.5 * ss)
        ax = (width / 2) * sc * (0.75 + 0.25 * (0.5 + 0.5 * ss) ** 0.3)
        prof.append((max(r, rim_r - 0.002), ax))
    bm_lathe(bm, prof, center, 64, closed=True)
    count = 44
    for i in range(count):
        th = 2 * math.pi * i / count
        radial = Vector((0, math.cos(th), math.sin(th)))
        tang = Vector((0, -math.sin(th), math.cos(th)))
        for ax, size, drop in knob_rows[i % 2]:
            r = carcass_r + 0.006 - drop
            bm_box(bm, center + LEFT * ax + radial * r, (size[0], size[2], size[1]), (LEFT, radial, tang))


def rim_mesh(bm, center, rim_r, rim_w):
    hw = rim_w / 2
    prof = [
        (rim_r + 0.009, hw), (rim_r + 0.002, hw - 0.004), (rim_r, hw * 0.55), (rim_r - 0.010, hw * 0.25),
        (rim_r - 0.010, -hw * 0.25), (rim_r, -hw * 0.55), (rim_r + 0.002, -hw + 0.004), (rim_r + 0.009, -hw),
        (rim_r + 0.002, -hw - 0.002), (rim_r - 0.022, -hw * 0.45), (rim_r - 0.026, 0.0), (rim_r - 0.022, hw * 0.45),
        (rim_r + 0.002, hw + 0.002),
    ]
    bm_lathe(bm, prof, center, 72, closed=True)


def hub_mesh(bm, center, hub_w, drum_r):
    hw = hub_w / 2
    half = [
        (0.013, -hw - 0.006), (0.022, -hw - 0.006), (0.024, -hw), (0.046, -hw + 0.004), (0.052, -hw + 0.010),
        (0.046, -hw + 0.016), (drum_r, -hw + 0.026), (drum_r * 0.92, -0.01),
    ]
    prof = half + [(r, -x) for r, x in reversed(half)]
    prof += [(0.013, hw + 0.006 - 0.001), (0.013, -hw - 0.006 + 0.001)]
    bm_lathe(bm, prof, center, 40, closed=True)


def spokes_mesh(bm, center, hub_w, rim_r):
    flange_r = 0.048
    for i in range(36):
        side = 1 if i % 2 == 0 else -1
        th_h = 2 * math.pi * i / 36
        cross = math.radians(32) * (1 if (i // 2) % 2 == 0 else -1)
        th_r = th_h + cross
        ax_h = (hub_w / 2 - 0.006) * side
        p0 = center + Vector((ax_h, flange_r * math.cos(th_h), flange_r * math.sin(th_h)))
        rr = rim_r - 0.024
        p1 = center + Vector((0.004 * side, rr * math.cos(th_r), rr * math.sin(th_r)))
        bm_cyl(bm, p0, p1, 0.0019, 5, LEFT)
        bm_cyl(bm, p1, p1 + (p1 - center).normalized() * 0.012, 0.0032, 6, LEFT)


def rotor_mesh(bm, center, r_out, r_in, x0, x1, waves):
    outer, inner = [], []
    seg = waves * 6
    for i in range(seg):
        th = 2 * math.pi * i / seg
        ro = r_out - 0.005 * (0.5 - 0.5 * math.cos(waves * th))
        outer.append((ro * math.cos(th), ro * math.sin(th)))
        inner.append((r_in * math.cos(th), r_in * math.sin(th)))
    lateral_ring(bm, outer, inner, center, x0, x1)
    carrier_o = [(r_in * 1.02 * math.cos(2 * math.pi * i / seg), r_in * 1.02 * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    carrier_i = [(0.03 * math.cos(2 * math.pi * i / seg), 0.03 * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    xm = (x0 + x1) / 2
    lateral_ring(bm, carrier_o, carrier_i, center, xm - 0.002, xm + 0.002)


def build_wheel(prefix, label, axle_fu, outer_r, rim_r, tire_w, rim_w, hub_w, front):
    a = f"{label} wheel"
    c = V(0, *axle_fu)
    fwd_sign = 1 if front else -1
    base = 0.95 * fwd_sign

    knob_front = [
        [(-0.026, (0.016, 0.018, 0.013), 0.002), (0.0, (0.018, 0.016, 0.014), 0.0), (0.026, (0.016, 0.018, 0.013), 0.002)],
        [(-0.036, (0.014, 0.016, 0.012), 0.012), (-0.012, (0.016, 0.014, 0.014), 0.0), (0.012, (0.016, 0.014, 0.014), 0.0), (0.036, (0.014, 0.016, 0.012), 0.012)],
    ]
    knob_rear = [
        [(-0.04, (0.022, 0.024, 0.016), 0.006), (-0.013, (0.022, 0.02, 0.017), 0.0), (0.013, (0.022, 0.02, 0.017), 0.0), (0.04, (0.022, 0.024, 0.016), 0.006)],
        [(-0.05, (0.018, 0.02, 0.014), 0.018), (0.0, (0.026, 0.02, 0.017), 0.0), (0.05, (0.018, 0.02, 0.014), 0.018)],
    ]
    bm = bmesh.new()
    tire_mesh(bm, c, rim_r, outer_r, tire_w, knob_front if front else knob_rear)
    size = "80/100-21" if front else "110/90-19"
    add_part(
        bm, f"{prefix}_tire", f"{label} tire", a, "rubber",
        f"{size} knobby, {outer_r * 2000:.0f} mm outside diameter", explode=(0, base * 1.25, 0.05), sharp=50,
    )

    bm = bmesh.new()
    rim_mesh(bm, c, rim_r, rim_w)
    rim_size = '1.60 x 21"' if front else '2.15 x 19"'
    add_part(
        bm, f"{prefix}_rim", f"{label} rim", a, "rim",
        f"Excel {rim_size}, 36 spokes", explode=(0, base * 1.05, 0.05),
    )

    bm = bmesh.new()
    spokes_mesh(bm, c, hub_w, rim_r)
    add_part(
        bm, f"{prefix}_spokes", f"{label} spokes", a, "steel",
        "36 steel spokes and nipples", explode=(0, base * 0.95, 0.05), sharp=80,
    )

    bm = bmesh.new()
    hub_mesh(bm, c, hub_w, 0.034)
    add_part(
        bm, f"{prefix}_hub", f"{label} hub", a, "anodized_orange",
        "CNC-machined hub", explode=(0, base * 0.85, 0.05),
    )

    side = 1 if front else -1
    disc_r = 0.130 if front else 0.110
    disc_in = 0.085 if front else 0.066
    x0 = side * (hub_w / 2 + 0.006)
    bm = bmesh.new()
    rotor_mesh(bm, c, disc_r, disc_in, x0, x0 + side * 0.003, 14 if front else 12)
    add_part(
        bm, f"{prefix}_disc", f"{label} brake disc", a, "rotor",
        f"{int(disc_r * 2000)} mm wave disc", explode=(side * 0.26, base * 0.85, 0.05), sharp=60,
    )

    bm = bmesh.new()
    ang = math.radians(150 if front else -110)
    rr = disc_r - 0.016
    cal = c + FWD * (rr * math.cos(ang)) + UP * (rr * math.sin(ang)) + LEFT * (x0 + side * 0.0015)
    tang = FWD * (-math.sin(ang)) + UP * math.cos(ang)
    radial = FWD * math.cos(ang) + UP * math.sin(ang)
    bm_box(bm, cal, (0.05, 0.085, 0.045), (LEFT, tang, radial))
    bm_box(bm, cal - radial * 0.03 + LEFT * side * 0.02, (0.012, 0.07, 0.04), (LEFT, tang, radial))
    add_part(
        bm, f"{prefix}_caliper", f"{label} brake caliper", a, "caliper",
        "Brembo twin-piston" if front else "Brembo single-piston", explode=(side * 0.38, base * 0.85, 0.05), bevel=0.005,
    )

    if not front:
        bm = bmesh.new()
        pr = CHAIN_PITCH / (2 * math.sin(math.pi / REAR_TEETH))
        outer = star2d(REAR_TEETH, pr + 0.0065, pr - 0.0055)
        inner = [(0.045 * math.cos(2 * math.pi * i / len(outer)), 0.045 * math.sin(2 * math.pi * i / len(outer))) for i in range(len(outer))]
        lateral_ring(bm, outer, inner, c, CHAIN_X - 0.003, CHAIN_X + 0.003)
        add_part(
            bm, "rear_sprocket", "Rear sprocket", a, "anodized_black",
            f"{REAR_TEETH}T, 520 pitch", explode=(0.3, base * 0.85, 0.05), sharp=60,
        )


# --------------------------------------------------------------------------
# Rear suspension and drive
# --------------------------------------------------------------------------


def build_rear():
    a = "Rear suspension"
    piv = SWINGARM_PIVOT
    ra = REAR_AXLE

    bm = bmesh.new()
    sec = rounded_rect2d(2.0, 2.0, 0.5, 3)
    for side in (1, -1):
        pts = [
            V(0.105 * side, piv[0] - 0.01, piv[1]),
            V(0.110 * side, piv[0] - 0.12, piv[1] - 0.02),
            V(0.112 * side, -0.48, 0.385),
            V(0.110 * side, -0.66, 0.352),
            V(0.108 * side, ra[0] - 0.03, ra[1] + 0.002),
        ]
        radii = [(0.016, 0.036), (0.016, 0.034), (0.015, 0.028), (0.013, 0.023), (0.012, 0.021)]
        path, rr = catmull(pts, radii, 8)
        bm_sweep(bm, path, rr, sec, UP)
    bm_cyl(bm, V(0.125, *piv), V(-0.125, *piv), 0.022, 18, UP)
    bm_box(bm, V(0, piv[0] - 0.13, piv[1] - 0.005), (0.21, 0.05, 0.045))
    bm_box(bm, V(0, -0.27, 0.388), (0.06, 0.05, 0.03))
    add_part(
        bm, "swingarm", "Swingarm", a, "alu_cast",
        "Hollow one-piece die-cast aluminum swingarm, about 585 mm pivot to axle", explode=(0, -0.48, -0.16), bevel=0.004,
    )

    def adjuster(bm, side):
        bm_box(bm, V(0.108 * side, ra[0], ra[1]), (0.03, 0.06, 0.03))
        bm_cyl(bm, V(0.108 * side, ra[0] - 0.03, ra[1]), V(0.108 * side, ra[0] - 0.06, ra[1]), 0.005, 8, UP)

    mirrored(
        adjuster, "chain_adjuster", "Chain adjuster block", a, "anodized_orange",
        "Axle block with snail-free adjuster", explode=(0.25, -0.95, 0.2), bevel=0.002,
    )

    bm = bmesh.new()
    bm_cyl(bm, V(0.14, *ra), V(-0.14, *ra), 0.0125, 14, UP)
    add_part(bm, "rear_axle", "Rear axle", a, "steel", "Rear axle", explode=(0.5, -0.95, 0.0))

    st, sb = V(0, *SHOCK_TOP), V(0, *SHOCK_BOTTOM)
    d = (st - sb).normalized()
    length = (st - sb).length
    bm = bmesh.new()
    bm_cyl(bm, sb + d * 0.30, st - d * 0.02, 0.026, 20)
    bm_cyl(bm, st - d * 0.02, st + d * 0.008, 0.016, 12)
    bm_cyl(bm, st - d * 0.11 + LEFT * 0.05, st - d * 0.11 + LEFT * 0.05 - d * 0.16, 0.022, 16)
    bm_cyl(bm, st - d * 0.08, st - d * 0.08 + LEFT * 0.05, 0.012, 10, UP)
    bm_cyl(bm, sb + d * 0.02, sb + d * 0.30, 0.009, 12)
    bm_cyl(bm, sb + d * 0.30, sb + d * 0.315, 0.041, 20)
    bm_cyl(bm, sb + d * 0.03, sb + d * 0.05, 0.040, 20)
    bm_cyl(bm, sb + LEFT * 0.012, sb - LEFT * 0.012, 0.014, 12, UP)
    add_part(
        bm, "shock_absorber", "Shock absorber", a, "anodized_orange",
        f"WP XACT shock with piggyback reservoir, {length * 1000:.0f} mm eye to eye, 300 mm wheel travel",
        explode=(0, -0.05, 0.62),
    )

    bm = bmesh.new()
    coil_n, coil_r, wire = 8, 0.035, 0.0055
    pts = []
    steps = coil_n * 16
    _, n, b = frame_at(d, UP)
    for k in range(steps + 1):
        s = k / steps
        th = 2 * math.pi * coil_n * s
        pts.append(sb + d * (0.055 + 0.24 * s) + n * (coil_r * math.cos(th)) + b * (coil_r * math.sin(th)))
    bm_sweep(bm, pts, [wire] * len(pts), circle2d(8), d)
    add_part(
        bm, "shock_spring", "Shock spring", a, "spring",
        "Steel coil spring, preload by collar", explode=(0.22, -0.05, 0.62), sharp=80,
    )

    rocker_sa = V(0, -0.285, 0.375)
    rocker_back = V(0, -0.255, 0.31)
    pull_frame = V(0, -0.105, 0.37)
    bm = bmesh.new()
    for x in (0.03, -0.03):
        outline = []
        for p in (rocker_sa, sb, rocker_back):
            outline.append((-p.y, p.z))
        side_prism(bm, outline, x - 0.006, x + 0.006)
    bm_cyl(bm, rocker_sa + LEFT * 0.04, rocker_sa - LEFT * 0.04, 0.011, 12, UP)
    add_part(
        bm, "linkage_rocker", "Linkage rocker", a, "alu_cast",
        "Rocker between swingarm, shock and pull rods; SKF low-friction seals", explode=(0, -0.12, -0.42), bevel=0.006,
    )

    bm = bmesh.new()
    for x in (0.042, -0.042):
        bm_tube(bm, [rocker_back + LEFT * x, pull_frame + LEFT * x], 0.01, 1, rounded_rect2d(1.2, 2.0, 0.5, 2), LEFT)
    bm_cyl(bm, pull_frame + LEFT * 0.05, pull_frame - LEFT * 0.05, 0.01, 12, UP)
    add_part(
        bm, "linkage_pull_rod", "Linkage pull rods", a, "alu_cast",
        "Pull rods from rocker to frame", explode=(0, 0.05, -0.5),
    )

    d2 = "Drive"
    rear = Vector(REAR_AXLE)
    front = Vector(COUNTERSHAFT)
    pr_r = CHAIN_PITCH / (2 * math.sin(math.pi / REAR_TEETH))
    pr_f = CHAIN_PITCH / (2 * math.sin(math.pi / FRONT_TEETH))
    sample = []
    for k in range(96):
        th = 2 * math.pi * k / 96
        sample.append(rear + Vector((math.cos(th), math.sin(th))) * pr_r)
    for k in range(48):
        th = 2 * math.pi * k / 48
        sample.append(front + Vector((math.cos(th), math.sin(th))) * pr_f)
    slider_pt = Vector((piv[0] + 0.035, piv[1] + 0.046))
    sample.append(slider_pt)
    hull = convex_hull_2d(sample)
    loop = resample_closed(hull, CHAIN_PITCH)
    bm = bmesh.new()
    for i, p in enumerate(loop):
        q = loop[(i + 1) % len(loop)]
        mid = (p + q) / 2
        tan = (q - p).normalized()
        nrm = Vector((-tan.y, tan.x))
        c3 = V(CHAIN_X, mid.x, mid.y)
        t3 = Vector((0, -tan.x, tan.y))
        n3 = Vector((0, -nrm.x, nrm.y))
        w = 0.016 if i % 2 == 0 else 0.012
        bm_box(bm, c3, (w, CHAIN_PITCH * 1.05, 0.009), (LEFT, t3, n3))
    add_part(
        bm, "chain", "Chain", d2, "chain",
        f"520 non-sealed, {len(loop)} links on {FRONT_TEETH}/{REAR_TEETH}", explode=(0.32, -0.3, -0.12), sharp=80,
    )

    bm = bmesh.new()
    outer = star2d(FRONT_TEETH, pr_f + 0.006, pr_f - 0.005)
    inner = [(0.012 * math.cos(2 * math.pi * i / len(outer)), 0.012 * math.sin(2 * math.pi * i / len(outer))) for i in range(len(outer))]
    lateral_ring(bm, outer, inner, V(0, *COUNTERSHAFT), CHAIN_X - 0.004, CHAIN_X + 0.004)
    add_part(
        bm, "front_sprocket", "Front sprocket", d2, "steel",
        f"{FRONT_TEETH}T countershaft sprocket", explode=(0.42, 0.0, -0.1), sharp=60,
    )

    bm = bmesh.new()
    sp = V(CHAIN_X + 0.02, piv[0] - 0.05, piv[1] + 0.03)
    bm_box(bm, sp, (0.04, 0.17, 0.018), (LEFT, Vector((0, 1, -0.06)).normalized(), UP))
    bm_box(bm, V(CHAIN_X + 0.02, -0.40, 0.34), (0.035, 0.09, 0.05))
    add_part(
        bm, "chain_slider", "Chain slider and guide", d2, "plastic_black",
        "Swingarm chain slider and rear chain guide", explode=(0.3, -0.4, 0.05), bevel=0.004,
    )

    bm = bmesh.new()
    piv_b = V(-0.105, -0.085, 0.395)
    pad = V(-0.13, 0.08, 0.405)
    bm_tube(bm, [piv_b, V(-0.115, 0.0, 0.392), pad], 0.007, 6, circle2d(8))
    bm_box(bm, pad + LEFT * -0.012, (0.04, 0.03, 0.01))
    bm_cyl(bm, V(-0.095, -0.07, 0.5), V(-0.095, -0.07, 0.44), 0.011, 12, FWD)
    add_part(
        bm, "rear_brake_pedal", "Rear brake pedal and master", d2, "steel",
        "Forged pedal with rear master cylinder", explode=(-0.35, 0.05, -0.05),
    )


def convex_hull_2d(points):
    pts = sorted(set((round(p.x, 7), round(p.y, 7)) for p in points))

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return [Vector(p) for p in lower[:-1] + upper[:-1]]


def resample_closed(poly, step):
    seg = [(poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly))]
    total = sum((b - a).length for a, b in seg)
    count = max(4, round(total / step))
    count += count % 2
    spacing = total / count
    out, acc, idx = [], 0.0, 0
    a, b = seg[0]
    seg_len = (b - a).length
    for k in range(count):
        target = k * spacing
        while acc + seg_len < target and idx < len(seg) - 1:
            acc += seg_len
            idx += 1
            a, b = seg[idx]
            seg_len = (b - a).length
        t = 0 if seg_len == 0 else (target - acc) / seg_len
        out.append(a + (b - a) * t)
    return out


# --------------------------------------------------------------------------
# Checks, preview, export
# --------------------------------------------------------------------------


def world_bounds(obj):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def report():
    bpy.context.view_layer.update()
    by_id = {o["part_id"]: o for o in PARTS}
    seat = by_id["seat"]
    seat_pts = [seat.matrix_world @ v.co for v in seat.data.vertices]
    seat_hi = Vector((0, 0, max(p.z for p in seat_pts if 0.05 < p.y < 0.35)))
    skid_lo, _ = world_bounds(by_id["skid_plate"])
    ft_lo, _ = world_bounds(by_id["front_tire"])
    rt_lo, _ = world_bounds(by_id["rear_tire"])
    bar_lo, bar_hi = world_bounds(by_id["handlebar"])
    lo_all = Vector((1e9, 1e9, 1e9))
    hi_all = Vector((-1e9, -1e9, -1e9))
    for o in PARTS:
        lo, hi = world_bounds(o)
        lo_all = Vector(map(min, lo_all, lo))
        hi_all = Vector(map(max, hi_all, hi))
    trail = (AXIS_GROUND_F - FRONT_AXLE[0])
    lines = [
        f"parts                {len(PARTS)}",
        f"wheelbase            {WHEELBASE * 1000:.0f} mm",
        f"rake                 {math.degrees(RAKE):.1f} deg",
        f"trail                {trail * 1000:.0f} mm",
        f"clamp offset         {CLAMP_OFFSET * 1000:.0f} mm (+ lug {LUG_OFFSET * 1000:.1f} mm)",
        f"seat height (rider)  {seat_hi.z * 1000:.0f} mm (target {SEAT_HEIGHT * 1000:.0f})",
        f"ground clearance     {skid_lo.z * 1000:.0f} mm (target {GROUND_CLEARANCE * 1000:.0f})",
        f"front tire bottom    {ft_lo.z * 1000:.1f} mm",
        f"rear tire bottom     {rt_lo.z * 1000:.1f} mm",
        f"bar width            {(bar_hi.x - bar_lo.x) * 1000:.0f} mm, top {bar_hi.z * 1000:.0f} mm",
        f"overall length       {(hi_all.y - lo_all.y) * 1000:.0f} mm",
        f"overall width        {(hi_all.x - lo_all.x) * 1000:.0f} mm",
        f"overall height       {hi_all.z * 1000:.0f} mm",
    ]
    print("\n".join(["", "KTM 250 SX check", *lines, ""]))


def set_explode(value):
    ROOT_OBJ["explode"] = value
    ROOT_OBJ.update_tag()
    bpy.context.scene.frame_set(bpy.context.scene.frame_current)
    bpy.context.view_layer.update()


def render_previews(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 860
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"

    world = bpy.data.worlds.new("studio")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.05, 0.05, 0.055, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    scene.world = world

    def light(name, kind, loc, energy, size=1.0):
        data = bpy.data.lights.new(name, kind)
        data.energy = energy
        if kind == "AREA":
            data.size = size
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = loc
        obj.rotation_euler = (Vector((0, 0, 0.5)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    light("key", "AREA", (2.5, -2.5, 3.0), 900, 2.5)
    light("fill", "AREA", (-3.0, -1.0, 2.0), 380, 3.0)
    light("rim", "AREA", (0.0, 3.0, 2.5), 450, 2.0)

    floor_me = bpy.data.meshes.new("floor")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=6)
    bm.to_mesh(floor_me)
    bm.free()
    floor = bpy.data.objects.new("floor", floor_me)
    scene.collection.objects.link(floor)
    fm = bpy.data.materials.new("floor")
    fm.use_nodes = True
    fm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.08, 0.075, 1)
    fm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    floor_me.materials.append(fm)

    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shot(name, loc, target, lens=50, ortho=None, explode=0.0):
        set_explode(explode)
        cam.location = loc
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        if ortho:
            cam_data.type = "ORTHO"
            cam_data.ortho_scale = ortho
        else:
            cam_data.type = "PERSP"
            cam_data.lens = lens
        scene.render.filepath = os.path.join(out_dir, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print("rendered", scene.render.filepath)

    shot("side_right", (-6.0, 0.0, 0.62), (0, 0, 0.62), ortho=2.25)
    shot("side_left", (6.0, 0.0, 0.62), (0, 0, 0.62), ortho=2.25)
    shot("three_quarter", (2.6, -2.9, 1.45), (0, 0, 0.55), lens=45)
    shot("front", (0.0, -6.0, 0.7), (0, 0, 0.6), ortho=1.6)
    shot("exploded", (3.6, -3.9, 2.1), (0, 0, 0.6), lens=40, explode=1.0)
    set_explode(0.0)


def export_glb():
    os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)
    set_explode(0.0)
    for obj in bpy.context.scene.objects:
        obj.select_set(obj in PARTS or obj is ROOT_OBJ)
    bpy.ops.export_scene.gltf(
        filepath=GLB_OUT,
        export_format="GLB",
        use_selection=True,
        export_extras=True,
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    print("wrote", GLB_OUT, os.path.getsize(GLB_OUT) // 1024, "KB")


def main():
    global ROOT_OBJ
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    render_dir = argv[argv.index("--render") + 1] if "--render" in argv else None

    reset_scene()
    make_materials()
    ROOT_OBJ = bpy.data.objects.new("KTM_250_SX_2023", None)
    bpy.context.scene.collection.objects.link(ROOT_OBJ)
    ROOT_OBJ.empty_display_type = "PLAIN_AXES"
    ROOT_OBJ["explode"] = 0.0
    ui = ROOT_OBJ.id_properties_ui("explode")
    ui.update(min=0.0, max=1.0, soft_min=0.0, soft_max=1.0, description="0 = assembled, 1 = fully exploded")
    ROOT_OBJ["model"] = "KTM 250 SX 2023 (unbranded)"
    ROOT_OBJ["wheelbase_mm"] = WHEELBASE * 1000
    ROOT_OBJ["seat_height_mm"] = SEAT_HEIGHT * 1000

    build_frame()
    build_subframe_and_body()
    build_engine()
    build_front_end()
    build_wheel("front", "Front", FRONT_AXLE, FRONT_R, FRONT_RIM_R, 0.080, 0.046, 0.115, True)
    build_wheel("rear", "Rear", REAR_AXLE, REAR_R, REAR_RIM_R, 0.110, 0.062, 0.13, False)
    build_rear()

    report()
    export_glb()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    print("wrote", BLEND_OUT)
    if render_dir:
        render_previews(render_dir)


main()
