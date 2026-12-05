/* ============================================================
   06 CTF 赛事承办 — the WebGL body under the isometric arena.
   The 2D readout is ambientGround (showcase-engine.ts); every
   formation here re-derives the same geometry from the same
   deterministic formulas (sources: ambientGround's tile loop,
   flag loop, contest-spark loop and the anti-cheat sweep) so
   the glow sits exactly on the ink:
     · standing tiles  — two paper particles per iso cell (centre
       + one lifted by built·s·0.55·(0.6+0.4·wave)): the arena
       itself, standing up as 承办 builds it; challenge islands
       turn e9 and grow a 3-particle beacon, filed cells (复盘)
       turn teal, hot cells warm toward e9
     · flags           — 5-particle poles rising to a bright top
       with a halo (e9, every third one ph); fresh captures flare
     · contest sparks  — the 16 bursts with a short trail,
       e9/ph as in 2D, strength by 赛题
     · anti-cheat sweep— ~40 faint ph motes along the AC-SCAN line
       while 环境保障 runs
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

/* budgets — source: ambientGround grid N = 7 */
const N = 7;
const TILES = (2 * N + 1) * (2 * N + 1); // 225
const BEAC_TILES = 48; // islands alive at once ≈ 4.5% of the grid; capped
const FLAG_N = 8; // 2D flags = 3 + round(env * 5) ≤ 8
const FLAG_P = 10; // 5 pole + top + 4 halo
const SPARK_N = 16; // the 2D loop draws exactly 16 sparks
const SWEEP_N = 40;
const BEAC_AT = TILES * 2; // 450
const FLAG_AT = BEAC_AT + BEAC_TILES * 3; // 594
const SPARK_AT = FLAG_AT + FLAG_N * FLAG_P; // 674
const SWEEP_AT = SPARK_AT + SPARK_N * 3; // 722
const TOTAL = SWEEP_AT + SWEEP_N; // 762

/* lookup tables, filled once at mount — update() allocates nothing */
const gxA = new Int8Array(TILES);
const gzA = new Int8Array(TILES);
const tDist = new Float32Array(TILES); // hypot(gx, gz) / (N * 1.4)
const tWave = new Float32Array(TILES); // hash(gx*31 + gz*17) * 4
const tIsl = new Float32Array(TILES); // gx*7 + gz*3
const tHot = new Float32Array(TILES); // gx*13 + gz*41
const tFiled = new Uint8Array(TILES); // hash(gx*17 + gz*23) > 0.93

/* palette cache — rgb()/mixRgb() allocate, so refresh only on change */
let kPaper = -1;
let kE9 = -1;
let kPh = -1;
let mixDirty = true;
const cPaper = [0, 0, 0];
const cE9 = [0, 0, 0];
const cPh = [0, 0, 0];
const cMix = [0, 0, 0]; // paper → e9 blend for the 2D "hot" cells

