export type RapierModule = typeof import('@dimforge/rapier3d-compat');

let rapierPromise: Promise<RapierModule> | null = null;

/**
 * Strictly lazy-loads @dimforge/rapier3d-compat (Apache-2.0, ~1.2 MB Wasm gzipped)
 * ONLY when the user enters Drive Mode, keeping initial page load at 0 extra bytes.
 */
export function loadRapier(): Promise<RapierModule> {
  if (!rapierPromise) {
    rapierPromise = import('@dimforge/rapier3d-compat').then(async (mod) => {
      const RAPIER = ((mod as unknown as { default?: RapierModule }).default ?? mod) as RapierModule;
      await RAPIER.init();
      return RAPIER;
    });
  }
  return rapierPromise;
}
