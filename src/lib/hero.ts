/* ============================================================
   Hero wiring — mounts the ghost field and the HUD on every
   [data-hero] stage, runs the entrance (staggered reveal and the
   hex decode), and keeps the chapter pager and the offset ruler
   honest while the page scrolls.
   ============================================================ */

import { createGhostField, type GhostHandle } from './ghost-field';
import { createHeroHud, type Hud } from './hero-hud';
import { mountEagle } from './field/eagle';
import { mountOrbit, STATIONS } from './field/orbit';

const GLYPHS = '0123456789ABCDEF<>/#%&';
const live = new Map<HTMLElement, () => void>();
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/* the tagline resolves out of hex, left to right */
function decode(el: HTMLElement, delay: number): () => void {
  const text = el.textContent ?? '';
  const t0 = performance.now() + delay;
  const dur = 520 + text.length * 34;
  let raf = 0;
  let painted = 0;
  const tick = (now: number) => {
    const k = (now - t0) / dur;
    if (k >= 1) {
      el.textContent = text;
      return;
    }
    if (k > 0 && now - painted > 42) {
      painted = now;
      const solved = Math.floor(k * text.length);
      let out = text.slice(0, solved);
      for (let i = solved; i < text.length; i++) {
        out += text[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
      el.textContent = out;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    el.textContent = text;
  };
}

function bind(root: HTMLElement) {
  const cleanups: Array<() => void> = [];
  let disposed = false;
  live.set(root, () => {
    disposed = true;
    cleanups.splice(0).forEach((fn) => fn());
  });

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const kind = root.dataset.hero ?? 'home';
  const gl = root.querySelector<HTMLCanvasElement>('[data-hero-gl]');
  const hudCv = root.querySelector<HTMLCanvasElement>('[data-hero-hud]');
  const stage = root.querySelector<HTMLElement>('[data-hero-stage]');

  /* ---------- entrance ---------- */
  if (!reduced) {
    root.classList.add('is-boot');
    const id = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!disposed) root.classList.add('is-in');
      }),
    );
    cleanups.push(() => cancelAnimationFrame(id));
    root.querySelectorAll<HTMLElement>('[data-decode]').forEach((el, i) => cleanups.push(decode(el, 700 + i * 160)));
  }

  /* ---------- field ---------- */
  let field: GhostHandle | null = null;
  let hud: Hud | null = null;
  let orbit: ReturnType<typeof mountOrbit> = null;
  const chips = [...root.querySelectorAll<HTMLElement>('[data-station]')];

  if (!reduced && gl) {
    createGhostField(gl, {
      anchor: stage,
      sway: kind === 'about' ? 0.5 : 0.3,
      onJump: () => hud?.pulse('JMP 0xE9 → +0x1A'),
    })
      .then(async (f) => {
        if (disposed) {
          f.dispose();
          return;
        }
        field = f;
        cleanups.push(() => f.dispose());
        if (kind === 'services') orbit = mountOrbit(f);
        else if (stage && !(await mountEagle(f))) return;
        if (!disposed) root.classList.add('is-gl');
      })
      .catch(() => {
        /* no WebGL: the static mark stays */
      });
  }

  /* clicking anywhere on the stage that is not a control jumps */
  const onClick = (ev: MouseEvent) => {
    if ((ev.target as HTMLElement | null)?.closest('a, button, input')) return;
    field?.jump();
  };
  root.addEventListener('click', onClick);
  cleanups.push(() => root.removeEventListener('click', onClick));

  /* ---------- HUD ---------- */
  if (!reduced && hudCv && stage) {
    hud = createHeroHud(hudCv, {
      stage,
      tags: ['MARK / 0xE9', 'GH0ST.IN.BYTES'],
      names: chips.map((c) => c.dataset.name ?? ''),
      stations: kind === 'services' ? () => (orbit ? Array.from({ length: STATIONS }, (_, i) => orbit?.project(i) ?? null) : null) : undefined,
    });
    const hudRef = hud;
    cleanups.push(() => hudRef.dispose());

    let px = 0, py = 0, pOn = 0, pTarget = 0, raf = 0, last = performance.now(), vis = true;
    const onMove = (ev: PointerEvent) => {
      const r = root.getBoundingClientRect();
      px = ev.clientX - r.left;
      py = ev.clientY - r.top;
      pTarget = 1;
    };
    const onLeave = () => {
      pTarget = 0;
    };
    root.addEventListener('pointermove', onMove, { passive: true });
    root.addEventListener('pointerleave', onLeave);
    cleanups.push(() => {
      cancelAnimationFrame(raf);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
    });

    const ro = new ResizeObserver(() => hudRef.resize());
    ro.observe(root);
    if (stage) ro.observe(stage);
    cleanups.push(() => ro.disconnect());
    const io = new IntersectionObserver((entries) => {
      vis = entries[0]?.isIntersecting ?? true;
    });
    io.observe(root);
    cleanups.push(() => io.disconnect());
    hudRef.resize();

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!vis || document.hidden) {
        last = now;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      pOn += (pTarget - pOn) * (1 - Math.exp(-dt * 8));
      hudRef.draw({ x: px, y: py, on: pOn }, dt, field?.scan());
    };
    raf = requestAnimationFrame(loop);
  }

  /* chips light their station on the lattice */
  chips.forEach((chip, i) => {
    const on = () => {
      orbit?.setHighlight(i);
      hud?.setHot(i);
      chip.classList.add('is-hot');
    };
    const off = () => {
      orbit?.setHighlight(-1);
      hud?.setHot(-1);
      chip.classList.remove('is-hot');
    };
    chip.addEventListener('mouseenter', on);
    chip.addEventListener('mouseleave', off);
    chip.addEventListener('focus', on);
    chip.addEventListener('blur', off);
    cleanups.push(() => {
      chip.removeEventListener('mouseenter', on);
      chip.removeEventListener('mouseleave', off);
      chip.removeEventListener('focus', on);
      chip.removeEventListener('blur', off);
    });
  });

  /* ---------- chapter pager + offset ruler ---------- */
  const chapters = [...document.querySelectorAll<HTMLElement>('[data-chapter]')];
  const pagerCur = root.querySelector<HTMLElement>('[data-pager-cur]');
  const pagerName = root.querySelector<HTMLElement>('[data-pager-name]');
  const segs = [...root.querySelectorAll<HTMLElement>('[data-segs] > i')];
  const rulerLabel = root.querySelector<HTMLElement>('[data-ruler-label]');
  let idx = -1;
  let ticking = false;

  const update = () => {
    ticking = false;
    const mid = window.innerHeight * 0.5;
    let cur = 0;
    let p = 0;
    chapters.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (r.top <= mid) {
        cur = i;
        p = clamp01((mid - r.top) / Math.max(1, r.height));
      }
    });
    if (cur !== idx) {
      idx = cur;
      segs.forEach((s, i) => {
        s.classList.toggle('is-past', i < cur);
        s.classList.toggle('is-on', i === cur);
      });
      if (pagerName) pagerName.textContent = chapters[cur]?.dataset.chapter ?? '';
    }
    segs[cur]?.style.setProperty('--p', p.toFixed(3));
    /* the sheet is read top to bottom: the address says how far */
    const hp = clamp01(window.scrollY / Math.max(1, root.offsetHeight));
    root.style.setProperty('--hx-scroll', hp.toFixed(4));
    const addr = `0x${Math.round(hp * 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
    if (rulerLabel) rulerLabel.textContent = addr;
    if (pagerCur) pagerCur.textContent = addr;
    field?.setProgress(hp);
  };
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };
  if (chapters.length > 1) {
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    cleanups.push(() => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    });
    update();
  } else {
    root.querySelector<HTMLElement>('[data-pager]')?.setAttribute('hidden', '');
  }
}

export function initHeroes() {
  document.querySelectorAll<HTMLElement>('[data-hero]').forEach((root) => {
    if (!live.has(root)) bind(root);
  });
}

export function disposeHeroes() {
  live.forEach((fn) => fn());
  live.clear();
}
