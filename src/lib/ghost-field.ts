/* ============================================================
   Ghost field — the WebGL stage shared by the heroes.
   The sheet is the site's own ground (ink or paper, the warm
   spill every page has, a hairline grid). Nothing else sits
   behind the copy; the scene is the particle formation scenes
   register here — the brand mark (storm → form, breathing, loose
   grains, the read head, the jump) or CPU placed sprites
   (business scenes register these with the 2D instrument through
   Sys.put). Pointer parallax, the pointer's heat and the jump
   live in the shader so the per-frame cost stays flat.
   ============================================================ */

import type * as ThreeNS from 'three';

export type Pal = { light: boolean; ink: number; paper: number; fog: number; e9: number; ph: number };

export type Sync = { time?: number; acts?: number[]; w?: number; h?: number; ox?: number; oy?: number };

export type Ctx = {
  /** the instrument clock: the deck passes its own so both layers agree */
  time: number;
  dt: number;
  /** stage activations, 0..1 each */
  acts: number[];
  /** canvas size in css px */
  w: number;
  h: number;
  /** the 2D instrument translate — add to instrument coordinates to register */
  ox: number;
  oy: number;
  /** smoothed pointer in canvas css px, and how present it is (0..1) */
  px: number;
  py: number;
  pOn: number;
  pal: Pal;
};

export type Sys = {
  count: number;
  pos: Float32Array;
  col: Float32Array;
  misc: Float32Array;
  /** place particle i by canvas css px; depth (-1 far .. 1 near) scales it, projection stays put */
  put: (i: number, x: number, y: number, r: number, g: number, b: number, a: number, size: number, depth?: number) => void;
  hide: (i: number) => void;
  commit: () => void;
};

export type Spec = {
  count: number;
  /** form = brand formation · glow = CPU placed sprite */
  kind?: 'form' | 'glow';
  /** auto = additive on ink, normal on paper */
  blending?: 'auto' | 'normal' | 'additive';
  parent?: 'anchor' | 'scene';
  /** form only: re-ink the sampled colours on the dark theme */
  lift?: boolean;
  /** form only: a share of the grains drifts loose around the formation */
  loose?: boolean;
  /** form only: answers field.jump() and the idle jumps */
  jump?: boolean;
  update?: (sys: Sys, ctx: Ctx) => void;
  theme?: (sys: Sys, pal: Pal) => void;
};

export type GhostOptions = {
  /** element whose box places and sizes the anchor group */
  anchor?: HTMLElement | null;
  /** strength of the site's warm spill on the sheet, 0..1 */
  tint?: number;
  /** idle sway of the anchor group, radians */
  sway?: number;
  /** where the CSS palette is read (the deck overrides its variables on itself) */
  paletteEl?: HTMLElement;
  onJump?: () => void;
};

export type GhostHandle = {
  add: (spec: Spec) => Sys | null;
  /** the deck shares its clock, stage activations and canvas translate */
  sync: (s: Sync) => void;
  /** 0..1 as the hero scrolls out of view */
  setProgress: (p: number) => void;
  jump: () => void;
  /** 0..1 — where the read head is on its walk down the formation */
  scan: () => number;
  raw: {
    THREE: typeof ThreeNS;
    anchor: ThreeNS.Group;
    camera: ThreeNS.PerspectiveCamera;
    canvas: HTMLCanvasElement;
  };
  dispose: () => void;
};

const FOV = (28 * Math.PI) / 180;
const DIST = 10; // camera distance to the plane the scenes live in
const HALF = Math.tan(FOV / 2) * DIST; // half-height of that plane
const SCAN = 6; // seconds for the read head to walk a formation

