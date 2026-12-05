/* ============================================================
   03 红队评估 — the WebGL body under the PCB breach map.
   The 2D readout is ambientCorridor (showcase-engine.ts); the
   formations re-derive the same formulas so the glow sits on
   the ink:
     · node cores     — a slow-swirling particle sphere inside each
                        iso box; mapped assets tint e9, CORE burns
                        with the breach pulse
     · packets        — idle recon (paper), hostile lateral traffic
                        (e9, trails) and teal defenders share the
                        exact 2D trace paths
     · scan wavefront — the recon ring from RED-0 as a particle arc
     · exfil stream   — data riding CORE-top → RED-0 until cut
     · origin         — the pulsing RED-0 marker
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
const BOXES = 5;
const NODE_N = 26;
const ROUTES = 6;
const IDLE_PER = 2;
const HOSTILE_ROUTES = [0, 2, 5]; // ambientCorridor lateral block
const HOSTILE_PER = 4;
const HOSTILE_TRAIL = 4; // head + 3 fading particles along the path
const DEF_ROUTES = [0, 2, 4]; // ambientCorridor detection block
const DEF_PER = 3;
const WAVE_N = 90;
const EXFIL_PKTS = 4;
const EXFIL_TRAIL = 3; // head + 2
const ORIGIN_N = 12;
const PK_IDLE_AT = BOXES * NODE_N;
const PK_HOSTILE_AT = PK_IDLE_AT + ROUTES * IDLE_PER;
const PK_DEF_AT = PK_HOSTILE_AT + HOSTILE_ROUTES.length * HOSTILE_PER * HOSTILE_TRAIL;
const WAVE_AT = PK_DEF_AT + DEF_ROUTES.length * DEF_PER;
const EXFIL_AT = WAVE_AT + WAVE_N;
const ORIGIN_AT = EXFIL_AT + EXFIL_PKTS * EXFIL_TRAIL;
const TOTAL = ORIGIN_AT + ORIGIN_N; // 313

/* lookup tables, filled once at mount — update() allocates nothing */
const ndX = new Float32Array(BOXES * NODE_N);
const ndY = new Float32Array(BOXES * NODE_N);
const ndZ = new Float32Array(BOXES * NODE_N);
const ndRf = new Float32Array(BOXES * NODE_N);
const ndSize = new Float32Array(BOXES * NODE_N);
const ndDepth = new Float32Array(BOXES * NODE_N);
const ndAcc = new Uint8Array(BOXES * NODE_N); // ~30% tint to e9 when mapped
const ndTwk = new Float32Array(BOXES * NODE_N);
const rt = new Float32Array(ROUTES * 8); // 4 trace points per route
const waveAng = new Float32Array(WAVE_N);
const waveRad = new Float32Array(WAVE_N);
const waveSize = new Float32Array(WAVE_N);
const waveDepth = new Float32Array(WAVE_N);
const waveAJ = new Float32Array(WAVE_N);
const oDx = new Float32Array(ORIGIN_N);
const oDy = new Float32Array(ORIGIN_N);
const oSize = new Float32Array(ORIGIN_N);
const pt = new Float32Array(2); // shared pointAt scratch — update() allocates nothing

/* box table — ambientCorridor in showcase-engine.ts (fractions of w/h) */
const BOX_X = [0.55, 0.78, 0.6, 0.88, 0.42];
const BOX_Y = [0.3, 0.42, 0.66, 0.72, 0.52];
const BOX_W = [1.6, 1.2, 2, 1, 0.9];
const ROUTE_A = [4, 0, 0, 1, 2, 4];
const ROUTE_B = [0, 1, 2, 3, 3, 2];

