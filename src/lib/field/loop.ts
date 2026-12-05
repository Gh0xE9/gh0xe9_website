/* ============================================================
   01 网络防御 — the WebGL body under the sentry dial.
   The 2D readout is ambientLoop (showcase-engine.ts); every
   formation here re-derives the same geometry from the same
   deterministic formulas so the glow sits exactly on the ink:
     · perimeter wake  — 420 ring particles lit by the sweep needle
     · contact swarms  — the 2D blips get a volumetric mass,
                         teal burst when the needle intercepts
     · hypothesis dust — loose cluster inside the dashed HYP ellipse
     · settled rules   — teal ticks accumulating on the outer ring
   ============================================================ */

import { rgb, type Ctx, type GhostHandle, type Sys } from '../ghost-field';

const TAU = Math.PI * 2;

/** deterministic pseudo-random from an index — identical to showcase-engine.ts hash() */
const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const A = (acts: number[], i: number): number => acts[i] ?? 0;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/* budgets */
const RING_N = 420;
const CT_BLOCKS = 8; // 2D contacts range 4..8; unused blocks stay hidden
const CT_SWARM = 14;
const HYP_N = 18;
const RULE_MAX = 36;
const RULE_TICK = 3;
const CT_AT = RING_N;
const HYP_AT = CT_AT + CT_BLOCKS * CT_SWARM;
const RULE_AT = HYP_AT + HYP_N;
const TOTAL = RULE_AT + RULE_MAX * RULE_TICK; // 658

/* lookup tables, filled once at mount — update() allocates nothing */
const ringAng = new Float32Array(RING_N);
const ringJit = new Float32Array(RING_N);
const ringSize = new Float32Array(RING_N);
const ringDepth = new Float32Array(RING_N);
const ringTwk = new Float32Array(RING_N);
const swUx = new Float32Array(CT_BLOCKS * CT_SWARM);
const swUy = new Float32Array(CT_BLOCKS * CT_SWARM);
const swC = new Float32Array(CT_BLOCKS * CT_SWARM); // 1 at centre, 0 at rim
const swSize = new Float32Array(CT_BLOCKS * CT_SWARM);
const swDepth = new Float32Array(CT_BLOCKS * CT_SWARM);
const hyUx = new Float32Array(HYP_N);
const hyUy = new Float32Array(HYP_N);
const hySpin = new Float32Array(HYP_N);
const hySize = new Float32Array(HYP_N);
const hyTwk = new Float32Array(HYP_N);
const ruleAng = new Float32Array(RULE_MAX);
const ruleSize = new Float32Array(RULE_MAX * RULE_TICK);

export function mount(field: GhostHandle): void {
  for (let i = 0; i < RING_N; i++) {
    ringAng[i] = (i / RING_N) * TAU;
    ringJit[i] = (hash(i * 7.7) - 0.5) * 2.5;
    ringSize[i] = 2.3 + hash(i * 5.1) * 1.3;
    ringDepth[i] = (hash(i * 2.3) - 0.5) * 0.3;
    ringTwk[i] = hash(i * 11.3) * TAU;
  }
  for (let i = 0; i < CT_BLOCKS * CT_SWARM; i++) {
    const r = Math.sqrt(hash(i * 3.1 + 0.7));
    const th = hash(i * 9.7 + 2.3) * TAU;
    swUx[i] = Math.cos(th) * r;
    swUy[i] = Math.sin(th) * r;
    swC[i] = 1 - r;
    swSize[i] = 2.4 + hash(i * 5.3) * 1.8;
    swDepth[i] = (hash(i * 13.9) - 0.5) * 0.5;
  }
  for (let j = 0; j < HYP_N; j++) {
    const r = Math.sqrt(hash(j * 17.3 + 5.1));
    const th = hash(j * 23.9 + 1.9) * TAU;
    hyUx[j] = Math.cos(th) * r;
    hyUy[j] = Math.sin(th) * r;
    hySpin[j] = hash(j * 29.1) > 0.5 ? 1 : -1;
    hySize[j] = 2.4 + hash(j * 31.7) * 1.2;
    hyTwk[j] = hash(j * 37.3) * TAU;
  }
  for (let m = 0; m < RULE_MAX; m++) {
    ruleAng[m] = hash(m * 3.7) * TAU; // exact 2D formula (ambientLoop settle block)
    for (let k = 0; k < RULE_TICK; k++) ruleSize[m * RULE_TICK + k] = 2 + hash(m * 9.1 + k * 3.3) * 0.9;
  }

  const sys = field.add({ count: TOTAL, kind: 'glow', blending: 'auto', parent: 'scene', update });
  if (!sys) return;
}

