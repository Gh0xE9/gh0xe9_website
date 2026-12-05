/* ============================================================
   04 APT 威胁情报 — the WebGL body under the orbital swarm.
   The 2D readout is ambientSignals (showcase-engine.ts); every
   formation here re-derives the same geometry from the same
   deterministic formulas (sources: ambientSignals's project(),
   the 130-contact loop, the survey-marker loop and the inbound
   streak loop) so the glow sits exactly on the ink:
     · clue swarm      — the 130 contacts get a volumetric mass,
                         true orbit depth (front ≈ +0.6, back ≈ −0.6),
                         e9 raw clues / ph feed signals, dimmed by
                         处理's noiseFade
     · orbit dust      — 4 × 120 paper motes riding the same
                         rotation: the body of the orbit rings
     · inbound streaks — the 14–22 clues streaming into the
                         COLLECTION point, head + fading 2-point tail
     · kept halos      — paper circles around the weak signals
                         worth keeping while 处理 runs
     · cross-check     — packets running the four marker
                         cross-links while 分析 runs
   ============================================================ */

import { rgb, type Ctx, type GhostHandle, type Pal, type Sys } from '../ghost-field';

const TAU = Math.PI * 2;

/** deterministic pseudo-random from an index — identical to showcase-engine.ts hash() */
const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const A = (acts: number[], i: number): number => acts[i] ?? 0;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/* source: ambientSignals — tilt −0.32, orbits [0.16, 0.24, 0.33, 0.43] */
const TILT = -0.32;
const COS_TILT = Math.cos(TILT);
const SIN_TILT = Math.sin(TILT);
const ORBITS = [0.16, 0.24, 0.33, 0.43];
/* (oi % 2 ? -1 : 1) * (1 + oi * 0.3) — per-orbit angular speed/direction */
const DIRS = [1, -1.3, 1.6, -1.9];

/* budgets */
const CT_N = 130; // the 2D loop draws exactly 130 contacts
const DUST_PER = 120;
const DUST_N = 4 * DUST_PER;
const STREAK_MAX = 22; // 14 + round(collect * 8)
const DUST_AT = CT_N;
const STREAK_AT = DUST_AT + DUST_N; // 610
const HALO_AT = STREAK_AT + STREAK_MAX * 3; // 676
const XLINK_N = 16; // 4 links × 4 packets

/* lookup tables, filled once at mount — update() allocates nothing */
const ctAng = new Float32Array(CT_N); // hash(i*3) * TAU
const ctJit = new Float32Array(CT_N); // (hash(i*7) − 0.5) * 12
const ctSz = new Float32Array(CT_N); // hash(i*5)
const ctTeal = new Uint8Array(CT_N);
const ctKept = new Uint8Array(CT_N);
const keptList = new Int32Array(CT_N);
const dustU = new Float32Array(DUST_N); // base angle 0..TAU
const dustSz = new Float32Array(DUST_N);
const dustTw = new Float32Array(DUST_N); // twinkle phase
const streakTeal = new Uint8Array(STREAK_MAX); // hash(i*21) > 0.7

/* palette cache — rgb() allocates, so refresh only when a hex changes */
let kPaper = -1;
let kE9 = -1;
let kPh = -1;
const cPaper = [0, 0, 0];
const cE9 = [0, 0, 0];
const cPh = [0, 0, 0];

function refreshPal(pal: Pal): void {
  if (pal.paper !== kPaper) {
    kPaper = pal.paper;
    const c = rgb(pal.paper);
    cPaper[0] = c[0];
    cPaper[1] = c[1];
    cPaper[2] = c[2];
  }
  if (pal.e9 !== kE9) {
    kE9 = pal.e9;
    const c = rgb(pal.e9);
    cE9[0] = c[0];
    cE9[1] = c[1];
    cE9[2] = c[2];
  }
  if (pal.ph !== kPh) {
    kPh = pal.ph;
    const c = rgb(pal.ph);
    cPh[0] = c[0];
    cPh[1] = c[1];
    cPh[2] = c[2];
  }
}

/* the 2D layer veils the text column, the chrome and the rail
   (measureSafe / typographyVeil); mirror those boundaries so glow
   never bleeds into type */
function edge(x: number, y: number, w: number, h: number, narrow: boolean): number {
  let f = 1;
  if (!narrow) {
    const textR = Math.min(w * 0.5, 760);
    if (y > h * 0.2 && y < h * 0.8) f *= clamp01((x - (textR - 80)) / 110);
    f *= 1 - clamp01((x - (w - 230)) / 40);
  }
  f *= 1 - clamp01((y - (h - 150)) / 40);
  return f;
}

