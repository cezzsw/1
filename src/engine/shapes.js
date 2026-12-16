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
};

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
    const ppu = Math.min(availW / (box.w * 1.06), availH / (box.h * 1.06));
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
  const segs = [];
  const stack = seeds.map((s) => ({ ...s, n: s.n ?? steps, depth: 0 }));
  let guard = 0;
  while (stack.length && guard++ < 6000) {
    let { x, y, a, n, depth } = stack.pop();
    for (let i = 0; i < n; i++) {
      a += (rng() - 0.5) * wobble;
      const nx = x + Math.cos(a) * step;
      const ny = y + Math.sin(a) * step;
      if (!inside(nx, ny)) break;
      segs.push(x, y, nx, ny);
      x = nx;
      y = ny;
      if (depth < maxDepth && rng() < branchP) {
        stack.push({ x, y, a: a + (rng() < 0.5 ? -1 : 1) * (0.35 + rng() * 0.6), n: Math.floor((n - i) * 0.65), depth: depth + 1 });
      }
    }
  }
  if (!segs.length) segs.push(0, 0, 0.01, 0);
  return segs;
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

export function linesLayout(box) {
  return {
    cx: box.wide ? box.w * 0.24 : box.w * 0.12,
    cy: box.wide ? -0.15 : -box.h * 0.12,
    sx: box.wide ? box.w * 0.085 : box.w * 0.13,
    sy: box.wide ? box.h * 0.15 : box.h * 0.1,
    left: { x: -box.w * 0.33, y: box.h * 0.3 },
  };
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

export function fanLines(layout, k) {
  // Віяло з верхнього вузла етапу до основ усіх колонок (кілька пасм на кожну).
  const out = [];
  const a = layout.cols[k].nodes[0];
  const rng = makeRng(900 + k);
  layout.cols.forEach((col) => {
    for (let s = 0; s < 4; s++) {
      const b = { x: col.x + (rng() - 0.5) * 0.08, y: layout.yBot };
      const c1 = [a.x + (rng() - 0.5) * 0.4, a.y - (a.y - b.y) * (0.35 + rng() * 0.2)];
      const c2 = [b.x + (a.x - b.x) * (0.15 + rng() * 0.2), b.y + (a.y - b.y) * 0.25];
      out.push(polyBezier([a.x, a.y], c1, c2, [b.x, b.y], 32));
    }
  });
  return out;
}

export function casesLayout(box, mode = 'grid') {
  const n = CASES.length;
  const cells = new Array(n);
  const groups = [];
  const top = box.wide ? box.h * 0.2 : box.h * 0.3;
  const bottom = -box.h * (box.wide ? 0.36 : 0.34);
  const availW = box.w * (box.wide ? 0.86 : 0.92);
  const availH = top - bottom;
  const midY = (top + bottom) / 2;
  if (mode === 'grid') {
    const cols = box.wide ? 4 : 3;
    const rows = Math.ceil(n / cols);
    const pitch = Math.min(availW / cols, availH / rows);
    for (let i = 0; i < n; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      cells[i] = { x: (c - (cols - 1) / 2) * pitch, y: midY + ((rows - 1) / 2 - r) * pitch };
    }
    return { cells, s: pitch * 0.82, groups };
  }
  const keyOf = (c) => c[mode];
  const keys = [...new Set(CASES.map(keyOf))].sort((a, b) => a - b);
  const members = keys.map((k) => CASES.map((c, i) => (keyOf(c) === k ? i : -1)).filter((i) => i >= 0));
  if (box.wide) {
    const per = 2;
    const colsPer = members.map((m) => Math.ceil(m.length / per));
    const maxRows = Math.max(...members.map((m) => Math.min(m.length, per) && Math.ceil(m.length / Math.ceil(m.length / per))));
    const gap = 0.7;
    const totalCols = colsPer.reduce((a, b) => a + b, 0) + gap * (keys.length - 1);
    const rowsMax = Math.max(...members.map((m, gi) => Math.ceil(m.length / colsPer[gi])), maxRows);
    const pitch = Math.min(availW / totalCols, (availH - 0.3) / rowsMax);
    let cursor = -(totalCols * pitch) / 2;
    members.forEach((m, gi) => {
      const cols = colsPer[gi];
      const rows = Math.ceil(m.length / cols);
      m.forEach((ci, j) => {
        const c = j % cols, r = Math.floor(j / cols);
        cells[ci] = { x: cursor + (c + 0.5) * pitch, y: midY - 0.15 + ((rows - 1) / 2 - r) * pitch };
      });
      groups.push({ key: keys[gi], x: cursor + (cols * pitch) / 2, y: midY - 0.15 + (rows / 2) * pitch + 0.22 });
      cursor += (cols + gap) * pitch;
    });
    return { cells, s: pitch * 0.82, groups };
  }
  // вузький екран: групи — рядки по 3
  const per = 3;
  const rowsPer = members.map((m) => Math.ceil(m.length / per));
  const gap = 0.55;
  const totalRows = rowsPer.reduce((a, b) => a + b, 0) + gap * (keys.length - 1);
  const pitch = Math.min(availW / per, availH / totalRows);
  let cursor = midY + (totalRows * pitch) / 2;
  members.forEach((m, gi) => {
    const rows = rowsPer[gi];
    m.forEach((ci, j) => {
      const c = j % per, r = Math.floor(j / per);
      const inRow = Math.min(per, m.length - r * per);
      cells[ci] = { x: (c - (inRow - 1) / 2) * pitch, y: cursor - (r + 0.5) * pitch };
    });
    groups.push({ key: keys[gi], x: -(per * pitch) / 2 - 0.05, y: cursor - 0.12, align: 'left' });
    cursor -= (rows + gap) * pitch;
  });
  return { cells, s: pitch * 0.82, groups };
}

export function entangledLines(layout, k) {
  const out = [];
  const a = layout.cells[k];
  CASES.forEach((c, i) => {
    if (i === k || c.type !== CASES[k].type) return;
    const b = layout.cells[i];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2 + 0.6;
    out.push(polyBezier([a.x, a.y], [mx, my], [mx, my], [b.x, b.y], 30));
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
    case 1: return linesLayout(box);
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
    const rng = makeRng(7);
    for (let i = 0; i < 14; i++) {
      const sx = -box.w * 0.45 + rng() * box.w * 0.4;
      const sy = (rng() - 0.5) * box.h * 0.7;
      out.push(polyBezier([sx, sy], [sx + 1.5, sy], [L.cx - 1.5, L.cy], [L.cx, L.cy], 24));
    }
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
    const { cx, cy, cw, ch } = L;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => out.push([[cx + (sx * cw) / 2, cy + (sy * ch) / 2], [cx + sx * cw, cy + sy * ch]]));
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
    for (let i = 0; i < L.cells.length; i++) {
      const c = L.cells[i];
      if (Math.abs(x - c.x) < L.s / 2 && Math.abs(y - c.y) < L.s / 2) return i;
    }
    return -1;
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
  const seeds = [];
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU;
    seeds.push({ x: Math.cos(a) * R1 * 1.02, y: Math.sin(a) * R1 * 1.02, a: a + (rng() - 0.5) * 0.6 });
  }
  const segs = branches(rng, seeds, (x, y) => { const r = Math.hypot(x, y); return r > R1 && r < R2; }, { step: 0.045 * m, steps: 40, wobble: 0.7, branchP: 0.09 });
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
    } else {
      const a = rng() * TAU;
      const r = R2 + 0.5 * m + Math.pow(rng(), 1.6) * Math.max(box.w, box.h) * 0.55;
      W.set(i, Math.cos(a) * r, Math.sin(a) * r, gauss(rng) * 0.5, 0, 0.03 + rng() * 0.16);
    }
  }
  return W.data;
}

