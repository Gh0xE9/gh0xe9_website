/* ============================================================
   Orbital lattice for the services index: a dotted sphere, three
   great rings and six stations — one per service — with packets
   riding the arcs between them. Local diameter is 1.
   ============================================================ */

import { mixRgb, rgb, type Ctx, type GhostHandle, type Pal, type Sys } from '../ghost-field';

export const STATIONS = 6;
const R = 0.5;
const RING = 200;

export function stationVec(i: number): [number, number, number] {
  const lat = [0.34, -0.16, 0.52, -0.5, 0.06, 0.3][i] ?? 0;
  const lon = (i / STATIONS) * Math.PI * 2 + 0.4;
  return [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
}

export function mountOrbit(field: GhostHandle) {
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 760;
  const dots = narrow ? 650 : 1400;
  const shellAt = dots + 3 * RING;
  let hot = -1;
  let last: Ctx | null = null;

  function paint(sys: Sys, pal: Pal) {
    const paper = rgb(pal.paper);
    const e9 = rgb(pal.e9);
    /* ink on paper reads thinner than light on ink — widen the stroke there */
    const k = pal.light ? 1.6 : 1;
    for (let i = 0; i < dots; i++) {
      sys.col.set([...paper, 0.34 + sys.misc[i * 4 + 1] * 0.42], i * 4);
      sys.misc[i * 4] = 0.0021 * k;
    }
    for (let i = dots; i < shellAt; i++) {
      sys.col.set([...paper, 0.8], i * 4);
      sys.misc[i * 4] = 0.0024 * k;
    }
    for (let i = 0; i < STATIONS; i++) {
      const on = i === hot;
      sys.col.set([...(on ? mixRgb(e9, paper, 0.3) : e9), on ? 1 : 0.88], (shellAt + i) * 4);
      sys.misc[(shellAt + i) * 4] = (on ? 0.017 : 0.0115) * k;
    }
    sys.commit();
  }

  const shell = field.add({ count: shellAt + STATIONS, kind: 'form', blending: 'normal', lift: false, loose: false, jump: true, theme: paint });
  if (!shell) return null;

  /* sphere: Fibonacci spacing */
  for (let i = 0; i < dots; i++) {
    const y = 1 - (i / (dots - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = i * 2.39996;
    shell.pos.set([Math.cos(th) * r * R, y * R, Math.sin(th) * r * R], i * 3);
    shell.misc[i * 4] = 0.0021;
  }

  /* three great rings, each tilted its own way */
  const rings: [number, number, number][] = [
    [0, 0, 0],
    [1.05, 0.5, 0.25],
    [-0.55, 1.2, 1.4],
  ];
  rings.forEach(([ax, ay, az], k) => {
    const ca = Math.cos(ax), sa = Math.sin(ax), cb = Math.cos(ay), sb = Math.sin(ay), cc = Math.cos(az), sc = Math.sin(az);
    for (let i = 0; i < RING; i++) {
      const a = (i / RING) * Math.PI * 2;
      const x0 = Math.cos(a), z0 = Math.sin(a);
      const y1 = -z0 * sa, z1 = z0 * ca;
      const x2 = x0 * cb + z1 * sb, z2 = -x0 * sb + z1 * cb;
      const x3 = x2 * cc - y1 * sc, y3 = x2 * sc + y1 * cc;
      const at = dots + k * RING + i;
      shell.pos.set([x3 * R, y3 * R, z2 * R], at * 3);
      shell.misc[at * 4] = 0.0024;
    }
  });

  for (let i = 0; i < STATIONS; i++) {
    const v = stationVec(i);
    shell.pos.set([v[0] * R, v[1] * R, v[2] * R], (shellAt + i) * 3);
    shell.misc[(shellAt + i) * 4] = 0.0115;
  }

  /* packets: the services hand work to each other around the loop */
  const pairs: [number, number][] = [];
  for (let i = 0; i < STATIONS; i++) pairs.push([i, (i + 1) % STATIONS]);
  pairs.push([0, 3], [1, 4]);
  const per = 3;
  field.add({
    count: pairs.length * per,
    kind: 'glow',
    blending: 'auto',
    update(sys, ctx) {
      last = ctx;
      const e9 = rgb(ctx.pal.e9);
      const ph = rgb(ctx.pal.ph);
      pairs.forEach(([a, b], n) => {
        const va = stationVec(a);
        const vb = stationVec(b);
        for (let k = 0; k < per; k++) {
          const u = (ctx.time * (0.1 + n * 0.008) + k / per + n * 0.37) % 1;
          const x = va[0] + (vb[0] - va[0]) * u;
          const y = va[1] + (vb[1] - va[1]) * u;
          const z = va[2] + (vb[2] - va[2]) * u;
          const s = (R * (1 + 0.3 * Math.sin(Math.PI * u))) / (Math.hypot(x, y, z) || 1);
          const i = n * per + k;
          sys.pos.set([x * s, y * s, z * s], i * 3);
          sys.col.set([...(k === 2 ? ph : e9), 0.1 + 0.9 * Math.sin(Math.PI * u)], i * 4);
          sys.misc[i * 4] = ctx.pal.light ? 0.013 : 0.009;
        }
      });
    },
  });

  const { THREE, anchor, camera } = field.raw;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const q = new THREE.Quaternion();

  return {
    setHighlight(i: number) {
      hot = i;
      if (last) paint(shell, last.pal);
    },
    /** station → canvas css px; z > 0 means it faces the viewer */
    project(i: number) {
      if (!last) return null;
      const s = stationVec(i);
      anchor.getWorldQuaternion(q);
      const facing = n.set(s[0], s[1], s[2]).applyQuaternion(q).z;
      anchor.localToWorld(v.set(s[0] * R, s[1] * R, s[2] * R));
      v.project(camera);
      return { x: ((v.x + 1) / 2) * last.w, y: ((1 - v.y) / 2) * last.h, z: facing };
    },
  };
}