function refreshPal(pal: Pal): void {
  if (pal.paper !== kPaper) {
    kPaper = pal.paper;
    const c = rgb(pal.paper);
    cPaper[0] = c[0];
    cPaper[1] = c[1];
    cPaper[2] = c[2];
    mixDirty = true;
  }
  if (pal.e9 !== kE9) {
    kE9 = pal.e9;
    const c = rgb(pal.e9);
    cE9[0] = c[0];
    cE9[1] = c[1];
    cE9[2] = c[2];
    mixDirty = true;
  }
  if (pal.ph !== kPh) {
    kPh = pal.ph;
    const c = rgb(pal.ph);
    cPh[0] = c[0];
    cPh[1] = c[1];
    cPh[2] = c[2];
  }
  if (mixDirty) {
    mixDirty = false;
    for (let k = 0; k < 3; k++) cMix[k] = cPaper[k] + (cE9[k] - cPaper[k]) * 0.45;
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

/** source: ambientGround react(x, y, ptr, 120, 10) — instrument-space pointer */
function react(x: number, y: number, px: number, py: number, radius: number, strength: number, attract: boolean): [number, number] {
  const dx = x - px;
  const dy = y - py;
  const d = Math.hypot(dx, dy);
  if (d > radius || d === 0) return [x, y];
  const k = (1 - d / radius) * (1 - d / radius) * strength * (attract ? -1 : 1);
  return [x + (dx / d) * k, y + (dy / d) * k];
}

export function mount(field: GhostHandle): void {
  let ti = 0;
  for (let gx = -N; gx <= N; gx++) {
    for (let gz = -N; gz <= N; gz++) {
      gxA[ti] = gx;
      gzA[ti] = gz;
      tDist[ti] = Math.hypot(gx, gz) / (N * 1.4);
      tWave[ti] = hash(gx * 31 + gz * 17) * 4;
      tIsl[ti] = gx * 7 + gz * 3;
      tHot[ti] = gx * 13 + gz * 41;
      tFiled[ti] = hash(gx * 17 + gz * 23) > 0.93 ? 1 : 0;
      ti++;
    }
  }

  const sys = field.add({
    count: TOTAL,
    kind: 'glow',
    blending: 'auto',
    parent: 'scene',
    update(s: Sys, ctx: Ctx) {
      const { w, h, acts } = ctx;
      const t = ctx.time;
      const narrow = w < 720;
      const hosting = A(acts, 0);
      const challenges = A(acts, 1);
      const env = A(acts, 2);
      const review = A(acts, 3);
      /* source: ambientGround layout */
      const cx = w * 0.6;
      const cy = h * 0.56;
      const sz = Math.min(w, h) * 0.052;
      const sr = narrow ? 48 : 168;
      const islandSeed = Math.floor(t * 0.2) * 11;
      const hotSeed = Math.floor(t * 0.24) * 7;
      refreshPal(ctx.pal);
      const ox = ctx.ox;
      const oy = ctx.oy;
      const pxi = ctx.px - ox; // the 2D pointer lives in instrument space
      const pyi = ctx.py - oy;

      /* ---- standing tiles: the arena as a volume ---- */
      let beacons = 0;
      for (let ti2 = 0; ti2 < TILES; ti2++) {
        const gx = gxA[ti2];
        const gz = gzA[ti2];
        const mxT = cx + (gx - gz) * sz * 0.92;
        /* source: ambientGround — keep tiles out of the rail column */
        if (mxT > w - sr - 6) {
          s.hide(ti2 * 2);
          s.hide(ti2 * 2 + 1);
          continue;
        }
        const myT = cy + (gx + gz) * sz * 0.5;
        /* source: ambientGround built / wave / island / hot / filed */
        const built = 0.45 + 0.55 * clamp01((0.25 + hosting * 1.6) - tDist[ti2] * 1.6);
        const wave = Math.sin(t * 0.8 + (gx + gz) * 0.5 + tWave[ti2]) * 0.5 + 0.5;
        const island = challenges > 0.03 && hash(tIsl[ti2] + islandSeed) > 0.955;
        const hot = hash(tHot[ti2] + hotSeed) > 0.972;
        const filed = review > 0.05 && tFiled[ti2] === 1;
        const lift = built * sz * 0.55 * (0.6 + 0.4 * wave);
        const ef = edge(mxT, myT, w, h, narrow);
        let col: number[];
        let aC: number;
        if (island) {
          col = cE9;
          aC = challenges * (0.32 + wave * 0.3);
        } else if (filed) {
          col = cPh;
          aC = review * 0.6;
        } else if (hot) {
          col = cMix;
          aC = 0.12 + wave * 0.14;
        } else {
          col = cPaper;
          aC = (0.14 + wave * 0.12) * (0.55 + built * 0.45);
        }
        s.put(ti2 * 2, mxT + ox, myT + oy, col[0], col[1], col[2], aC * ef, 4.2, 0);
        s.put(ti2 * 2 + 1, mxT + ox, myT - lift + oy, col[0], col[1], col[2], aC * 0.85 * ef, 3.4, 0.12);
        /* challenge islands grow a floating beacon */
        if (island && beacons < BEAC_TILES) {
          for (let k = 0; k < 3; k++) {
            s.put(
              BEAC_AT + beacons * 3 + k,
              mxT + Math.sin(t * 1.2 + k * 2.1) * 3 + ox,
              myT - lift - 7 - k * 5.5 - Math.sin(t * 0.9 + k) * 1.5 + oy,
              cE9[0],
              cE9[1],
              cE9[2],
              challenges * (0.45 + wave * 0.25) * ef,
              3 - k * 0.4,
              0.25 + k * 0.1,
            );
          }
          beacons++;
        }
      }
      for (let q = BEAC_AT + beacons * 3; q < BEAC_AT + BEAC_TILES * 3; q++) s.hide(q);

      /* ---- flags: planted poles with a bright pennant top ---- */
      const flags = 3 + Math.round(env * 5);
      const lower = 1 - review * 0.55;
      for (let i = 0; i < FLAG_N; i++) {
        if (i >= flags) {
          for (let q = FLAG_AT + i * FLAG_P; q < FLAG_AT + (i + 1) * FLAG_P; q++) s.hide(q);
          continue;
        }
        /* source: ambientGround flag loop */
        const slot = Math.floor(t / 4 + i * 1.61);
        const gx = Math.floor(hash(slot * 5 + i * 3) * 11) - 5;
        const gz = Math.floor(hash(slot * 11 + i * 7) * 11) - 5;
        const age = (t / 4 + i * 1.61) % 1;
        const pop = age < 0.12 ? age / 0.12 : 1;
        const fade = (age > 0.8 ? (1 - age) / 0.2 : 1) * (0.35 + env * 0.65);
        const x = cx + (gx - gz) * sz * 0.92;
        const y = cy + (gx + gz) * sz * 0.5;
        const poleH = 30 * pop * lower;
        const col = i % 3 !== 1 ? cE9 : cPh; // every third flag is phosphor
        const flare = age < 0.3 ? (0.3 - age) / 0.3 : 0; // fresh captures flare
        const ef = edge(x, y, w, h, narrow);
        for (let k = 0; k < 5; k++) {
          const u = k / 4;
          s.put(FLAG_AT + i * FLAG_P + k, x + ox, y - poleH * u + oy, cPaper[0], cPaper[1], cPaper[2], 0.4 * fade * ef, 2.4, 0.05 + u * 0.25);
        }
        s.put(
          FLAG_AT + i * FLAG_P + 5,
          x + ox,
          y - poleH + oy,
          col[0],
          col[1],
          col[2],
          Math.min(0.9, 0.8 + flare * 0.2) * fade * ef,
          5 + flare * 3,
          0.4,
        );
        for (let q = 0; q < 4; q++) {
          const ha = q * (TAU / 4) + t * 0.8;
          const r = 5.5 + flare * 3;
          s.put(
            FLAG_AT + i * FLAG_P + 6 + q,
            x + Math.cos(ha) * r + ox,
            y - poleH + Math.sin(ha) * r + oy,
            col[0],
            col[1],
            col[2],
            0.45 * fade * ef,
            3,
            0.42,
          );
        }
      }

      /* ---- contest sparks with a short trail ---- */
      for (let i = 0; i < SPARK_N; i++) {
        /* source: ambientGround spark loop */
        const burst = (t * 0.7 + hash(i * 13.3)) % 1;
        const ang = hash(i * 4.7) * TAU;
        const col = i % 4 === 0 ? cE9 : cPh;
        for (let q = 0; q < 3; q++) {
          const b = burst - q * 0.055;
          if (b < 0) {
            s.hide(SPARK_AT + i * 3 + q);
            continue;
          }
          const rad = 20 + b * 80;
          let x = cx + Math.cos(ang) * rad;
          let y = cy + Math.sin(ang) * rad * 0.55 - b * 18;
          [x, y] = react(x, y, pxi, pyi, 120, 10, false);
          const ef = edge(x, y, w, h, narrow);
          const aH = (1 - b) * (0.3 + challenges * 0.55) * (q === 0 ? 1 : q === 1 ? 0.5 : 0.28);
          s.put(SPARK_AT + i * 3 + q, x + ox, y + oy, col[0], col[1], col[2], aH * ef, 2.5 + (1 - b) * 2.2 - q * 0.7, 0.18);
        }
      }

      /* ---- anti-cheat sweep line ---- */
      if (env > 0.05) {
        /* source: ambientGround AC-SCAN line */
        const g = ((t * 0.22) % 1.3 - 0.15) * 2 * N - N;
        const ax = cx + (g + N) * sz * 0.92; // iso(g, −N)
        const ay = cy + (g - N) * sz * 0.5;
        const bx = cx + (g - N) * sz * 0.92; // iso(g, N)
        const by = cy + (g + N) * sz * 0.5;
        for (let k = 0; k < SWEEP_N; k++) {
          const u = k / (SWEEP_N - 1);
          const x = ax + (bx - ax) * u;
          const y = ay + (by - ay) * u;
          s.put(
            SWEEP_AT + k,
            x + ox,
            y + oy,
            cPh[0],
            cPh[1],
            cPh[2],
            env * (0.2 + (k % 2) * 0.1) * edge(x, y, w, h, narrow),
            2.4,
            0.08,
          );
        }
      } else {
        for (let k = SWEEP_AT; k < SWEEP_AT + SWEEP_N; k++) s.hide(k);
      }
    },
  });
  if (!sys) return;
}