function update(sys: Sys, ctx: Ctx): void {
  const t = ctx.time;
  const acts = ctx.acts;
  const w = ctx.w;
  const h = ctx.h;
  const X = ctx.ox;
  const Y = ctx.oy;
  const hunt = A(acts, 1);
  const closure = A(acts, 2);
  const settle = A(acts, 3);
  const paper = rgb(ctx.pal.paper);
  const e9 = rgb(ctx.pal.e9);
  const ph = rgb(ctx.pal.ph);

  /* dial geometry — ambientLoop in showcase-engine.ts (measureSafe insets
     re-derived from w/h: t 80, b narrow?64:104, r narrow?48:168) */
  const narrow = w < 720;
  const logH = w > 900 ? 78 : 0;
  const topLimit = Math.max(80, 86);
  const bottomLimit = h - (narrow ? 64 : 104) - logH;
  const R = Math.min(w * 0.34, Math.max(90, (bottomLimit - topLimit) * 0.42));
  const cx = Math.min(w * 0.635, w - (narrow ? 48 : 168) - R - 52);
  const cy = (topLimit + bottomLimit) / 2;
  /* sweep needle — same formula as the 2D needle */
  const sweep = t * (0.32 + hunt * 0.65);

  /* ---- 1. perimeter wake: the ring lights as the needle passes,
          decaying over ~1.1 rad like a comet tail ---- */
  for (let i = 0; i < RING_N; i++) {
    const ang = ringAng[i];
    const rel = ((sweep - ang) % TAU + TAU) % TAU;
    let k = 0;
    if (rel < 1.1) {
      const q = 1 - rel / 1.1;
      k = q * q * (3 - 2 * q);
    }
    const twk = 0.82 + 0.18 * Math.sin(t * 1.7 + ringTwk[i]);
    const rr = R + ringJit[i];
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    sys.put(
      i,
      cx + ca * rr + X,
      cy + sa * rr + Y,
      paper[0] + (e9[0] - paper[0]) * k,
      paper[1] + (e9[1] - paper[1]) * k,
      paper[2] + (e9[2] - paper[2]) * k,
      (0.24 + k * 0.55) * twk,
      ringSize[i] * (1 + k * 0.7),
      ringDepth[i],
    );
  }

  /* ---- 2. contact swarms — the 2D contact blips (ambientLoop contacts
          block). The 2D layer's react() pointer nudge is not replicated:
          it shifts a blip by ≤16px under the cursor only. ---- */
  const contacts = 4 + Math.round(hunt * 4);
  const period = 3.4 - hunt * 1.4;
  for (let c = 0; c < CT_BLOCKS; c++) {
    if (c >= contacts) {
      for (let j = 0; j < CT_SWARM; j++) sys.hide(CT_AT + c * CT_SWARM + j);
      continue;
    }
    const slot = Math.floor(t / period + c * 2.13);
    const bearing = hash(slot * 3 + c * 17) * TAU;
    const dist = R * (0.2 + hash(slot * 11 + c) * 0.7);
    const age = (t / period + c * 2.13) % 1;
    const bx = cx + Math.cos(bearing) * dist;
    const by = cy + Math.sin(bearing) * dist;
    /* interception — same needle-delta test as the 2D blips */
    const nd = (sweep - bearing) % TAU;
    const passed = nd > 0 && nd < 1.2 ? closure : 0;
    const fade = Math.pow(1 - age, 1 + passed * 2);
    const teal = passed > 0.15;
    const burst = teal ? passed : 0;
    const tm = clamp01((passed - 0.15) * 5); // e9 → ph colour swing
    const rad = 9 * (1 + burst * 1.3); // swarm expands outward on the burst
    for (let j = 0; j < CT_SWARM; j++) {
      const p = CT_AT + c * CT_SWARM + j;
      const cf = swC[j];
      const mr = teal ? tm : 0;
      sys.put(
        p,
        bx + swUx[j] * rad + X,
        by + swUy[j] * rad + Y,
        e9[0] + (ph[0] - e9[0]) * mr,
        e9[1] + (ph[1] - e9[1]) * mr,
        e9[2] + (ph[2] - e9[2]) * mr,
        fade * (0.3 + 0.45 * cf),
        swSize[j] + burst * 1.6,
        swDepth[j] + burst * 0.7, // lifted toward the viewer while intercepted
      );
    }
  }

  /* ---- 3. hypothesis zone — the dashed HYP ellipse probed while hunting ---- */
  if (hunt > 0.02) {
    const slot = Math.floor(t / 4.4);
    const hx = cx + (hash(slot * 13.3) - 0.5) * R * 1.1;
    const hy = cy + (hash(slot * 7.9) - 0.5) * R * 1.1;
    const age = (t % 4.4) / 4.4;
    const rot = hash(slot * 3.1) * 1.2 - 0.6;
    const rx = (26 + age * 10) * 0.72; // kept at 72% so the drift stays inside the dash
    const ry = (16 + age * 6) * 0.72;
    const fade = (1 - age * 0.6) * hunt; // same decay shape as the 2D ellipse ink
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    for (let j = 0; j < HYP_N; j++) {
      const da = t * 0.35 * hySpin[j];
      const c1 = Math.cos(da);
      const s1 = Math.sin(da);
      const ux = hyUx[j] * c1 - hyUy[j] * s1;
      const uy = hyUx[j] * s1 + hyUy[j] * c1;
      const ex0 = ux * rx;
      const ey0 = uy * ry;
      const a = fade * (0.22 + 0.14 * Math.sin(t * 2.1 + hyTwk[j]));
      sys.put(
        HYP_AT + j,
        hx + ex0 * ca - ey0 * sa + X,
        hy + ex0 * sa + ey0 * ca + Y,
        e9[0],
        e9[1],
        e9[2],
        a,
        hySize[j],
        -0.05,
      );
    }
  } else {
    for (let j = 0; j < HYP_N; j++) sys.hide(HYP_AT + j);
  }

  /* ---- 4. settled rules — teal ticks accumulating on the outer ring ---- */
  if (settle > 0.02) {
    const marks = Math.floor(Math.min(36, t * 2.2) * settle); // exact 2D formula
    for (let m = 0; m < RULE_MAX; m++) {
      const on = m < marks;
      const ang = ruleAng[m];
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (let k = 0; k < RULE_TICK; k++) {
        const p = RULE_AT + m * RULE_TICK + k;
        if (!on) {
          sys.hide(p);
          continue;
        }
        const r = R - 4 + (k / (RULE_TICK - 1)) * 16; // tick spans R-4 .. R+12
        sys.put(p, cx + ca * r + X, cy + sa * r + Y, ph[0], ph[1], ph[2], 0.6 * settle, ruleSize[p], 0.08);
      }
    }
  } else {
    for (let p = RULE_AT; p < TOTAL; p++) sys.hide(p);
  }
}