function genLines(N, box) {
  const rng = makeRng(22);
  const W = new Writer(N);
  const L = linesLayout(box);
  const LINES = box.wide ? 170 : 210;
  const yr = box.h * 0.42;
  const lineY = (k) => -yr + (2 * yr * k) / (LINES - 1);
  const seeds = [];
  for (let i = 0; i < 10; i++) seeds.push({ x: L.cx, y: L.cy + gauss(rng) * L.sy * 0.5, a: rng() < 0.5 ? (rng() - 0.5) * 0.4 : Math.PI + (rng() - 0.5) * 0.4 });
  const segs = branches(rng, seeds, (x, y) => ((x - L.cx) / (L.sx * 2.6)) ** 2 + ((y - L.cy) / (L.sy * 2.2)) ** 2 < 1, { step: 0.05, steps: 70, wobble: 0.45, branchP: 0.08 });
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.5) {
      const k = Math.floor(rng() * LINES);
      const x = (rng() - 0.5) * box.w * 1.08;
      const t = clamp((x + box.w / 2) / box.w, 0, 1);
      const scatter = (1 - t) ** 2 * 0.32;
      W.set(i, x, lineY(k) + gauss(rng) * scatter + gauss(rng) * 0.003, gauss(rng) * 0.25 * (1 - t), 0, 0.3 + 0.35 * t ** 1.3 * (0.5 + rng() * 0.5));
    } else if (u < 0.86) {
      const x = L.cx + gauss(rng) * L.sx;
      const yc = L.cy + gauss(rng) * L.sy;
      const k = clamp(Math.round(((yc + yr) / (2 * yr)) * (LINES - 1)), 0, LINES - 1);
      const d2 = ((x - L.cx) / L.sx) ** 2 + ((yc - L.cy) / L.sy) ** 2;
      W.set(i, x, lineY(k) + gauss(rng) * 0.003, gauss(rng) * 0.05, 0, 0.42 + 0.5 * Math.exp(-d2 * 0.6) * (0.7 + rng() * 0.3));
    } else {
      const [x, y] = onSegs(rng, segs, 0.005);
      W.set(i, x, y, 0, 0, 0.82 + rng() * 0.16);
    }
  }
  return W.data;
}