const BACK_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BACK_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec2 uRes;
uniform float uTint;
uniform float uLight;
uniform float uPulse;
uniform vec3 uGround;
uniform vec3 uAcc;
uniform vec3 uLine;

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;
  vec3 col = uGround;

  /* the site's own spill: a wide warm light from the top right, as on every other page */
  vec2 d = ((uv - vec2(0.8, 1.07)) * uRes) / vec2(1200.0, 500.0);
  col = mix(col, uAcc, exp(-dot(d, d) * 3.0) * 0.08 * uTint * (1.0 + uPulse * 1.2));

  /* the sheet: a hairline every 58px, the deck's pitch */
  vec2 f = fract(uv * uRes / 58.0);
  float grid = max(step(f.x, 1.0 / 58.0), step(f.y, 1.0 / 58.0));
  col = mix(col, uLine, clamp(grid * mix(0.03, 0.05, uLight) * (1.0 + uPulse * 5.0), 0.0, 0.4));

  /* a breath of vignette so the sheet is not a flat fill */
  float v = smoothstep(1.4, 0.5, length((uv - vec2(0.5, 0.6)) * vec2(aspect * 0.75, 1.0)));
  col *= mix(mix(0.93, 0.972, uLight), 1.0, v);
  gl_FragColor = vec4(col, 1.0);
}
`;

/* aMisc = (size in css px, rand, phase, kind)
   kind 0 form · 3 form without lift · 6 glow sprite */
const POINT_VERT = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aMisc;
uniform float uTime;
uniform float uPixelRatio;
uniform float uScale;
uniform float uLift;
uniform float uLoose;
uniform vec3 uGround;
uniform vec3 uAcc;
uniform float uForm;
uniform float uScatter;
uniform float uJitter;
uniform vec3 uPointer;
uniform float uPointerOn;
varying vec4 vColor;
varying float vAlpha;
varying float vSoft;
varying float vCore;

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 h31(float n) { return fract(sin(vec3(n * 127.1 + 311.7, n * 269.5 + 183.3, n * 419.2 + 371.9)) * 43758.5453); }

void main() {
  vec3 p = position;
  vec4 c = aColor;
  float rnd = aMisc.y;
  float ph = aMisc.z;
  float kind = aMisc.w;
  float t = uTime;
  float sz = aMisc.x;
  float a = c.a;
  float force = 0.0;
  float band = 0.0;
  vSoft = 0.0;
  vCore = 0.22;

  if (kind < 0.5 || (kind > 2.5 && kind < 3.5)) {
    /* form: storm → form. The storm only ever comes out of the depth behind
       the plane, so no grain can drift up to the camera and fill the screen. */
    vec3 dir = normalize(h31(rnd * 97.0 + ph * 13.0) - 0.5);
    vec3 storm = vec3(dir.x, dir.y, -(0.25 + 0.75 * abs(dir.z)));
    float k = smoothstep(rnd * 0.4, rnd * 0.4 + 0.6, uForm);
    p = mix(p + storm * (2.2 + rnd * 2.8), p, k);
    p.xy *= 1.0 + 0.014 * sin(t * 0.75);

    /* a share of the grains never settles: they drift out around the mark and back */
    float loose = smoothstep(0.86, 1.0, fract(rnd * 7.31)) * uLoose;
    float drift = 0.5 + 0.5 * sin(t * (0.17 + rnd * 0.21) + ph * 6.283);
    p += dir * loose * (0.03 + drift * 0.24) * k;
    p.z += loose * (h21(vec2(rnd, 3.0)) - 0.5) * 0.5 * k;
    a *= 1.0 - loose * 0.5;
    sz *= 1.0 - loose * 0.3;

    p += 0.011 * vec3(sin(t * 0.9 + ph * 6.283 + p.y * 4.0), cos(t * 0.75 + ph * 5.0 + p.x * 4.0), sin(t * 0.6 + ph * 9.0)) * (0.4 + rnd);
    p += dir * uScatter * (0.22 + rnd * 0.6);
    p.z -= abs(dir.z) * uScatter * 0.5;
    p.x += (h21(vec2(floor(p.y * 70.0), floor(t * 26.0))) - 0.5) * uJitter * 0.12;

    /* the pointer parts the grains — a dimple under the hand, not a crater */
    vec2 q = p.xy - uPointer.xy;
    force = smoothstep(0.1, 0.0, length(q)) * uPointerOn;
    p += vec3(normalize(q + vec2(0.0001, 0.0)) * 0.045, 0.04 + rnd * 0.06) * force;
    a *= mix(0.45, 1.0, k) * (1.0 - uScatter * 0.3);

    /* the read head: a band walks the formation top to bottom and the grains
       it covers dissolve into the ground */
    float scan = (1.0 - fract(t / ${SCAN.toFixed(1)}) * 2.0) * 0.9;
    band = exp(-pow((p.y - scan) * 9.0, 2.0)) * k;
  } else {
    /* glow sprite: placed by the scene, only its size answers depth */
    vSoft = 0.72;
    vCore = 0.5;
  }

  /* the mark is sampled from its own colours; on ink it is re-inked in bone-blue
     and vermillion, the way the header wordmark is */
  if (kind < 0.5 || (kind > 2.5 && kind < 3.5)) {
    float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    float red = clamp((c.r - max(c.g, c.b)) * 2.4, 0.0, 1.0);
    vec3 brand = mix(vec3(0.46, 0.56, 0.80) * (0.6 + 2.3 * lum), uAcc * (0.62 + 1.5 * lum), red);
    c.rgb = mix(c.rgb, brand, uLift);
    /* heat: vermillion under the pointer, a flush through a jump */
    c.rgb = mix(c.rgb, uAcc, clamp(force * 0.9 + uScatter * 0.3, 0.0, 1.0));
    c.rgb = mix(c.rgb, uGround, band * 0.75);
    a *= 1.0 - band * 0.6;
    sz *= 1.0 + force * 0.6;
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(sz * length(modelMatrix[0].xyz) * uScale / -mv.z, uPixelRatio, 72.0 * uPixelRatio);
  vColor = c;
  vAlpha = a;
}
`;

