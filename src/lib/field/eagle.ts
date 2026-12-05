/* ============================================================
   The eagle mark as a particle formation. One particle per
   opaque pixel of the brand PNG (a stratified subset on small
   screens), sampled at run time so the mark stays a single
   source of truth. Local height is 1; the anchor group scales it.
   ============================================================ */

import type { GhostHandle, Sys } from '../ghost-field';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => ok(im);
    im.onerror = () => no(new Error(`cannot load ${src}`));
    im.src = src;
  });
}

export async function mountEagle(field: GhostHandle, src = '/brand/gh0xe9-eagle.png'): Promise<Sys | null> {
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 760;
  const budget = narrow ? 26000 : 48000;
  const img = await loadImage(src);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const sheet = document.createElement('canvas');
  sheet.width = w;
  sheet.height = h;
  const cx = sheet.getContext('2d', { willReadFrequently: true });
  if (!cx || !w || !h) return null;
  cx.drawImage(img, 0, 0);
  let data: Uint8ClampedArray;
  try {
    data = cx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }

  const opaque: number[] = [];
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] > 150) opaque.push(i);
  const ratio = Math.min(1, budget / Math.max(1, opaque.length));
  const keep: number[] = [];
  for (const i of opaque) if (ratio >= 1 || Math.random() < ratio) keep.push(i);

  const sys = field.add({ count: keep.length, kind: 'form', blending: 'normal', jump: true });
  if (!sys) return null;
  const aspect = w / h;
  for (let k = 0; k < keep.length; k++) {
    const i = keep[k];
    const x = (((i % w) + Math.random() - 0.5) / w - 0.5) * aspect;
    const y = -((Math.floor(i / w) + Math.random() - 0.5) / h - 0.5);
    /* a slight dome, so the mark has depth when it turns */
    const r = Math.min(1, Math.hypot(x, y) / 0.62);
    sys.pos.set([x, y, 0.05 * (1 - r * r)], k * 3);
    sys.col.set([data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255, 1], k * 4);
    sys.misc.set([0.0052 * (0.75 + Math.random() * 0.7), Math.random(), Math.random(), 0], k * 4);
  }
  sys.commit();
  return sys;
}
