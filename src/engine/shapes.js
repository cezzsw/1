// Форми всесвіту: цільові позиції частинок для кожної сцени + розкладки для підписів і hit-test.
// Чистий JS без three.js — використовується і рушієм, і запасною 2D-версією, і інтерфейсом.
import { CASES, TECHS } from '../content.js';

const TAU = Math.PI * 2;

// Ідентифікатори груп частинок (ціла частина w у текстурі цілей).
export const ID = {
  ring: 1,
  service: 10, // 10..15
  stage: 20, // 20..25
  cell: 30, // 30..41
  tech: 42, // 42..49
  chamber: 52,
  disk: 53,
  brain: 54, // мозок і нерви — обертаються в 3D
  tier: 55, // 55..57 — нейрони тарифів
};

// Розкладки детерміновані, але не дешеві: тримаємо кілька останніх.
const memo = new Map();
function cached(key, fn) {
  if (!memo.has(key)) {
    if (memo.size > 40) memo.clear();
    memo.set(key, fn());
  }
  return memo.get(key);
}
const bsig = (box) => `${box.w}x${box.h}`;

export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * rng());
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- Простір сцени ----------
export function getBox(width, height) {
  const wide = width >= height * 0.9;
  return wide ? { w: 10, h: 6, wide: true } : { w: 6, h: 9.6, wide: false };
}

// Лінійна проєкція площини z=0 на екран. Камера рушія будується з тих самих чисел.
export class Projector {
  constructor() {
    this.fov = 35;
    this.W = 1;
    this.H = 1;
    this.ppu = 100;
    this.camX = 0;
    this.camY = 0;
    this.z = 10;
  }
  update(W, H, box, inset) {
    const t = Math.tan(((this.fov / 2) * Math.PI) / 180);
    const availW = Math.max(200, W - inset.left - inset.right);
    const availH = Math.max(200, H - inset.top - inset.bottom);
    const ppu = Math.min(availW / (box.w * 1.0), availH / (box.h * 1.0));
    const cx = inset.left + availW / 2;
    const cy = inset.top + availH / 2;
    this.W = W;
    this.H = H;
    this.ppu = ppu;
    this.z = H / (ppu * 2 * t);
    this.camX = (W / 2 - cx) / ppu;
    this.camY = (cy - H / 2) / ppu;
  }
  project(x, y) {
    return [this.W / 2 + (x - this.camX) * this.ppu, this.H / 2 - (y - this.camY) * this.ppu];
  }
  unproject(sx, sy) {
    return [(sx - this.W / 2) / this.ppu + this.camX, this.camY - (sy - this.H / 2) / this.ppu];
  }
}

// ---------- Утиліти генерації ----------
class Writer {
  constructor(N) {
    this.data = new Float32Array(N * 4);
  }
  set(i, x, y, z, id, heat) {
    const o = i * 4;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = id + clamp(heat, 0, 0.995);
  }
}

// Світні «ріки»: розгалужені ламані, як блискавки чи дороги з орбіти.
function branches(rng, seeds, inside, opt = {}) {
  const step = opt.step ?? 0.05;
  const steps = opt.steps ?? 60;
  const wobble = opt.wobble ?? 0.5;
  const branchP = opt.branchP ?? 0.07;
  const maxDepth = opt.maxDepth ?? 3;
  const paths = opt.paths; // якщо передано — збираємо ще й ламані (для світних ліній)
  const segs = [];
  const stack = seeds.map((s) => ({ ...s, n: s.n ?? steps, depth: 0 }));
  let guard = 0;
  while (stack.length && guard++ < 6000) {
    let { x, y, a, n, depth } = stack.pop();
    const path = paths ? [[x, y]] : null;
    for (let i = 0; i < n; i++) {
      a += (rng() - 0.5) * wobble;
      const nx = x + Math.cos(a) * step;
      const ny = y + Math.sin(a) * step;
      if (!inside(nx, ny)) break;
      segs.push(x, y, nx, ny);
      x = nx;
      y = ny;
      if (path) path.push([x, y]);
      if (depth < maxDepth && rng() < branchP) {
        stack.push({ x, y, a: a + (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.6), n: Math.floor((n - i) * 0.65), depth: depth + 1 });
      }
    }
    if (path && path.length > 3) paths.push(path);
  }
  if (!segs.length && !opt.allowEmpty) segs.push(0, 0, 0.01, 0);
  return segs;
}

// ---------- Нейрони ----------
function fiberDirs(rng, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const z = rng() * 2 - 1, a = rng() * TAU, s = Math.sqrt(1 - z * z);
    out.push([Math.cos(a) * s, Math.sin(a) * s, z]);
  }
  return out;
}

// Нейрон — пухнаста куля з радіальних волокон (як кульбаба) зі щільним ядром.
function neuronPoint(rng, nr) {
  const p = rng();
  let x, y, z, heat;
  if (p < 0.6) {
    const d = nr.dirs[Math.floor(rng() * nr.dirs.length)];
    const s = nr.r * (0.1 + 0.9 * Math.pow(rng(), 0.55));
    const j = nr.r * 0.02;
    x = d[0] * s + gauss(rng) * j;
    y = d[1] * s + gauss(rng) * j;
    z = d[2] * s;
    heat = nr.heat * (0.62 + 0.3 * rng()) + (s > nr.r * 0.88 ? 0.1 : 0);
  } else if (p < 0.76) {
    const k = nr.r * 0.3;
    x = gauss(rng) * k;
    y = gauss(rng) * k;
    z = gauss(rng) * k;
    heat = nr.heat + 0.02 + rng() * 0.1;
  } else {
    const z0 = rng() * 2 - 1, a = rng() * TAU, sq = Math.sqrt(1 - z0 * z0);
    const s = nr.r * (1 + rng() * 0.4);
    x = Math.cos(a) * sq * s;
    y = Math.sin(a) * sq * s;
    z = z0 * s;
    heat = nr.heat * 0.5;
  }
  return [nr.x + x, nr.y + y, z, Math.min(0.97, heat)];
}

// Хвилястий аксон від a до b: вигин + хвиля, що згасає біля кінців.
function wavy(rng, a, b, opt = {}) {
  const n = opt.n ?? 40;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1e-3;
  const nx = -dy / len, ny = dx / len;
  const bend = (opt.bend ?? (rng() - 0.5) * 0.5) * len;
  const amp = opt.amp ?? 0.03 + rng() * 0.07;
  const waves = opt.waves ?? 1 + rng() * 2.5;
  const ph = rng() * TAU;
  const mx = (a[0] + b[0]) / 2 + nx * bend, my = (a[1] + b[1]) / 2 + ny * bend;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const off = Math.sin(t * Math.PI * waves + ph) * amp * Math.sin(t * Math.PI);
    pts.push([u * u * a[0] + 2 * u * t * mx + t * t * b[0] + nx * off, u * u * a[1] + 2 * u * t * my + t * t * b[1] + ny * off]);
  }
  return pts;
}

// Точка на ламаній (2D або 3D).
function onPoly(rng, pts) {
  const t = rng() * (pts.length - 1);
  const j = Math.floor(t), f = t - j;
  const a = pts[j], b = pts[Math.min(j + 1, pts.length - 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * f];
}

function polyLen(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], (pts[i][2] ?? 0) - (pts[i - 1][2] ?? 0));
  return s;
}

