import * as THREE from 'three';

export interface VehicleLightConfig {
  /** World X/Z center of vehicle body */
  x: number;
  y: number;
  z: number;
  /** Heading yaw in radians where local +Z is forward */
  forwardX: number;
  forwardZ: number;
  halfLen: number;
  halfWid: number;
  isBraking: boolean;
  isReversing?: boolean;
  isHazardOn?: boolean;
  /** True for motorcycles / single-center-lamp autos */
  singleLamp?: boolean;
}

export interface VehicleLightRig {
  beamMesh: THREE.InstancedMesh;
  beamMat: THREE.ShaderMaterial;
  asphaltMesh: THREE.InstancedMesh;
  asphaltMat: THREE.MeshBasicMaterial;
  tailPoolMesh: THREE.InstancedMesh;
  tailPoolMat: THREE.MeshBasicMaterial;
  playerSpot: THREE.SpotLight;
  playerSpotTarget: THREE.Object3D;
  update: (vehicles: VehicleLightConfig[], timeModeKey: string, elapsedSec: number, playerVehicle?: VehicleLightConfig | null) => void;
  dispose: () => void;
}

/**
 * Generates a realistic 256x256 ECE dual-beam asymmetric low-beam asphalt projection texture
 * (overlapping left/right elliptical xenon hotspots fading smoothly to warm fringes).
 */
