/* ============================================================
   NextAssets deck geometry — the harvest disc. One centre (the
   platform) with a ring of scanner nodes around it. Each node
   ripples a scan wave over its share of the disc; the targets it
   lights up answer with a streak to the node, and the node sends
   the result down its lane into the centre. The 2D instrument and
   the WebGL body both read this module, so the glow sits exactly
   on the ink. Everything is laid out in a 470 × 560 logical box.
   ============================================================ */

export const NA_W = 470;
export const NA_H = 560;

/* the disc: a unit circle squashed into the stage */
export const NA_CORE = { x: 235, y: 272 };
export const NA_RX = 240;
export const NA_RY = 212;
const TAU = Math.PI * 2;
const fract = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const naEase = (u: number) => u * u * (3 - 2 * u);

/** deterministic pseudo-random from an index */
export const naHash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** the disc's horizontal radius: a wide stage stretches the disc instead of leaving margins */
export const naRX = () => NA_RX * naView.box.kx;

/** unit-disc point → logical screen */
export const naPoint = (dx: number, dy: number): [number, number] => [NA_CORE.x + dx * naRX(), NA_CORE.y + dy * NA_RY];

/* ---------- nodes ---------- */

export const NA_NODE_R = 0.8;
/** angle on the disc (0 = right, π/2 = near the viewer) and the cloud each node runs in */
export const NA_NODES: { a: number; tag: string }[] = [
  { a: 3.5, tag: 'TENCENT · SH' },
  { a: 4.27, tag: 'TENCENT · GZ' },
  { a: 5.02, tag: 'AWS · CA' },
  { a: 5.78, tag: 'TENCENT · BJ' },
  { a: 0.47, tag: 'TENCENT · CD' },
  { a: 1.23, tag: 'AWS · CA' },
  { a: 1.99, tag: 'TENCENT · SH' },
  { a: 2.73, tag: 'TENCENT · HK' },
];
/** disc-space position of a node */
export const naNodeDisc = (n: number): [number, number] => {
  const a = NA_NODES[n]?.a ?? 0;
  return [NA_NODE_R * Math.cos(a), NA_NODE_R * Math.sin(a)];
};
/** true for the nodes on the near side of the disc */
export const naNodeNear = (n: number) => Math.sin(NA_NODES[n]?.a ?? 0) > 0.2;

/* ---------- targets scattered over the disc ---------- */

export const NA_TARGETS = 150;
const T_X = new Float64Array(NA_TARGETS);
const T_Y = new Float64Array(NA_TARGETS);
const T_D = new Float64Array(NA_TARGETS);
const T_NODE = new Uint8Array(NA_TARGETS);
const T_OPEN = new Uint8Array(NA_TARGETS);
const T_VULN = new Uint8Array(NA_TARGETS);
for (let i = 0; i < NA_TARGETS; i++) {
  const r = Math.sqrt(naHash(i * 1.71 + 0.3)) * 0.96;
  const a = naHash(i * 3.13 + 0.7) * TAU;
  T_X[i] = Math.cos(a) * r;
  T_Y[i] = Math.sin(a) * r;
  /* the node whose direction matches closest owns the target */
  let best = 0;
  let gap = Number.POSITIVE_INFINITY;
  for (let n = 0; n < NA_NODES.length; n++) {
    const d = Math.abs(Math.atan2(Math.sin(a - (NA_NODES[n]?.a ?? 0)), Math.cos(a - (NA_NODES[n]?.a ?? 0))));
    if (d < gap) {
      gap = d;
      best = n;
    }
  }
  T_NODE[i] = best;
  const [nx, ny] = naNodeDisc(best);
  T_D[i] = Math.hypot(T_X[i] - nx, T_Y[i] - ny);
  T_OPEN[i] = naHash(i * 5.3 + 1.1) > 0.6 ? 1 : 0;
  T_VULN[i] = T_OPEN[i] && naHash(i * 7.9 + 2.2) > 0.88 ? 1 : 0;
}
export const NA_T = { x: T_X, y: T_Y, dist: T_D, node: T_NODE, open: T_OPEN, vuln: T_VULN };

/* ---------- the scan: each node ripples a wave over its share ---------- */