function cumulative(ws) {
  const out = new Float64Array(ws.length);
  let s = 0;
  ws.forEach((w, i) => { s += w; out[i] = s; });
  return out;
}
function pickW(cum, r) {
  const v = r * cum[cum.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < v) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// Розгалужені дендрити навколо нейронів — «нейрони мозку».
function dendrites(rng, neurons, scale = 1) {
  const segs = [];
  for (const n of neurons) {
    const k = 3 + Math.floor(n.r * 16);
    const seeds = [];
    for (let j = 0; j < k; j++) {
      const a = rng() * TAU;
      seeds.push({ x: n.x + Math.cos(a) * n.r * 0.9, y: n.y + Math.sin(a) * n.r * 0.9, a: a + (rng() - 0.5) * 0.5 });
    }
    const reach = n.r * 2.6 + 0.15 * scale;
    const s = branches(rng, seeds, (x, y) => Math.hypot(x - n.x, y - n.y) < reach, {
      step: (0.02 + n.r * 0.02) * scale, steps: Math.round(10 + n.r * 45), wobble: 0.6, branchP: 0.16, maxDepth: 3, allowEmpty: true,
    });
    for (let i = 0; i < s.length; i++) segs.push(s[i]);
  }
  return segs;
}

// Малює мережу: нейрони, аксони (ламані з heat), дендрити, пил.
function paintNet(W, rng, net, i0, i1, box, mix) {
  const { neurons, axons, dend, dendSets } = net;
  neurons.forEach((n, k) => {
    if (!n.dirs) n.dirs = fiberDirs(makeRng(n.seed ?? 1000 + k), Math.round(24 + n.r * 240));
  });
  const nCum = cumulative(neurons.map((n) => Math.pow(n.r, 1.5) * (0.4 + n.heat)));
  const aCum = axons.length ? cumulative(axons.map((a) => (a.len ?? (a.len = polyLen(a.pts))) * (0.6 + a.heat))) : null;
  const sets = (dendSets || []).filter((d) => d.segs.length >= 4);
  const dCum = sets.length ? cumulative(sets.map((d) => d.segs.length)) : null;
  const pN = mix.neurons, pA = pN + (aCum ? mix.axons : 0), pD = pA + (dend.length >= 4 || dCum ? mix.dend : 0);
  for (let i = i0; i < i1; i++) {
    const p = rng();
    if (p < pN) {
      const n = neurons[pickW(nCum, rng())];
      const [x, y, z, h] = neuronPoint(rng, n);
      W.set(i, x, y, z, n.id ?? 0, h);
    } else if (p < pA) {
      const a = axons[pickW(aCum, rng())];
      const [x, y, z] = onPoly(rng, a.pts);
      const sheath = rng() < 0.3;
      const j = sheath ? 0.022 : 0.005;
      W.set(i, x + gauss(rng) * j, y + gauss(rng) * j, z + gauss(rng) * j, a.id ?? 0, sheath ? a.heat * 0.5 : a.heat * (0.85 + 0.15 * rng()));
    } else if (p < pD) {
      const set = dCum ? sets[pickW(dCum, rng())] : null;
      const [x, y] = onSegs(rng, set ? set.segs : dend, 0.004);
      W.set(i, x, y, gauss(rng) * 0.02, set ? set.id : 0, (set && set.heat ? set.heat : 0.45) + rng() * 0.32);
    } else {
      dust(W, i, rng, box, 1.15, 0.14);
    }
  }
}

function onSegs(rng, segs, jitter = 0.006) {
  const k = Math.floor(rng() * (segs.length / 4)) * 4;
  const t = rng();
  return [segs[k] + (segs[k + 2] - segs[k]) * t + gauss(rng) * jitter, segs[k + 1] + (segs[k + 3] - segs[k + 1]) * t + gauss(rng) * jitter];
}

function bezier(p0, p1, p2, p3, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function polyBezier(p0, p1, p2, p3, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(bezier(p0, p1, p2, p3, i / n));
  return pts;
}

function dust(W, i, rng, box, spread = 1.15, heatMax = 0.2) {
  W.set(i, (rng() - 0.5) * box.w * spread, (rng() - 0.5) * box.h * spread, gauss(rng) * 0.6, 0, 0.03 + rng() * heatMax);
}

// На вузьких екранах круглі форми трохи менші — щоб підписи вміщалися.
const unit = (box) => (Math.min(box.w, box.h) / 6) * (box.wide ? 1 : 0.74);

// ---------- Розкладки (спільні для генерації, підписів і hit-test) ----------
export function eyeLayout(box) {
  const m = unit(box);
  const R1 = 1.45 * m;
  const R2 = 2.55 * m;
  const span = TAU / 24;
  const hours = [];
  for (let s = 0; s < 24; s++) {
    const a = Math.PI / 2 - (s + 0.5) * span;
    hours.push({ x: Math.cos(a) * (R2 + 0.42 * m), y: Math.sin(a) * (R2 + 0.42 * m) });
  }
  return { m, R1, R2, span, hours };
}

// Око: блискавки всередині кільця + нейрони навколо, з'єднані аксонами.
export function eyeNet(box) {
  return cached('eye' + bsig(box), () => {
    const L = eyeLayout(box);
    const { m, R1, R2 } = L;
    const rng = makeRng(12);
    const seeds = [];
    for (let i = 0; i < 26; i++) {
      const a = rng() * TAU;
      seeds.push({ x: Math.cos(a) * R1 * 1.02, y: Math.sin(a) * R1 * 1.02, a: a + (rng() - 0.5) * 0.6 });
    }
    const paths = [];
    const segs = branches(rng, seeds, (x, y) => { const r = Math.hypot(x, y); return r > R1 && r < R2; }, { step: 0.045 * m, steps: 40, wobble: 0.7, branchP: 0.09, paths });
    const neurons = [];
    const limX = box.w * 0.46, limY = box.h * 0.45;
    let guard = 0;
    while (neurons.length < (box.wide ? 18 : 12) && guard++ < 800) {
      const a = rng() * TAU;
      const r = R2 + 0.95 * m + Math.pow(rng(), 0.8) * 2.6 * m;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (Math.abs(x) > limX || Math.abs(y) > limY) continue;
      const nr = m * (0.08 + Math.pow(rng(), 2) * 0.22);
      if (neurons.some((n) => Math.hypot(n.x - x, n.y - y) < n.r + nr + 0.4)) continue;
      neurons.push({ x, y, r: nr, heat: 0.45 + rng() * 0.32, id: ID.ring, seed: 1200 + neurons.length });
    }
    const axons = [];
    const R0 = R2 + 0.62 * m; // за підписами годин
    neurons.forEach((n) => {
      const a = Math.atan2(n.y, n.x) + (rng() - 0.5) * 0.35;
      const d = Math.hypot(n.x, n.y);
      const end = [n.x - (n.x / d) * n.r * 0.6, n.y - (n.y / d) * n.r * 0.6];
      axons.push({ pts: wavy(rng, [Math.cos(a) * R0, Math.sin(a) * R0], end, { amp: 0.04 + rng() * 0.07 }), heat: 0.62 + rng() * 0.25, id: ID.ring });
    });
    neurons.forEach((n, i) => {
      let best = -1, bd = 1e9;
      neurons.forEach((o, j) => {
        const dd = Math.hypot(o.x - n.x, o.y - n.y);
        if (j !== i && dd < bd) { bd = dd; best = j; }
      });
      if (best > i && bd < 3 * m) axons.push({ pts: wavy(rng, [n.x, n.y], [neurons[best].x, neurons[best].y], { amp: 0.05 }), heat: 0.45 + rng() * 0.2, id: ID.ring });
    });
    return { L, segs, paths, neurons, axons };
  });
}

// Маніфест: мозок із нервовою системою — стовбур із сотні волокон, що розгалужуються донизу.
export function anatomyLayout(box) {
  return cached('anat' + bsig(box), () => {
    const rng = makeRng(808);
    const wide = box.wide;
    const R = wide ? 1.05 : 0.86;
    const B = wide ? { x: 2.15, y: 1.5 } : { x: 0.3, y: 2.95 };
    const H = wide ? 3.95 : 6.5;
    const top = B.y - R * 0.7;
    const spine = (t) => [B.x + 0.2 * Math.sin(t * 3.4 + 0.6) - (wide ? 0.4 : 0.25) * t, top - t * H, 0.15 * Math.sin(t * 2.6)];
    const fibers = [];
    const NF = wide ? 150 : 120;
    for (let f = 0; f < NF; f++) {
      const phi = rng() * TAU;
      const r0 = 0.015 + rng() * 0.08;
      const tExit = f < NF * 0.12 ? 1 : 0.06 + Math.pow(rng(), 0.8) * 0.94;
      const pts = [];
      const b = [];
      // старт глибоко в мозку
      const a = rng() * TAU;
      const rho = R * (0.2 + 0.5 * rng());
      const s0 = [B.x + Math.cos(a) * rho, B.y + (rng() - 0.6) * R * 0.9, Math.sin(a) * rho * 0.9];
      const sp0 = spine(0);
      const e0 = [sp0[0] + Math.cos(phi) * r0, sp0[1], sp0[2] + Math.sin(phi) * r0];
      for (let i = 0; i < 8; i++) {
        const t = i / 8, u = 1 - t;
        const c = [(s0[0] + e0[0]) / 2, e0[1] + 0.12, (s0[2] + e0[2]) / 2];
        pts.push([u * u * s0[0] + 2 * u * t * c[0] + t * t * e0[0], u * u * s0[1] + 2 * u * t * c[1] + t * t * e0[1], u * u * s0[2] + 2 * u * t * c[2] + t * t * e0[2]]);
        b.push(0.4);
      }
      // стовбур: волокна сплітаються навколо осі
      for (let t = 0; t <= tExit + 1e-6; t += 0.02) {
        const s = spine(t);
        const o = r0 * (1 + t * 1.2) + 0.01 * Math.sin(t * 40 + phi * 3);
        const ang = phi + t * 0.8;
        pts.push([s[0] + Math.cos(ang) * o, s[1], s[2] + Math.sin(ang) * o]);
        b.push(0.18);
      }
      const exit = pts.length;
      // нерв виходить зі стовбура й звисає донизу, як щупальце
      if (tExit < 1) {
        let [x, y, z] = pts[pts.length - 1];
        let dx = (Math.cos(phi) < 0 ? -1 : 1) * (0.5 + rng() * 0.8), dy = -0.15 - rng() * 0.35, dz = (rng() - 0.5) * 0.8;
        const lenB = (0.5 + tExit * 2.0) * (0.55 + rng() * 0.7) * (wide ? 1 : 0.75);
        const steps = Math.round(lenB / 0.045);
        for (let i = 0; i < steps; i++) {
          dy -= 0.018;
          dx += (rng() - 0.5) * 0.2;
          dz += (rng() - 0.5) * 0.2;
          const l = Math.hypot(dx, dy, dz);
          dx /= l; dy /= l; dz /= l;
          x += dx * 0.045; y += dy * 0.045; z += dz * 0.045;
          if (y < -box.h * 0.56) break;
          pts.push([x, y, z]);
          b.push(1);
        }
      }
      fibers.push({ pts, b, exit, heat: 0.55 + rng() * 0.35, id: ID.brain });
    }
    // «Звичайні сайти»: поодинокі тьмяні нейрони без зв'язків.
    const lonely = [];
    guardLoop: for (let g = 0; g < 400 && lonely.length < (wide ? 16 : 12); g++) {
      const x = wide ? -4.5 + rng() * 3.6 : -2.75 + rng() * 1.6;
      const y = wide ? (rng() < 0.6 ? -2.7 + rng() * 1.3 : 1.5 + rng() * 1.1) : -1.6 + rng() * 3.2;
      const r = 0.04 + rng() * 0.07;
      for (const n of lonely) if (Math.hypot(n.x - x, n.y - y) < 0.45) continue guardLoop;
      lonely.push({ x, y, r, heat: 0.2 + rng() * 0.1, id: 0, seed: 1500 + lonely.length });
    }
    // Підписи з виносками, що впираються в мозок (ліворуч) і в стовбур (праворуч).
    const tags = [];
    const NL = 9;
    for (let k = 0; k < NL; k++) {
      const dy = R * 0.78 - (k / (NL - 1)) * R * 1.5;
      const py = B.y + dy * 0.9;
      const px = B.x - Math.sqrt(Math.max(0, R * R - dy * dy)) * 1.0;
      tags.push({ to: { x: px, y: py }, at: { x: B.x - R * 1.08 - 0.35 - (k % 3) * 0.34, y: py }, side: 'left' });
    }
    [0.22, 0.48, 0.74].forEach((t, k) => {
      const s = spine(t);
      tags.push({ to: { x: s[0] + 0.06, y: s[1] }, at: { x: s[0] + 0.7 + k * 0.12, y: s[1] + 0.04 }, side: 'right' });
    });
    // Широкий екран — нижній лівий нейрон; вузький — найвищий (фраза й кнопка там унизу).
    const ln = wide
      ? lonely.reduce((a, n) => (n.y + Math.abs(n.x + 3) * 0.2 < a.y + Math.abs(a.x + 3) * 0.2 ? n : a), lonely[0])
      : lonely.reduce((a, n) => (n.y > a.y ? n : a), lonely[0]);
    return {
      B, R, H, spine, fibers, lonely, tags,
      left: { x: ln.x, y: ln.y },
      right: { x: B.x + R * 0.62, y: B.y + R * 0.72 },
    };
  });
}

export function wheelLayout(box) {
  const m = unit(box);
  const R1 = 0.5 * m;
  // Сектори різної ширини й довжини — розсунута полярна діаграма.
  const weights = [1.25, 0.75, 1.1, 0.55, 1.35, 1.0];
  const radii = [2.55, 2.05, 2.4, 1.75, 2.2, 1.95];
  const total = weights.reduce((a, b) => a + b, 0);
  const explode = 0.14 * m;
  const cy = box.wide ? -0.25 : -0.2;
  const sectors = [];
  let acc = 0;
  for (let k = 0; k < 6; k++) {
    const span = (weights[k] / total) * TAU;
    const start = acc;
    acc += span;
    const c = Math.PI / 2 - (start + span / 2);
    const R2 = radii[k] * m;
    sectors.push({
      c, span, start, R2,
      dx: Math.cos(c),
      dy: Math.sin(c),
      label: { x: Math.cos(c) * (R2 + explode + 0.12), y: cy + Math.sin(c) * (R2 + explode + 0.12) },
    });
  }
  return { m, R1, R2: 2.55 * m, explode, cy, sectors };
}

export function tracksLayout(box) {
  const cols = [];
  const x0 = -box.w * 0.4;
  const dx = (box.w * 0.8) / 5;
  const yTop = box.h * (box.wide ? 0.22 : 0.28);
  const yBot = -box.h * (box.wide ? 0.4 : 0.38);
  const rng = makeRng(404);
  for (let k = 0; k < 6; k++) {
    const nodes = [];
    for (let j = 0; j < 3; j++) {
      const f = (j + 0.5) / 3 + (rng() - 0.5) * 0.18;
      nodes.push({ x: x0 + k * dx, y: yTop - f * (yTop - yBot) });
    }
    cols.push({ x: x0 + k * dx, nodes, label: { x: x0 + k * dx, y: yBot - 0.28 } });
  }
  const curves = [];
  for (let k = 0; k < 5; k++) {
    for (let j = 0; j < 3; j++) {
      const a = cols[k].nodes[j];
      const targets = [j, (j + 1 + Math.floor(rng() * 2)) % 3];
      for (const tj of targets) {
        const b = cols[k + 1].nodes[tj];
        curves.push({ pts: polyBezier([a.x, a.y], [a.x + dx * 0.5, a.y], [b.x - dx * 0.5, b.y], [b.x, b.y]), main: tj === j });
      }
    }
  }
  return { cols, curves, dx, yTop, yBot };
}

// Коріння етапу: стрижневий корінь вниз по колонці, бічні корені розходяться вшир і діляться
// до тонких корінців. Кожна гілка знає свій порядок (depth) і відрізок шляху від вузла (t0..t1) —
// щоб рости від вузла вниз безперервно, як справжнє коріння.
export function rootLines(layout, k) {
  const rng = makeRng(900 + k);
  const a = layout.cols[k].nodes[0];
  const yBot = layout.yBot;
  const H = a.y - yBot;
  const maxLen = H * 1.9;
  const xMin = layout.cols[0].x - layout.dx * 0.6, xMax = layout.cols[5].x + layout.dx * 0.6;
  const out = [];
  let budget = 320;
  const grow = (x, y, ang, len, depth, s0) => {
    if (budget-- <= 0) return;
    const step = 0.045;
    const n = Math.max(3, Math.round(len / step));
    const gravity = depth === 0 ? 0.09 : 0.014 + depth * 0.007;
    const pts = [[x, y]];
    const kids = [];
    let s = s0;
    for (let i = 0; i < n; i++) {
      ang += (rng() - 0.5) * (0.28 + depth * 0.1);
      ang += (-Math.PI / 2 - ang) * gravity;
      x += Math.cos(ang) * step;
      y += Math.sin(ang) * step;
      s += step;
      if (y <= yBot || x < xMin || x > xMax) {
        pts.push([Math.min(xMax, Math.max(xMin, x)), Math.max(yBot, y)]);
        break;
      }
      pts.push([x, y]);
      const p = depth === 0 ? 0.17 : 0.12 - depth * 0.02;
      if (depth < 4 && i > 1 && rng() < p) {
        const side = rng() < 0.5 ? -1 : 1;
        const spread = depth === 0 ? 0.75 + rng() * 0.6 : 0.4 + rng() * 0.5;
        kids.push({ x, y, ang: ang + side * spread, len: len * (depth === 0 ? 0.7 + rng() * 0.45 : 0.42 + rng() * 0.3) * (1 - (i / n) * 0.4), s });
      }
    }
    pts.depth = depth;
    pts.t0 = s0 / maxLen;
    pts.t1 = s / maxLen;
    out.push(pts);
    // Товщина: стрижень і перші корені — кілька пасм поруч.
    const strands = depth === 0 ? 4 : depth === 1 ? 3 : depth === 2 ? 2 : 1;
    for (let j = 1; j < strands; j++) {
      const off = j * 0.009 * (j % 2 ? 1 : -1);
      const copy = pts.map((q) => [q[0] + off, q[1]]);
      copy.depth = depth;
      copy.t0 = pts.t0;
      copy.t1 = pts.t1;
      copy.dim = 0.55;
      out.push(copy);
    }
    kids.forEach((c) => grow(c.x, c.y, c.ang, c.len, depth + 1, c.s));
  };
  grow(a.x, a.y, -Math.PI / 2, H, 0, 0);
  const tMax = Math.max(...out.map((p) => p.t1)) || 1;
  out.forEach((p) => { p.t0 /= tMax; p.t1 /= tMax; });
  return out;
}

export function casesLayout(box, mode = 'grid') {
  return cached(`cases:${mode}:${bsig(box)}`, () => buildCases(box, mode));
}

function buildCases(box, mode) {
  const n = CASES.length;
  const rng = makeRng(mode === 'grid' ? 515 : 515 + mode.length * 97);
  const m = unit(box);
  const wide = box.wide;
  const top = wide ? box.h * 0.24 : box.h * 0.3;
  const bottom = -box.h * (wide ? 0.36 : 0.34);
  const availW = box.w * (wide ? 0.86 : 0.92);
  const availH = top - bottom;
  const midY = (top + bottom) / 2;
  const cells = new Array(n);
  const groups = [];
  const sats = [];
  const axons = [];
  const free = (x, y, r, pad) => cells.every((c) => !c || Math.hypot(c.x - x, c.y - y) > c.r + r + pad) && sats.every((s) => Math.hypot(s.x - x, s.y - y) > s.r + r + 0.03);
  const addSat = (x, y, r) => {
    if (Math.abs(x) > box.w * 0.49 || y > top + 0.25 || y < bottom - 0.3 || !free(x, y, r, 0.07)) return;
    sats.push({ x, y, r, heat: rng() < 0.2 ? 0.7 + rng() * 0.15 : 0.4 + rng() * 0.25, seed: 600 + sats.length });
  };
  const linkSats = (pool) => {
    sats.forEach((s) => {
      if (rng() > 0.45) return;
      let best = null, bd = 1e9;
      pool.forEach((c) => { const d = Math.hypot(c.x - s.x, c.y - s.y); if (d < bd) { bd = d; best = c; } });
      if (best && bd < 1.6) axons.push({ pts: wavy(rng, [s.x, s.y], [best.x, best.y], { amp: 0.02 + rng() * 0.04, n: 24 }), heat: 0.5 + rng() * 0.2 });
    });
  };
  if (mode === 'grid') {
    // діагональна смуга, як рукав галактики
    const A = wide ? [-availW * 0.36, top - 0.15] : [availW * 0.32, top - 0.1];
    const Bp = wide ? [availW * 0.38, bottom + 0.2] : [-availW * 0.3, bottom + 0.15];
    const dx = Bp[0] - A[0], dy = Bp[1] - A[1], len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const off = (i % 2 ? 1 : -1) * (0.18 + rng() * 0.3) * (wide ? 1 : 0.9);
      cells[i] = { x: A[0] + dx * t + nx * off, y: A[1] + dy * t + ny * off, r: (wide ? 0.27 : 0.2) + rng() * (wide ? 0.14 : 0.09), flip: off < 0 };
    }
    for (let i = 0; i < n - 1; i++) {
      axons.push({ pts: wavy(rng, [cells[i].x, cells[i].y], [cells[i + 1].x, cells[i + 1].y], { amp: 0.05 + rng() * 0.08 }), heat: 0.85 });
    }
    for (let k = 0; k < 3; k++) {
      const o = (k - 1) * 0.35;
      axons.push({
        pts: wavy(rng, [A[0] - (dx / len) * 0.4 + nx * o, A[1] - (dy / len) * 0.4 + ny * o], [Bp[0] + (dx / len) * 0.4 - nx * o, Bp[1] + (dy / len) * 0.4 - ny * o], { amp: 0.12 + rng() * 0.12, waves: 3 + rng() * 3, n: 90, bend: (rng() - 0.5) * 0.15 }),
        heat: 0.62,
      });
    }
    for (let g = 0; g < 900 && sats.length < (wide ? 64 : 46); g++) {
      const t = rng() * 1.1 - 0.05;
      const off = gauss(rng) * (wide ? 0.75 : 0.6);
      addSat(A[0] + dx * t + nx * off, A[1] + dy * t + ny * off, m * (0.04 + rng() * rng() * 0.15));
    }
    linkSats(cells);
    return { cells, groups, sats, axons };
  }
  // за галуззю / роком / типом — окремі сузір'я
  const keyOf = (c) => c[mode];
  const keys = [...new Set(CASES.map(keyOf))].sort((a, b) => a - b);
  const members = keys.map((k) => CASES.map((c, i) => (keyOf(c) === k ? i : -1)).filter((i) => i >= 0));
  const G = keys.length;
  const centers = [];
  let Rg;
  if (wide) {
    const slot = availW / G;
    Rg = Math.min(slot * 0.42, availH * 0.36);
    for (let k = 0; k < G; k++) centers.push([-availW / 2 + (k + 0.5) * slot, midY - 0.1 + (k % 2 ? -1 : 1) * Math.min(0.25, availH * 0.08)]);
  } else {
    const slot = availH / G;
    Rg = Math.min(slot * 0.42, availW * 0.3);
    for (let k = 0; k < G; k++) centers.push([(k % 2 ? 0.35 : -0.35) * (availW * 0.3), top - (k + 0.5) * slot]);
  }
  members.forEach((mem, k) => {
    const [gx, gy] = centers[k];
    const M = mem.length;
    const rc = Math.min(wide ? 0.28 : 0.22, Rg / (Math.sqrt(M) * 1.5 + 0.4));
    mem.forEach((ci, j) => {
      const rho = M === 1 ? 0 : (Rg - rc) * Math.sqrt((j + 0.5) / M);
      const ang = j * 2.39996 + k;
      cells[ci] = { x: gx + Math.cos(ang) * rho, y: gy + Math.sin(ang) * rho, r: rc * (0.8 + rng() * 0.35), flip: Math.cos(ang) < -0.2 && M > 1 };
    });
    const hub = cells[mem[0]];
    mem.slice(1).forEach((ci) => axons.push({ pts: wavy(rng, [hub.x, hub.y], [cells[ci].x, cells[ci].y], { amp: 0.03 + rng() * 0.05, n: 28 }), heat: 0.82 }));
    groups.push(wide ? { key: keys[k], x: gx, y: gy + Rg + 0.22 } : { key: keys[k], x: -box.w * 0.44, y: gy + Rg * 0.9, align: 'left' });
  });
  for (let k = 0; k < G - 1; k++) {
    const a = cells[members[k][0]], b = cells[members[k + 1][0]];
    axons.push({ pts: wavy(rng, [a.x, a.y], [b.x, b.y], { amp: 0.1 + rng() * 0.08, waves: 2 + rng() * 2 }), heat: 0.55 });
  }
  centers.forEach(([gx, gy]) => {
    for (let g = 0, made = 0; g < 200 && made < (wide ? 12 : 8); g++) {
      const a = rng() * TAU, rho = Rg * (0.5 + rng() * 0.8);
      const before = sats.length;
      addSat(gx + Math.cos(a) * rho, gy + Math.sin(a) * rho, m * (0.025 + rng() * rng() * 0.07));
      if (sats.length > before) made++;
    }
  });
  linkSats(cells);
  return { cells, groups, sats, axons };
}

export function entangledLines(layout, k) {
  const out = [];
  const a = layout.cells[k];
  const rng = makeRng(700 + k);
  CASES.forEach((c, i) => {
    if (i === k || c.type !== CASES[k].type) return;
    const b = layout.cells[i];
    out.push(wavy(rng, [a.x, a.y], [b.x, b.y], { amp: 0.08 + rng() * 0.08, bend: 0.35, n: 40 }));
  });
  return out;
}

export function techLayout(box) {
  const n = TECHS.length;
  const S = box.wide ? Math.min(box.h * 0.7, box.w * 0.5) : Math.min(box.w * 0.66, box.h * 0.48);
  const cell = S / n;
  const x0 = box.wide ? -S / 2 + box.w * 0.08 : -S / 2 + box.w * 0.14;
  const y0 = box.wide ? S / 2 - 0.15 : S / 2 + 0.2;
  const rows = TECHS.map((_, r) => ({ x: x0 - 0.12, y: y0 - (r + 0.5) * cell }));
  return { n, S, cell, x0, y0, rows, caption: { x: x0 + S / 2, y: y0 - S - 0.35 } };
}

export function chamberLayout(box) {
  return box.wide
    ? { cx: 0, cy: box.h * 0.06, cw: box.w * 0.34, ch: box.h * 0.4 }
    : { cx: 0, cy: box.h * 0.16, cw: box.w * 0.72, ch: box.h * 0.24 };
}

export function getLayout(sceneIdx, box, caseMode = 'grid') {
  switch (sceneIdx) {
    case 0: return eyeLayout(box);
    case 1: return anatomyLayout(box);
    case 2: return wheelLayout(box);
    case 3: return tracksLayout(box);
    case 4: return casesLayout(box, caseMode);
    case 5: return techLayout(box);
    case 6: return chamberLayout(box);
    default: return {};
  }
}

// Звичайні «зв'язки» сцени (вмикаються перемикачем).
export function sceneLinks(sceneIdx, box, caseMode) {
  const L = getLayout(sceneIdx, box, caseMode);
  const out = [];
  if (sceneIdx === 0) {
    for (let s = 0; s < 24; s += 3) {
      const a = L.hours[s], b = L.hours[(s + 9) % 24];
      out.push([[a.x * 0.82, a.y * 0.82], [b.x * 0.82, b.y * 0.82]]);
    }
  } else if (sceneIdx === 1) {
    // Пунктир можливих зв'язків: від поодиноких нейронів до мозку.
    L.lonely.forEach((n) => out.push(polyBezier([n.x, n.y], [n.x + 1.2, n.y], [L.B.x - L.R - 1, L.B.y], [L.B.x - L.R * 0.9, L.B.y], 24)));
  } else if (sceneIdx === 2) {
    L.sectors.forEach((s) => out.push([[0, L.cy], [s.label.x, s.label.y]]));
  } else if (sceneIdx === 3) {
    L.curves.forEach((c) => out.push(c.pts));
  } else if (sceneIdx === 4) {
    CASES.forEach((c, i) => {
      const j = CASES.findIndex((d, k) => k > i && d.type === c.type);
      if (j > 0) {
        const a = L.cells[i], b = L.cells[j];
        out.push(polyBezier([a.x, a.y], [(a.x + b.x) / 2, (a.y + b.y) / 2 + 0.5], [(a.x + b.x) / 2, (a.y + b.y) / 2 + 0.5], [b.x, b.y], 24));
      }
    });
  } else if (sceneIdx === 5) {
    L.rows.forEach((r, i) => out.push([[r.x + 0.05, r.y], [L.x0 + (i + 0.5) * L.cell, r.y]]));
  } else if (sceneIdx === 6) {
    const T = tiersNet(box);
    T.nodes.forEach((a, i) => T.nodes.forEach((b, j) => { if (j > i) out.push([[a.x, a.y], [b.x, b.y]]); }));
  } else if (sceneIdx === 7) {
    const m = unit(box);
    for (let arm = 0; arm < 3; arm++) {
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const r = 0.35 * m + (i / 40) * 2.4 * m;
        const th = (arm * TAU) / 3 + 2.2 * Math.log(r / (0.35 * m));
        pts.push([Math.cos(th) * r, Math.sin(th) * r]);
      }
      out.push(pts);
    }
  }
  return out;
}

