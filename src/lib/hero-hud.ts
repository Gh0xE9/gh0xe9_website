/* ============================================================
   Hero HUD — the 2D instrument drawn over the ghost field.
   Reticle and ticks around the formation, a scanline, the
   pointer crosshair with its hex readout, a byte trail behind
   the cursor, and the jump pulse. Hairline ink, mono tags.
   ============================================================ */

export type HudStation = { x: number; y: number; z: number };
export type HudPointer = { x: number; y: number; on: number };

export type HudOptions = {
  /** element whose box frames the formation */
  stage: HTMLElement;
  /** corner tags: above the box, below the box */
  tags?: [string, string];
  /** orbital stations projected to canvas css px */
  stations?: () => Array<HudStation | null> | null;
  names?: string[];
};

export type Hud = {
  resize: () => void;
  /** scan: 0..1, the field's read head, so the hairline rides its band */
  draw: (p: HudPointer, dt: number, scan?: number) => void;
  pulse: (text: string) => void;
  setHot: (i: number) => void;
  dispose: () => void;
};

/* the same bytes the site-wide field drifts */
const BYTES = ['47', '48', '30', '58', '45', '39', 'E9', '00', 'FF', '1A', '7F', '0D'];
const TAU = Math.PI * 2;
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

type Inks = { paper: string; fog: string; e9: string; ph: string };

function readInks(): Inks {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fb: string) => s.getPropertyValue(name).trim() || fb;
  return {
    paper: v('--paper', '#e8e1d4'),
    fog: v('--fog', '#8c877b'),
    e9: v('--e9', '#e92e0c'),
    ph: v('--phosphor', '#c6e94a'),
  };
}

