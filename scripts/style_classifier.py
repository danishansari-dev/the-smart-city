"""Pure Gurugram architectural style-zone classifier for The Smart City.

Maps each real Overture/OSM building footprint inside the 12 km² Gurugram corridor
(E703..E705 x N3152..N3155, UTM 43N / EPSG:32643) to one of 5 canonical style IDs
shared by the metadata JSON (Step 1), MiniSearch (Step 2), and facade shader (Step 3):

  0 = glass_office   (Cyber City, DLF Downtown, NH-48 corporate towers)
  1 = retail         (CyberHub, Ambience Mall, MG Road malls & retail plazas)
  2 = builder_floor  (DLF Phase 2/3 planned residential stilt+4 blocks)
  3 = urban_village  (Nathupur, Sikanderpur, Dundahera dense low-rise fabric)
  4 = industrial     (Udyog Vihar Phase 1-5 warehouses, sheds & factories)
"""

from __future__ import annotations

STYLE_NAMES = (
    "glass_office",
    "retail",
    "builder_floor",
    "urban_village",
    "industrial",
)

STYLE_LABELS = {
    0: "Glass Office",
    1: "Retail & Mall",
    2: "Builder Floor",
    3: "Urban Village",
    4: "Industrial",
}

RETAIL_KEYWORDS = (
    "mall",
    "cyberhub",
    "cyber hub",
    "central",
    "city center",
    "city centre",
    "plaza",
    "market",
    "bazaar",
    "hotel",
    "leela",
    "oberoi",
    "residency",
    "nukkad",
    "cafe",
    "restaurant",
)

OFFICE_KEYWORDS = (
    "tower",
    "cyber",
    "epitome",
    "infinity",
    "building ",
    "airtel",
    "nagarro",
    "nestl",
    "interglobe",
    "infratel",
    "corporate",
    "office",
    "center",
    "centre",
    "tech",
)


def classify_gurugram_style(
    tile_id: str,
    bclass: str,
    material_class: str,
    height_m: float,
    area_m2: float,
    name: str | None,
    cx_m: float,
    cy_m: float,
) -> int:
    """Assigns a deterministic architectural style index (0..4) for a Gurugram building.

    Coordinates (cx_m, cy_m) are tile-local meters [0..1000] in UTM 43N (+X East, +Y North).
    """
    cls = (bclass or "").lower()
    nm = (name or "").lower()

    # Explicit OSM / name cues always win first
    if cls in ("retail", "mall", "shop", "marketplace") or any(k in nm for k in RETAIL_KEYWORDS):
        return 1
    if cls in ("industrial", "warehouse", "factory", "manufacture", "shed"):
        return 4
    if cls in ("office", "commercial") or any(k in nm for k in OFFICE_KEYWORDS):
        return 0 if (height_m >= 16.0 or area_m2 >= 500.0) else 1

    # Udyog Vihar Phase 1-5 industrial belt (western tiles E703, mid-large low-rise sheds)
    if tile_id.startswith("E703_") and area_m2 >= 360.0 and height_m <= 18.0:
        return 4
    if material_class == "utility_low" and area_m2 >= 260.0:
        return 4

    # High-rise glass corporate corridor (NH-48 / Cyber City / MG Road towers)
    if material_class == "glass_office" or height_m >= 23.0:
        return 0

    # MG Road commercial/retail frontage strip (southern edge of N3152)
    if tile_id.endswith("N3152") and cy_m < 320.0 and area_m2 >= 350.0 and height_m >= 10.0:
        return 1

    # Dense small-plot urban village fabric (Nathupur/Sikanderpur/Dundahera)
    if area_m2 < 145.0 or (tile_id in ("E705_N3153", "E705_N3152", "E704_N3155") and area_m2 < 210.0 and height_m < 19.0):
        return 3

    # DLF Phase 2/3 planned builder floors (typical 145..600 m² stilt + 4 floor blocks)
    if 6.0 <= height_m <= 23.0 and area_m2 <= 950.0:
        return 2

    # Fallback: large medium-height commercial blocks
    return 0 if height_m >= 18.0 else 4 if area_m2 >= 600.0 else 2


def estimate_floors(height_m: float, style_id: int) -> int:
    """Estimates floor count using realistic Indian floor-to-floor heights."""
    floor_h = 4.0 if style_id == 0 else (4.4 if style_id == 1 else (5.0 if style_id == 4 else 3.2))
    return max(1, int(round(height_m / floor_h)))