// Світні аксони сцени з імпульсами, що біжать по них (окремий шар ліній у рушії).
// spin: як шар рухається разом із формою — 'eye' (обертання кільця) чи 'brain' (поворот у 3D).
export function sceneAxons(sceneIdx, box, caseMode = 'grid') {
  if (sceneIdx === 0) {
    const E = eyeNet(box);
    return { spin: 'eye', items: [...E.paths.map((p) => ({ pts: p, heat: 0.78 })), ...E.axons] };
  }
  if (sceneIdx === 1) {
    const A = anatomyLayout(box);
    return { spin: 'brain', pivot: A.B.x, items: A.fibers.filter((_, k) => k % 2 === 0) };
  }
  if (sceneIdx === 2) return { spin: null, items: servicesNet(box).axons };
  if (sceneIdx === 6) return { spin: null, items: tiersNet(box).axons };
  if (sceneIdx === 3) {
    return { spin: null, items: tracksLayout(box).curves.filter((c) => c.main).map((c) => ({ pts: c.pts, heat: 0.38 })) };
  }
  if (sceneIdx === 4) return { spin: null, items: casesLayout(box, caseMode).axons };
  return { spin: null, items: [] };
}

// Послуги: нейронний вибух — ядро студії, шість нейронів-послуг, петлі-пелюстки й аксони.
export function servicesNet(box) {
  return cached('svc' + bsig(box), () => {
    const L = wheelLayout(box);
    const { m, cy } = L;
    const rng = makeRng(313);
    const core = { x: 0, y: cy, r: 0.42 * m, heat: 0.86, id: 0, seed: 1900 };
    const nodes = L.sectors.map((s, k) => {
      const d = s.R2 * 0.64;
      return { x: s.dx * d, y: cy + s.dy * d, r: m * (0.26 + 0.16 * (s.R2 / (2.55 * m))), heat: 0.8 + rng() * 0.1, id: ID.service + k, seed: 2000 + k };
    });
    const axons = [];
    const strands = [];
    nodes.forEach((n, k) => {
      const mine = [];
      for (let j = 0; j < 3; j++) {
        const pts = wavy(rng, [core.x, core.y], [n.x, n.y], { amp: 0.03 + rng() * 0.08, bend: (rng() - 0.5) * 0.35 });
        axons.push({ pts, heat: 0.82, id: ID.service + k });
        mine.push(pts);
      }
      strands.push(mine);
      // пелюстки: петлі з ядра назовні й назад
      const s = L.sectors[k];
      for (let j = 0; j < 2; j++) {
        const th = 0.25 + rng() * 0.35;
        const len = s.R2 * (1.05 + rng() * 0.3);
        const a1 = s.c + th * (j ? 1 : -1) * 0.6, a2 = s.c - th * (j ? 1 : -1);
        axons.push({
          pts: polyBezier([core.x, core.y], [core.x + Math.cos(a1) * len, core.y + Math.sin(a1) * len], [core.x + Math.cos(a2) * len, core.y + Math.sin(a2) * len], [core.x, core.y], 56),
          heat: 0.62,
        });
      }
      const nb = nodes[(k + 1) % nodes.length];
      axons.push({ pts: wavy(rng, [n.x, n.y], [nb.x, nb.y], { amp: 0.06, bend: 0.25 }), heat: 0.48 });
    });
    const sats = [];
    const R = 2.75 * m;
    for (let g = 0; g < 900 && sats.length < (box.wide ? 46 : 32); g++) {
      const a = rng() * TAU, rr = R * (0.45 + rng() * 0.75);
      const x = Math.cos(a) * rr * (box.wide ? 1.25 : 1), y = cy + Math.sin(a) * rr;
      const r = m * (0.04 + rng() * rng() * 0.12);
      if (Math.abs(x) > box.w * 0.48 || Math.abs(y) > box.h * 0.47) continue;
      if ([core, ...nodes, ...sats].some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 0.12)) continue;
      sats.push({ x, y, r, heat: 0.4 + rng() * 0.3, id: 0, seed: 2100 + sats.length });
    }
    sats.forEach((s) => {
      if (rng() > 0.55) return;
      let best = nodes[0], bd = 1e9;
      nodes.forEach((n) => { const d = Math.hypot(n.x - s.x, n.y - s.y); if (d < bd) { bd = d; best = n; } });
      axons.push({ pts: wavy(rng, [s.x, s.y], [best.x, best.y], { amp: 0.03 + rng() * 0.05, n: 26 }), heat: 0.5 });
    });
    return { L, core, nodes, sats, axons, strands };
  });
}