function rgba(hex: string, a: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

const hex16 = (u: number) =>
  Math.round(Math.min(1, Math.max(0, u)) * 0xffff)
    .toString(16)
    .toUpperCase()
    .padStart(4, '0');
const frac = (x: number) => x - Math.floor(x);

const idle: Hud = { resize() {}, draw() {}, pulse() {}, setHot() {}, dispose() {} };

export function createHeroHud(canvas: HTMLCanvasElement, opts: HudOptions): Hud {
  const ctx = canvas.getContext('2d');
  if (!ctx) return idle;

  let w = 1, h = 1, dpr = 1, clock = 0, hot = -1, disposed = false;
  let box = { x: 0, y: 0, w: 0, h: 0 };
  let inks = readInks();
  let lastX = -99, lastY = -99;
  const trail: { x: number; y: number; ch: string; age: number; hot: boolean }[] = [];
  const ghosts: { x: number; y: number; ch: string; age: number; hot: boolean }[] = [];
  let ghostAt = 0;
  const pulses: { t: number; text: string; seed: number }[] = [];
  const themeObs = new MutationObserver(() => {
    inks = readInks();
  });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function resize() {
    const rec = canvas.getBoundingClientRect();
    const a = opts.stage.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = Math.max(1, rec.width);
    h = Math.max(1, rec.height);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    box = { x: a.left - rec.left, y: a.top - rec.top, w: a.width, h: a.height };
  }

  const inside = (x: number, y: number, pad: number) =>
    x > box.x - pad && x < box.x + box.w + pad && y > box.y - pad && y < box.y + box.h + pad;

  function draw(p: HudPointer, dt: number, scan?: number) {
    if (disposed) return;
    clock += dt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { paper, fog, e9, ph } = inks;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const R = Math.min(box.w, box.h) * 0.47;

    /* reticle: a ticked ring turning one way, a dashed ring the other, a slow sweep */
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = rgba(paper, 0.2);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.stroke();
    ctx.rotate(clock * 0.06);
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      const major = i % 6 === 0;
      const l = major ? 9 : 4;
      ctx.strokeStyle = rgba(paper, major ? 0.42 : 0.2);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.lineTo(Math.cos(a) * (R + l), Math.sin(a) * (R + l));
      ctx.stroke();
    }
    ctx.rotate(-clock * 0.21);
    ctx.strokeStyle = rgba(paper, 0.16);
    ctx.setLineDash([2, 9]);
    ctx.beginPath();
    ctx.arc(0, 0, R + 17, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    /* the sweep: one vermillion tick rides the ring, a short tail behind it */
    ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const a0 = clock * 0.5 - i * 0.032;
      ctx.strokeStyle = rgba(e9, 0.95 * (1 - i / 16) ** 1.7);
      ctx.lineWidth = i === 0 ? 2.2 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, R, a0 - 0.03, a0);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';

    /* viewfinder brackets and corner tags (tags only where they clear the top row and the wordmark) */
    const L = 12;
    ctx.strokeStyle = rgba(paper, 0.55);
    ctx.lineWidth = 1.5;
    const corner = (x: number, y: number, dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + dx * L, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * L);
      ctx.stroke();
    };
    corner(box.x, box.y, 1, 1);
    corner(box.x + box.w, box.y, -1, 1);
    corner(box.x, box.y + box.h, 1, -1);
    corner(box.x + box.w, box.y + box.h, -1, -1);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if (opts.tags && w >= 720 && box.y > 86) {
      ctx.font = `500 9px ${MONO}`;
      ctx.fillStyle = rgba(fog, 0.95);
      ctx.fillText(opts.tags[0], box.x, box.y - 8);
      ctx.textAlign = 'right';
      ctx.fillText(opts.tags[1], box.x + box.w, box.y + box.h + 15);
      ctx.textAlign = 'left';
    }

    /* read head: the hairline rides the band that reads the mark top to bottom */
    if (w >= 720) {
      const head = scan ?? frac(clock / 6);
      /* the shader's band, in formation units: +0.9 above the mark, -0.9 below */
      const line = (1 - head * 2) * 0.9;
      const hy = cy - line * box.h * 0.96;
      const fade = Math.max(0, Math.min(1, (0.9 - Math.abs(line)) * 4));
      const addr = `0x${hex16(head)}`;
      ctx.font = `500 9px ${MONO}`;
      ctx.strokeStyle = rgba(paper, 0.14 * fade);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(box.x, hy);
      ctx.lineTo(box.x + box.w - ctx.measureText(addr).width - 12, hy);
      ctx.stroke();
      ctx.fillStyle = rgba(fog, 0.95 * fade);
      ctx.textAlign = 'right';
      ctx.fillText(addr, box.x + box.w, hy - 4);
      ctx.textAlign = 'left';
    }

    /* byte ghosts: a lattice cell now and then remembers a byte, then forgets it */
    if (clock > ghostAt) {
      ghostAt = clock + 1.1 + Math.random() * 1.3;
      const ch = BYTES[(Math.random() * BYTES.length) | 0] ?? 'E9';
      ghosts.push({
        x: box.x + 29 + 58 * Math.floor(Math.random() * Math.max(1, box.w / 58)),
        y: box.y + 29 + 58 * Math.floor(Math.random() * Math.max(1, box.h / 58)),
        ch,
        age: 0,
        hot: ch === 'E9',
      });
      while (ghosts.length > 6) ghosts.shift();
    }
    ctx.font = `500 11px ${MONO}`;
    ctx.textAlign = 'center';
    for (let i = ghosts.length - 1; i >= 0; i--) {
      const g = ghosts[i];
      g.age += dt;
      const k = g.age / 2.6;
      if (k >= 1) {
        ghosts.splice(i, 1);
        continue;
      }
      const a = Math.min(1, k * 6) * (1 - k);
      ctx.strokeStyle = rgba(g.hot ? e9 : fog, a * (g.hot ? 0.8 : 0.4));
      ctx.strokeRect(g.x - 11.5, g.y - 11.5, 23, 23);
      ctx.fillStyle = rgba(g.hot ? e9 : paper, a * (g.hot ? 0.95 : 0.55));
      ctx.fillText(g.ch, g.x, g.y + 4);
    }
    ctx.textAlign = 'left';

    /* stations: orbital labels for the services index */
    const stations = opts.stations?.();
    if (stations) {
      ctx.font = `500 10px ${MONO}`;
      stations.forEach((s, i) => {
        if (!s) return;
        const on = i === hot;
        const a = on ? 1 : s.z > 0.05 ? 0.85 : 0.36;
        ctx.strokeStyle = rgba(on ? e9 : paper, a);
        ctx.lineWidth = on ? 1.6 : 1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, on ? 6.5 : 4, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = rgba(on ? e9 : paper, a);
        const full = `${String(i + 1).padStart(2, '0')} ${opts.names?.[i] ?? ''}`;
        /* narrow screens carry the names in the chip list — index only until active */
        const label = w < 620 && !on ? full.slice(0, 2) : full;
        /* a label that would run off the right edge reads from the marker's left */
        const flip = s.x + 12 + ctx.measureText(label).width > w - 34;
        ctx.textAlign = flip ? 'right' : 'left';
        ctx.fillText(label, s.x + (flip ? -12 : 12), s.y + 3.5);
        ctx.textAlign = 'left';
      });
    }

    /* pointer: crosshair, hex readout, and a byte trail behind the cursor */
    if (p.on > 0.3 && inside(p.x, p.y, 28)) {
      if (Math.hypot(p.x - lastX, p.y - lastY) > 18) {
        lastX = p.x;
        lastY = p.y;
        const ch = BYTES[(Math.random() * BYTES.length) | 0] ?? 'E9';
        trail.push({ x: p.x, y: p.y, ch, age: 0, hot: ch === 'E9' });
        if (trail.length > 44) trail.shift();
      }
      ctx.strokeStyle = rgba(paper, 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(box.x, p.y);
      ctx.lineTo(box.x + box.w, p.y);
      ctx.moveTo(p.x, box.y);
      ctx.lineTo(p.x, box.y + box.h);
      ctx.stroke();
      ctx.strokeStyle = rgba(e9, 0.9);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
      ctx.font = `500 10px ${MONO}`;
      ctx.fillStyle = rgba(e9, 0.95);
      ctx.fillText(`0x${hex16((p.x - box.x) / box.w)} : 0x${hex16((p.y - box.y) / box.h)}`, p.x + 12, p.y + 18);
    }
    ctx.font = `10px ${MONO}`;
    for (let i = trail.length - 1; i >= 0; i--) {
      const g = trail[i];
      g.age += dt;
      g.y -= 24 * dt;
      if (g.age > 0.9) {
        trail.splice(i, 1);
        continue;
      }
      ctx.fillStyle = rgba(g.hot ? e9 : paper, (1 - g.age / 0.9) * (g.hot ? 0.9 : 0.48));
      ctx.fillText(g.ch, g.x + 12, g.y - 12);
    }

    /* jump pulse: rings out of the formation, a beat of sliced bars, the JMP line */
    for (let i = pulses.length - 1; i >= 0; i--) {
      const q = pulses[i];
      q.t += dt;
      const k = q.t / 1.15;
      if (k >= 1) {
        pulses.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = rgba(e9, (1 - k) * 0.7);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, R * (0.2 + k * 1.3), 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(e9, (1 - k) * 0.3);
      ctx.beginPath();
      ctx.arc(cx, cy, R * (0.1 + k * 0.9), 0, TAU);
      ctx.stroke();
      if (k < 0.3) {
        for (let b = 0; b < 4; b++) {
          const y = box.y + frac(Math.sin((b * 12.9898 + q.seed * 78.233 + Math.floor(q.t * 30)) * 43758.5453)) * box.h;
          ctx.fillStyle = rgba(b % 2 ? ph : e9, (0.3 - k) * 1.3);
          ctx.fillRect(box.x, y, box.w, 2 + b);
        }
      }
      ctx.font = `500 11px ${MONO}`;
      ctx.fillStyle = rgba(ph, (1 - k) * 0.95);
      ctx.textAlign = 'right';
      /* inside the stage's top-right corner, clear of the page's top row */
      ctx.fillText(q.text, box.x + box.w, box.y + 20 + k * 8);
      ctx.textAlign = 'left';
    }
  }

  return {
    resize,
    draw,
    pulse(text: string) {
      if (disposed) return;
      pulses.push({ t: 0, text, seed: Math.random() * 100 });
      if (pulses.length > 2) pulses.shift();
    },
    setHot(i: number) {
      hot = i;
    },
    dispose() {
      disposed = true;
      themeObs.disconnect();
      trail.length = 0;
      ghosts.length = 0;
      pulses.length = 0;
    },
  };
}
