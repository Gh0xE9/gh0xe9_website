/* ============================================================
   02 应急响应 — the WebGL body under the event recorder.
   The 2D readout is ambientTimeline (showcase-engine.ts); the
   formations re-derive the same formulas so the glow sits on
   the ink:
     · event river       — one particle per telemetry glyph, alerts
                           brighter with trails, quarantined events
                           pushed back and frozen, past events dimmed
     · reconstruction    — red packets retrace the ENTRY→ROOT path
     · evidence pops     — glyphs the 2D rings come toward the viewer
     · rule lane         — teal rules written under the chart
     · alert callouts    — sparkle clusters on the two SEV chips
   ============================================================ */

import { rgb, type Ctx, type GhostHandle, type Sys } from '../ghost-field';

const TAU = Math.PI * 2;

/** deterministic pseudo-random from an index — identical to showcase-engine.ts hash() */
const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const A = (acts: number[], i: number): number => acts[i] ?? 0;

/* budgets */
const LANES = 6;
const GLYPHS = 26;
const PATH_PKTS = 4;
const PATH_TRAIL = 4; // head + 3 fading trail particles
const RULE_MAX = 56;
const CALL_CHIPS = 2;
const CALL_N = 6;
const RIVER_AT = 0; // LANES*GLYPHS*3 = 468 (main + 2 trail slots per glyph)
const PATH_AT = RIVER_AT + LANES * GLYPHS * 3;
const RULES_AT = PATH_AT + PATH_PKTS * PATH_TRAIL;
const CALL_AT = RULES_AT + RULE_MAX + 1;
const TOTAL = CALL_AT + CALL_CHIPS * CALL_N; // 553

/* lookup tables, filled once at mount — update() allocates nothing */
const kx = new Float32Array(LANES);
const ky = new Float32Array(LANES);
const callDx = new Float32Array(CALL_CHIPS * CALL_N);
const callDy = new Float32Array(CALL_CHIPS * CALL_N);
const callSize = new Float32Array(CALL_CHIPS * CALL_N);
const callTwk = new Float32Array(CALL_CHIPS * CALL_N);
const ruleSize = new Float32Array(RULE_MAX);
const callLanes = [1, 4]; // the two lanes the 2D chips ride
const trailFade = [0.8, 0.4, 0.25, 0.14];
const trailSize = [4.5, 3.6, 2.8, 2.2];