export function serviceAccent(box, k) {
  return servicesNet(box).strands[k] || [];
}

function genServices(N, box) {
  const rng = makeRng(33);
  const W = new Writer(N);
  const S = servicesNet(box);
  const neurons = [S.core, ...S.nodes, ...S.sats];
  const dendSets = [
    ...S.nodes.map((n) => ({ segs: dendrites(rng, [n], 1.15), id: n.id })),
    { segs: dendrites(rng, [S.core, ...S.sats.filter((q) => q.r > 0.06)], 1), id: 0 },
  ];
  paintNet(W, rng, { neurons, axons: S.axons, dend: [], dendSets }, 0, N, box, { neurons: 0.5, axons: 0.24, dend: 0.16 });
  return W.data;
}

// Тарифи: три нейрони, що ростуть — квант, суперпозиція, сингулярність. Енергія = розмір і розгалуженість.
export function tiersNet(box) {
  return cached('tiers' + bsig(box), () => {
    const rng = makeRng(717);
    const m = unit(box);
    const P = box.wide
      ? [[-3.0, 0.75, 0.2], [-0.35, 0.55, 0.38], [2.65, 0.35, 0.66]]
      : [[-1.3, 3.3, 0.13], [1.1, 2.3, 0.22], [-0.1, 0.85, 0.36]];
    const rs = box.wide ? 1 : 0.7;
    const nodes = P.map(([x, y, r], k) => ({ x, y, r, heat: (box.wide ? [0.6, 0.68, 0.76] : [0.52, 0.58, 0.62])[k], id: ID.tier + k, seed: 2300 + k, reach: [0.55, 1.0, 1.7][k] * rs }));
    const axons = [];
    for (let k = 0; k < 2; k++) {
      const a = nodes[k], b = nodes[k + 1];
      for (let j = 0; j < 2 + k; j++) axons.push({ pts: wavy(rng, [a.x, a.y], [b.x, b.y], { amp: 0.05 + rng() * 0.1, bend: (rng() - 0.5) * 0.5 }), heat: 0.7 + k * 0.1 });
    }
    // великі нейрони викидають довгі аксони назовні
    nodes.forEach((n, k) => {
      const cnt = [2, 5, 11][k];
      for (let j = 0; j < cnt; j++) {
        const a = rng() * TAU, len = n.r + n.reach * (0.6 + rng() * 0.6);
        let ex = n.x + Math.cos(a) * len, ey = n.y + Math.sin(a) * len * 0.8;
        ex = Math.max(-box.w * 0.48, Math.min(box.w * 0.48, ex));
        ey = Math.max(box.wide ? -box.h * 0.3 : -box.h * 0.02, Math.min(box.h * 0.4, ey));
        axons.push({ pts: wavy(rng, [n.x, n.y], [ex, ey], { amp: 0.04 + rng() * 0.08 }), heat: 0.55 + k * 0.12, id: n.id });
      }
    });
    return { nodes, axons };
  });
}