export function makeDualBeamAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Near-bumper base wash (tighter crisp xenon cutoff — zero milky fog cloud!)
  const base = ctx.createRadialGradient(128, 240, 4, 128, 175, 92);
  base.addColorStop(0.0, 'rgba(240, 249, 255, 0.72)');
  base.addColorStop(0.42, 'rgba(226, 238, 255, 0.24)');
  base.addColorStop(1.0, 'rgba(210, 228, 255, 0.0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  // Razor-sharp twin elliptical low-beam xenon hotspots anchored RIGHT AT THE BUMPER (y=248 -> far y=40)
  for (const cx of [98, 158]) {
    ctx.save();
    ctx.translate(cx, 170);
    ctx.scale(0.46, 1.55);
    const g = ctx.createRadialGradient(0, 52, 2, 0, 0, 62);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
    g.addColorStop(0.30, 'rgba(232, 244, 255, 0.56)');
    g.addColorStop(0.70, 'rgba(210, 232, 255, 0.14)');
    g.addColorStop(1.0, 'rgba(200, 224, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft crimson wet-asphalt tailbar reflection pool texture (128x128).
 */
export function makeTailReflectionTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  // Crisp twin crimson LED tail reflection streaks (no wide blurry red carpet!)
  for (const cx of [38, 90]) {
    const g = ctx.createRadialGradient(cx, 108, 2, cx, 88, 34);
    g.addColorStop(0.0, 'rgba(255, 36, 24, 0.95)');
    g.addColorStop(0.35, 'rgba(255, 18, 16, 0.42)');
    g.addColorStop(0.75, 'rgba(180, 8, 12, 0.08)');
    g.addColorStop(1.0, 'rgba(120, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the 4-layer GTA 6-style night vehicle lighting stack:
 *   - Layer 2: Volumetric Fresnel-faded headlight beam cones (+1 InstancedMesh)
 *   - Layer 3: Asymmetric dual-beam ECE asphalt projection (+1 InstancedMesh) + player SpotLight
 *   - Layer 4: Crimson LED tail reflection pools reacting to braking & Monsoon wetness (+1 InstancedMesh)
 * (Layer 1 DRL LED strips & xenon projector lenses live directly on vehicle PBR emissive materials.)
 */
export function createVehicleLightRig(scene: THREE.Scene, maxVehicles = 64): VehicleLightRig {
  // Layer 2: Sleek narrow volumetric xenon beams (no huge milky halo behind bikes or roofs!)
  const beamLen = 9.5;
  const beamGeo = new THREE.CylinderGeometry(0.11, 0.92, beamLen, 14, 1, true);
  // Orient narrow tip (+Y, r=0.11) at origin (lens) flaring outward along +Z to r=0.92
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.translate(0, 0, beamLen * 0.5);

  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uBeamColor: { value: new THREE.Color(0xeef6ff) },
      uBeamOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uBeamColor;
      uniform float uBeamOpacity;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        // View-space Fresnel kills hard cone edges from every angle; axial falloff fades cleanly
        float fresnel = pow(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 2.35);
        float t = 1.0 - vUv.y;
        float axial = pow(1.0 - t, 1.85) * smoothstep(0.0, 0.09, t);
        float alpha = fresnel * axial * uBeamOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uBeamColor, alpha);
      }
    `,
  });

  const maxBeams = maxVehicles * 2;
  const beamMesh = new THREE.InstancedMesh(beamGeo, beamMat, maxBeams);
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = 3;
  beamMesh.count = 0;
  scene.add(beamMesh);

  // Layer 3: Asymmetric dual-beam ECE asphalt projection quads (oriented forward from bumper along +Z!)
  const aspLen = 18.0;
  const aspGeo = new THREE.PlaneGeometry(4.4, aspLen);
  aspGeo.rotateX(-Math.PI / 2);
  // Keep bumper hotspots anchored right at z = 0 extending cleanly forward along +Z
  aspGeo.translate(0, 0, aspLen * 0.5);

  const aspTex = makeDualBeamAsphaltTexture();
  const asphaltMat = new THREE.MeshBasicMaterial({
    map: aspTex,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    toneMapped: false,
  });
  const asphaltMesh = new THREE.InstancedMesh(aspGeo, asphaltMat, maxVehicles);
  asphaltMesh.frustumCulled = false;
  asphaltMesh.renderOrder = 2;
  asphaltMesh.count = 0;
  scene.add(asphaltMesh);

  // Player-only dynamic SpotLight (non-shadow-casting; lights curbs, crosswalks & facades!)
  const playerSpot = new THREE.SpotLight(0xfff1d6, 0, 36, 0.50, 0.78, 1.35);
  playerSpot.castShadow = false;
  const playerSpotTarget = new THREE.Object3D();
  scene.add(playerSpotTarget);
  playerSpot.target = playerSpotTarget;
  scene.add(playerSpot);

  // Layer 4: Twin crimson rear LED brake reflection pools (tight behind bumper)
  const tailGeo = new THREE.PlaneGeometry(3.2, 2.8);
  tailGeo.rotateX(-Math.PI / 2);
  tailGeo.translate(0, 0, -1.4);
  const tailTex = makeTailReflectionTexture();
  const tailPoolMat = new THREE.MeshBasicMaterial({
    map: tailTex,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    toneMapped: false,
    vertexColors: false,
  });
  const tailPoolMesh = new THREE.InstancedMesh(tailGeo, tailPoolMat, maxVehicles);
  tailPoolMesh.frustumCulled = false;
  tailPoolMesh.renderOrder = 2;
  tailPoolMesh.count = 0;
  scene.add(tailPoolMesh);

  const dummy = new THREE.Object3D();
  const tailColor = new THREE.Color();

  const update = (
    vehicles: VehicleLightConfig[],
    timeModeKey: string,
    _elapsedSec: number,
    playerVehicle?: VehicleLightConfig | null,
  ) => {
    const isDay = timeModeKey === 'day';
    const isMorning = timeModeKey === 'morning';
    const isSunset = timeModeKey === 'sunset';
    const isRain = timeModeKey === 'rain';

    const beamOp = isDay ? 0.0 : (isMorning ? 0.015 : (isSunset ? 0.045 : (isRain ? 0.14 : 0.09)));
    const aspOp = isDay ? 0.0 : (isMorning ? 0.10 : (isSunset ? 0.36 : (isRain ? 0.82 : 0.68)));
    const tailBase = isDay ? 0.04 : (isMorning ? 0.08 : (isSunset ? 0.24 : (isRain ? 0.52 : 0.34)));
    const tailBrake = isRain ? 1.0 : (isDay ? 0.35 : 0.88);

    beamMat.uniforms.uBeamOpacity.value = beamOp;
    beamMesh.visible = beamOp > 0.005;
    asphaltMat.opacity = aspOp;
    asphaltMesh.visible = aspOp > 0.01;
    tailPoolMesh.visible = true;

    let bIdx = 0;
    let aIdx = 0;
    let tIdx = 0;

    const pushVehicle = (v: VehicleLightConfig) => {
      const yaw = Math.atan2(v.forwardX, v.forwardZ);
      const rightX = v.forwardZ;
      const rightZ = -v.forwardX;

      // Layer 2: Twin (or single center) volumetric beams starting at headlamp lens
      if (beamMesh.visible && bIdx < maxBeams) {
        const lampOffsets = v.singleLamp ? [0] : [-v.halfWid * 0.68, v.halfWid * 0.68];
        for (const lo of lampOffsets) {
          if (bIdx >= maxBeams) break;
          dummy.position.set(
            v.x + v.forwardX * (v.halfLen - 0.06) + rightX * lo,
            v.y + 0.66,
            v.z + v.forwardZ * (v.halfLen - 0.06) + rightZ * lo,
          );
          dummy.rotation.set(0.06, yaw, 0); // subtle 3.4 deg downward low-beam aim
          dummy.scale.set(v.singleLamp ? 0.85 : 1.0, v.singleLamp ? 0.85 : 1.0, 1.0);
          dummy.updateMatrix();
          beamMesh.setMatrixAt(bIdx++, dummy.matrix);
        }
      }

      // Layer 3: Asymmetric dual-beam asphalt projection
      if (asphaltMesh.visible && aIdx < maxVehicles) {
        dummy.position.set(
          v.x + v.forwardX * (v.halfLen - 0.12),
          0.045,
          v.z + v.forwardZ * (v.halfLen - 0.12),
        );
        dummy.rotation.set(0, yaw, 0);
        const wScale = v.singleLamp ? 0.55 : Math.max(0.7, v.halfWid / 0.95);
        dummy.scale.set(wScale, 1, 1);
        dummy.updateMatrix();
        asphaltMesh.setMatrixAt(aIdx++, dummy.matrix);
      }

      // Layer 4: Crimson rear tailbar reflection pool (brightens dramatically on braking!)
      if (tIdx < maxVehicles) {
        dummy.position.set(
          v.x - v.forwardX * (v.halfLen - 0.08),
          0.042,
          v.z - v.forwardZ * (v.halfLen - 0.08),
        );
        dummy.rotation.set(0, yaw, 0);
        const tw = v.singleLamp ? 0.55 : Math.max(0.75, v.halfWid / 0.95);
        dummy.scale.set(tw, 1, v.isBraking ? 1.25 : 0.92);
        dummy.updateMatrix();
        tailPoolMesh.setMatrixAt(tIdx, dummy.matrix);
        const k = v.isBraking ? tailBrake : tailBase;
        tailColor.setRGB(k, k * 0.10, k * 0.08);
        tailPoolMesh.setColorAt(tIdx, tailColor);
        tIdx++;
      }
    };

    for (const v of vehicles) pushVehicle(v);
    if (playerVehicle) {
      pushVehicle(playerVehicle);
      const spotInt = isDay ? 0 : (isMorning ? 4 : (isSunset ? 14 : (isRain ? 34 : 28)));
      playerSpot.intensity = spotInt;
      playerSpot.position.set(
        playerVehicle.x + playerVehicle.forwardX * (playerVehicle.halfLen + 0.15),
        playerVehicle.y + 0.78,
        playerVehicle.z + playerVehicle.forwardZ * (playerVehicle.halfLen + 0.15),
      );
      playerSpotTarget.position.set(
        playerVehicle.x + playerVehicle.forwardX * 15.0,
        0.15,
        playerVehicle.z + playerVehicle.forwardZ * 15.0,
      );
    } else {
      playerSpot.intensity = 0;
    }

    beamMesh.count = bIdx;
    asphaltMesh.count = aIdx;
    tailPoolMesh.count = tIdx;
    beamMesh.instanceMatrix.needsUpdate = true;
    asphaltMesh.instanceMatrix.needsUpdate = true;
    tailPoolMesh.instanceMatrix.needsUpdate = true;
    if (tailPoolMesh.instanceColor) tailPoolMesh.instanceColor.needsUpdate = true;
  };

  return {
    beamMesh,
    beamMat,
    asphaltMesh,
    asphaltMat,
    tailPoolMesh,
    tailPoolMat,
    playerSpot,
    playerSpotTarget,
    update,
    dispose() {
      beamGeo.dispose();
      beamMat.dispose();
      aspGeo.dispose();
      aspTex.dispose();
      asphaltMat.dispose();
      tailGeo.dispose();
      tailTex.dispose();
      tailPoolMat.dispose();
      scene.remove(beamMesh, asphaltMesh, tailPoolMesh, playerSpot, playerSpotTarget);
    },
  };
}