export function mount(field: GhostHandle): void {
  for (let k = 0; k < CALL_CHIPS * CALL_N; k++) {
    callDx[k] = (hash(k * 5.7 + 1.1) - 0.5) * 52;
    callDy[k] = (hash(k * 11.3 + 4.7) - 0.5) * 12;
    callSize[k] = 2.4 + hash(k * 17.9) * 1.2;
    callTwk[k] = hash(k * 23.3) * TAU;
  }
  for (let i = 0; i < RULE_MAX; i++) ruleSize[i] = 2.3 + hash(i * 7.3) * 0.8;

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
  /* PDCERF activations — ambientTimeline in showcase-engine.ts */
  const detect = A(acts, 0);
  const contain = A(acts, 1);
  const forensics = A(acts, 2) * (1 - A(acts, 3) * 0.85);
  const recover = A(acts, 3);
  const paper = rgb(ctx.pal.paper);
  const e9 = rgb(ctx.pal.e9);
  const ph = rgb(ctx.pal.ph);

  /* chart geometry — ambientTimeline in showcase-engine.ts */
  const top = h * 0.15;
  const bot = h * 0.78;
  const px = w * 0.62 - forensics * w * 0.16 * (0.5 + 0.5 * Math.sin(t * 0.7));
  const qx1 = px + w * 0.11;

  /* ---- 1. event river: one particle per telemetry glyph ---- */
  for (let l = 0; l < LANES; l++) {
    const y = top + ((bot - top) * (l + 0.5)) / LANES;
    ky[l] = y;
    const speed = 0.024 + l * 0.006;
    for (let i = 0; i < GLYPHS; i++) {
      const u = (i / GLYPHS + hash(i * 13 + l * 71) * 0.03 + t * speed) % 1;
      const x = u * w;
      const inZone = contain > 0.02 && x > px && x < qx1;
      const frozen = inZone ? Math.min(1, contain) : 0;
      const nearHead = Math.abs(x - px) < w * 0.08;
      const alert =
        hash(i * 31 + l * 7 + Math.floor(t * speed * (1 - frozen))) > 0.93 - detect * (nearHead ? 0.3 : 0);
      const past = x < px;
      const kind = hash(i * 7 + l * 3);
      /* evidence — the exact condition the 2D layer rings (ambientTimeline) */
      const evid = forensics > 0.05 && past && x > px - 90 && hash(i * 3 + l) > 0.6;
      const base = (l * GLYPHS + i) * 3;
      if (frozen > 0) {
        /* quarantined: pushed away and dimmed — frozen */
        const mr = alert ? 1 : 0;
        sys.put(
          base,
          x + X,
          y + Y,
          paper[0] + (e9[0] - paper[0]) * mr,
          paper[1] + (e9[1] - paper[1]) * mr,
          paper[2] + (e9[2] - paper[2]) * mr,
          0.15,
          3,
          -0.8,
        );
        sys.hide(base + 1);
        sys.hide(base + 2);
        continue;
      }
      if (alert) {
        const s = 6 + hash(i * 17 + l) * 2; // 6–8 px
        const pop = evid ? 0.3 : 0;
        sys.put(base, x + X, y + Y, e9[0], e9[1], e9[2], Math.min(0.9, 0.72 + pop), s, 0.5 + pop);
        sys.put(base + 1, x - 6 + X, y + Y, e9[0], e9[1], e9[2], 0.3, s * 0.75, 0.4);
        sys.put(base + 2, x - 14 + X, y + Y, e9[0], e9[1], e9[2], 0.16, s * 0.6, 0.3);
        continue;
      }
      /* ordinary event: paper, small; glyph kind sets size and depth */
      const bar = kind < 0.55;
      const dot = !bar && kind < 0.82;
      const mr = evid ? 0.5 : 0; // evidence brightens toward e9
      sys.put(
        base,
        x + X,
        y + Y,
        paper[0] + (e9[0] - paper[0]) * mr,
        paper[1] + (e9[1] - paper[1]) * mr,
        paper[2] + (e9[2] - paper[2]) * mr,
        evid ? 0.5 + 0.1 * Math.sin(t * 5 + i * 2.1) : past ? 0.3 : 0.24,
        (bar ? 3.8 : dot ? 3 : 3.4) + (evid ? 1 : 0),
        evid ? 0.8 : bar ? 0.15 : dot ? -0.25 : 0,
      );
      sys.hide(base + 1);
      sys.hide(base + 2);
    }
    kx[l] = w * (0.14 + l * 0.075 + hash(l * 5) * 0.03); // keyEvents x — exact 2D formula
  }

  /* ---- 2. reconstruction path — red packets retrace ENTRY→ROOT ---- */
  if (forensics > 0.02) {
    /* pointAt over the 6-point polyline — identical to
       showcase-engine.ts pointAt() (segs = points-1) */
    const segs = LANES - 1;
    const fade = Math.min(1, forensics * 1.6);
    for (let p = 0; p < PATH_PKTS; p++) {
      const u = (t * 0.26 + p * 0.27) % 1;
      for (let k = 0; k < PATH_TRAIL; k++) {
        const uu = u - k * 0.02;
        const f = (uu < 0 ? 0 : uu > 1 ? 1 : uu) * segs;
        const sk = Math.min(segs - 1, Math.floor(f));
        const fr = f - sk;
        const x = kx[sk] + (kx[sk + 1] - kx[sk]) * fr;
        const y = ky[sk] + (ky[sk + 1] - ky[sk]) * fr;
        const pidx = PATH_AT + p * PATH_TRAIL + k;
        sys.put(pidx, x + X, y + Y, e9[0], e9[1], e9[2], fade * trailFade[k], trailSize[k], 0.35);
      }
    }
  } else {
    for (let p = PATH_AT; p < RULES_AT; p++) sys.hide(p);
  }

  /* ---- 4. rule lane — teal rules written below the chart ---- */
  if (recover > 0.02) {
    const count = Math.floor(Math.min(56, t * 7) * recover); // exact 2D formula
    const ry = bot + 26;
    for (let i = 0; i < RULE_MAX; i++) {
      const p = RULES_AT + i;
      if (i < count) sys.put(p, 60 + i * 9 + 1 + X, ry + Y, ph[0], ph[1], ph[2], 0.5 * recover, ruleSize[i], 0.1);
      else sys.hide(p);
    }
    /* the write head: bright tick where the next rule lands */
    const hp = RULES_AT + RULE_MAX;
    if (count > 0)
      sys.put(
        hp,
        60 + count * 9 + X,
        ry + Y,
        ph[0],
        ph[1],
        ph[2],
        (0.55 + 0.35 * Math.sin(t * 6)) * recover,
        5,
        0.45,
      );
    else sys.hide(hp);
  } else {
    for (let p = RULES_AT; p < CALL_AT; p++) sys.hide(p);
  }

  /* ---- 5. alert callouts — sparkle clusters on the two SEV chips ---- */
  if (detect > 0.3) {
    const flash = 0.6 + 0.4 * Math.sin(t * 6); // 2D callout flash
    for (let k = 0; k < CALL_CHIPS; k++) {
      const lane = callLanes[k];
      const y = top + ((bot - top) * (lane + 0.5)) / LANES;
      const x = px - w * (0.1 + k * 0.06);
      /* chip(ctx, x-96, y-32) draws a ~100x15 tag — cluster its box */
      const ccx = x - 96 + 44 + X;
      const ccy = y - 34 + Y;
      for (let j = 0; j < CALL_N; j++) {
        const p = CALL_AT + k * CALL_N + j;
        sys.put(
          p,
          ccx + callDx[k * CALL_N + j],
          ccy + callDy[k * CALL_N + j],
          e9[0],
          e9[1],
          e9[2],
          detect * flash * (0.3 + 0.2 * Math.sin(t * 4 + callTwk[k * CALL_N + j])),
          callSize[k * CALL_N + j],
          0.35,
        );
      }
    }
  } else {
    for (let p = CALL_AT; p < TOTAL; p++) sys.hide(p);
  }
}