function genTiers(N, box) {
  const rng = makeRng(77);
  const W = new Writer(N);
  const T = tiersNet(box);
  const dendSets = T.nodes.map((n, k) => ({
    segs: (() => {
      const out = [];
      for (let rep = 0; rep < [1, 2, 4][k]; rep++) {
        const s = dendrites(rng, [{ ...n, r: n.r * (1 + rep * 0.25) }], 1 + k * 0.45);
        for (let i = 0; i < s.length; i++) out.push(s[i]);
      }
      return out;
    })(),
    id: n.id,
    heat: 0.55 + k * 0.12,
  }));
  const mix = box.wide ? { neurons: 0.46, axons: 0.2, dend: 0.24 } : { neurons: 0.3, axons: 0.16, dend: 0.2 };
  paintNet(W, rng, { neurons: T.nodes, axons: T.axons, dend: [], dendSets }, 0, N, box, mix);
  return W.data;
}

// ---------- Hit-test ----------
export function hitTest(sceneIdx, L, x, y) {
  if (!L) return -1;
  if (sceneIdx === 2) {
    const yy = y - L.cy;
    const r = Math.hypot(x, yy);
    let a = Math.PI / 2 - Math.atan2(yy, x);
    a = ((a % TAU) + TAU) % TAU;
    const k = L.sectors.findIndex((s) => a >= s.start && a < s.start + s.span);
    if (k < 0 || r < L.R1 * 0.7 || r > L.sectors[k].R2 + L.explode + 0.3) return -1;
    return k;
  }
  if (sceneIdx === 3) {
    if (y > L.yTop + 0.5 || y < L.yBot - 0.2) return -1;
    for (let k = 0; k < 6; k++) if (Math.abs(x - L.cols[k].x) < L.dx * 0.42) return k;
    return -1;
  }
  if (sceneIdx === 4) {
    let best = -1, bd = 1e9;
    L.cells.forEach((c, i) => {
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < Math.max(c.r * 1.5, 0.22) && d < bd) { bd = d; best = i; }
    });
    return best;
  }
  if (sceneIdx === 5) {
    const c = Math.floor((x - L.x0) / L.cell);
    const r = Math.floor((L.y0 - y) / L.cell);
    if (c < 0 || r < 0 || c >= L.n || r >= L.n) return -1;
    return r * L.n + c;
  }
  return -1;
}

