"""Headless Blender 5.3.1 builder for iconic real-world Gurugram landmark architecture.

Modeled directly from the owner's 11 Gurugram reference photographs (100% original MIT geometry;
nominative text-only labels drawn procedurally in Three.js CanvasTextures — zero scraped logos):
  1. `build/ship_tower_raw.glb`: DLF Gateway Tower ("Ship Building") — curved emerald/teal glass
     sail tower, dramatic sloped roof overhang, tall tapered white spire mast, angled silver
     diagonal rib with stacked horizontal recessed office bays, lit crown.
  2. `build/downtown_tower_raw.glb`: DLF Downtown Twin-Fin Tower — reflective blue-steel curtain
     wall, central terracotta/bronze vertical louvered fin core, full-height vertical warm-amber
     LED light strips running down the mullions.
  3. `build/cyberhub_pylon_raw.glb`: CyberHub Iconic Vertical Yellow Totem Monolith — tall bold
     chamfered yellow entrance pillar (Three.js applies crisp vertical "CYBERHUB" CanvasTexture).
  4. `build/gateway_pylon_raw.glb`: NH-48 Sloped Cyber City Gateway Pylon — iconic leaning wedge
     monolith with horizontal louver crown frame, diagonal backlit signage bay & red/cyan crown LED.

Usage:
  D:\\Blender\\blender.exe --background --factory-startup --python scripts/build_gurugram_landmarks.py -- ^
    --out-dir build
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bmesh
import bpy


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out-dir", default="build")
    return p.parse_args(argv)


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name: str, rgba: tuple, metallic=0.0, roughness=0.5, emission=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m


def smooth(obj: bpy.types.Object) -> None:
    for p in obj.data.polygons:
        p.use_smooth = True


def add_box(name: str, loc: tuple, scale: tuple, rot: tuple, mat, bevel_w: float = 0.0) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel_w > 0:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_w
        mod.segments = 2
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier="Bevel")
    smooth(o)
    o.data.materials.append(mat)
    return o


def export_glb(path: Path) -> None:
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"[build_gurugram_landmarks] Exported {path} ({path.stat().st_size:,} bytes)")


def build_ship_tower(out_path: Path) -> None:
    """Iconic curved emerald-teal glass DLF Gateway Tower ('Ship Building') with sloped prow & spire."""
    clear_scene()
    m_glass = make_mat("Ship_EmeraldGlass", (0.04, 0.54, 0.50, 1.0), metallic=0.82, roughness=0.14)
    m_silver = make_mat("Ship_SilverRib", (0.78, 0.82, 0.86, 1.0), metallic=0.88, roughness=0.22)
    m_dark = make_mat("Ship_DarkBand", (0.08, 0.14, 0.18, 1.0), metallic=0.45, roughness=0.35)
    m_glow = make_mat("Ship_WarmGlow", (1.0, 0.86, 0.56, 1.0), metallic=0.0, roughness=0.4, emission=(1.0, 0.82, 0.48, 1.0), emit_strength=1.9)
    m_crown = make_mat("Ship_CrownLED", (0.35, 0.94, 1.0, 1.0), metallic=0.0, roughness=0.2, emission=(0.35, 0.94, 1.0, 1.0), emit_strength=3.0)

    # Lofted tear-drop curved sail tower body (58m tall)
    bm = bmesh.new()
    segs = 20
    levels = [
        (0.0, 1.00),
        (18.0, 1.02),
        (36.0, 1.00),
        (54.0, 0.94),
        (58.0, 0.90),
    ]
    rings = []
    for z, sc in levels:
        ring = []
        for i in range(segs):
            ang = (i / segs) * math.tau
            # Curved teardrop ship silhouette (elongated along X, pointed prow toward +X)
            rx = 18.5 * sc
            ry = 11.2 * sc * (0.85 + 0.15 * math.cos(ang))
            px = math.cos(ang) * rx
            py = math.sin(ang) * ry
            pz = z + (2.8 * (px / rx) if z > 52 else 0.0)
            ring.append(bm.verts.new((px, py, pz)))
        rings.append(ring)
    for r0, r1 in zip(rings[:-1], rings[1:]):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    mesh = bpy.data.meshes.new("Ship_Shell")
    bm.to_mesh(mesh)
    bm.free()
    shell = bpy.data.objects.new("Ship_Tower_Body", mesh)
    bpy.context.collection.objects.link(shell)
    smooth(shell)
    shell.data.materials.append(m_glass)

    # Diagonal silver architectural spine slab & stacked recessed side window strips (iconic Ship look!)
    add_box("Ship_Diag_Rib", (14.5, 0.0, 29.0), (5.2, 22.8, 56.0), (0, -0.09, 0), m_silver, 0.25)
    for fl in range(8):
        fz = 9.0 + fl * 6.0
        add_box(f"Ship_WinStrip_{fl}", (15.0 + fl * 0.22, 0.0, fz), (5.8, 12.6, 3.2), (0, -0.09, 0), m_dark, 0.05)
        add_box(f"Ship_GlowStrip_{fl}", (15.2 + fl * 0.22, 0.0, fz - 0.1), (5.85, 11.4, 1.4), (0, -0.09, 0), m_glow, 0.0)

    # Sloped roof overhang canopy + supporting struts
    add_box("Ship_Roof_Wing", (1.2, 0.0, 58.6), (39.0, 24.5, 1.6), (0, -0.08, 0), m_silver, 0.18)
    add_box("Ship_Crown_Glow", (1.2, 0.0, 57.6), (37.0, 23.0, 0.45), (0, -0.08, 0), m_crown, 0.0)

    # Tall iconic tapered white communications spire mast (total height ~82 m!)
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=1.45, radius2=0.22, depth=24.0, location=(-10.0, 0.0, 70.0))
    spire = bpy.context.active_object
    spire.name = "Ship_Spire"
    smooth(spire)
    spire.data.materials.append(m_silver)

    # Ground podium entrance canopy
    add_box("Ship_Podium", (0.0, 0.0, 2.2), (41.0, 27.0, 4.4), (0, 0, 0), m_dark, 0.2)
    export_glb(out_path)


def build_downtown_tower(out_path: Path) -> None:
    """Modern DLF Downtown office block: glass curtain wall, central bronze fin core & vertical amber LED strips."""
    clear_scene()
    m_glass = make_mat("DT_Glass", (0.06, 0.14, 0.24, 1.0), metallic=0.62, roughness=0.26)
    m_bronze = make_mat("DT_BronzeCore", (0.42, 0.22, 0.11, 1.0), metallic=0.58, roughness=0.36)
    m_led = make_mat("DT_AmberLED", (1.0, 0.72, 0.24, 1.0), metallic=0.0, roughness=0.28, emission=(1.0, 0.68, 0.20, 1.0), emit_strength=2.2)
    m_frame = make_mat("DT_FrameDark", (0.10, 0.12, 0.15, 1.0), metallic=0.55, roughness=0.38)
    m_warm = make_mat("DT_OfficeWarm", (1.0, 0.84, 0.52, 1.0), metallic=0.0, roughness=0.48, emission=(1.0, 0.82, 0.48, 1.0), emit_strength=0.85)

    # Main 44 m x 22 m x 40 m architectural glass volume
    add_box("DT_Body", (0, 0, 20.0), (44.0, 22.0, 40.0), (0, 0, 0), m_glass, 0.22)
    # Recessed rooftop mechanical crown + dark parapet frame
    add_box("DT_Crown", (0, 0, 40.8), (44.8, 22.8, 1.6), (0, 0, 0), m_frame, 0.14)
    add_box("DT_MechBox", (0, 0, 42.6), (26.0, 11.0, 3.2), (0, 0, 0), m_frame, 0.15)

    # Signature central terracotta/bronze vertical louver core on both front & rear facades
    for sy in (-1, 1):
        add_box(f"DT_Core_{sy}", (0, sy * 11.2, 20.0), (11.5, 0.9, 39.2), (0, 0, 0), m_bronze, 0.08)
        for lx in (-4.8, -3.2, -1.6, 0.0, 1.6, 3.2, 4.8):
            add_box(f"DT_Louver_{sy}_{lx}", (lx, sy * 11.75, 20.0), (0.35, 0.35, 38.8), (0, 0, 0), m_bronze, 0.0)
        # Signature full-height vertical warm-amber LED accent light strips!
        for sx in (-19.2, -14.8, -10.5, -6.2, 6.2, 10.5, 14.8, 19.2):
            add_box(f"DT_LED_{sy}_{sx}", (sx, sy * 11.15, 20.0), (0.34, 0.28, 39.0), (0, 0, 0), m_led, 0.0)
        # Warm glowing office window bands peeking behind glass
        for fz in (6, 11, 16, 21, 26, 31, 36):
            add_box(f"DT_Glow_{sy}_{fz}", (0, sy * 10.92, fz), (42.2, 0.22, 0.95), (0, 0, 0), m_warm, 0.0)
        # Ground-level double-height illuminated lobby
        add_box(f"DT_Lobby_{sy}", (0, sy * 10.98, 2.2), (42.6, 0.28, 3.2), (0, 0, 0), m_warm, 0.0)

    # Side mullions
    for sx in (-22.15, 22.15):
        for ly in (-7.5, -2.5, 2.5, 7.5):
            add_box(f"DT_SideLED_{sx}_{ly}", (sx, ly, 20.0), (0.28, 0.34, 38.8), (0, 0, 0), m_led, 0.0)

    export_glb(out_path)


def build_cyberhub_pylon(out_path: Path) -> None:
    """Tall iconic yellow vertical monolith pylon at CyberHub entrance."""
    clear_scene()
    m_yellow = make_mat("Pylon_Yellow", (0.97, 0.80, 0.06, 1.0), metallic=0.18, roughness=0.28, emission=(0.95, 0.76, 0.04, 1.0), emit_strength=0.45)
    m_dark = make_mat("Pylon_Trim", (0.08, 0.10, 0.13, 1.0), metallic=0.65, roughness=0.35)
    add_box("Pylon_Core", (0, 0, 7.2), (2.4, 0.72, 14.4), (0, 0, 0), m_yellow, 0.08)
    add_box("Pylon_Base", (0, 0, 0.35), (2.9, 1.15, 0.7), (0, 0, 0), m_dark, 0.06)
    for sx in (-1.24, 1.24):
        add_box(f"Pylon_Rail_{sx}", (sx, 0, 7.2), (0.14, 0.78, 14.2), (0, 0, 0), m_dark, 0.02)
    export_glb(out_path)


def build_gateway_pylon(out_path: Path) -> None:
    """Sloped NH-48 Cyber City Gateway leaning wedge monolith with crown steel louver grid & LED cross."""
    clear_scene()
    m_glass = make_mat("GW_Glass", (0.08, 0.19, 0.29, 1.0), metallic=0.68, roughness=0.24)
    m_steel = make_mat("GW_Steel", (0.68, 0.74, 0.80, 1.0), metallic=0.84, roughness=0.26)
    m_billboard = make_mat("GW_Banner", (0.07, 0.12, 0.22, 1.0), metallic=0.18, roughness=0.45)
    m_led_red = make_mat("GW_CrownRed", (1.0, 0.18, 0.22, 1.0), metallic=0.0, roughness=0.22, emission=(1.0, 0.16, 0.20, 1.0), emit_strength=2.8)

    # Sloped triangular wedge tower leaning inward over NH-48 (38 m tall; top tilts toward +X)
    slope = 0.24
    half_w = 5.5
    # Offset face center perpendicular to rotated +X wall so banner lies flush with zero clipping
    bx = math.cos(slope) * (half_w + 0.16)
    bz = 19.0 - math.sin(slope) * (half_w + 0.16)
    top_x = math.sin(slope) * 20.5
    add_box("GW_Wedge", (0, 0, 19.0), (11.0, 8.2, 41.0), (0, slope, 0), m_glass, 0.22)
    add_box("GW_BannerFace", (bx, 0, bz), (0.36, 7.6, 36.0), (0, slope, 0), m_billboard, 0.04)
    # Horizontal steel louver lattice crown on top of pylon (matching real NH-48 gateway photos)
    add_box("GW_CrownFrame", (top_x, 0, 39.2), (12.0, 8.8, 1.5), (0, 0, 0), m_steel, 0.10)
    for lx in (-4.4, -2.2, 0.0, 2.2, 4.4):
        add_box(f"GW_CrownLouver_{lx}", (top_x + lx, 0, 39.85), (0.28, 8.2, 0.45), (0, 0, 0), m_steel, 0.0)
    add_box("GW_CrownCross1", (top_x, 0, 40.05), (11.2, 0.58, 0.45), (0, 0, 0), m_led_red, 0.0)
    add_box("GW_CrownCross2", (top_x, 0, 40.05), (0.58, 8.2, 0.45), (0, 0, 0), m_led_red, 0.0)
    export_glb(out_path)


def main() -> int:
    args = parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    build_ship_tower(out_dir / "ship_tower_raw.glb")
    build_downtown_tower(out_dir / "downtown_tower_raw.glb")
    build_cyberhub_pylon(out_dir / "cyberhub_pylon_raw.glb")
    build_gateway_pylon(out_dir / "gateway_pylon_raw.glb")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