export function mount(field: GhostHandle): void {
  for (let b = 0; b < BOXES; b++) {
    for (let j = 0; j < NODE_N; j++) {
      const i = b * NODE_N + j;
      /* uniform-ish sphere direction from the shared hash */
      const th = hash(i * 3.7 + 0.3) * TAU;
      const zz = hash(i * 9.1 + 1.7) * 2 - 1;
      const rr = Math.sqrt(Math.max(0, 1 - zz * zz));
      ndX[i] = Math.cos(th) * rr;
      ndY[i] = Math.sin(th) * rr;
      ndZ[i] = zz;
      ndRf[i] = 0.35 + 0.65 * hash(i * 13.3);
      ndSize[i] = 2.3 + hash(i * 17.1) * 1.4;
      ndDepth[i] = zz * 0.45;
      ndAcc[i] = j % 10 < 3 ? 1 : 0;
      ndTwk[i] = hash(i * 23.7) * TAU;
    }
  }
  for (let j = 0; j < WAVE_N; j++) {
    waveAng[j] = (hash(j * 1.7) - 0.5) * 0.07;
    waveRad[j] = (hash(j * 3.3) - 0.5) * 9;
    waveSize[j] = 2.3 + hash(j * 5.1) * 1.2;
    waveDepth[j] = (hash(j * 7.7) - 0.5) * 0.4;
    waveAJ[j] = 0.55 + 0.45 * hash(j * 9.3);
  }
  for (let j = 0; j < ORIGIN_N; j++) {
    const r = Math.sqrt(hash(j * 31.3 + 2.9));
    const th = hash(j * 41.9 + 6.1) * TAU;
    oDx[j] = Math.cos(th) * r * 8;
    oDy[j] = Math.sin(th) * r * 8;
    oSize[j] = hash(j * 47.1) * 1.2;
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
  /* kill-chain activations — ambientCorridor in showcase-engine.ts */
  const scope = A(acts, 0);
  const recon = A(acts, 1);
  const mapping = A(acts, 2);
  const lateral = A(acts, 3);
  const detect = A(acts, 4);
  void scope;
  const paper = rgb(ctx.pal.paper);
  const e9 = rgb(ctx.pal.e9);
  const ph = rgb(ctx.pal.ph);

  /* PCB geometry — ambientCorridor in showcase-engine.ts */
  const s = Math.min(w, h) * 0.062;
  const rox = w * 0.3; // RED-0
  const roy = h * 0.24;
  const breach = lateral * (0.4 + 0.6 * (Math.sin(t * 1.4) * 0.5 + 0.5));
  const maxR = Math.hypot(w * 0.62, h * 0.5);
  const ringR = recon > 0.02 ? (t * 170) % (maxR + 80) : 0; // exact 2D formula
  const ringFade = recon > 0.02 ? recon * 0.4 * (1 - ringR / (maxR + 80)) : 0;

  /* trace polylines — tracePts() shape from ambientCorridor:
     [A, (midX,A.y), (midX,B.y), B] */
  for (let r = 0; r < ROUTES; r++) {
    const a = ROUTE_A[r];
    const b = ROUTE_B[r];
    const ax = BOX_X[a] * w;
    const ay = BOX_Y[a] * h;
    const bx = BOX_X[b] * w;
    const by = BOX_Y[b] * h;
    const midX = (ax + bx) / 2;
    const o = r * 8;
    rt[o] = ax;
    rt[o + 1] = ay;
    rt[o + 2] = midX;
    rt[o + 3] = ay;
    rt[o + 4] = midX;
    rt[o + 5] = by;
    rt[o + 6] = bx;
    rt[o + 7] = by;
  }

  /* ---- 1. node cores — a glowing body inside each iso box ---- */
  for (let b = 0; b < BOXES; b++) {
    const marked = clamp01((mapping - b * 0.17) * 3.2); // exact 2D 打点 formula
    const cr = s * (0.3 + BOX_W[b] * 0.3); // radius derived from the box scale
    const isCore = b === 2;
    const glow = isCore ? breach : 0;
    const swirl = t * 0.22 + b * 1.3;
    const cw = Math.cos(swirl);
    const sw = Math.sin(swirl);
    for (let j = 0; j < NODE_N; j++) {
      const i = b * NODE_N + j;
      const x0 = ndX[i];
      const z0 = ndZ[i];
      const dx = (x0 * cw - z0 * sw) * cr * ndRf[i];
      const dy = ndY[i] * cr * ndRf[i];
      const acc = ndAcc[i] === 1 ? marked : 0;
      const mr = Math.max(acc, glow * 0.85); // CORE breach pulls the core toward e9
      sys.put(
        i,
        BOX_X[b] * w + dx + X,
        BOX_Y[b] * h + dy + Y,
        paper[0] + (e9[0] - paper[0]) * mr,
        paper[1] + (e9[1] - paper[1]) * mr,
        paper[2] + (e9[2] - paper[2]) * mr,
        Math.min(0.85, 0.26 + 0.1 * Math.sin(t * 1.8 + ndTwk[i]) + acc * 0.25 + glow * 0.22),
        ndSize[i] + glow * 1.4,
        ndDepth[i],
      );
    }
  }

  /* pointAt over a route's 4 trace points — identical to
     showcase-engine.ts pointAt() (segs = 3) */
  const segs = 3;
  const at = (r: number, u: number, out: Float32Array, oi: number): void => {
    const o = r * 8;
    const f = (u < 0 ? 0 : u > 1 ? 1 : u) * segs;
    const k = Math.min(segs - 1, Math.floor(f));
    const fr = f - k;
    const x0 = rt[o + k * 2];
    const y0 = rt[o + k * 2 + 1];
    out[oi] = x0 + (rt[o + (k + 1) * 2] - x0) * fr;
    out[oi + 1] = y0 + (rt[o + (k + 1) * 2 + 1] - y0) * fr;
  };

  /* ---- 2a. idle reconnaissance packets — soft paper glow ---- */
  for (let r = 0; r < ROUTES; r++) {
    for (let p = 0; p < IDLE_PER; p++) {
      const u = (t * 0.12 + p * 0.5 + r * 0.19) % 1; // exact 2D formula
      at(r, u, pt, 0);
      sys.put(PK_IDLE_AT + r * IDLE_PER + p, pt[0] + X, pt[1] + Y, paper[0], paper[1], paper[2], 0.4, 3.6, 0.05);
    }
  }

  /* ---- 2b. hostile packets during 横向 movement — e9 with trails ---- */
  if (lateral > 0.02) {
    for (let hi = 0; hi < HOSTILE_ROUTES.length; hi++) {
      const r = HOSTILE_ROUTES[hi];
      for (let p = 0; p < HOSTILE_PER; p++) {
        const u = (t * 0.3 + p * 0.25 + r * 0.11) % 1; // exact 2D formula
        for (let k = 0; k < HOSTILE_TRAIL; k++) {
          const idx = PK_HOSTILE_AT + hi * HOSTILE_PER * HOSTILE_TRAIL + p * HOSTILE_TRAIL + k;
          const uu = (u - k * 0.02 + 1) % 1;
          at(r, uu, pt, 0);
          sys.put(
            idx,
            pt[0] + X,
            pt[1] + Y,
            e9[0],
            e9[1],
            e9[2],
            lateral * (k === 0 ? 0.8 : k === 1 ? 0.4 : k === 2 ? 0.24 : 0.13),
            k === 0 ? 5 : k === 1 ? 3.8 : k === 2 ? 3 : 2.4,
            0.3,
          );
        }
      }
    }
  } else {
    for (let i = PK_HOSTILE_AT; i < PK_DEF_AT; i++) sys.hide(i);
  }

  /* ---- 2c. defenders during 检测 — teal, moving in reverse ---- */
  if (detect > 0.02) {
    for (let di = 0; di < DEF_ROUTES.length; di++) {
      const r = DEF_ROUTES[di];
      for (let p = 0; p < DEF_PER; p++) {
        const u = (t * 0.26 + p * 0.33 + r * 0.07) % 1; // exact 2D formula
        at(r, 1 - u, pt, 0);
        sys.put(PK_DEF_AT + di * DEF_PER + p, pt[0] + X, pt[1] + Y, ph[0], ph[1], ph[2], detect * 0.75, 4.4, 0.3);
      }
    }
  } else {
    for (let i = PK_DEF_AT; i < WAVE_AT; i++) sys.hide(i);
  }

  /* ---- 3. scan wavefront — the recon ring as a particle arc ---- */
  if (recon > 0.02) {
    for (let j = 0; j < WAVE_N; j++) {
      const ang = (j / WAVE_N) * TAU + waveAng[j];
      const rr = ringR + waveRad[j];
      sys.put(
        WAVE_AT + j,
        rox + Math.cos(ang) * rr + X,
        roy + Math.sin(ang) * rr + Y,
        e9[0],
        e9[1],
        e9[2],
        ringFade * waveAJ[j],
        waveSize[j],
        waveDepth[j],
      );
    }
  } else {
    for (let i = WAVE_AT; i < EXFIL_AT; i++) sys.hide(i);
  }

  /* ---- 4. exfil stream — CORE top → RED-0, cut by detection ---- */
  const coreTop = BOX_Y[2] * h - 0.7 * s - 6; // core.hgt = 0.7 — exact 2D formula
  const exfilA = lateral * (1 - detect * 0.9);
  if (exfilA > 0.03) {
    const cx0 = BOX_X[2] * w;
    for (let p = 0; p < EXFIL_PKTS; p++) {
      const u = (t * 0.24 + p * 0.25) % 1;
      for (let k = 0; k < EXFIL_TRAIL; k++) {
        const uu = (u - k * 0.025 + 1) % 1;
        sys.put(
          EXFIL_AT + p * EXFIL_TRAIL + k,
          cx0 + (rox - cx0) * uu + X,
          coreTop + (roy - coreTop) * uu + Y,
          e9[0],
          e9[1],
          e9[2],
          exfilA * (1 - uu * 0.4) * (1 - detect) * (k === 0 ? 0.75 : k === 1 ? 0.4 : 0.22),
          k === 0 ? 3.6 : k === 1 ? 2.9 : 2.3,
          0.25,
        );
      }
    }
  } else {
    for (let i = EXFIL_AT; i < ORIGIN_AT; i++) sys.hide(i);
  }

  /* ---- 5. origin — the pulsing RED-0 marker ---- */
  const pulse = 0.6 + 0.4 * Math.sin(t * 2.4); // 2D origin ring pulse
  const or = 0.85 + pulse * 0.35;
  for (let j = 0; j < ORIGIN_N; j++) {
    sys.put(
      ORIGIN_AT + j,
      rox + oDx[j] * or + X,
      roy + oDy[j] * or + Y,
      e9[0],
      e9[1],
      e9[2],
      0.42 + 0.3 * pulse,
      2.8 + oSize[j] + pulse * 1.2,
      0.45,
    );
  }
}