// ---------- Генератори ----------
function genEye(N, box, opt) {
  const rng = makeRng(11);
  const W = new Writer(N);
  const L = eyeLayout(box);
  const { m, R1, R2, span } = L;
  const RINGS = 6;
  const dr = (R2 - R1) / RINGS;
  const hour = opt.hour ?? 0;
  const cellHeat = [];
  for (let s = 0; s < 24; s++) for (let r = 0; r < RINGS; r++) cellHeat.push(0.06 + rng() * rng() * 0.36);
  const net = eyeNet(box);
  const segs = net.segs;
  const periph = { neurons: net.neurons, axons: net.axons, dend: dendrites(rng, net.neurons, m) };
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.6) {
      const r0 = Math.sqrt(R1 * R1 + rng() * (R2 * R2 - R1 * R1));
      const ring = Math.min(RINGS - 1, Math.floor((r0 - R1) / dr));
      const fr = (r0 - R1 - ring * dr) / dr;
      const r = R1 + ring * dr + dr * (0.09 + fr * 0.82);
      const s = Math.floor(rng() * 24);
      const fa = 0.05 + rng() * 0.9;
      const a = Math.PI / 2 - (s + fa) * span;
      let heat = cellHeat[s * RINGS + ring] * (0.8 + rng() * 0.4) * (1 - (ring / RINGS) * 0.25);
      if (s === hour) heat = 0.72 + rng() * 0.26;
      W.set(i, Math.cos(a) * r, Math.sin(a) * r, gauss(rng) * 0.05, ID.ring, heat);
    } else if (u < 0.7) {
      const [x, y] = onSegs(rng, segs, 0.006);
      W.set(i, x, y, gauss(rng) * 0.02, ID.ring, 0.8 + rng() * 0.17);
    } else if (u < 0.76) {
      const pick = rng();
      const r = pick < 0.4 ? R1 : pick < 0.7 ? R2 : R1 - 0.14 * m;
      const a = rng() * TAU;
      const rr = r + gauss(rng) * 0.006;
      W.set(i, Math.cos(a) * rr, Math.sin(a) * rr, 0, ID.ring, pick < 0.7 ? 0.6 : 0.4);
    } else if (u < 0.8) {
      const t = Math.floor(rng() * 96);
      const major = t % 4 === 0;
      const a = Math.PI / 2 - (t / 96) * TAU;
      const len = major ? 0.22 * m : 0.09 * m;
      const r = R2 + 0.08 * m + rng() * len;
      W.set(i, Math.cos(a) * r, Math.sin(a) * r, 0, ID.ring, major ? 0.65 : 0.4);
    } else if (u < 0.92) {
      continue;
    } else {
      const a = rng() * TAU;
      const r = R2 + 0.5 * m + Math.pow(rng(), 1.6) * Math.max(box.w, box.h) * 0.55;
      W.set(i, Math.cos(a) * r, Math.sin(a) * r, gauss(rng) * 0.5, 0, 0.03 + rng() * 0.16);
    }
  }
  // Нейрони навколо ока з аксонами до кільця (обертаються разом із ним).
  paintNet(W, rng, periph, Math.floor(N * 0.8), Math.floor(N * 0.92), box, { neurons: 0.62, axons: 0.2, dend: 0.18 });
  return W.data;
}

