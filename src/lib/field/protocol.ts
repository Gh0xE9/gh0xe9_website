/* ============================================================
   05 脑机接口 — the WebGL body under the neural plotter.
   The 2D readout is ambientProtocol (showcase-engine.ts); every
   formation here re-derives the same geometry from the same
   deterministic formulas (sources: ambientProtocol's waveform
   loop, the electrode montage loop and the command-tick loop)
   so the glow sits exactly on the ink:
     · signal ribbons — the core idea: 5 channels sampled every
       12px with the 2D waveform formula; each particle's DEPTH
       is the noise (raw signal = a jittering cloud in depth,
       预处理 collapses it into a flat clean ribbon); particles
       brighten and grow near the travelling evoked spike; C3 hot
     · electrode montage — 8 electrodes on the ring as small
       hemisphere clusters (depth from the polar angle); leads
       lit during 输出 turn e9 with a halo
     · command output — teal packets with trails riding the five
       lanes from the montage edge, stopping before the rail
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

/* budgets */
const ROWS = 5;
const SAMP_MAX = 240; // chartW / 12, capped for huge screens
const EL_N = 8; // the 2D montage is 8 electrodes
const EL_C = 6; // cluster per electrode
const EL_HALO = 6; // halo around the lit lead
const CMD_N = 5; // five command lanes
const CMD_P = 3; // head + 2-point trail
const RIB_N = ROWS * SAMP_MAX; // 1200
const EL_AT = RIB_N; // 1200
const HALO_AT = EL_AT + EL_N * EL_C; // 1248
const CMD_AT = HALO_AT + EL_N * EL_HALO; // 1296
const TOTAL = CMD_AT + CMD_N * CMD_P; // 1311

/* lookup tables, filled once at mount — update() allocates nothing */
/* stable per-sample random in −1..1: the ribbon's depth noise seed */
const sampRnd = new Float32Array(RIB_N);
const elDx = new Float32Array(EL_N * EL_C);
const elDy = new Float32Array(EL_N * EL_C);
const elDep = new Float32Array(EL_N * EL_C);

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

/** source: ambientProtocol / ambientSignals react(x, y, ptr, …) — instrument-space pointer */
function react(x: number, y: number, px: number, py: number, radius: number, strength: number, attract: boolean): [number, number] {
  const dx = x - px;
  const dy = y - py;
  const d = Math.hypot(dx, dy);
  if (d > radius || d === 0) return [x, y];
  const k = (1 - d / radius) * (1 - d / radius) * strength * (attract ? -1 : 1);
  return [x + (dx / d) * k, y + (dy / d) * k];
}

