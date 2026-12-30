import * as THREE from 'three';
import { activeZeppelins } from '../living/zeppelinAds';
import { instantiateVehicleModel, loadVehicleGlb } from '../living/vehicleModels';
import type { VehicleLightConfig } from '../living/vehicleLights';

export type CruisePreset = 'coupe' | 'zeppelin';
export type CruiseAngle = 0 | 1 | 2;

export const CRUISE_ANGLE_LABELS: readonly string[] = ['Rolling Shot', 'Hood View', 'Drone Chase'];

/**
 * Pure closed showcase route sweeping down NH-48 Boulevard past CyberHub,
 * Gateway Tower, and Rapid Metro Corridor (world meters, Y = road height).
 */
export function buildCruiseRoute(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-92, 0.0, 35.8),
      new THREE.Vector3(-30, 0.0, 35.8),
      new THREE.Vector3(18,  0.0, 35.8),
      new THREE.Vector3(82,  0.0, 35.8),
      new THREE.Vector3(96,  0.0, 29.5),
      new THREE.Vector3(82,  0.0, 22.5),
      new THREE.Vector3(18,  0.0, 22.5),
      new THREE.Vector3(-30, 0.0, 22.5),
      new THREE.Vector3(-92, 0.0, 22.5),
      new THREE.Vector3(-106, 0.0, 29.2),
    ],
    true,
    'catmullrom',
    0.35,
  );
}

/**
 * 1-click hands-free Cinematic "Vibe Ride" showcasing:
 *   - Preset 'coupe': debadged metallic sports_coupe.glb cruising NH-48 (~48 km/h)
 *     with 3 switchable camera angles (Rolling Shot / Hood View / Drone Chase)
 *   - Preset 'zeppelin': smooth aerial flank orbit framing the giant brushed-silver
 *     Zeppelin, billowing vertical cloth ad banner & glowing 12 km² skyline
 */
export class CruiseModeController {
  public active = false;
  public preset: CruisePreset = 'coupe';
  public angle: CruiseAngle = 0;
  public readonly route: THREE.CatmullRomCurve3;
  private coupeGroup = new THREE.Group();
  private coupeLoaded = false;
  private coupeLoading = false;
  private u = 0.08;
  private carPos = new THREE.Vector3(-8, 0, 35.8);
  private carFwd = new THREE.Vector3(1, 0, 0);
  // Reused scratch vectors to avoid per-frame allocations during cruise/zeppelin orbits
  private tmpDesiredCam = new THREE.Vector3();
  private tmpLookAt = new THREE.Vector3();
  private elapsed = 0;

  constructor(private scene: THREE.Scene) {
    this.route = buildCruiseRoute();
    this.coupeGroup.visible = false;
    this.scene.add(this.coupeGroup);
  }

  public async setActive(on: boolean, preset?: CruisePreset): Promise<void> {
    this.active = on;
    if (preset) this.preset = preset;
    if (!on) {
      this.coupeGroup.visible = false;
      return;
    }
    if (this.preset === 'coupe') {
      await this.ensureCoupeLoaded();
      this.coupeGroup.visible = true;
    } else {
      this.coupeGroup.visible = false;
    }
  }

  public togglePreset(): CruisePreset {
    this.preset = this.preset === 'coupe' ? 'zeppelin' : 'coupe';
    if (this.active) {
      void this.setActive(true, this.preset);
    }
    return this.preset;
  }

  public cycleAngle(): CruiseAngle {
    this.angle = ((this.angle + 1) % 3) as CruiseAngle;
    return this.angle;
  }

  private async ensureCoupeLoaded(): Promise<void> {
    if (this.coupeLoaded || this.coupeLoading) return;
    this.coupeLoading = true;
    const tpl = await loadVehicleGlb('sports_coupe');
    if (tpl) {
      const prep = instantiateVehicleModel('sports_coupe', tpl, 0x0ea5e9);
      this.coupeGroup.add(prep.root);
      this.coupeLoaded = true;
    }
    this.coupeLoading = false;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera): VehicleLightConfig | null {
    if (!this.active) return null;
    this.elapsed += dt;

    if (this.preset === 'zeppelin' && activeZeppelins.length > 0) {
      const z = activeZeppelins[0];
      const zp = z.root.position;
      const orbitA = this.elapsed * 0.14;
      // Frame the giant brushed-silver hull + hanging vertical cloth ad banner cleanly
      const dist = 62 + Math.sin(this.elapsed * 0.22) * 8;
      const cx = zp.x + Math.sin(orbitA) * dist;
      const cz = zp.z + Math.cos(orbitA) * dist;
      const cy = zp.y - 12 + Math.sin(this.elapsed * 0.35) * 6;
      this.tmpDesiredCam.set(cx, cy, cz);
      camera.position.lerp(this.tmpDesiredCam, 1 - Math.exp(-3.5 * dt));
      camera.lookAt(zp.x, zp.y - 16, zp.z);
      return null;
    }

    // Sports Coupe showcase cruise along NH-48 (~13.5 m/s = ~48 km/h)
    const speedFrac = 13.5 / Math.max(1, this.route.getLength());
    this.u = (this.u + speedFrac * dt) % 1;
    this.route.getPointAt(this.u, this.carPos);
    this.route.getTangentAt(this.u, this.carFwd).normalize();

    const yaw = Math.atan2(this.carFwd.x, this.carFwd.z);
    this.coupeGroup.position.copy(this.carPos);
    this.coupeGroup.rotation.y = yaw;
    this.coupeGroup.visible = true;

    const rightX = this.carFwd.z;
    const rightZ = -this.carFwd.x;
    const desiredCam = this.tmpDesiredCam;
    const lookAt = this.tmpLookAt;

    if (this.angle === 0) {
      // Low wheel-arch rolling shot (asphalt reflections + streetlights gliding past clearcoat fender!)
      desiredCam.set(
        this.carPos.x - this.carFwd.x * 5.4 + rightX * 2.9,
        1.15,
        this.carPos.z - this.carFwd.z * 5.4 + rightZ * 2.9,
      );
      lookAt.set(this.carPos.x + this.carFwd.x * 3.0, 0.88, this.carPos.z + this.carFwd.z * 3.0);
    } else if (this.angle === 1) {
      // Hood / dash passenger view looking under Rapid Metro & NH-48 gantries
      desiredCam.set(
        this.carPos.x + this.carFwd.x * 0.45,
        1.28,
        this.carPos.z + this.carFwd.z * 0.45,
      );
      lookAt.set(this.carPos.x + this.carFwd.x * 26.0, 1.35, this.carPos.z + this.carFwd.z * 26.0);
    } else {
      // Slow orbital drone chase framing glowing CyberHub towers
      const sway = Math.sin(this.elapsed * 0.35) * 3.8;
      desiredCam.set(
        this.carPos.x - this.carFwd.x * 11.5 + rightX * sway,
        4.6 + Math.sin(this.elapsed * 0.28) * 1.1,
        this.carPos.z - this.carFwd.z * 11.5 + rightZ * sway,
      );
      lookAt.set(this.carPos.x + this.carFwd.x * 4.5, 1.1, this.carPos.z + this.carFwd.z * 4.5);
    }

    camera.position.lerp(desiredCam, 1 - Math.exp(-5.0 * dt));
    camera.lookAt(lookAt);

    return {
      x: this.carPos.x,
      y: this.carPos.y,
      z: this.carPos.z,
      forwardX: this.carFwd.x,
      forwardZ: this.carFwd.z,
      halfLen: 2.25,
      halfWid: 0.96,
      isBraking: false,
      singleLamp: false,
    };
  }
}