function genAnatomy(N, box) {
  const rng = makeRng(23);
  const W = new Writer(N);
  const L = anatomyLayout(box);
  const { B, R } = L;
  // Звивини: сума синусів по сфері.
  const fold = (x, y, z) => Math.sin(x * 9.1 + Math.sin(y * 7.3) * 1.5) * Math.sin(y * 8.7 + z * 6.1) * Math.sin(z * 9.7 + x * 5.3);
  const inner = fiberDirs(makeRng(77), 260);
  const fCum = cumulative(L.fibers.map((f) => f.pts.length));
  // Дрібні гілочки на нервах.
  const twigs = [];
  L.fibers.forEach((f) => {
    for (let i = f.exit; i < f.pts.length; i += 3) {
      if (rng() > 0.4) continue;
      let [x, y, z] = f.pts[i];
      let a = rng() * TAU, dy = -0.3 - rng() * 0.6;
      const steps = 4 + Math.floor(rng() * 7);
      for (let k = 0; k < steps; k++) {
        a += (rng() - 0.5) * 0.8;
        const nx = x + Math.cos(a) * 0.035, ny = y + dy * 0.035, nz = z + Math.sin(a) * 0.035;
        twigs.push([x, y, z, nx, ny, nz]);
        x = nx; y = ny; z = nz;
      }
    }
  });
  const lonely = { neurons: L.lonely, axons: [], dend: dendrites(rng, L.lonely, 0.8) };
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.34) {
      const pick = rng();
      let x, y, z, heat;
      if (pick < 0.55) {
        const zz = rng() * 2 - 1, a = rng() * TAU, sq = Math.sqrt(1 - zz * zz);
        const dx = Math.cos(a) * sq, dy = Math.sin(a) * sq;
        const f = fold(dx, dy, zz);
        const r = R * (0.92 + 0.08 * f + gauss(rng) * 0.012);
        x = dx * r * 1.08; y = dy * r * 0.9; z = zz * r;
        heat = rng() < 0.06 ? 0.95 : 0.48 + 0.36 * Math.max(0, f) + rng() * 0.1;
      } else if (pick < 0.92) {
        const d = inner[Math.floor(rng() * inner.length)];
        const s = R * (0.1 + 0.82 * Math.pow(rng(), 0.6));
        x = d[0] * s * 1.08 + gauss(rng) * 0.01; y = d[1] * s * 0.9 + gauss(rng) * 0.01; z = d[2] * s;
        heat = 0.48 + rng() * 0.3;
      } else {
        x = gauss(rng) * R * 0.2; y = -R * 0.45 + gauss(rng) * R * 0.15; z = gauss(rng) * R * 0.2;
        heat = 0.6 + rng() * 0.15;
      }
      W.set(i, B.x + x, B.y + y, z, ID.brain, heat);
    } else if (u < 0.68) {
      const fb = L.fibers[pickW(fCum, rng())];
      const hasBranch = fb.pts.length - fb.exit > 2;
      const k = hasBranch && rng() > 0.3 ? fb.exit + rng() * (fb.pts.length - 1 - fb.exit) : rng() * (fb.pts.length - 1);
      const j = Math.floor(k), fr = k - j;
      const a = fb.pts[j], b = fb.pts[Math.min(j + 1, fb.pts.length - 1)];
      const trunk = j < fb.exit;
      const sh = rng() < 0.25 ? 0.02 : 0.005;
      const heat = trunk ? 0.36 + rng() * 0.2 : fb.heat * (0.8 + 0.2 * rng());
      W.set(i, a[0] + (b[0] - a[0]) * fr + gauss(rng) * sh, a[1] + (b[1] - a[1]) * fr + gauss(rng) * sh, a[2] + (b[2] - a[2]) * fr + gauss(rng) * sh, ID.brain, sh > 0.01 ? heat * 0.55 : heat);
    } else if (u < 0.78 && twigs.length) {
      const t = twigs[Math.floor(rng() * twigs.length)];
      const f = rng();
      W.set(i, t[0] + (t[3] - t[0]) * f, t[1] + (t[4] - t[1]) * f, t[2] + (t[5] - t[2]) * f, ID.brain, 0.45 + rng() * 0.3);
    } else if (u < 0.85) {
      continue;
    } else {
      dust(W, i, rng, box, 1.15, 0.12);
    }
  }
  paintNet(W, rng, lonely, Math.floor(N * 0.78), Math.floor(N * 0.85), box, { neurons: 0.7, axons: 0, dend: 0.3 });
  return W.data;
}

function genTracks(N, box) {
  const rng = makeRng(44);
  const W = new Writer(N);
  const L = tracksLayout(box);
  const len = L.yTop - L.yBot;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.22) {
      const k = i % 6;
      let s = rng() * len;
      s = Math.floor(s / 0.2) * 0.2 + rng() * 0.11;
      W.set(i, L.cols[k].x + gauss(rng) * 0.007, L.yTop - s, 0, ID.stage + k, 0.32 + rng() * 0.1);
    } else if (u < 0.36) {
      const k = i % 6;
      const n = L.cols[k].nodes[Math.floor(rng() * 3)];
      const ringP = rng() < 0.35;
      if (ringP) {
        const a = rng() * TAU;
        W.set(i, n.x + Math.cos(a) * 0.11, n.y + Math.sin(a) * 0.11, 0, ID.stage + k, 0.7);
      } else {
        W.set(i, n.x + gauss(rng) * 0.035, n.y + gauss(rng) * 0.035, gauss(rng) * 0.03, ID.stage + k, 0.88 + rng() * 0.1);
      }
    } else if (u < 0.82) {
      const c = L.curves[Math.floor(rng() * L.curves.length)];
      const t = rng() * (c.pts.length - 1);
      const j = Math.floor(t), f = t - j;
      const a = c.pts[j], b = c.pts[Math.min(j + 1, c.pts.length - 1)];
      const spread = c.main ? 0.012 : 0.025;
      W.set(i, a[0] + (b[0] - a[0]) * f + gauss(rng) * spread, a[1] + (b[1] - a[1]) * f + gauss(rng) * spread, gauss(rng) * 0.02, 0, c.main ? 0.72 + rng() * 0.2 : 0.3 + rng() * 0.2);
    } else {
      dust(W, i, rng, box, 1.15, 0.16);
    }
  }
  return W.data;
}

function genCases(N, box, mode) {
  const rng = makeRng(55);
  const W = new Writer(N);
  const L = casesLayout(box, mode);
  const n = CASES.length;
  // Від темно-червоного до золотого — як і раніше, тепер це нейрони.
  const neurons = [
    ...L.cells.map((c, i) => ({ x: c.x, y: c.y, r: c.r, heat: 0.64 + (i / (n - 1)) * 0.28, id: ID.cell + i, seed: 300 + i })),
    ...L.sats.map((s) => ({ ...s, id: 0 })),
  ];
  const dend = dendrites(rng, neurons.filter((q) => q.r > 0.07), box.wide ? 1 : 0.8);
  paintNet(W, rng, { neurons, axons: L.axons, dend }, 0, N, box, { neurons: 0.68, axons: 0.1, dend: 0.1 });
  return W.data;
}

function genTech(N, box) {
  const rng = makeRng(66);
  const W = new Writer(N);
  const L = techLayout(box);
  const { n, cell, x0, y0 } = L;
  const cx = (c) => x0 + (c + 0.5) * cell;
  const cy = (r) => y0 - (r + 0.5) * cell;
  const path = [];
  for (let j = 0; j <= 160; j++) {
    const t = (j / 160) * (n - 1);
    const x = x0 + (t + 0.5) * cell;
    const y = y0 - (t + 0.5) * cell + Math.sin(t * 2.1) * cell * 0.32;
    path.push([x, y]);
  }
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.38) {
      const r = i % n;
      const inset = 0.1;
      const x = cx(r) + (rng() - 0.5) * cell * (1 - inset * 2);
      const y = cy(r) + (rng() - 0.5) * cell * (1 - inset * 2);
      const d = Math.hypot(x - cx(r), y - cy(r)) / cell;
      W.set(i, x, y, gauss(rng) * 0.03, ID.tech + r, 0.3 + 0.35 * (1 - d) * rng());
    } else if (u < 0.5) {
      const t = rng() * (path.length - 1);
      const j = Math.floor(t), f = t - j;
      const a = path[j], b = path[Math.min(j + 1, path.length - 1)];
      W.set(i, a[0] + (b[0] - a[0]) * f + gauss(rng) * 0.008, a[1] + (b[1] - a[1]) * f + gauss(rng) * 0.008, 0.05, 0, 0.9 + rng() * 0.09);
    } else if (u < 0.6) {
      const along = rng() * n * cell;
      const line = Math.floor(rng() * (n + 1));
      const horizontal = rng() < 0.5;
      const x = horizontal ? x0 + along : x0 + line * cell;
      const y = horizontal ? y0 - line * cell : y0 - along;
      W.set(i, x, y, 0, 0, 0.15 + rng() * 0.05);
    } else if (u < 0.9) {
      let r = Math.floor(rng() * n), c = Math.floor(rng() * n);
      if (r === c) c = (c + 1 + Math.floor(rng() * (n - 1))) % n;
      const prox = 1 - Math.abs(r - c) / n;
      if (rng() > 0.3 + prox * 0.7) { r = Math.floor(rng() * n); c = (r + 1 + Math.floor(rng() * (n - 1))) % n; }
      const x = cx(c) + (rng() - 0.5) * cell * 0.86;
      const y = cy(r) + (rng() - 0.5) * cell * 0.86;
      W.set(i, x, y, gauss(rng) * 0.04, ID.tech + r, 0.16 + 0.34 * prox * rng());
    } else {
      dust(W, i, rng, box, 1.15, 0.12);
    }
  }
  return W.data;
}

