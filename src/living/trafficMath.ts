/**
 * Pure directional proximity brake check for both hero NH-48 cars and all 320 city-wide
 * 3D instanced vehicles. Zero DOM dependencies for fast Node/Vitest unit testing.
 */
export function shouldCityCarBrake(
  carX: number,
  carZ: number,
  dirX: number,
  dirZ: number,
  halfLen: number,
  halfWid: number,
  pX: number,
  pZ: number,
): { stop: boolean; emergency: boolean; hardHalt: boolean; distAhead: number } {
  const dx = pX - carX;
  const dz = pZ - carZ;
  const distAhead = dx * dirX + dz * dirZ;
  const lateral = Math.abs(-dx * dirZ + dz * dirX);
  if (lateral > halfWid + 1.45 || distAhead < -0.6 || distAhead > halfLen + 14.0) {
    return { stop: false, emergency: false, hardHalt: false, distAhead };
  }
  return {
    stop: true,
    emergency: distAhead < halfLen + 5.2,
    hardHalt: distAhead < halfLen + 2.6,
    distAhead,
  };
}

/**
 * Computes a safe left-side driver door exit coordinate when stepping out of a vehicle.
 * Forward is (sin(yaw), cos(yaw)), left is (cos(yaw), -sin(yaw)).
 */
export function computeDoorExitPosition(
  carX: number,
  carZ: number,
  headingYaw: number,
  offsetLeft = 2.2,
): [number, number] {
  return [carX + Math.cos(headingYaw) * offsetLeft, carZ - Math.sin(headingYaw) * offsetLeft];
}

/**
 * Resolves the enterable-vehicle proximity radius in meters.
 * Widened to 9.0 m (prompt) / 9.5 m (press [F]) so players standing on the
 * NH-48 sidewalk curb (z = 15.2) can reach the nearest lane (z = 22.5, 7.3 m away).
 * @param forHint - True when checking the passive HUD prompt; false when executing [F]
 * @returns Proximity radius in meters
 */
export function resolveEnterableRadius(forHint: boolean): number {
  return forHint ? 9.0 : 9.5;
}

/**
 * Returns whether an AI vehicle's kinematic collider should remain active in the physics world.
 * Hidden/hijacked hero cars must park out-of-bounds so the spawned player vehicle never intersects them.
 * @param visible - Visibility flag of the AI car's visual group
 * @returns True when the kinematic body should track the car on the road
 */
export function isKinematicCarActive(visible: boolean): boolean {
  return visible;
}

/**
 * Returns the world Y coordinate for an AI vehicle's kinematic Rapier3D collider.
 * @param visible - Visibility flag of the AI car's visual group
 * @returns Road collider center Y (0.72) when active, or -999 when parked out of bounds
 */
export function getKinematicCarY(visible: boolean): number {
  return visible ? 0.72 : -999;
}

/**
 * Computes distance from player to an enterable vehicle with a capped half-length offset so
 * a 10 m bus in a farther lane does not steal [F] from a sedan directly beside the player.
 * @param playerX - Player world X coordinate
 * @param playerZ - Player world Z coordinate
 * @param carX - Vehicle center world X coordinate
 * @param carZ - Vehicle center world Z coordinate
 * @param halfLen - Vehicle half-length in meters
 * @returns Adjusted proximity distance in meters
 */
export function computeEnterableDistance(
  playerX: number,
  playerZ: number,
  carX: number,
  carZ: number,
  halfLen: number,
): number {
  const offset = Math.min(2.2, Math.max(0, halfLen * 0.45));
  return Math.hypot(carX - playerX, carZ - playerZ) - offset;
}

/**
 * Maps an RGB hex paint value into a short human-readable color name for vehicle HUD prompts.
 * @param hex - 24-bit RGB color integer (e.g. 0xb91c1c)
 * @returns Plain color word such as "Red", "Blue", "White", "Silver", or empty string when omitted
 */
export function describePaintColor(hex?: number): string {
  if (hex === undefined || !Number.isFinite(hex)) return '';
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) * 0.5 / 255;

  const s = d === 0 ? 0 : d / (l > 0.5 ? 510 - max - min : max + min);
  if (d < 24 || s < 0.28) {
    if (l >= 0.88) return 'White';
    if (l >= 0.58) return 'Silver';
    if (l >= 0.20) return 'Grey';
    return 'Black';
  }
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;

  if (h < 18 || h >= 342) return l < 0.40 ? 'Crimson' : 'Red';
  if (h < 42) return l < 0.46 ? 'Bronze' : 'Orange';
  if (h < 68) return l > 0.72 ? 'Champagne' : 'Yellow';
  if (h < 168) return 'Green';
  if (h < 200) return 'Teal';
  if (h < 258) return 'Blue';
  if (h < 300) return 'Purple';
  return 'Pink';
}

/**
 * Returns true when the player is walking inside the walled DLF CyberHub courtyard
 * while a candidate vehicle is outside on NH-48 — preventing accidental [F] prompts through walls.
 * @param playerX - Player world X coordinate
 * @param playerZ - Player world Z coordinate
 * @param carX - Candidate vehicle world X coordinate
 * @param carZ - Candidate vehicle world Z coordinate
 * @returns True if the vehicle is separated from the player by the CyberHub courtyard wall
 */
export function isBlockedByCyberHubWall(
  playerX: number,
  playerZ: number,
  carX: number,
  carZ: number,
  playerY = 0,
  carY = 0,
): boolean {
  // Stage-2 vertical elevation guard: prevent grabbing vehicles across elevated viaducts / sunken decks
  if (Math.abs(playerY - carY) > 1.8) return true;
  const playerInPlaza = playerX >= -26 && playerX <= 46 && playerZ >= -34 && playerZ <= 15.6;
  const carOnHighway = carZ >= 18.0 || carX < -30 || carX > 52;
  return playerInPlaza && carOnHighway;
}