const POINT_FRAG = /* glsl */ `
varying vec4 vColor;
varying float vAlpha;
varying float vSoft;
varying float vCore;
void main() {
  float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
  if (d > 1.0) discard;
  float a = mix(smoothstep(1.0, 0.5, d), smoothstep(1.0, 0.0, d), vSoft);
  gl_FragColor = vec4(vColor.rgb + smoothstep(0.6, 0.0, d) * vCore, a * vAlpha);
}
`;

export function readPal(el: Element): Pal {
  const s = getComputedStyle(el);
  const num = (name: string, fb: number) => {
    const m = s.getPropertyValue(name).trim().match(/^#([0-9a-f]{6})$/i);
    return m ? parseInt(m[1], 16) : fb;
  };
  return {
    light: document.documentElement.getAttribute('data-theme') === 'light',
    ink: num('--ink', 0x12110f),
    paper: num('--paper', 0xe8e1d4),
    fog: num('--fog', 0x8c877b),
    e9: num('--e9', 0xe92e0c),
    ph: num('--phosphor', 0xc6e94a),
  };
}

export const rgb = (hex: number): [number, number, number] => [
  ((hex >> 16) & 255) / 255,
  ((hex >> 8) & 255) / 255,
  (hex & 255) / 255,
];

export const mixRgb = (a: number[], b: number[], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export async function createGhostField(canvas: HTMLCanvasElement, opts: GhostOptions = {}): Promise<GhostHandle> {
  const THREE = await import('three');
  let renderer: ThreeNS.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch {
    throw new Error('WebGL is unavailable');
  }
  const tan = Math.tan(FOV / 2);
  renderer.autoClear = false;
  const paletteEl = opts.paletteEl ?? document.documentElement;
  let dead = false;
  let pal = readPal(paletteEl);

  /* ---------- backdrop ---------- */
  const backScene = new THREE.Scene();
  const backCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const backU = {
    uRes: { value: new THREE.Vector2(1, 1) },
    uTint: { value: opts.tint ?? 1 },
    uLight: { value: 0 },
    uPulse: { value: 0 },
    uGround: { value: new THREE.Color() },
    uAcc: { value: new THREE.Color() },
    uLine: { value: new THREE.Color() },
  };
  const backMat = new THREE.ShaderMaterial({
    uniforms: backU,
    vertexShader: BACK_VERT,
    fragmentShader: BACK_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const backMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), backMat);
  backScene.add(backMesh);

  /* ---------- stage ---------- */
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  camera.position.z = DIST;
  const anchor = new THREE.Group();
  scene.add(anchor);

  const systems: Array<{ sys: Sys; spec: Spec; geo: ThreeNS.BufferGeometry; mat: ThreeNS.ShaderMaterial }> = [];
  const ext: Required<Sync> = { time: NaN, acts: [], w: 0, h: 0, ox: 0, oy: 0 };
  let w = 1, h = 1, dpr = 1, aspect = 1, scale = 1;

  const pickBlend = (b: Spec['blending']) =>
    b === 'normal' ? THREE.NormalBlending : b === 'additive' ? THREE.AdditiveBlending : pal.light ? THREE.NormalBlending : THREE.AdditiveBlending;

  function add(spec: Spec): Sys | null {
    if (dead) return null;
    const n = spec.count;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 4);
    const misc = new Float32Array(n * 4);
    const kind = spec.kind === 'form' ? (spec.lift === false ? 3 : 0) : 6;
    for (let i = 0; i < n; i++) misc.set([2, Math.random(), Math.random(), kind], i * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 4));
    geo.setAttribute('aMisc', new THREE.BufferAttribute(misc, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uScale: { value: 1 },
        uLift: { value: 0 },
        uLoose: { value: spec.loose === false ? 0 : 1 },
        uGround: { value: new THREE.Color() },
        uAcc: { value: new THREE.Color() },
        uForm: { value: 1 },
        uScatter: { value: 0 },
        uJitter: { value: 0 },
        uPointer: { value: new THREE.Vector3() },
        uPointerOn: { value: 0 },
      },
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: pickBlend(spec.blending),
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    (spec.parent === 'scene' ? scene : anchor).add(points);
    const sys: Sys = {
      count: n,
      pos,
      col,
      misc,
      put(i, x, y, r, g, b, a, size, depth = 0) {
        const z = depth * 4;
        const k = (DIST - z) / DIST;
        pos[i * 3] = ((x / w - 0.5) * 2 * HALF * aspect) * k;
        pos[i * 3 + 1] = -((y / h - 0.5) * 2 * HALF) * k;
        pos[i * 3 + 2] = z;
        col[i * 4] = r;
        col[i * 4 + 1] = g;
        col[i * 4 + 2] = b;
        col[i * 4 + 3] = a;
        misc[i * 4] = size;
      },
      hide(i) {
        col[i * 4 + 3] = 0;
      },
      commit() {
        geo.attributes.position.needsUpdate = true;
        geo.attributes.aColor.needsUpdate = true;
        geo.attributes.aMisc.needsUpdate = true;
      },
    };
    systems.push({ sys, spec, geo, mat });
    spec.theme?.(sys, pal);
    return sys;
  }

  /* ---------- layout ---------- */
  function place() {
    if (!opts.anchor) return;
    const rec = canvas.getBoundingClientRect();
    const a = opts.anchor.getBoundingClientRect();
    const cx = a.left - rec.left + a.width / 2;
    const cy = a.top - rec.top + a.height / 2;
    anchor.position.set(((cx / w - 0.5) * 2 * HALF * aspect) / 1, -((cy / h - 0.5) * 2 * HALF), 0);
    anchor.scale.setScalar((a.height / h) * 2 * HALF * 0.96);
  }

  function resize() {
    const rec = canvas.getBoundingClientRect();
    w = Math.max(1, rec.width);
    h = Math.max(1, rec.height);
    aspect = w / h;
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    backU.uRes.value.set(w, h);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    scale = (h * dpr) / (2 * tan);
    place();
  }

  /* ---------- theme ---------- */
  function applyTheme() {
    pal = readPal(paletteEl);
    const c = (hex: number) => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
    backU.uGround.value.copy(c(pal.ink));
    backU.uAcc.value.copy(c(pal.e9));
    backU.uLine.value.copy(c(pal.light ? pal.ink : pal.paper));
    backU.uLight.value = pal.light ? 1 : 0;
    for (const s of systems) {
      s.mat.blending = pickBlend(s.spec.blending);
      s.mat.needsUpdate = true;
      s.mat.uniforms.uGround.value.copy(c(pal.ink));
      s.mat.uniforms.uAcc.value.copy(c(pal.e9));
      s.spec.theme?.(s.sys, pal);
    }
  }

  /* ---------- pointer ---------- */
  let ptrX = 0, ptrY = 0, ptrTarget = 0, ptrOn = 0, sx = 0, sy = 0, spx = 0, spy = 0, tpx = 0, tpy = 0;
  let progress = 0;
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const ray = new THREE.Raycaster();
  const hit = new THREE.Vector3();
  const ndc = new THREE.Vector2();

  function onMove(ev: PointerEvent) {
    if (ev.pointerType === 'touch') return;
    const rec = canvas.getBoundingClientRect();
    const x = ev.clientX - rec.left;
    const y = ev.clientY - rec.top;
    if (x < 0 || y < 0 || x > rec.width || y > rec.height) {
      ptrTarget = 0;
      return;
    }
    tpx = x;
    tpy = y;
    ptrX = (x / w) * 2 - 1;
    ptrY = -((y / h) * 2 - 1);
    ptrTarget = 1;
  }

  /* ---------- loop ---------- */
  let raf = 0, time = 0, last = performance.now(), visible = true;
  let jumpAt = -10, nextJump = 6.5, forming = 0;
  const hasJump = () => systems.some((s) => s.spec.jump);
  let everJumped = false;
  const clockNow = () => (Number.isNaN(ext.time) ? time : ext.time);

  const frame = (now: number) => {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) {
      last = now;
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    const clock = clockNow();

    /* storm → form on arrival */
    forming += (1 - forming) * (1 - Math.exp(-dt * 1.5));

    /* jump: fast scatter, slow re-form, a beat of sliced rows, the sheet flashes */
    const age = clock - jumpAt;
    const live = everJumped;
    const scatter = !live ? 0 : age < 0 ? 0 : age < 0.16 ? age / 0.16 : Math.exp(-(age - 0.16) * 2.4);
    const jitter = live && age < 0.42 ? (Math.sin(age * 90) > 0 ? 1 : 0.25) : 0;
    const pulse = live ? Math.max(0, Math.exp(-Math.max(0, age) * 2.4)) : 0;
    backU.uPulse.value = pulse;

    if (hasJump() && forming > 0.95 && clock > nextJump) fire();

    /* pointer, smoothed */
    ptrOn += (ptrTarget - ptrOn) * (1 - Math.exp(-dt * 7));
    sx += (ptrX * ptrTarget - sx) * (1 - Math.exp(-dt * 5));
    sy += (ptrY * ptrTarget - sy) * (1 - Math.exp(-dt * 5));
    spx += (tpx - spx) * (1 - Math.exp(-dt * 8));
    spy += (tpy - spy) * (1 - Math.exp(-dt * 8));
    const sway = opts.sway ?? 0.3;
    anchor.rotation.set(-sy * 0.24 + progress * 0.5, Math.sin(clock * 0.32) * sway + sx * 0.42, Math.sin(clock * 0.21) * 0.03);
    anchor.position.z = -progress * 1.6;
    anchor.updateMatrixWorld(true);

    /* the repel pointer is read in the anchor's own space so it follows the tilt */
    if (ptrOn > 0.01) {
      ndc.set(sx, sy);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        anchor.worldToLocal(hit);
      } else hit.set(0, 0, -9);
    }

    /* scenes first: they place their particles */
    const ctx: Ctx = {
      time: clock,
      dt,
      acts: ext.acts,
      w,
      h,
      ox: ext.ox,
      oy: ext.oy,
      px: spx,
      py: spy,
      pOn: ptrOn,
      pal,
    };
    for (const s of systems) {
      if (s.spec.update) s.spec.update(s.sys, ctx);
    }
    for (const s of systems) {
      const u = s.mat.uniforms;
      u.uTime.value = clock;
      u.uPixelRatio.value = dpr;
      /* anchor children are sized in local units, stage systems in css px */
      u.uScale.value = s.spec.parent === 'scene' ? dpr * DIST : scale;
      u.uLift.value = pal.light ? 0 : 1;
      if (s.spec.kind === 'form') {
        u.uForm.value = s.spec.jump ? forming : 1;
        u.uScatter.value = s.spec.jump && forming > 0.95 ? scatter : 0;
        u.uJitter.value = s.spec.jump && forming > 0.95 ? jitter : 0;
        u.uPointer.value.copy(hit);
        u.uPointerOn.value = ptrOn;
      }
      s.geo.attributes.position.needsUpdate = true;
      s.geo.attributes.aColor.needsUpdate = true;
      s.geo.attributes.aMisc.needsUpdate = true;
    }

    /* one clear per frame: the backdrop would be wiped by a second autoClear */
    renderer.clear();
    renderer.render(backScene, backCam);
    renderer.clearDepth();
    renderer.render(scene, camera);
  };

  function fire() {
    const clock = clockNow();
    if (forming < 0.95 || clock - jumpAt < 0.7) return;
    jumpAt = clock;
    everJumped = true;
    nextJump = clock + 7 + Math.random() * 5;
    opts.onJump?.();
  }

  resize();
  applyTheme();
  raf = requestAnimationFrame(frame);

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  if (opts.anchor) ro.observe(opts.anchor);
  const themeObs = new MutationObserver(applyTheme);
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const io = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true;
  });
  io.observe(canvas);

  window.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', () => { ptrTarget = 0; });

  if (document.fonts?.ready) void document.fonts.ready.then(() => !dead && resize());

  return {
    add,
    sync(s) {
      Object.assign(ext, s);
    },
    setProgress(p) {
      progress = Math.min(1, Math.max(0, p));
    },
    jump: fire,
    scan: () => {
      const k = (clockNow() / SCAN) % 1;
      return k < 0 ? k + 1 : k;
    },
    raw: { THREE, anchor, camera, canvas },
    dispose() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      themeObs.disconnect();
      window.removeEventListener('pointermove', onMove);
      systems.forEach((s) => {
        s.geo.dispose();
        s.mat.dispose();
      });
      backMesh.geometry.dispose();
      backMat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