function genDisk(N, box) {
  const rng = makeRng(88);
  const W = new Writer(N);
  const m = unit(box);
  const R0 = 0.35 * m;
  const Rmax = 2.8 * m;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    let x, y, heat, id = ID.disk;
    if (u < 0.52) {
      const arm = Math.floor(rng() * 3);
      const r = R0 + (Rmax - R0) * Math.pow(rng(), 0.8);
      const th = (arm * TAU) / 3 + 2.2 * Math.log(r / R0) + gauss(rng) * 0.16 * (0.5 + r / Rmax);
      x = Math.cos(th) * r; y = Math.sin(th) * r;
      heat = 0.8 - 0.58 * (r / Rmax) + rng() * 0.06;
    } else if (u < 0.64) {
      const r = R0 * (1 + gauss(rng) * 0.05);
      const th = rng() * TAU;
      x = Math.cos(th) * r; y = Math.sin(th) * r;
      heat = 0.68 + rng() * 0.2;
    } else if (u < 0.93) {
      const r = R0 + Rmax * 1.08 * Math.sqrt(rng());
      const th = rng() * TAU;
      x = Math.cos(th) * r; y = Math.sin(th) * r;
      heat = 0.08 + 0.3 * (1 - r / (Rmax * 1.2)) * rng();
    } else {
      const th = rng() * TAU;
      const r = Rmax * 1.1 + rng() * Math.max(box.w, box.h) * 0.5;
      x = Math.cos(th) * r; y = Math.sin(th) * r;
      heat = 0.04 + rng() * 0.1;
      id = 0;
    }
    W.set(i, x, y, gauss(rng) * 0.08, id, heat);
  }
  return W.data;
}

// ---------- Образи для «Запитів» ----------
function genQuery(N, box, key) {
  const rng = makeRng(99 + key.length * 7);
  const W = new Writer(N);
  const m = unit(box);
  const qy = box.wide ? box.h * 0.12 : box.h * 0.14;
  const line = (a, b, t, j = 0.008) => [a[0] + (b[0] - a[0]) * t + gauss(rng) * j, a[1] + (b[1] - a[1]) * t + gauss(rng) * j];
  const shape = () => {
    const p = rng();
    if (key === 'price') {
      const coin = Math.floor(rng() * 5);
      const cyc = qy - 0.7 * m + coin * 0.28 * m;
      const rx = 1.05 * m, ry = 0.3 * m;
      const th = rng() * TAU;
      if (p < 0.5) return [Math.cos(th) * rx, cyc + Math.sin(th) * ry, coin === 4 ? 0.9 : 0.72];
      if (p < 0.65) { const s = rng() < 0.5 ? -1 : 1; return [s * rx + gauss(rng) * 0.005, cyc - rng() * 0.14 * m, 0.55]; }
      const rr = Math.sqrt(rng());
      return coin === 4 ? [Math.cos(th) * rx * rr, cyc + Math.sin(th) * ry * rr, 0.35 + 0.5 * (1 - rr)] : [Math.cos(th) * rx * rr, cyc + Math.sin(th) * ry * rr, 0.2];
    }
    if (key === 'time') {
      const hgt = 1.2 * m, wd = 0.8 * m;
      if (p < 0.4) {
        const side = rng() < 0.5 ? -1 : 1, top = rng() < 0.5;
        const t = rng();
        const pt = line([side * wd, top ? hgt : -hgt], [side * 0.06 * m, 0], t);
        return [pt[0], qy + pt[1], 0.7];
      }
      if (p < 0.5) { const top = rng() < 0.5 ? 1 : -1; return [(rng() - 0.5) * 2.3 * wd, qy + top * (hgt + 0.06 * m) + gauss(rng) * 0.01, 0.55]; }
      if (p < 0.58) return [gauss(rng) * 0.01, qy - rng() * hgt * 0.9, 0.97];
      if (p < 0.82) {
        const h = Math.pow(rng(), 0.6) * hgt * 0.45;
        const w = (hgt * 0.45 - h) / (hgt * 0.45) * wd * 0.9;
        return [(rng() - 0.5) * 2 * w, qy - hgt + h, 0.88];
      }
      const y = rng() * hgt * 0.5;
      const w = ((hgt * 0.5 - y) / hgt) * wd * 1.6 * 0.95 + 0.02;
      return [(rng() - 0.5) * 2 * w * 0.5 + 0, qy + hgt * 0.45 - y * 0.5, 0.5];
    }
    if (key === 'mobile') {
      const hw = 0.62 * m, hh = 1.2 * m, rad = 0.18 * m;
      if (p < 0.38) {
        const t = rng() * 4, side = Math.floor(t), f = t - side;
        let [x, y] = side === 0 ? [-hw + 2 * hw * f, hh] : side === 1 ? [hw, hh - 2 * hh * f] : side === 2 ? [hw - 2 * hw * f, -hh] : [-hw, -hh + 2 * hh * f];
        const cxr = Math.sign(x) * (hw - rad), cyr = Math.sign(y) * (hh - rad);
        if (Math.abs(x) > hw - rad && Math.abs(y) > hh - rad) {
          const a = Math.atan2(y - cyr, x - cxr);
          x = cxr + Math.cos(a) * rad; y = cyr + Math.sin(a) * rad;
        }
        return [x + gauss(rng) * 0.005, qy + y + gauss(rng) * 0.005, 0.8];
      }
      if (p < 0.46) return [(rng() - 0.5) * 0.4 * m, qy - hh + 0.12 * m + gauss(rng) * 0.004, 0.95];
      if (p < 0.6) { const a = rng() * TAU, r = 0.32 * m * (1 + gauss(rng) * 0.03); return [Math.cos(a) * r, qy + 0.25 * m + Math.sin(a) * r, 0.9]; }
      const gx = Math.floor(rng() * 9), gy = Math.floor(rng() * 18);
      return [-hw * 0.82 + (gx / 8) * hw * 1.64 + gauss(rng) * 0.01, qy - hh * 0.82 + (gy / 17) * hh * 1.64 + gauss(rng) * 0.01, 0.25 + rng() * 0.15];
    }
    if (key === 'seo') {
      const c = [-0.25 * m, qy + 0.3 * m], R = 0.85 * m;
      if (p < 0.42) { const a = rng() * TAU, r = R + gauss(rng) * 0.035 * m; return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, 0.85]; }
      if (p < 0.62) {
        const t = rng();
        const a = [c[0] + R * 0.72, c[1] - R * 0.72], b = [c[0] + R * 1.55, c[1] - R * 1.55];
        const pt = line(a, b, t, 0.05 * m);
        return [pt[0], pt[1], 0.68];
      }
      if (p < 0.8) {
        const row = Math.floor(rng() * 4);
        const wdt = [1.1, 0.8, 1.0, 0.6][row] * R;
        return [c[0] - R * 0.55 + rng() * wdt, c[1] + R * 0.38 - row * R * 0.25 + gauss(rng) * 0.006, 0.55 + (row === 0 ? 0.35 : 0)];
      }
      const a = rng() * TAU, r = Math.sqrt(rng()) * R * 0.95;
      return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, 0.16];
    }
    // support: лемніската «нескінченність»
    const a = 1.7 * m;
    const t = rng() * TAU;
    const den = 1 + Math.sin(t) ** 2;
    const x = (a * Math.cos(t)) / den, y = (a * Math.sin(t) * Math.cos(t)) / den;
    if (p < 0.7) return [x + gauss(rng) * 0.04 * m, qy + y + gauss(rng) * 0.04 * m, 0.55 + rng() * 0.4];
    if (p < 0.85) return [x + gauss(rng) * 0.006, qy + y + gauss(rng) * 0.006, 0.97];
    const node = Math.floor(rng() * 6);
    const tn = (node / 6) * TAU + 0.3;
    const dn = 1 + Math.sin(tn) ** 2;
    return [(a * Math.cos(tn)) / dn + gauss(rng) * 0.03, qy + (a * Math.sin(tn) * Math.cos(tn)) / dn + gauss(rng) * 0.03, 0.95];
  };
  for (let i = 0; i < N; i++) {
    if (i / N < 0.58) {
      const [x, y, h] = shape();
      W.set(i, x, y, gauss(rng) * 0.04, 0, h * (0.85 + rng() * 0.15));
    } else dust(W, i, rng, box, 1.2, 0.16);
  }
  return W.data;
}

// key: 'scene:0'..'scene:7', 'cases:<mode>', 'q:<query>'
export function generateTarget(key, N, box, opt = {}) {
  const [kind, arg] = key.split(':');
  if (kind === 'q') return genQuery(N, box, arg);
  if (kind === 'cases') return genCases(N, box, arg);
  switch (Number(arg)) {
    case 0: return genEye(N, box, opt);
    case 1: return genAnatomy(N, box);
    case 2: return genServices(N, box);
    case 3: return genTracks(N, box);
    case 4: return genCases(N, box, 'grid');
    case 5: return genTech(N, box);
    case 6: return genTiers(N, box);
    default: return genDisk(N, box);
  }
}