export const NA_RIPPLE_SPEED = 0.2; // waves per second
export const NA_RIPPLE_MAX = 1.0; // how far a wave reaches, in disc units
export const naRipplePhase = (n: number) => n * 0.137;
/** radius of node n's wave front, in disc units */
export const naRippleR = (t: number, n: number) => fract(t * NA_RIPPLE_SPEED + naRipplePhase(n)) * NA_RIPPLE_MAX;

export type NaFlow = {
  /** seconds since the wave last crossed this target */
  dt: number;
  /** 1 right after the crossing, easing out */
  flash: number;
  /** 0..1 while the target's answer travels to its node, −1 when idle */
  streak: number;
  /** 0..1 while the node's packet travels to the centre, −1 when idle */
  packet: number;
  /** 0..1 just after a packet lands, −1 otherwise */
  arrive: number;
};

/** what target i is doing at time t (shift moves the wave half a cycle) */
export function naFlow(t: number, i: number, shift = 0): NaFlow {
  const n = T_NODE[i] ?? 0;
  const q = (T_D[i] ?? 0) / NA_RIPPLE_MAX;
  const dt = fract(t * NA_RIPPLE_SPEED + naRipplePhase(n) + shift - q) / NA_RIPPLE_SPEED;
  const open = T_OPEN[i] === 1;
  const streak = open ? (dt - 0.05) / 0.35 : -1;
  const packet = open ? (dt - 0.4) / 1.1 : -1;
  return {
    dt,
    flash: Math.exp(-dt / 0.22),
    streak: streak >= 0 && streak < 1 ? streak : -1,
    packet: packet >= 0 && packet < 1 ? packet : -1,
    arrive: dt >= 1.5 && dt < 1.9 ? (dt - 1.5) / 0.4 : -1,
  };
}

/** a point of the answer streak: target → its node */
export function naStreakPos(i: number, u: number): [number, number] {
  const n = T_NODE[i] ?? 0;
  const [nx, ny] = naNodeDisc(n);
  const k = naEase(u);
  return naPoint((T_X[i] ?? 0) + (nx - (T_X[i] ?? 0)) * k, (T_Y[i] ?? 0) + (ny - (T_Y[i] ?? 0)) * k);
}

/**
 * a packet on its lane: node → the centre. `bow` bends the lane sideways so
 * the traffic of one node travels as a bundle; a twin rides a neighbouring
 * lane and merges in (bow → 0)
 */
export function naPacketPos(n: number, u: number, bow = 0): [number, number] {
  const [nx, ny] = naNodeDisc(n);
  const k = naEase(u);
  const [x, y] = naPoint(nx * (1 - k), ny * (1 - k));
  /* perpendicular to the lane on screen, in logical px */
  const lx = -nx * naRX();
  const ly = -ny * NA_RY;
  const len = Math.hypot(lx, ly) || 1;
  const off = Math.sin(Math.PI * u) * 16 * bow;
  return [x + (-ly / len) * off, y + (lx / len) * off];
}

/* ---------- stage 1: nodes come online one by one ---------- */

/** 0.55 at rest, 1 once node n is up */
export const naNodeOn = (reached0: number, clock0: number, n: number) =>
  Math.min(1, 0.55 + 0.45 * clamp01((clock0 - 0.2 - n * 0.22) / 0.45) + reached0 * 0.45);

/** heartbeat: a small pulse node → centre */
export const naPulseU = (t: number, n: number) => fract(t * 0.7 + n * 0.13);

/* ---------- stage 2: slices run out from the centre to every node ---------- */

export const naSliceU = (t: number, n: number, k: number) => fract(t * 0.45 + k / 4 + n * 0.11);

/** a point on the lane, centre → node (also used by the notices going out) */
export function naLanePos(n: number, u: number): [number, number] {
  const [nx, ny] = naNodeDisc(n);
  const k = naEase(u);
  return naPoint(nx * k, ny * k);
}

/* ---------- stage 4: the ring of assets around the centre ---------- */

export const NA_TICKS = 72;
/** how many ticks the ring shows: a seed, growing while the harvest is on screen */
export const naTickCount = (harvestClock: number, reached4: number) =>
  Math.round(12 + 60 * Math.max(clamp01(harvestClock / 4), clamp01(reached4)));

