/* ============================================================
   NextAssets deck — the WebGL body of the harvest disc. Every
   glow here is a thing the 2D instrument draws: a target on the
   disc, a dot on a scan wave's front, an answer streak, a packet
   on its lane with its trail, a tick of the asset ring, a spike,
   a notice. Geometry comes from nextassets-geom, so the body sits
   exactly on the ink.
   ============================================================ */

import { rgb, type Ctx, type GhostHandle, type Sys } from '../ghost-field';
import {
  NA_CORE,
  NA_FEEDS,
  NA_NODES,
  NA_T,
  NA_TARGETS,
  NA_TICKS,
  naAdvance,
  naFeedPos,
  naFeedU,
  naFlow,
  naLanePos,
  naNodeDisc,
  naNodeOn,
  naNoticeU,
  naPacketPos,
  naPoint,
  naPulseU,
  naReached,
  naRippleR,
  naSliceU,
  naSpikeCount,
  naStreakPos,
  naTickLit,
  naTickCount,
  naView,
} from './nextassets-geom';

/* the open targets are fixed: one slot each for its streak, its packet and its twin */
const OPEN: number[] = [];
for (let i = 0; i < NA_TARGETS; i++) if (NA_T.open[i] === 1) OPEN.push(i);
const M = OPEN.length;
const N_TARGET = NA_TARGETS;
const N_RIPPLE = NA_NODES.length * 24;
const N_STREAK = M * 3;
const N_PACKET = M * 4;
const N_PACKET2 = M * 2;
const N_SLICE = NA_NODES.length * 4 * 3;
const N_PULSE = NA_NODES.length;
const N_NODE = NA_NODES.length;
const N_TICK = NA_TICKS;
const N_SPIKE = 10;
const N_NOTICE = NA_NODES.length;
const N_FEED = NA_FEEDS.length * 3;
const COUNT = N_TARGET + N_RIPPLE + N_STREAK + N_PACKET + N_PACKET2 + N_SLICE + N_PULSE + N_NODE + 1 + N_TICK + N_SPIKE + N_NOTICE + N_FEED;
const TAU = Math.PI * 2;
const OFF = -80;

export function mount(field: GhostHandle): void {
  field.add({ count: COUNT, kind: 'glow', blending: 'auto', parent: 'scene', update: draw });
}

