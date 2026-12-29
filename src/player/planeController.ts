import * as THREE from 'three';
import { scene } from '../scene/renderer';

// Build sleek mini-jet Plane for aerial exploration over Cyber City!
export function createExplorerPlane() {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.75, roughness: 0.18 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.5, roughness: 0.28 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.92, roughness: 0.08 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 2.2 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff2222, emissiveIntensity: 2.4 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x22ff66, emissive: 0x22ff66, emissiveIntensity: 2.4 });

  const model = new THREE.Group();
  // YXZ order avoids gimbal skew when banking & climbing simultaneously
  model.rotation.order = 'YXZ';
  root.add(model);

  // Fuselage pointing along -Z
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 4.4, 16), bodyMat);
  fuse.rotation.x = Math.PI / 2;
  model.add(fuse);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.3, 16), stripeMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -2.85;
  model.add(nose);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 1.45), canopyMat);
  canopy.position.set(0, 0.32, -0.75);
  model.add(canopy);

  // Swept main wings
  const wing = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.10, 1.25), bodyMat);
  wing.position.set(0, -0.04, 0.1);
  model.add(wing);
  const wStripe = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.12, 0.28), stripeMat);
  wStripe.position.set(0, -0.03, 0.42);
  model.add(wStripe);

  // Twin tail stabilizer fins
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.7), bodyMat);
  hTail.position.set(0, 0.12, 1.85);
  model.add(hTail);
  [-0.65, 0.65].forEach((tx) => {
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.68), stripeMat);
    vFin.position.set(tx, 0.52, 1.9);
    model.add(vFin);
  });

  // Glowing twin jet afterburners
  const jets = [-0.22, 0.22].map((jx) => {
    const j = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.15, 12), glowMat);
    j.rotation.x = Math.PI / 2;
    j.position.set(jx, 0, 2.7);
    model.add(j);
    return j;
  });

  // Aviation wingtip strobe beacons
  const lTip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), redMat);
  lTip.position.set(-2.95, 0.02, 0.1);
  model.add(lTip);
  const rTip = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), greenMat);
  rTip.position.set(2.95, 0.02, 0.1);
  model.add(rTip);

  root.visible = false;
  return { root, model, jets, lTip, rTip };
}

export const plane = createExplorerPlane();
scene.add(plane.root);