function genWheel(N, box) {
  const rng = makeRng(33);
  const W = new Writer(N);
  const L = wheelLayout(box);
  const { R1, explode, cy, m } = L;
  const gap = 0.035;
  const segsBySector = L.sectors.map((s) => {
    const { span, R2 } = s;
    const a0 = s.c + span / 2 - gap, a1 = s.c - span / 2 + gap;
    const seeds = [];
    for (let j = 0; j < 4; j++) {
      const a = a1 + rng() * (a0 - a1);
      seeds.push({ x: Math.cos(a) * R1 * 1.05, y: Math.sin(a) * R1 * 1.05, a: a + (rng() - 0.5) * 0.3 });
    }
    return branches(rng, seeds, (x, y) => {
      const r = Math.hypot(x, y);
      let da = Math.atan2(y, x) - s.c;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      return r > R1 && r < R2 && Math.abs(da) < span / 2 - gap * 1.4;
    }, { step: 0.045 * m, steps: 60, wobble: 0.55, branchP: 0.08 });
  });
  for (let i = 0; i < N; i++) {
    const k = i % 6;
    const s = L.sectors[k];
    const { span, R2 } = s;
    const pick = rng();
    let x, y, heat;
    if (pick < 0.17) {
      [x, y] = onSegs(rng, segsBySector[k], 0.005);
      heat = 0.8 + rng() * 0.17;
    } else if (pick < 0.25) {
      const e = rng();
      if (e < 0.5) {
        const a = s.c - span / 2 + gap + rng() * (span - 2 * gap);
        const r = (e < 0.35 ? R2 : R1) + gauss(rng) * 0.005;
        x = Math.cos(a) * r; y = Math.sin(a) * r;
      } else {
        const a = s.c + (e < 0.75 ? 1 : -1) * (span / 2 - gap);
        const r = R1 + rng() * (R2 - R1);
        x = Math.cos(a) * r; y = Math.sin(a) * r;
      }
      heat = 0.55;
    } else {
      const r = Math.sqrt(R1 * R1 + rng() * (R2 * R2 - R1 * R1));
      const a = s.c - span / 2 + gap + rng() * (span - 2 * gap);
      x = Math.cos(a) * r; y = Math.sin(a) * r;
      const fr = (r - R1) / (R2 - R1);
      heat = (0.12 + k * 0.035) + 0.38 * fr * rng() + 0.1 * rng();
    }
    W.set(i, x + s.dx * explode, y + s.dy * explode + cy, gauss(rng) * 0.05, ID.service + k, heat);
  }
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

function caseStars(rng) {
  const stars = [];
  const n = 5 + Math.floor(rng() * 4);
  for (let j = 0; j < n; j++) stars.push([(rng() - 0.5) * 0.72, (rng() - 0.5) * 0.72]);
  const edges = [];
  for (let j = 1; j < n; j++) {
    let best = 0, bd = 1e9;
    for (let q = 0; q < j; q++) {
      const d = (stars[j][0] - stars[q][0]) ** 2 + (stars[j][1] - stars[q][1]) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    edges.push([j, best]);
  }
  return { stars, edges };
}

function genCases(N, box, mode) {
  const rng = makeRng(55);
  const W = new Writer(N);
  const L = casesLayout(box, mode);
  const s = L.s;
  const patterns = CASES.map(() => caseStars(rng));
  const n = CASES.length;
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.86) {
      const c = i % n;
      const cell = L.cells[c];
      const base = 0.05 + (c / (n - 1)) * 0.6;
      const pat = patterns[c];
      const pick = rng();
      let rx, ry, heat;
      if (pick < 0.14) {
        const t = rng() * 4, side = Math.floor(t), f = t - side;
        const e = 0.5;
        [rx, ry] = side === 0 ? [-e + 2 * e * f, e] : side === 1 ? [e, e - 2 * e * f] : side === 2 ? [e - 2 * e * f, -e] : [-e, -e + 2 * e * f];
        heat = base * 0.7 + 0.08;
      } else if (pick < 0.42) {
        const st = pat.stars[Math.floor(rng() * pat.stars.length)];
        rx = st[0] + gauss(rng) * 0.025; ry = st[1] + gauss(rng) * 0.025;
        heat = Math.min(0.9, base + 0.22 + rng() * 0.1);
      } else if (pick < 0.66) {
        const ed = pat.edges[Math.floor(rng() * pat.edges.length)];
        const a = pat.stars[ed[0]], b = pat.stars[ed[1]];
        const t = rng();
        rx = a[0] + (b[0] - a[0]) * t + gauss(rng) * 0.006; ry = a[1] + (b[1] - a[1]) * t + gauss(rng) * 0.006;
        heat = Math.min(0.8, base + 0.1);
      } else {
        rx = (rng() - 0.5) * 0.96; ry = (rng() - 0.5) * 0.96;
        heat = base * 0.55;
      }
      W.set(i, cell.x + rx * s, cell.y + ry * s, gauss(rng) * 0.04, ID.cell + c, heat);
    } else {
      dust(W, i, rng, box, 1.15, 0.12);
    }
  }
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

function genChamber(N, box) {
  const rng = makeRng(77);
  const W = new Writer(N);
  const { cx, cy, cw, ch } = chamberLayout(box);
  const seeds = [];
  for (let j = 0; j < 12; j++) seeds.push({ x: cx + gauss(rng) * cw * 0.05, y: cy + gauss(rng) * ch * 0.05, a: rng() * TAU });
  const segs = branches(rng, seeds, (x, y) => Math.abs(x - cx) < cw * 0.46 && Math.abs(y - cy) < ch * 0.46, { step: 0.04, steps: 50, wobble: 0.6, branchP: 0.08 });
  for (let i = 0; i < N; i++) {
    const u = i / N;
    if (u < 0.12) {
      const t = rng() * 4, side = Math.floor(t);
      let f = t - side;
      if ((side === 1 || side === 3) && Math.abs(f - 0.5) < 0.09) f = f < 0.5 ? 0.41 - rng() * 0.05 : 0.59 + rng() * 0.05;
      const hw = cw / 2, hh = ch / 2;
      const [x, y] = side === 0 ? [-hw + 2 * hw * f, hh] : side === 1 ? [hw, hh - 2 * hh * f] : side === 2 ? [hw - 2 * hw * f, -hh] : [-hw, -hh + 2 * hh * f];
      W.set(i, cx + x + gauss(rng) * 0.006, cy + y + gauss(rng) * 0.006, 0, 0, 0.66);
    } else if (u < 0.72) {
      const x = clamp(gauss(rng) * cw * 0.2, -cw * 0.48, cw * 0.48);
      const y = clamp(gauss(rng) * ch * 0.2, -ch * 0.48, ch * 0.48);
      const d = Math.hypot(x / cw, y / ch);
      W.set(i, cx + x, cy + y, gauss(rng) * 0.12, ID.chamber, 0.2 + 0.75 * Math.exp(-d * d * 18) * (0.6 + rng() * 0.4));
    } else if (u < 0.84) {
      const [x, y] = onSegs(rng, segs, 0.006);
      W.set(i, x, y, 0.02, ID.chamber, 0.82 + rng() * 0.16);
    } else if (u < 0.95) {
      const side = rng() < 0.5 ? -1 : 1;
      const d = -Math.log(1 - rng() * 0.98) * box.w * 0.09;
      const spread = 0.04 + d * 0.12;
      W.set(i, cx + side * (cw / 2 + d), cy + gauss(rng) * spread, gauss(rng) * 0.05, 0, 0.7 * Math.exp(-d * 0.8) + 0.05);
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
    case 1: return genLines(N, box);
    case 2: return genWheel(N, box);
    case 3: return genTracks(N, box);
    case 4: return genCases(N, box, 'grid');
    case 5: return genTech(N, box);
    case 6: return genChamber(N, box);
    default: return genDisk(N, box);
  }
}