function draw(sys: Sys, ctx: Ctx) {
  const clock = naAdvance(ctx.time, ctx.acts);
  const acts = ctx.acts;
  const av = (k: number) => acts[k] ?? 0;
  const online = av(0);
  const slicing = av(1);
  const harvest = av(3);
  const risk = av(4);
  const live = Math.min(1, online + slicing + av(2) + harvest + risk);
  const reached0 = naReached(acts, 0);
  const reached2 = naReached(acts, 2);
  const reached4 = naReached(acts, 4);
  const scanW = Math.max(reached2, (1 - live) * 0.28);
  const flowW = reached2 * (0.6 + 0.4 * harvest);
  const t = ctx.time;

  /* the instrument has not placed the box yet: stay out of the way */
  if (naView.w < 1 || naView.h < 1) {
    for (let i = 0; i < COUNT; i++) sys.hide(i);
    return;
  }

  const { box } = naView;
  const k = Math.max(0.6, box.s);
  const e9 = rgb(ctx.pal.e9);
  const ph = rgb(ctx.pal.ph);
  const paper = rgb(ctx.pal.paper);
  let i = 0;

  /* logical → canvas css px, plus the instrument translate */
  const put = (x: number, y: number, col: number[], a: number, size: number, depth = 0) => {
    sys.put(i, box.x + x * box.s + ctx.ox, box.y + y * box.s + ctx.oy, col[0] ?? 0, col[1] ?? 0, col[2] ?? 0, a, size * k, depth);
    i++;
  };

  /* targets on the disc: quiet specks, flaring as a wave crosses them */
  for (let n = 0; n < N_TARGET; n++) {
    const [x, y] = naPoint(NA_T.x[n] ?? 0, NA_T.y[n] ?? 0);
    const open = NA_T.open[n] === 1;
    const flash = scanW > 0.02 ? naFlow(t, n).flash : 0;
    const far = (NA_T.y[n] ?? 0) < 0;
    put(x, y, NA_T.vuln[n] === 1 ? e9 : paper, Math.min(1, (open ? 0.3 : 0.1) * scanW + flash * (open ? 0.8 : 0.5)), open ? 6 : 4, far ? -0.5 : 0.3);
  }

  /* the front of every scan wave, as a ring of sparks */
  for (let n = 0; n < NA_NODES.length; n++) {
    const r = naRippleR(t, n);
    const [nx, ny] = naNodeDisc(n);
    for (let j = 0; j < 24; j++) {
      const an = (j / 24) * TAU + t * 0.15;
      put(...naPoint(nx + Math.cos(an) * r, ny + Math.sin(an) * r), n === 5 ? e9 : paper, (1 - r) * (1 - r) * 0.5 * scanW, 4, -0.2);
    }
  }

  /* answers: target → its node */
  for (let m = 0; m < M; m++) {
    const idx = OPEN[m] ?? 0;
    const f = naFlow(t, idx);
    const color = NA_T.vuln[idx] === 1 ? e9 : paper;
    for (let j = 0; j < 3; j++) {
      const u = f.streak - j * 0.12;
      const [x, y] = f.streak >= 0 && u >= 0 ? naStreakPos(idx, u) : [OFF, OFF];
      put(x, y, color, f.streak >= 0 && u >= 0 ? flowW * (j === 0 ? 0.9 : 0.4 - j * 0.15) : 0, j === 0 ? 6 : 4, 0.2);
    }
  }

  /* packets: node → the centre, each on its bowed lane, with a trail and its twin */
  for (let m = 0; m < M; m++) {
    const idx = OPEN[m] ?? 0;
    const n = NA_T.node[idx] ?? 0;
    const f = naFlow(t, idx);
    const bow = ((idx % 3) - 1) * 0.7;
    const color = NA_T.vuln[idx] === 1 ? e9 : paper;
    for (let j = 0; j < 3; j++) {
      const u = f.packet - j * 0.04;
      const [x, y] = f.packet >= 0 && u >= 0 ? naPacketPos(n, u, bow) : [OFF, OFF];
      put(x, y, j === 0 ? color : ph, f.packet >= 0 && u >= 0 ? flowW * (j === 0 ? 0.95 : 0.35 - j * 0.12) : 0, j === 0 ? 7 : 4, 0.25);
    }
    const twin = f.packet >= 0 && idx % 9 === 4;
    const [tx, ty] = twin ? naPacketPos(n, f.packet, 1.6 * (1 - Math.min(1, f.packet / 0.6))) : [OFF, OFF];
    put(tx, ty, ph, twin ? flowW * 0.9 : 0, 5, 0.25);
  }

  /* the second wave of the harvest stage: twice the traffic */
  for (let m = 0; m < M; m++) {
    const idx = OPEN[m] ?? 0;
    const n = NA_T.node[idx] ?? 0;
    const f = naFlow(t, idx, 0.5);
    for (let j = 0; j < 2; j++) {
      const u = f.packet - j * 0.04;
      const [x, y] = f.packet >= 0 && u >= 0 ? naPacketPos(n, u, ((idx % 3) - 1) * 0.7) : [OFF, OFF];
      put(x, y, j === 0 ? paper : ph, f.packet >= 0 && u >= 0 ? flowW * harvest * (j === 0 ? 0.9 : 0.35) : 0, j === 0 ? 7 : 4, 0.25);
    }
  }

  /* slices: centre → every node */
  const sliceFade = slicing > 0.02 ? Math.min(1, Math.max(0, ((clock[1] ?? 0) - 0.3) / 0.4)) * slicing : 0;
  for (let n = 0; n < NA_NODES.length; n++) {
    for (let s = 0; s < 4; s++) {
      for (let j = 0; j < 3; j++) {
        const u = naSliceU(t, n, s) - j * 0.04;
        const [x, y] = u >= 0 ? naLanePos(n, u) : [OFF, OFF];
        put(x, y, j === 0 ? paper : ph, u >= 0 ? sliceFade * (j === 0 ? 0.95 : 0.35 - j * 0.12) : 0, j === 0 ? 6 : 4, 0.3);
      }
    }
  }

  /* heartbeats: node → centre */
  for (let n = 0; n < NA_NODES.length; n++) {
    put(...naLanePos(n, naPulseU(t, n)), ph, online * 0.85 * naNodeOn(reached0, clock[0] ?? 0, n), 5, 0.3);
  }

  /* the nodes themselves */
  for (let n = 0; n < NA_NODES.length; n++) {
    const up = naNodeOn(reached0, clock[0] ?? 0, n);
    put(...naPoint(...naNodeDisc(n)), up >= 1 ? ph : paper, (0.22 + 0.2 * up) * (0.5 + 0.5 * live), 10, 0.3);
  }

  /* the centre: it breathes with every packet that lands */
  let land = 0;
  for (let m = 0; m < M; m++) {
    const f = naFlow(t, OPEN[m] ?? 0);
    if (f.arrive >= 0) land += 1 - f.arrive;
  }
  const pulse = Math.min(1, land * 0.5 * flowW);
  put(NA_CORE.x, NA_CORE.y, paper, 0.3 + pulse * 0.5, 16 + pulse * 8, 0.4);

  /* the ring of assets */
  const ticks = naTickCount(clock[3] ?? 0, reached4);
  for (let k = 0; k < N_TICK; k++) {
    const an = (k / N_TICK) * TAU - Math.PI / 2;
    put(NA_CORE.x + Math.cos(an) * 40.5, NA_CORE.y + Math.sin(an) * 40.5, paper, naTickLit(k, ticks) ? 0.5 : 0.05, 3.5, 0.3);
  }

  /* spikes a risk packet has raised */
  const spikes = risk > 0.02 ? naSpikeCount(clock[4] ?? 0) : 0;
  for (let k = 0; k < N_SPIKE; k++) {
    const an = (k / N_SPIKE) * TAU - Math.PI / 2 + 0.31;
    put(NA_CORE.x + Math.cos(an) * 61, NA_CORE.y + Math.sin(an) * 61, e9, k < spikes ? 0.9 : 0, 6, 0.35);
  }

  /* notices going back out along the lanes */
  for (let n = 0; n < NA_NODES.length; n++) {
    put(...naLanePos(n, naNoticeU(t, n)), ph, risk * 0.9, 5, 0.3);
  }

  /* passive mapping: sources outside the disc feeding the nodes */
  for (let f = 0; f < NA_FEEDS.length; f++) {
    for (let j = 0; j < 3; j++) {
      put(...naFeedPos(f, naFeedU(t, f) - j * 0.04), j === 0 ? ph : paper, risk * (j === 0 ? 0.95 : 0.3 - j * 0.1), j === 0 ? 6 : 4, 0.2);
    }
  }
}