export function mount(field: GhostHandle): void {
  for (let r = 0; r < ROWS; r++) {
    for (let si = 0; si < SAMP_MAX; si++) {
      const x = si * 12;
      sampRnd[r * SAMP_MAX + si] = hash(x * 13.7 + r * 91.3) * 2 - 1;
    }
  }
  for (let i = 0; i < EL_N; i++) {
    for (let k = 0; k < EL_C; k++) {
      const th = ((k + 0.5) / EL_C) * 1.15; // polar angle on a small hemisphere
      const ph = (k / EL_C) * TAU + hash(i * 3.1 + k) * 1.7;
      const id = i * EL_C + k;
      elDx[id] = Math.sin(th) * Math.cos(ph) * 7.2;
      elDy[id] = Math.sin(th) * Math.sin(ph) * 7.2;
      elDep[id] = Math.cos(th) * 0.55; // dome centre sits near the camera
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
      const acquire = A(acts, 0);
      const output = A(acts, 3);
      /* the chain is cumulative, exactly as in ambientProtocol */
      const preproc = Math.max(A(acts, 1), A(acts, 2), output);
      const decode = Math.max(A(acts, 2), output);
      /* source: ambientProtocol layout — safe.l / safe.r / safe.b follow measureSafe */
      const sl = narrow ? 16 : 28;
      const sr = narrow ? 48 : 168;
      const sb = narrow ? 64 : 104;
      const top = h * 0.2;
      const bot = Math.min(h * 0.82, h - sb - 10);
      const showMontage = !narrow && w >= 860;
      const mr = Math.min(w, h) * 0.1;
      const mx = showMontage ? Math.min(w * 0.84, w - sr - mr - 24) : w + 280;
      const my = h * 0.4;
      const x0 = sl;
      const chartW = showMontage
        ? Math.max(220, Math.min(w * 0.72, mx - mr - 36) - x0)
        : Math.max(160, w - sl - sr);
      /* source: ambientProtocol traveling evoked spike + noise level */
      const spikeSpeed = 0.05 + decode * 0.16;
      const spikeX = ((t * spikeSpeed) % 1.3 - 0.15) * chartW;
      const spikeAmp = (26 + decode * 30) * (1 - output * 0.4);
      const noiseLvl = (1 - preproc * 0.85) * (0.55 + acquire * 0.45);
      refreshPal(ctx.pal);
      const ox = ctx.ox;
      const oy = ctx.oy;
      const pxi = ctx.px - ox; // the 2D pointer lives in instrument space
      const pyi = ctx.py - oy;
      const jitterTick = Math.floor(t * 14) * 97.1;

      /* ---- signal ribbons: the volumetric body of the 5 traces ---- */
      const nS = Math.min(SAMP_MAX, Math.floor(chartW / 12) + 1);
      for (let r = 0; r < ROWS; r++) {
        const hot = r === 2; // C3
        const yBase = top + ((bot - top) * (r + 0.5)) / ROWS;
        const amp = 8 + r * 3 + decode * 8;
        const col = hot ? cE9 : cPaper;
        for (let si = 0; si < SAMP_MAX; si++) {
          const id = r * SAMP_MAX + si;
          if (si >= nS) {
            s.hide(id);
            continue;
          }
          const x = si * 12;
          /* source: ambientProtocol waveform — same sines, same spike, same jitter */
          const dist = Math.abs(x - spikeX);
          const g = Math.exp((-dist * dist) / 900);
          const spike = g * spikeAmp * (hot ? 1.6 : 1);
          const jitter = (hash(x * 7.3 + r * 31.7 + jitterTick) - 0.5) * amp * noiseLvl;
          const y =
            yBase +
            Math.sin(x * 0.02 + t * (1.3 + r * 0.22) + r * 2.1) * amp * 0.5 +
            Math.sin(x * 0.052 + t * 0.8 + r) * amp * 0.28 +
            Math.sin(x * 0.11 + t * 2.6) * amp * 0.1 * noiseLvl +
            jitter -
            spike;
          /* depth IS the noise: raw acquisition is a thick jittering
             cloud, preprocessing collapses it into a flat ribbon */
          const depth = sampRnd[id] * noiseLvl * 0.9;
          const xa = x0 + x + ox;
          const ya = y + depth * 3.5 + oy; // the cloud swells off the line, then settles
          const ef = edge(xa, ya, w, h, narrow);
          s.put(
            id,
            xa,
            ya,
            col[0],
            col[1],
            col[2],
            Math.min(0.9, (hot ? 0.62 : 0.5) + g * (hot ? 0.28 : 0.3)) * ef,
            4.5 + g * 4 + (hot ? 1 : 0),
            depth,
          );
        }
      }

      /* ---- electrode montage: hemisphere clusters on the ring ---- */
      if (showMontage) {
        const litSeq = Math.floor(t * 3) % EL_N;
        for (let i = 0; i < EL_N; i++) {
          /* source: ambientProtocol montage loop */
          const a = (i / EL_N) * TAU + t * 0.07;
          let bx = mx + Math.cos(a) * mr;
          let by = my + Math.sin(a) * mr;
          [bx, by] = react(bx, by, pxi, pyi, 110, 8, false);
          const on = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 1.3);
          const lit = output > 0.05 && i === litSeq ? 1 : 0;
          const col = lit === 1 || i === 3 ? cE9 : cPaper; // i===3 is the 2D hot lead
          const base = 0.35 + on * 0.3 + lit * 0.25;
          const ef = edge(bx + ox, by + oy, w, h, narrow);
          for (let k = 0; k < EL_C; k++) {
            const id = i * EL_C + k;
            s.put(
              EL_AT + id,
              bx + elDx[id] + ox,
              by + elDy[id] + oy,
              col[0],
              col[1],
              col[2],
              base * ef,
              2.4 + lit * 1.6,
              elDep[id],
            );
          }
          if (lit === 1) {
            for (let q = 0; q < EL_HALO; q++) {
              const ha = q * (TAU / EL_HALO) + t * 2.2;
              s.put(
                HALO_AT + i * EL_HALO + q,
                bx + Math.cos(ha) * 7 + ox,
                by + Math.sin(ha) * 7 + oy,
                cE9[0],
                cE9[1],
                cE9[2],
                0.55 * ef,
                3.2,
                0.45,
              );
            }
          } else {
            for (let q = HALO_AT + i * EL_HALO; q < HALO_AT + (i + 1) * EL_HALO; q++) s.hide(q);
          }
        }
      } else {
        for (let id = EL_AT; id < CMD_AT; id++) s.hide(id);
      }

      /* ---- command output: teal packets riding the five lanes ---- */
      if (output > 0.05 && showMontage) {
        /* source: ambientProtocol command-tick loop */
        const xEnd = w - sr - 8;
        const start = mx + mr + 10;
        const cap = Math.max(0, xEnd - start); // the 2D span already stops before the rail
        for (let i = 0; i < CMD_N; i++) {
          const y = my - mr + (i + 0.5) * ((mr * 2) / 5);
          const u = (t * 0.5 + i / 5) % 1;
          if (cap <= 0) {
            s.hide(CMD_AT + i * CMD_P);
            s.hide(CMD_AT + i * CMD_P + 1);
            s.hide(CMD_AT + i * CMD_P + 2);
            continue;
          }
          const xh = start + u * cap;
          /* the rail veil only dims from w−196, so fade later than edge() */
          const rf = 1 - clamp01((xh - (w - 160)) / 30);
          const aH = (1 - u) * 0.85 * output * rf;
          s.put(CMD_AT + i * CMD_P, xh + ox, y + oy, cPh[0], cPh[1], cPh[2], aH, 4.5, 0.3);
          const u1 = u - 0.045;
          if (u1 >= 0) {
            s.put(CMD_AT + i * CMD_P + 1, start + u1 * cap + ox, y + oy, cPh[0], cPh[1], cPh[2], aH * 0.45, 3.6, 0.28);
          } else s.hide(CMD_AT + i * CMD_P + 1);
          const u2 = u - 0.09;
          if (u2 >= 0) {
            s.put(CMD_AT + i * CMD_P + 2, start + u2 * cap + ox, y + oy, cPh[0], cPh[1], cPh[2], aH * 0.22, 3, 0.26);
          } else s.hide(CMD_AT + i * CMD_P + 2);
        }
      } else {
        for (let id = CMD_AT; id < CMD_AT + CMD_N * CMD_P; id++) s.hide(id);
      }
    },
  });
  if (!sys) return;
}