/** source: ambientSignals react(x, y, ptr, 160, 14, true) — instrument-space pointer */
function react(x: number, y: number, px: number, py: number, radius: number, strength: number, attract: boolean): [number, number] {
  const dx = x - px;
  const dy = y - py;
  const d = Math.hypot(dx, dy);
  if (d > radius || d === 0) return [x, y];
  const k = (1 - d / radius) * (1 - d / radius) * strength * (attract ? -1 : 1);
  return [x + (dx / d) * k, y + (dy / d) * k];
}

export function mount(field: GhostHandle): void {
  let keptCount = 0;
  for (let i = 0; i < CT_N; i++) {
    ctAng[i] = hash(i * 3) * TAU;
    ctJit[i] = (hash(i * 7) - 0.5) * 12;
    ctSz[i] = hash(i * 5);
    ctTeal[i] = hash(i * 13) > 0.88 ? 1 : 0;
    ctKept[i] = ctTeal[i] === 0 && hash(i * 29) > 0.86 ? 1 : 0;
    if (ctKept[i] === 1) keptList[keptCount++] = i;
  }
  for (let j = 0; j < DUST_N; j++) {
    dustU[j] = (j / DUST_PER) * TAU;
    dustSz[j] = 1.8 + hash(j * 3.3 + 7) * 1.2;
    dustTw[j] = hash(j * 9.7) * TAU;
  }
  for (let i = 0; i < STREAK_MAX; i++) streakTeal[i] = hash(i * 21) > 0.7 ? 1 : 0;

  const XLINK_AT = HALO_AT + keptCount * 6;
  const TOTAL = XLINK_AT + XLINK_N;

  const sys = field.add({
    count: TOTAL,
    kind: 'glow',
    blending: 'auto',
    parent: 'scene',
    update(s: Sys, ctx: Ctx) {
      const { w, h, acts } = ctx;
      const t = ctx.time;
      const narrow = w < 720;
      /* source: ambientSignals — cx/cy/R follow safe.narrow exactly */
      const cx = narrow ? w * 0.58 : w * 0.64;
      const cy = narrow ? h * 0.62 : h * 0.52;
      const R = Math.min(w, h) * (narrow ? 0.72 : 1);
      const collect = A(acts, 0);
      const process = A(acts, 1);
      const verify = A(acts, 2);
      refreshPal(ctx.pal);
      const ox = ctx.ox;
      const oy = ctx.oy;
      const rot = t * 0.055;
      const pxi = ctx.px - ox; // the 2D pointer lives in instrument space
      const pyi = ctx.py - oy;
      const streakN = 14 + Math.round(collect * 8);

      /* ---- clue swarm: the 130 contacts, true orbit depth ---- */
      for (let i = 0; i < CT_N; i++) {
        const oi = i % 4;
        const or = R * ORBITS[oi];
        const a = ctAng[i] + rot * DIRS[oi];
        const jit = ctJit[i];
        /* source: ambientSignals project(a, or, jitter) */
        const ex = Math.cos(a) * (or + jit);
        const ey = Math.sin(a) * (or + jit) * 0.36;
        const x = cx + ex * COS_TILT - ey * SIN_TILT;
        const y = cy + ex * SIN_TILT + ey * COS_TILT;
        const depth2d = 0.5 + 0.5 * Math.sin(a);
        const front = Math.sin(a); // −1 back … +1 front → depth ∓/±0.6
        const teal = ctTeal[i] === 1;
        const kept = ctKept[i] === 1;
        /* source: ambientSignals noiseFade — 处理 thins the raw noise */
        const noiseFade = 1 - process * (teal || kept ? 0 : 0.55);
        const a2 = ((teal ? 0.72 : 0.42 + depth2d * 0.5) * noiseFade * 0.85) * edge(x, y, w, h, narrow);
        const col = teal ? cPh : cE9;
        s.put(i, x + ox, y + oy, col[0], col[1], col[2], a2, 5 + ctSz[i] * 2 + depth2d * 2, front * 0.6);
      }

      /* ---- orbit dust: the body of the four orbit rings ---- */
      for (let j = 0; j < DUST_N; j++) {
        const oi = (j / DUST_PER) | 0;
        const a = dustU[j] + rot * DIRS[oi];
        const or = R * ORBITS[oi];
        const ex = Math.cos(a) * or;
        const ey = Math.sin(a) * or * 0.36;
        const x = cx + ex * COS_TILT - ey * SIN_TILT;
        const y = cy + ex * SIN_TILT + ey * COS_TILT;
        const tw = 0.75 + 0.25 * Math.sin(t * 1.3 + dustTw[j]);
        s.put(
          DUST_AT + j,
          x + ox,
          y + oy,
          cPaper[0],
          cPaper[1],
          cPaper[2],
          0.18 * tw * edge(x, y, w, h, narrow),
          dustSz[j],
          Math.sin(a) * 0.5,
        );
      }

      /* ---- inbound streaks: clues streaming into COLLECTION ---- */
      const r0 = R * 0.48;
      for (let i = 0; i < STREAK_MAX; i++) {
        if (i >= streakN) {
          s.hide(STREAK_AT + i * 3);
          s.hide(STREAK_AT + i * 3 + 1);
          s.hide(STREAK_AT + i * 3 + 2);
          continue;
        }
        /* source: ambientSignals inbound-streak loop */
        const u = (hash(i * 8.3) + t * (0.08 + hash(i * 2) * 0.06)) % 1;
        const a = hash(i * 15.1) * TAU;
        let x = cx + Math.cos(a + TILT) * r0 * (1 - u);
        let y = cy + Math.sin(a + TILT) * r0 * 0.36 * (1 - u);
        [x, y] = react(x, y, pxi, pyi, 160, 14, true);
        const gate = 0.35 + collect * 0.65; // strength follows 收集
        const col = streakTeal[i] === 1 ? cPh : cE9;
        const ef = edge(x, y, w, h, narrow);
        const tx = Math.cos(a);
        const ty = Math.sin(a);
        s.put(STREAK_AT + i * 3, x + ox, y + oy, col[0], col[1], col[2], (0.35 + (1 - u) * 0.4) * gate * ef, 3.2 + (1 - u) * 1.8, 0.15);
        s.put(STREAK_AT + i * 3 + 1, x - tx * 6 + ox, y - ty * 3 + oy, col[0], col[1], col[2], (0.35 + (1 - u) * 0.4) * gate * 0.5 * ef, 2.6, 0.1);
        s.put(STREAK_AT + i * 3 + 2, x - tx * 12 + ox, y - ty * 5 + oy, col[0], col[1], col[2], (0.35 + (1 - u) * 0.4) * gate * 0.26 * ef, 2.2, 0.08);
      }

      /* ---- kept weak signals circled while 处理 runs ---- */
      if (process > 0.05) {
        for (let k = 0; k < keptCount; k++) {
          const i = keptList[k];
          const oi = i % 4;
          const or = R * ORBITS[oi];
          const a = ctAng[i] + rot * DIRS[oi];
          const ex = Math.cos(a) * (or + ctJit[i]);
          const ey = Math.sin(a) * (or + ctJit[i]) * 0.36;
          const x = cx + ex * COS_TILT - ey * SIN_TILT;
          const y = cy + ex * SIN_TILT + ey * COS_TILT;
          const dep = Math.sin(a) * 0.6;
          const ef = edge(x, y, w, h, narrow) * process * 0.55;
          for (let q = 0; q < 6; q++) {
            const ha = q * (TAU / 6) + t * 0.45 + k * 1.3;
            s.put(
              HALO_AT + k * 6 + q,
              x + Math.cos(ha) * 4.5 + ox,
              y + Math.sin(ha) * 4.5 + oy,
              cPaper[0],
              cPaper[1],
              cPaper[2],
              ef,
              2.6,
              dep * 0.5,
            );
          }
        }
      } else {
        for (let q = HALO_AT; q < HALO_AT + keptCount * 6; q++) s.hide(q);
      }

      /* ---- cross-check traffic along the marker cross-links ---- */
      if (verify > 0.02) {
        /* source: ambientSignals survey-marker loop */
        const mk = [0, 0, 0, 0, 0, 0, 0, 0];
        for (let i = 0; i < 4; i++) {
          const a = t * (0.08 + i * 0.013) + (i * TAU) / 4;
          const or = R * ORBITS[(i + 1) % 4];
          const ex = Math.cos(a) * or;
          const ey = Math.sin(a) * or * 0.36;
          mk[i * 2] = cx + ex * COS_TILT - ey * SIN_TILT;
          mk[i * 2 + 1] = cy + ex * SIN_TILT + ey * COS_TILT;
        }
        const links = [0, 1, 1, 2, 2, 3, 0, 3];
        for (let li = 0; li < 4; li++) {
          const ax = mk[links[li * 2] * 2];
          const ay = mk[links[li * 2] * 2 + 1];
          const bx = mk[links[li * 2 + 1] * 2];
          const by = mk[links[li * 2 + 1] * 2 + 1];
          for (let p = 0; p < 4; p++) {
            const u = (t * 0.22 + p * 0.25 + li * 0.13) % 1;
            const x = ax + (bx - ax) * u;
            const y = ay + (by - ay) * u;
            s.put(
              XLINK_AT + li * 4 + p,
              x + ox,
              y + oy,
              cE9[0],
              cE9[1],
              cE9[2],
              verify * 0.75 * edge(x, y, w, h, narrow),
              3.6,
              0.25,
            );
          }
        }
      } else {
        for (let q = XLINK_AT; q < XLINK_AT + XLINK_N; q++) s.hide(q);
      }
    },
  });
  if (!sys) return;
}
