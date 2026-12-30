import type * as THREE from 'three';

/**
 * Shared uniform driving night/dusk window illumination across all 5 Gurugram styles.
 * Strictly 0.0 during `day` so sunlit towers never emit fake daytime glow.
 */
export function computeDuskFactor(timeKey: string): number {
  switch (timeKey) {
    case 'day': return 0.0;
    case 'morning': return 0.14;
    case 'sunset': return 0.68;
    case 'rain': return 0.86;
    case 'night': return 1.0;
    case 'emerald': return 0.95;
    case 'cyberpunk': return 1.0;
    default: return 0.65;
  }
}

/**
 * Attaches the Step 3 Gurugram 5-Style Architectural Facade Shader to a MeshStandardMaterial:
 *   0 = Glass Office   (mullion curtain wall, tangent-free interior-mapping parallax rooms, 3500-4500K office glow)
 *   1 = Retail & Mall  (4.8 m lit storefront bay, dark signage fascia band, crisp upper cladding grid)
 *   2 = Builder Floor  (shaded stilt parking + pillars, horizontal balcony slabs, warm 2700-3100K curtains)
 *   3 = Urban Village  (narrow 2.6 m bays, rolling metal shutters, ~40% blind-wall variation, base weathering)
 *   4 = Industrial     (fwidth-damped corrugated metal ribs, concrete plinth, tall dock shutters & clerestory strip)
 *
 * Uses separate `_style_id` and `_feature_id_0` float attributes (never packs style into COLOR_0.a!),
 * fwidth anti-aliasing (zero Moiré shimmer at 180 m), and zero extra draw calls or geometry.
 */