/** whether tick k of the ring is lit: a seed every sixth tick, the gaps filling from the top */
export const naTickLit = (k: number, ticks: number) => k % 6 === 0 || k - Math.floor(k / 6) - 1 < ticks - 12;

/* ---------- stage 5: risk and operations ---------- */

/** spikes a risk packet has raised on the centre */
export const naSpikeCount = (clock4: number) => Math.min(10, Math.max(0, Math.floor((clock4 - 0.4) / 0.35)));

/** a notice on its way out: centre → node */
export const naNoticeU = (t: number, n: number) => fract(t * 0.5 + n * 0.17);

/** passive mapping: a source outside the disc feeding a node */
export const NA_FEEDS: { y: number; node: number; name: string }[] = [
  { y: 110, node: 2, name: 'FOFA' },
  { y: 284, node: 3, name: 'HUNTER' },
  { y: 456, node: 4, name: 'QUAKE' },
];
/** the sources stand just outside the disc's right edge */
export const naFeedX = () => NA_CORE.x + naRX() + 8;
export const naFeedU = (t: number, k: number) => fract(t * 0.4 + k / 3);
export function naFeedPos(k: number, u: number): [number, number] {
  const feed = NA_FEEDS[k] ?? NA_FEEDS[0]!;
  const [nx, ny] = naNodeDisc(feed.node);
  const [tx, ty] = naPoint(nx, ny);
  const e = naEase(u);
  const fx = naFeedX();
  return [fx + (tx - fx) * e, feed.y + (ty - feed.y) * e];
}

/* ---------- stage clocks ---------- */

const clocks = [0, 0, 0, 0, 0];
let lastT = Number.NaN;

/**
 * Seconds spent on each stage since it was entered. Called from both
 * layers with the same clock, so the second call is a no-op.
 */
export function naAdvance(t: number, acts: number[]): number[] {
  const dt = Number.isNaN(lastT) ? 0 : Math.min(0.05, Math.max(0, t - lastT));
  lastT = t;
  for (let k = 0; k < 5; k++) clocks[k] = (acts[k] ?? 0) > 0.05 ? clocks[k] + dt : 0;
  return clocks;
}

/** how far the walkthrough has reached: 1 once stage k is on screen or past it */
export const naReached = (acts: number[], k: number) =>
  Math.min(1, Math.max(0, acts.slice(k).reduce((sum, v) => sum + (v ?? 0), 0)));

/* ---------- mapping into the stage ---------- */

export type NaBox = { x: number; y: number; s: number; /** how much wider than tall the stage is letting the disc grow */ kx: number };

/** place the logical box in the free area of the stage (instrument css px).
   No cap on the scale: the disc takes all the height it is given, and on a
   wide stage it stretches sideways up to 1.7× instead of leaving margins */
export function naBox(w: number, h: number, safe: { l: number; r: number; t: number; b: number; textR: number; textT: number; textB: number; narrow: boolean }): NaBox {
  if (safe.narrow) {
    const x0 = safe.l + 4;
    const x1 = w - safe.r - 4;
    /* under the copy, but allowed to reach up behind its last lines: the veil fades them in */
    const y0 = Math.min(safe.textB + 6, h * 0.5);
    const y1 = h - safe.b - 6;
    const s = Math.max(0.2, Math.min((x1 - x0) / NA_W, (y1 - y0) / NA_H));
    return { x: x0 + ((x1 - x0) - NA_W * s) / 2, y: y0 + ((y1 - y0) - NA_H * s) / 2, s, kx: 1 };
  }
  const x0 = safe.textR - 40;
  const x1 = w - safe.r - 8;
  const y0 = safe.t - 6;
  const y1 = h - safe.b - 24;
  const rw = Math.max(120, x1 - x0);
  const rh = Math.max(120, y1 - y0);
  const s = Math.max(0.35, Math.min(rw / NA_W, rh / NA_H));
  const kx = Math.min(1.7, Math.max(1, rw / (NA_W * s)));
  return { x: x0 + (rw - NA_W * s) / 2, y: y0 + (rh - NA_H * s) / 2, s, kx };
}

/* where the 2D instrument last placed the box; the WebGL body reads it */
export const naView: { w: number; h: number; box: NaBox } = { w: 0, h: 0, box: { x: 0, y: 0, s: 1, kx: 1 } };
