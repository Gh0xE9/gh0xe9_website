/* ============================================================
   Deck field — the service deck's WebGL layer. The 2D instrument
   stays the readout; under it the same clock and stage activations
   drive a particle body registered with the instrument's geometry.
   ============================================================ */

import { createGhostField, type GhostHandle, type Sync } from './ghost-field';
import type { FieldMode } from './service-scenes';

const mounts: Record<FieldMode, () => Promise<{ mount: (field: GhostHandle) => void }>> = {
  loop: () => import('./field/loop'),
  timeline: () => import('./field/timeline'),
  corridor: () => import('./field/corridor'),
  signals: () => import('./field/signals'),
  protocol: () => import('./field/protocol'),
  ground: () => import('./field/ground'),
  nextassets: () => import('./field/nextassets'),
};

export type DeckField = {
  sync: (s: Sync) => void;
  dispose: () => void;
};

export async function attachDeckField(root: HTMLElement, canvas: HTMLCanvasElement, mode: FieldMode): Promise<DeckField> {
  const field = await createGhostField(canvas, {
    paletteEl: root,
    tint: 0,
  });
  try {
    (await mounts[mode]()).mount(field);
  } catch {
    /* the atmosphere still carries the scene if a formation fails */
  }
  return {
    sync: (s) => field.sync(s),
    dispose: () => field.dispose(),
  };
}