export function attachGurugram5StyleShader(
  mat: THREE.MeshStandardMaterial,
  initDuskFactor: number,
  sharedUniformRef?: { value: number },
): { value: number } {
  const uDusk = sharedUniformRef ?? { value: initDuskFactor };
  mat.userData.uDuskFactor = uDusk;
  mat.customProgramCacheKey = () => 'tsc-gurugram-5style-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDuskFactor = uDusk;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float _style_id;
attribute float _feature_id_0;
varying vec2 vGisWorldUv;
varying vec3 vGisWorldPos;
varying vec3 vGisWorldNormal;
varying float vGisStyle;
varying float vGisFid;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vGisWorldUv = uv;
vGisStyle = _style_id;
vGisFid = _feature_id_0;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 gisWp = modelMatrix * vec4(transformed, 1.0);
vGisWorldPos = gisWp.xyz;
vGisWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uDuskFactor;
varying vec2 vGisWorldUv;
varying vec3 vGisWorldPos;
varying vec3 vGisWorldNormal;
varying float vGisStyle;
varying float vGisFid;

float gHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
int gStyle = int(floor(vGisStyle + 0.5));
float gFid = max(0.0, floor(vGisFid + 0.5));
vec2 gUv = vGisWorldUv;
vec2 gFw = max(fwidth(gUv), vec2(0.001));
float gAaFade = clamp(1.0 - max(gFw.x, gFw.y) * 0.35, 0.0, 1.0);
bool gIsWall = abs(vGisWorldNormal.y) < 0.55;

if (gIsWall && gStyle >= 0) {
  // Base contact-AO grounding gradient (0..3.2 m -> 0.72..1.0) + soft street dust fade (0..5.5 m)
  float baseAo = mix(0.72, 1.0, smoothstep(0.0, 3.2, gUv.y));
  diffuseColor.rgb *= baseAo * mix(0.90, 1.0, clamp(gUv.y / 5.5, 0.0, 1.0));

  if (gStyle == 0) {
    // 0: GLASS OFFICE — Mullion grid, spandrels & tangent-free interior-mapped parallax office bays
    vec2 cellSz = vec2(3.4, 4.0);
    vec2 cell = floor(gUv / cellSz);
    vec2 f = fract(gUv / cellSz);
    float mulX = smoothstep(0.04, 0.04 + gFw.x / cellSz.x + 0.02, f.x) * smoothstep(0.04, 0.04 + gFw.x / cellSz.x + 0.02, 1.0 - f.x);
    float spanY = smoothstep(0.18, 0.18 + gFw.y / cellSz.y + 0.02, f.y) * smoothstep(0.06, 0.06 + gFw.y / cellSz.y + 0.02, 1.0 - f.y);
    float glassMask = mulX * spanY;

    // Tangent-free virtual room parallax using camera ray projected onto (T, Y, N)
    vec3 wn = normalize(vGisWorldNormal);
    vec3 wt = normalize(cross(vec3(0.0, 1.0, 0.0), wn) + vec3(1e-4, 0.0, 0.0));
    vec3 V = normalize(cameraPosition - vGisWorldPos);
    float vx = dot(V, wt);
    float vy = V.y;
    float vz = max(0.15, abs(dot(V, wn)));
    float depth = 0.72;
    float wallBias = (gHash(vec3(cell, gFid)) - 0.5) * 0.25;
    float roomU = clamp(f.x - (vx / vz) * depth, 0.0, 1.0);
    float roomV = clamp(f.y - (vy / vz) * depth, 0.0, 1.0);
    float ceilBand = smoothstep(0.76, 0.90, roomV) * step(abs(roomU - 0.5), 0.35);
    vec3 glassTint = mix(vec3(0.14, 0.24, 0.34), diffuseColor.rgb * 0.62, 0.45);
    vec3 roomCol = mix(glassTint * 0.65, vec3(0.62, 0.66, 0.72) + wallBias * 0.1, ceilBand * 0.45);
    float fresnel = pow(1.0 - vz, 2.2) * 0.40;
    roomCol += vec3(0.28, 0.48, 0.68) * fresnel;
    float floorShadow = smoothstep(0.06, 0.22, f.y);
    roomCol *= mix(0.80, 1.04, floorShadow);
    vec3 frameCol = diffuseColor.rgb * 0.46;
    diffuseColor.rgb = mix(frameCol, roomCol, glassMask);
  } else if (gStyle == 1) {
    // 1: RETAIL & MALL — Tall storefront (0..4.8 m), dark signage fascia (4.8..5.8 m), upper panels
    if (gUv.y < 4.8) {
      float bay = fract(gUv.x / 5.2);
      float isWin = smoothstep(0.08, 0.11, bay) * smoothstep(0.08, 0.11, 1.0 - bay) * step(0.15, gUv.y);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.72, vec3(0.18, 0.22, 0.28), isWin);
    } else if (gUv.y < 5.8) {
      diffuseColor.rgb *= 0.28; // Recessed dark commercial fascia band
    } else {
      vec2 pf = fract(gUv / vec2(4.6, 3.8));
      float seam = smoothstep(0.03, 0.05, pf.x) * smoothstep(0.03, 0.05, pf.y);
      float win = step(0.28, pf.x) * step(pf.x, 0.72) * step(0.30, pf.y) * step(pf.y, 0.78);
      float sparse = step(0.55, gHash(vec3(floor(gUv / vec2(4.6, 3.8)), gFid)));
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.14 * seam), vec3(0.18, 0.24, 0.32), win * sparse);
    }
  } else if (gStyle == 2) {
    // 2: BUILDER FLOOR — Shaded stilt parking (0..2.8 m) + horizontal balcony slabs every 3.1 m
    if (gUv.y < 2.8) {
      float pillar = step(0.88, fract(gUv.x / 3.6));
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.34, diffuseColor.rgb * 0.88, pillar);
    } else {
      float fy = fract((gUv.y - 2.8) / 3.1);
      float slab = step(fy, 0.14);
      float underShade = smoothstep(0.14, 0.34, fy);
      float balcWin = step(0.20, fract(gUv.x / 4.2)) * step(fract(gUv.x / 4.2), 0.76) * step(0.22, fy) * step(fy, 0.78);
      vec3 wallCol = diffuseColor.rgb * mix(0.72, 1.02, underShade);
      float railLine = step(0.14, fy) * step(fy, 0.28) * step(0.12, fract(gUv.x / 4.2)) * step(fract(gUv.x / 4.2), 0.88);
      wallCol = mix(wallCol, vec3(0.24, 0.28, 0.34), railLine * 0.45);
      wallCol = mix(wallCol, vec3(0.16, 0.21, 0.28), balcWin * 0.86);
      diffuseColor.rgb = mix(wallCol, vec3(0.92, 0.90, 0.86), slab);
    }
  } else if (gStyle == 3) {
    // 3: URBAN VILLAGE — Narrow 2.6 m bays, rolling shutters (0..2.6 m), blind-wall skip (~40%)
    if (gUv.y < 2.6) {
      float bx = fract(gUv.x / 2.8);
      float shutter = step(0.12, bx) * step(bx, 0.88);
      float slat = 0.82 + 0.18 * sin(gUv.y * 42.0) * gAaFade;
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.82, vec3(0.32, 0.35, 0.40) * slat, shutter);
    } else {
      vec2 cf = floor(gUv / vec2(2.6, 2.7));
      vec2 f = fract(gUv / vec2(2.6, 2.7));
      float hasWin = step(0.42, gHash(vec3(cf, gFid)));
      float winBox = step(0.26, f.x) * step(f.x, 0.74) * step(0.24, f.y) * step(f.y, 0.72);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.95, vec3(0.16, 0.19, 0.24), winBox * hasWin);
    }
  } else if (gStyle == 4) {
    // 4: INDUSTRIAL — fwidth-damped corrugated ribs, concrete plinth (0..1.4 m), clerestory strip
    if (gUv.y < 1.4) {
      diffuseColor.rgb = vec3(0.46, 0.47, 0.48);
    } else {
      float rib = 0.90 + 0.10 * sin(gUv.x * 16.0) * gAaFade;
      float clere = step(0.76, fract(gUv.y / 6.0)) * step(fract(gUv.y / 6.0), 0.92);
      float shutter = step(gUv.y, 4.4) * step(0.65, fract(gUv.x / 10.5)) * step(fract(gUv.x / 10.5), 0.92);
      vec3 baseInd = diffuseColor.rgb * rib;
      baseInd = mix(baseInd, vec3(0.30, 0.33, 0.36), shutter);
      diffuseColor.rgb = mix(baseInd, vec3(0.54, 0.62, 0.68), clere * 0.85);
    }
  }
} else if (!gIsWall && vGisWorldNormal.y > 0.70 && gStyle >= 0) {
  // Gravel / concrete terrace micro-noise breaks up flat aerial rooftops (+0 draw calls, 0 KB assets)
  float rn1 = gHash(vec3(floor(gUv / 3.5), gFid + 5.0));
  float rn2 = gHash(vec3(floor(gUv / 1.2), gFid + 13.0));
  float terraceTone = mix(0.88, 1.08, rn1 * 0.65 + rn2 * 0.35);
  diffuseColor.rgb *= terraceTone;
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
// Strictly zero emissive during Day (uDuskFactor == 0.0) and split realistic Indian color temperatures!
if (abs(vGisWorldNormal.y) < 0.55 && int(floor(vGisStyle + 0.5)) >= 0) {
  int eStyle = int(floor(vGisStyle + 0.5));
  float eFid = max(0.0, floor(vGisFid + 0.5));
  vec2 cellSz = (eStyle == 0) ? vec2(3.4, 4.0) : (eStyle == 3 ? vec2(2.6, 2.7) : vec2(4.2, 3.1));
  vec2 cell = floor(vGisWorldUv / cellSz);
  vec2 f = fract(vGisWorldUv / cellSz);
  float rnd = gHash(vec3(cell, eFid));
  float suiteRnd = gHash(vec3(floor(vGisWorldUv / vec2(15.0, 9.0)), eFid + 7.0));
  float winArea = step(0.14, f.x) * step(f.x, 0.86) * step(0.20, f.y) * step(f.y, 0.82);

  float thresh = (eStyle == 0) ? 0.56 : (eStyle == 1 ? 0.52 : (eStyle == 2 ? 0.64 : (eStyle == 3 ? 0.72 : 0.82)));
  float lit = step(thresh, mix(rnd, suiteRnd, 0.45)) * winArea;

  // Ground-floor retail storefronts glow warmer & brighter at night + CyberHub-style neon fascia signage strips!
  if (eStyle == 1 && vGisWorldUv.y > 0.25 && vGisWorldUv.y < 4.5) {
    float bay = fract(vGisWorldUv.x / 5.2);
    lit = max(lit, step(0.10, bay) * step(bay, 0.90) * 0.96);
  }
  vec3 signageEmit = vec3(0.0);
  if (eStyle == 1 && vGisWorldUv.y > 4.92 && vGisWorldUv.y < 5.68) {
    float sBay = floor(vGisWorldUv.x / 5.2);
    float sF = fract(vGisWorldUv.x / 5.2);
    float sMask = step(0.12, sF) * step(sF, 0.88) * step(0.28, gHash(vec3(sBay, eFid, 19.0)));
    float sPal = gHash(vec3(sBay, eFid, 23.0));
    vec3 sCol = sPal < 0.25
      ? vec3(0.22, 0.74, 0.97)
      : (sPal < 0.50
          ? vec3(0.98, 0.74, 0.24)
          : (sPal < 0.75 ? vec3(0.98, 0.44, 0.52) : vec3(0.30, 0.88, 0.66)));
    float sFade = 1.0 - smoothstep(420.0, 1150.0, length(cameraPosition - vGisWorldPos));
    signageEmit = sCol * sMask * sFade * 0.92;
  }
  // Subtle warm ground-floor shop glow for urban village lanes at dusk/night
  if (eStyle == 3 && vGisWorldUv.y > 0.3 && vGisWorldUv.y < 2.5) {
    float uBay = floor(vGisWorldUv.x / 2.8);
    float uF = fract(vGisWorldUv.x / 2.8);
    float uOpen = step(0.62, gHash(vec3(uBay, eFid, 29.0))) * step(0.18, uF) * step(uF, 0.82);
    signageEmit += vec3(1.0, 0.78, 0.48) * uOpen * 0.65;
  }

  // Realistic temperature split: 3500-4500K office/retail vs 2700-3100K residential/village
  vec3 officeCol = mix(vec3(1.0, 0.84, 0.62), vec3(0.76, 0.92, 1.0), gHash(vec3(cell, eFid + 31.0)));
  vec3 resCol = mix(vec3(1.0, 0.74, 0.42), vec3(1.0, 0.88, 0.68), gHash(vec3(cell, eFid + 17.0)));
  vec3 glowCol = (eStyle == 0 || eStyle == 1 || eStyle == 4) ? officeCol : resCol;

  vec3 finalEmit = glowCol * lit * (eStyle == 1 ? 1.18 : 0.94) + signageEmit;

  // Golf Course Rd / Cyber Square signature night lighting (strictly zero during day via uDuskFactor!)
  // Uses fwidth() AA + structural mullion breaks every 6.5 m + distance fade to eliminate moire shimmer!
  float fwY = max(fwidth(vGisWorldUv.y), 0.02);
  if (eStyle == 2 && vGisWorldUv.y > 6.2) {
    // Warm golden LED balcony slab ribbons on ~45% of taller residential towers
    float hasRibbon = step(0.55, gHash(vec3(eFid, 4.0, 9.0)));
    float slabY = fract((vGisWorldUv.y - 2.8) / 3.1);
    float band = smoothstep(0.06 - fwY, 0.06 + fwY, slabY)
               * (1.0 - smoothstep(0.16 - fwY, 0.16 + fwY, slabY));
    float colGap = smoothstep(0.15, 0.35, abs(mod(vGisWorldUv.x, 6.5) - 3.25));
    float camDist = length(cameraPosition - vGisWorldPos);
    float ribbonDistFade = 1.0 - smoothstep(380.0, 950.0, camDist);
    finalEmit += vec3(1.00, 0.72, 0.28) * band * colGap * hasRibbon * ribbonDistFade * 0.78;
  } else if (eStyle == 0 && vGisWorldUv.y > 8.0) {
    // Subtle cool-white/cyan vertical fin & crown accents on ~50% of glass corporate towers
    float hasCrown = step(0.50, gHash(vec3(eFid, 11.0, 3.0)));
    float finU = fract(vGisWorldUv.x / 13.6);
    float finStrip = smoothstep(0.032, 0.008, finU) + smoothstep(0.968, 0.992, finU);
    float camDist = length(cameraPosition - vGisWorldPos);
    float crownFade = 1.0 - smoothstep(900.0, 2200.0, camDist);
    vec3 coolCrownLED = mix(vec3(0.84, 0.93, 1.00), vec3(0.98, 0.86, 0.58), gHash(vec3(eFid, 2.0, 7.0)));
    finalEmit += coolCrownLED * clamp(finStrip, 0.0, 1.0) * hasCrown * crownFade * 0.56;
  }

  totalEmissiveRadiance = finalEmit * uDuskFactor;
} else {
  totalEmissiveRadiance *= uDuskFactor;
}`,
      );
  };
  return uDusk;
}
