// Рушій всесвіту: GPGPU-частинки (ping-pong FBO), морфінг форм через curl noise, лінії зв'язків, постобробка.
import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import gsap from 'gsap';
import { velocityShader, positionShader, pointsVertex, pointsFragment, linesVertex, linesFragment, axonVertex, axonFragment, bgVertex, bgFragment, deepVertex, deepFragment, finalShader } from './shaders.js';
import { generateTarget, wheelLayout, chamberLayout, anatomyLayout } from './shapes.js';
import { particleSide } from './support.js';

const AMBER = [1.0, 0.5, 0.2];

function hsv(h, s, v) {
  const f = (n) => {
    const k = (n + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

export class Engine {
  constructor({ canvas, mobile, projector, support, side, manual = false }) {
    this.canvas = canvas;
    this.mobile = mobile;
    this.projector = projector;
    this.support = support;
    // Еталон яскравості: попередня версія (262 144 / 65 536 частинок) — більше частинок = тонші й тьмяніші.
    this.nRef = mobile ? 65536 : 262144;
    this.size = side || particleSide(mobile, support);
    this.manual = manual;
    this.applySizeParams();
    this.cache = new Map();
    this.pending = new Map();
    this.reqId = 0;
    this.targetToken = 0;
    this.currentKey = null;
    this.box = null;
    this.running = false;
    this.calm = false;
    this.dirty = true;
    this.time = 0;
    this.rot = 0;
    this.zoom = 1;
    this.fps = 60;
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    this.chaos = { v: 0 };
    this.fx = { streak: 0, flash: 0, rainbow: 0, collapse: 0 };
    this.energyTarget = 0.45;
    this.realityTarget = 1;
    this.freezeTarget = 0;
    this.mouseTarget = new THREE.Vector3(999, 999, 0);
    this.mouseScreen = [0.5, 0.5];
    this.mouseStr = 0;
    this.hlTarget = new Float32Array(64);
    this.hlCur = new Float32Array(64);
    this.lensTarget = 1;
    this.listeners = new Set();
    this.frame = this.frame.bind(this);
    this.onVisibility = this.onVisibility.bind(this);
  }

  // Похідні від кількості частинок: розмір точки, кеш форм, скидання адаптивної якості.
  applySizeParams() {
    this.N = this.size * this.size;
    this.sizeK = Math.min(1.25, Math.max(0.8, Math.pow(this.nRef / this.N, 0.25)));
    // Кожна форма на мільйонах частинок — десятки МБ відеопам'яті: тримаємо менше.
    this.cacheMax = this.N > 5e6 ? 4 : this.N > 1.5e6 ? 8 : this.N > 600000 ? 10 : 16;
    this.quality = 0;
    this.drawFrac = 1;
    this.lowFps = 0;
    this.qualityWait = 4;
  }

  // GPGPU-поле: дві змінні (швидкість, позиція) з пінг-понгом. init — стартові позиції (або точка в центрі).
  buildField(init) {
    const S = this.size, N = this.N;
    const gpu = new GPUComputationRenderer(S, S, this.renderer);
    if (!this.support.float) gpu.setDataType(THREE.HalfFloatType);
    const pos0 = gpu.createTexture();
    const vel0 = gpu.createTexture();
    const pd = pos0.image.data;
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      if (init) {
        pd[o] = init[o] + (Math.random() - 0.5) * 0.5;
        pd[o + 1] = init[o + 1] + (Math.random() - 0.5) * 0.5;
        pd[o + 2] = init[o + 2];
        pd[o + 3] = 0.6;
      } else {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.03;
        pd[o] = Math.cos(a) * r;
        pd[o + 1] = Math.sin(a) * r;
        pd[o + 2] = 0;
        pd[o + 3] = 0.9;
      }
    }
    this.velVar = gpu.addVariable('textureVelocity', velocityShader, vel0);
    this.posVar = gpu.addVariable('texturePosition', positionShader, pos0);
    gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);
    gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);
    Object.assign(this.velVar.material.uniforms, this.U);
    Object.assign(this.posVar.material.uniforms, this.U);
    const err = gpu.init();
    if (err) throw new Error(err);
    this.gpu = gpu;
  }

  // Порядок малювання перемішаний: будь-яка частка точок — рівномірна вибірка (для адаптивної якості).
  makePointsGeometry() {
    const S = this.size, N = this.N;
    const order = new Uint32Array(N);
    for (let i = 0; i < N; i++) order[i] = i;
    for (let i = N - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    const ref = new Float32Array(N * 2);
    for (let k = 0; k < N; k++) {
      const i = order[k];
      ref[k * 2] = ((i % S) + 0.5) / S;
      ref[k * 2 + 1] = (Math.floor(i / S) + 0.5) / S;
    }
    const geo = new THREE.BufferGeometry();
    // Позиції беруться з текстури; атрибут — лише лічильник вершин (1 float замість 3 — мінус десятки МБ).
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N), 1));
    geo.setAttribute('ref', new THREE.BufferAttribute(ref, 2));
    return geo;
  }

  async init(progress = () => {}) {
    // Кадр або 60 мс — у фоновій вкладці rAF заморожується, завантаження не має зависати.
    const step = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 60); });
    this.worker = new Worker(new URL('./shapes.worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.onWorker(e.data);

    const dpr = Math.min(window.devicePixelRatio || 1, this.mobile ? 2 : 1.75);
    this.dpr = dpr;
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 1);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.02, 400);
    progress(0.5);
    await step();

    // --- GPGPU ---
    this.dpr0 = dpr;
    const empty = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
    empty.needsUpdate = true;
    this.hlTex = new THREE.DataTexture(new Float32Array(64 * 4), 64, 1, THREE.RGBAFormat, THREE.FloatType);
    this.hlTex.needsUpdate = true;
    const U = (this.U = {
      uTarget: { value: empty },
      uHL: { value: this.hlTex },
      uTime: { value: 0 },
      uDelta: { value: 0.016 },
      uChaos: { value: 0 },
      uCalm: { value: 0 },
      uFreeze: { value: 0 },
      uRot: { value: 0 },
      uBreath: { value: 0 },
      uEnergy: { value: 0.45 },
      uCollapse: { value: 0 },
      uBurst: { value: 0 },
      uReality: { value: 1 },
      uMouseStr: { value: 0 },
      uMouse: { value: new THREE.Vector3(999, 999, 0) },
      uWave: { value: new THREE.Vector4(0, 0, 0, -100) },
      uChamber: { value: new THREE.Vector2(0, 0) },
      uBox: { value: new THREE.Vector2(10, 6) },
      uSpin: { value: 0 },
    });
    this.buildField(null);
    progress(0.62);
    await step();

    // --- Фон і глибокий пил ---
    this.bgMat = new THREE.ShaderMaterial({
      vertexShader: bgVertex,
      fragmentShader: bgFragment,
      uniforms: {
        uTime: U.uTime, uReality: U.uReality,
        uChaos: { value: 0 }, uBoost: { value: 0 }, uAspect: { value: 1 }, uLite: { value: this.mobile ? 1 : 0 },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) }, uRes: { value: new THREE.Vector2(1, 1) },
      },
      depthTest: false,
      depthWrite: false,
    });
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bgMat);
    bg.frustumCulled = false;
    bg.renderOrder = -10;
    this.scene.add(bg);
    const DN = this.mobile ? 7000 : 30000;
    const dpos = new Float32Array(DN * 3), dseed = new Float32Array(DN * 4);
    for (let i = 0; i < DN; i++) {
      const z = -2 - Math.pow(Math.random(), 0.7) * 40;
      const half = (10 - z) * 0.32;
      dpos[i * 3] = (Math.random() - 0.5) * 60;
      dpos[i * 3 + 1] = (Math.random() - 0.5) * half * 2;
      dpos[i * 3 + 2] = z;
      for (let k = 0; k < 4; k++) dseed[i * 4 + k] = Math.random();
    }
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    dgeo.setAttribute('seed', new THREE.BufferAttribute(dseed, 4));
    this.deepMat = new THREE.ShaderMaterial({
      vertexShader: deepVertex,
      fragmentShader: deepFragment,
      uniforms: { uTime: U.uTime, uReality: U.uReality, uSize: { value: 2.2 * dpr }, uPar: { value: new THREE.Vector2(0, 0) } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.deep = new THREE.Points(dgeo, this.deepMat);
    this.deep.frustumCulled = false;
    this.deep.renderOrder = -5;
    this.scene.add(this.deep);

    // --- Точки ---
    const geo = this.makePointsGeometry();
    this.pointsMat = new THREE.ShaderMaterial({
      vertexShader: pointsVertex,
      fragmentShader: pointsFragment,
      uniforms: {
        uPos: { value: null },
        uVel: { value: null },
        uTarget: U.uTarget,
        uHL: U.uHL,
        uTime: U.uTime,
        uEnergy: U.uEnergy,
        uReality: U.uReality,
        uSize: { value: (this.mobile ? 2.3 : 1.7) * dpr * this.sizeK },
        uScale: { value: 10 },
        uRainbow: { value: 0 },
        uHLActive: { value: 0 },
        uOpacity: { value: 1 },
        uAlpha: { value: 0.3 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.pointsMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    // --- Лінії ---
    this.links = this.makeLineLayer(0.32, 1);
    this.accent = this.makeLineLayer(0, 0.4);
    this.linksVisible = false;
    this.axons = this.makeAxonLayer();
    this.axonSpin = null;
    this.axonPivot = 0;
    this.boost = { v: 0 };

    this.resize();
    progress(0.75);
    await this.getTexture('scene:0');
    progress(0.88);
    this.setTargetNow('scene:0');
    this.start();
    document.addEventListener('visibilitychange', this.onVisibility);
    await step();
    progress(0.94);
    // Важка постобробка — лише після першого кадру.
    await this.loadPost();
    progress(1);
  }

  async loadPost() {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { ShaderPass }] = await Promise.all([
      import('three/examples/jsm/postprocessing/EffectComposer.js'),
      import('three/examples/jsm/postprocessing/RenderPass.js'),
      import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
      import('three/examples/jsm/postprocessing/ShaderPass.js'),
    ]);
    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(this.mobile ? Math.min(this.dpr, 1.5) : this.dpr);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.mobile ? 0.55 : 0.62, 0.5, 0.32);
    composer.addPass(this.bloom);
    this.final = new ShaderPass(finalShader);
    composer.addPass(this.final);
    this.composer = composer;
    this.resize();
  }

  makeLineLayer(opacity, flow) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: linesVertex,
      fragmentShader: linesFragment,
      uniforms: { uOpacity: { value: 0 }, uGrow: { value: 1 }, uTime: this.U.uTime, uFlow: { value: flow } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const obj = new THREE.LineSegments(new THREE.BufferGeometry(), mat);
    obj.frustumCulled = false;
    obj.renderOrder = 2;
    this.scene.add(obj);
    return { obj, mat, base: opacity, target: 0 };
  }

  makeAxonLayer() {
    const mat = new THREE.ShaderMaterial({
      vertexShader: axonVertex,
      fragmentShader: axonFragment,
      uniforms: { uOpacity: { value: 0 }, uGrow: { value: 1 }, uTime: this.U.uTime, uReality: this.U.uReality, uBoost: { value: 0 } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const obj = new THREE.LineSegments(new THREE.BufferGeometry(), mat);
    obj.frustumCulled = false;
    obj.renderOrder = 1;
    this.scene.add(obj);
    return { obj, mat };
  }

  // Кожен аксон — дві нитки (основна й тонша поруч), з відстанню вздовж лінії для імпульсів.
  buildAxons(items, pivotX) {
    const pos = [], t = [], sArr = [], seed = [], col = [];
    let rs = 7;
    const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
    items.forEach((it) => {
      const P = it.pts;
      if (!P || P.length < 2) return;
      const h = it.heat ?? 0.7;
      const k = 0.25 + h * 0.55;
      const base = [(0.75 + 0.25 * h) * k, (0.3 + 0.52 * h) * k, (0.1 + 0.4 * h) * k];
      const sd = rnd();
      const S = [0];
      for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], (P[i][2] ?? 0) - (P[i - 1][2] ?? 0)));
      for (let strand = 0; strand < 2; strand++) {
        const off = strand * 0.008;
        const dim = strand ? 0.45 : 1;
        for (let i = 0; i < P.length - 1; i++) {
          for (const j of [i, i + 1]) {
            const a = P[Math.max(0, j - 1)], b = P[Math.min(P.length - 1, j + 1)];
            const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
            const bm = (it.b ? it.b[j] : 1) * dim;
            pos.push(P[j][0] - pivotX - (dy / l) * off, P[j][1] + (dx / l) * off, (P[j][2] ?? 0) + 0.01);
            t.push(j / (P.length - 1));
            sArr.push(S[j]);
            seed.push(sd);
            col.push(base[0] * bm, base[1] * bm, base[2] * bm);
          }
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('t', new THREE.Float32BufferAttribute(t, 1));
    g.setAttribute('s', new THREE.Float32BufferAttribute(sArr, 1));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.axons.obj.geometry.dispose();
    this.axons.obj.geometry = g;
  }

  // Аксони сцени: старі згасають, нові проростають від початку до кінця.
  setAxons(spec) {
    if (!this.renderer) return;
    const u = this.axons.mat.uniforms;
    const token = (this.axonToken = (this.axonToken || 0) + 1);
    gsap.killTweensOf(u.uGrow);
    gsap.to(u.uOpacity, {
      value: 0, duration: 0.25, overwrite: true,
      onComplete: () => {
        if (token !== this.axonToken) return;
        const items = spec?.items || [];
        this.axonSpin = spec?.spin || null;
        this.axonPivot = spec?.pivot || 0;
        this.buildAxons(items, this.axonSpin === 'brain' ? this.axonPivot : 0);
        this.applyAxonSpin();
        this.dirty = true;
        if (!items.length) return;
        u.uGrow.value = this.calm ? 1 : 0;
        if (!this.calm) gsap.to(u.uGrow, { value: 1, duration: 1.8, ease: 'power2.out', delay: 0.45 });
        gsap.to(u.uOpacity, { value: this.mobile ? 0.8 : 1, duration: this.calm ? 0 : 0.6, delay: this.calm ? 0 : 0.45 });
      },
    });
    this.dirty = true;
  }

  applyAxonSpin() {
    const o = this.axons.obj;
    const U = this.U;
    if (this.axonSpin === 'eye') {
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, U.uRot.value);
      o.scale.setScalar(1 + U.uBreath.value);
    } else if (this.axonSpin === 'brain') {
      o.position.set(this.axonPivot, 0, 0);
      o.rotation.set(0, U.uSpin.value, 0);
      o.scale.setScalar(1);
    } else {
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(1);
    }
  }

  buildLines(layer, polylines, colorFn) {
    const pos = [], t = [], col = [];
    polylines.forEach((pl, pi) => {
      // t0..t1 — частка спільного шляху (коріння росте від вузла безперервно); за замовчуванням 0..1.
      const t0 = pl.t0 ?? 0, t1 = pl.t1 ?? 1;
      for (let i = 0; i < pl.length - 1; i++) {
        const c0 = colorFn(pi, i / (pl.length - 1), polylines.length, pl);
        const c1 = colorFn(pi, (i + 1) / (pl.length - 1), polylines.length, pl);
        pos.push(pl[i][0], pl[i][1], 0.02, pl[i + 1][0], pl[i + 1][1], 0.02);
        t.push(t0 + (t1 - t0) * (i / (pl.length - 1)), t0 + (t1 - t0) * ((i + 1) / (pl.length - 1)));
        col.push(...c0, ...c1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('t', new THREE.Float32BufferAttribute(t, 1));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    layer.obj.geometry.dispose();
    layer.obj.geometry = g;
  }

  // Звичайні зв'язки сцени.
  setLinks(polylines) {
    if (!this.renderer) return;
    const layer = this.links;
    gsap.to(layer.mat.uniforms.uOpacity, {
      value: 0, duration: 0.25, overwrite: true,
      onComplete: () => {
        this.buildLines(layer, polylines, () => AMBER);
        layer.mat.uniforms.uGrow.value = 0;
        gsap.to(layer.mat.uniforms.uGrow, { value: 1, duration: this.calm ? 0 : 1.4, ease: 'power2.out', delay: this.calm ? 0 : 0.6 });
        gsap.to(layer.mat.uniforms.uOpacity, { value: this.linksVisible ? layer.base : 0, duration: 0.6 });
      },
    });
    this.dirty = true;
  }

  setLinksVisible(v) {
    this.linksVisible = v;
    if (!this.renderer) return;
    gsap.to(this.links.mat.uniforms.uOpacity, { value: v ? this.links.base : 0, duration: 0.5, overwrite: true });
    this.dirty = true;
  }

  // Акцентні лінії: веселкове віяло або світні нитки заплутаності.
  setAccent(polylines, mode = 'amber') {
    if (!this.renderer) return;
    const u = this.accent.mat.uniforms;
    if (!polylines || !polylines.length) {
      gsap.to(u.uOpacity, { value: 0, duration: 0.3, overwrite: true });
      this.dirty = true;
      return;
    }
    const color = (pi, t, n, pl) => {
      if (mode === 'rainbow') return hsv((pi / n) * 0.85, 0.9, 1.0);
      if (mode === 'roots') {
        // Від білого золота біля вузла — до міді й темного жару на кінчиках корінців.
        const d = pl.depth || 0;
        const k = (1.9 * (pl.dim || 1)) / (1 + d * 0.32);
        const g = Math.max(0, 1 - d * 0.2);
        return [1.0 * k, (0.5 + 0.4 * g) * k, (0.18 + 0.34 * g * g) * k];
      }
      return [1.0, 0.62 + t * 0.2, 0.3];
    };
    this.buildLines(this.accent, polylines, color);
    u.uGrow.value = this.calm ? 1 : 0;
    gsap.killTweensOf(u.uGrow);
    gsap.killTweensOf(u.uOpacity);
    u.uOpacity.value = mode === 'rainbow' ? 0.9 : mode === 'roots' ? 1 : 0.8;
    if (!this.calm) gsap.to(u.uGrow, { value: 1, duration: mode === 'roots' ? 1.3 : 0.7, ease: mode === 'roots' ? 'power2.out' : 'power3.out' });
    this.dirty = true;
  }

  // ---------- Цілі ----------
  onWorker({ id, key, data }) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    if (p.boxSig !== this.boxSig()) return p.reject(new Error('stale'));
    if (p.raw) return p.resolve(data);
    if (p.N !== this.N) return p.reject(new Error('stale'));
    const tex = new THREE.DataTexture(data, this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    // На великих полях копія в пам'яті JS не потрібна після завантаження у відеокарту.
    if (this.N > 1.5e6) tex.onUpdate = () => { tex.image.data = null; };
    this.cache.set(key, tex);
    // LRU: на мільйоні частинок кожна форма — 16 МБ відеопам'яті.
    while (this.cache.size > this.cacheMax) {
      const old = [...this.cache.keys()].find((k) => k !== this.currentKey && k !== this.wantedKey && k !== key);
      if (!old) break;
      this.cache.get(old).dispose();
      this.cache.delete(old);
    }
    p.resolve(tex);
  }

  boxSig() {
    return this.box ? `${this.box.w}x${this.box.h}` : '';
  }

  getTexture(key) {
    if (this.cache.has(key)) {
      const t = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, t);
      return Promise.resolve(t);
    }
    for (const p of this.pending.values()) if (!p.raw && p.key === key && p.N === this.N && p.boxSig === this.boxSig()) return p.promise;
    const id = ++this.reqId;
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    this.pending.set(id, { key, resolve, reject, promise, boxSig: this.boxSig(), N: this.N });
    this.worker.postMessage({ id, key, N: this.N, box: this.box, opt: { hour: new Date().getHours() } });
    return promise;
  }

  // Запікаємо решту форм у вільний час (новий виклик зупиняє попередній ланцюжок).
  prefetch(keys) {
    this.prefetchKeys = keys;
    const token = (this.prefetchToken = (this.prefetchToken || 0) + 1);
    let i = 0;
    const next = () => {
      if (i >= keys.length || token !== this.prefetchToken) return;
      this.getTexture(keys[i++]).then(next, next);
    };
    next();
  }

  // Форма для поля іншого розміру — сирі дані з воркера, без кешу.
  requestRaw(key, N) {
    const id = ++this.reqId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { key, resolve, reject, raw: true, boxSig: this.boxSig(), N });
      this.worker.postMessage({ id, key, N, box: this.box, opt: { hour: new Date().getHours() } });
    }).catch(() => null);
  }

  // Регулятор частинок: нове поле рахується у воркері, поки старе живе; підміна за один кадр,
  // і частинки «збираються» у поточну форму.
  async setParticleSide(side, manual = true) {
    if (!this.renderer) return this.N;
    side = Math.round(side);
    if (side === this.size) {
      this.manual = manual;
      return this.N;
    }
    const token = (this.rebuildToken = (this.rebuildToken || 0) + 1);
    const key = this.wantedKey || this.currentKey || 'scene:0';
    const data = await this.requestRaw(key, side * side);
    if (token !== this.rebuildToken || !data) return this.N;
    const oldGpu = this.gpu, oldVel = this.velVar, oldPos = this.posVar, oldGeo = this.points.geometry;
    this.prefetchToken = (this.prefetchToken || 0) + 1;
    this.cache.forEach((t) => t.dispose());
    this.cache.clear();
    for (const p of this.pending.values()) p.reject(new Error('stale'));
    this.pending.clear();
    this.size = side;
    this.manual = manual;
    this.applySizeParams();
    this.buildField(data);
    this.points.geometry = this.makePointsGeometry();
    oldGeo.dispose();
    oldGpu.dispose();
    oldVel.material.dispose();
    oldPos.material.dispose();
    const tex = new THREE.DataTexture(data, side, side, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    if (this.N > 1.5e6) tex.onUpdate = () => { tex.image.data = null; };
    this.cache.set(key, tex);
    this.U.uTarget.value = tex;
    this.currentKey = key;
    this.applyCenters(key);
    // Нова кількість — повна якість знову, адаптивність перевірить заново.
    this.dpr = this.dpr0;
    this.renderer.setPixelRatio(this.dpr);
    this.composer?.setPixelRatio(this.mobile ? Math.min(this.dpr, 1.5) : this.dpr);
    this.pointsMat.uniforms.uSize.value = (this.mobile ? 2.3 : 1.7) * this.dpr * this.sizeK;
    this.resize();
    gsap.killTweensOf(this.chaos);
    this.chaos.v = this.calm ? 0 : 0.55;
    if (!this.calm) gsap.to(this.chaos, { v: 0, duration: 1.4, ease: 'power2.out' });
    this.dirty = true;
    if (this.wantedKey && this.wantedKey !== key) this.setTarget(this.wantedKey, { soft: true });
    if (this.prefetchKeys) this.prefetch(this.prefetchKeys.filter((k) => k !== key));
    return this.N;
  }

  applyCenters(key) {
    if (key === 'scene:1') {
      const A = anatomyLayout(this.box);
      this.U.uChamber.value.set(A.B.x, A.B.y);
    } else if (key === 'scene:2') {
      const L = wheelLayout(this.box);
      this.U.uChamber.value.set(0, L.cy);
    } else if (key === 'scene:6') {
      const L = chamberLayout(this.box);
      this.U.uChamber.value.set(L.cx, L.cy);
    }
  }

  setTargetNow(key) {
    const tex = this.cache.get(key);
    if (!tex) return;
    this.U.uTarget.value = tex;
    this.currentKey = key;
    this.applyCenters(key);
    this.dirty = true;
  }

  async setTarget(key, { soft = false } = {}) {
    if (!this.renderer) return;
    const token = ++this.targetToken;
    this.wantedKey = key;
    const texP = this.getTexture(key);
    if (this.calm) {
      const tex = await texP.catch(() => null);
      if (token === this.targetToken && tex) this.setTargetNow(key);
      return;
    }
    const peak = soft ? 0.55 : 1;
    gsap.killTweensOf(this.chaos);
    const up = new Promise((r) => gsap.to(this.chaos, { v: peak, duration: soft ? 0.35 : 0.5, ease: 'power2.in', onComplete: r }));
    const [tex] = await Promise.all([texP.catch(() => null), up]);
    if (token !== this.targetToken) return;
    if (tex) this.setTargetNow(key);
    gsap.to(this.chaos, { v: 0, duration: soft ? 0.85 : 1.15, ease: 'power2.out' });
  }

  setBox(box) {
    const changed = !this.box || box.w !== this.box.w || box.h !== this.box.h;
    this.box = box;
    if (!this.U) return;
    this.U.uBox.value.set(box.w, box.h);
    if (changed && this.cache.size) {
      this.cache.forEach((t) => t.dispose());
      this.cache.clear();
      if (this.wantedKey || this.currentKey) this.setTarget(this.wantedKey || this.currentKey, { soft: true });
    }
  }

  // ---------- Взаємодія ----------
  setMouse(sx, sy, speed) {
    const [x, y] = this.projector.unproject(sx, sy);
    this.mouseTarget.set(x, y, 0);
    this.mouseScreen = [sx / this.projector.W, 1 - sy / this.projector.H];
    this.mouseStr = Math.min(1.4, this.mouseStr + speed * 0.004);
  }

  mouseLeave() {
    this.mouseTarget.set(999, 999, 0);
  }

  wave(sx, sy) {
    if (this.calm || !this.U) return;
    const [x, y] = this.projector.unproject(sx, sy);
    this.U.uWave.value.set(x, y, 0, this.time);
    // Клік «запалює» мережу: імпульси біжать швидше й яскравіше.
    gsap.killTweensOf(this.boost);
    this.boost.v = 1;
    gsap.to(this.boost, { v: 0, duration: 1.8, ease: 'power2.out' });
  }

  setHighlight(map) {
    this.hlTarget.fill(0);
    if (map) for (const k in map) this.hlTarget[Number(k)] = map[k];
    this.dirty = true;
  }

  setEnergy(v) {
    this.energyTarget = v;
    this.dirty = true;
  }

  setReality(v) {
    this.realityTarget = v;
    this.dirty = true;
  }

  setLens(v) {
    this.lensTarget = v;
  }

  setFreeze(on) {
    this.freezeTarget = on ? 1 : 0;
  }

  setCalm(on) {
    this.calm = on;
    if (this.U) this.U.uCalm.value = on ? 1 : 0;
    if (on) {
      gsap.killTweensOf(this.chaos);
      this.chaos.v = 0;
      this.zoom = 1;
      if (this.U) this.U.uSpin.value = 0;
      if (this.axons) {
        this.axons.mat.uniforms.uGrow.value = 1;
        this.applyAxonSpin();
      }
    }
    this.dirty = true;
  }

  // Камера пірнає в зіницю і виринає в новій сцені.
  dive(onMid) {
    if (this.calm || !this.renderer) return onMid();
    gsap.killTweensOf(this);
    gsap.to(this, {
      zoom: 0.035, duration: 0.95, ease: 'power3.in',
      onComplete: () => {
        onMid();
        this.zoom = 2.4;
        gsap.to(this, { zoom: 1, duration: 1.6, ease: 'power3.out' });
      },
    });
    gsap.fromTo(this.fx, { streak: 0 }, { streak: 1, duration: 0.95, ease: 'power2.in', yoyo: true, repeat: 1 });
  }

  // Великий вибух після відправки форми.
  bigBang() {
    if (!this.renderer) return;
    if (this.calm) {
      gsap.fromTo(this.fx, { flash: 0.5 }, { flash: 0, duration: 0.6 });
      this.dirty = true;
      return;
    }
    const tl = gsap.timeline();
    tl.to(this.fx, { collapse: 1, duration: 1.0, ease: 'power3.in' });
    tl.add(() => {
      this.fx.collapse = 0;
      this.U.uBurst.value = 1;
      this.fx.rainbow = 1;
      this.fx.flash = 0.7;
      this.fx.streak = 1;
    });
    tl.to(this.fx, { flash: 0, duration: 0.7, ease: 'power2.out' });
    tl.to(this.fx, { streak: 0, duration: 1.4, ease: 'power2.out' }, '<');
    tl.to(this.fx, { rainbow: 0, duration: 4.5, ease: 'power1.in' }, '<+0.6');
  }

  // Найближчі до курсора частинки (для «зупинки часу»). Точні позиції читаються з GPU один раз.
  nearParticles(sx, sy, count = 12) {
    if (!this.renderer) return [];
    const S = this.size;
    let src = null;
    let rows = null; // які рядки текстури прочитано (на великих полях — кілька смуг)
    if (this.support.float) {
      const rt = this.gpu.getCurrentRenderTarget(this.posVar);
      try {
        if (this.N <= 1.1e6) {
          src = new Float32Array(S * S * 4);
          this.renderer.readRenderTargetPixels(rt, 0, 0, S, S, src);
        } else {
          // Мільйони точок: читаємо 8 смуг по всій текстурі (~150 тис. частинок), а не все поле.
          const strips = 8, h = Math.max(1, Math.floor(150000 / (S * strips)));
          src = new Float32Array(S * S * 4);
          rows = [];
          const buf = new Float32Array(S * h * 4);
          for (let k = 0; k < strips; k++) {
            const y0 = Math.min(S - h, Math.floor(((k + 0.5) * S) / strips));
            this.renderer.readRenderTargetPixels(rt, 0, y0, S, h, buf);
            src.set(buf, y0 * S * 4);
            rows.push([y0, y0 + h]);
          }
        }
      } catch {
        src = null;
        rows = null;
      }
    }
    if (!src) src = this.U.uTarget.value.image.data;
    if (!src) return [];
    const v = new THREE.Vector3();
    const W = this.projector.W, H = this.projector.H;
    const best = [];
    const R2 = 220 * 220;
    const stride = rows ? 1 : Math.max(1, Math.round(this.N / 140000));
    const ranges = rows ? rows.map(([a, b]) => [a * S, b * S]) : [[0, this.N]];
    for (const [i0, i1] of ranges) for (let i = i0; i < i1; i += stride) {
      v.set(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]).project(this.camera);
      const px = ((v.x + 1) / 2) * W, py = ((1 - v.y) / 2) * H;
      const d = (px - sx) ** 2 + (py - sy) ** 2;
      if (d > R2 || d < 900) continue;
      if (best.length < count) best.push({ i, px, py, d });
      else {
        let w = 0;
        for (let k = 1; k < best.length; k++) if (best[k].d > best[w].d) w = k;
        if (d < best[w].d) best[w] = { i, px, py, d };
      }
    }
    return best;
  }

  // ---------- Цикл ----------
  resize() {
    if (!this.renderer) return;
    const p = this.projector;
    this.renderer.setSize(p.W, p.H, false);
    this.composer?.setSize(p.W, p.H);
    this.camera.aspect = p.W / p.H;
    this.camera.fov = p.fov;
    this.camera.updateProjectionMatrix();
    this.pointsMat.uniforms.uScale.value = p.z;
    // Щільність: скільки частинок припадає на піксель — щоб поле не «вигорало» на малих екранах.
    const density = (p.W * p.H) / this.nRef;
    const base = Math.min(0.42, Math.max(0.1, 0.05 * density)) * (this.mobile ? 0.7 : 1);
    // Та сама сумарна яскравість, що й на еталоні, + трохи більше світла для масштабу.
    const k = (this.nRef / (this.N * this.drawFrac)) / (this.sizeK * this.sizeK);
    this.pointsMat.uniforms.uAlpha.value = Math.min(0.42, base * k * 1.45);
    if (this.final) this.final.uniforms.uAspect.value = p.W / p.H;
    this.bgMat.uniforms.uAspect.value = p.W / p.H;
    this.bgMat.uniforms.uRes.value.set(p.W, p.H);
    this.dirty = true;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  onVisibility() {
    if (document.hidden) this.stop();
    else this.start();
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  frame(now) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(Math.max(raw, 0.001), 1 / 30);
    this.fpsAcc += raw;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.adaptQuality();
    }

    const U = this.U;
    const k = 1 - Math.exp(-dt * 6);
    let hlMax = 0, hlChanged = false;
    const hd = this.hlTex.image.data;
    for (let i = 0; i < 64; i++) {
      const nv = this.calm ? this.hlTarget[i] : this.hlCur[i] + (this.hlTarget[i] - this.hlCur[i]) * k;
      if (Math.abs(nv - this.hlCur[i]) > 1e-4) hlChanged = true;
      this.hlCur[i] = nv;
      hd[i * 4] = nv;
      hlMax = Math.max(hlMax, nv);
    }
    if (hlChanged) this.hlTex.needsUpdate = true;

    if (this.calm) {
      // Статичні кадри: перераховуємо лише коли щось змінилося.
      this.listeners.forEach((fn) => fn(this));
      const needs = this.dirty || hlChanged || Math.abs(U.uReality.value - this.realityTarget) > 1e-3 || Math.abs(U.uEnergy.value - this.energyTarget) > 1e-3;
      if (!needs) return;
      this.dirty = false;
      U.uReality.value = this.realityTarget;
      U.uEnergy.value = this.energyTarget;
      U.uChaos.value = 0;
      U.uFreeze.value = 0;
      U.uMouseStr.value = 0;
      U.uDelta.value = 0.016;
      this.pointsMat.uniforms.uHLActive.value = hlMax;
      this.renderFrame(0);
      return;
    }

    this.time += dt;
    U.uTime.value = this.time;
    U.uDelta.value = dt;
    U.uChaos.value = this.chaos.v;
    this.rot += dt * 0.035;
    U.uRot.value = this.rot;
    U.uBreath.value = Math.sin(this.time * 0.55) * 0.018;
    U.uSpin.value = Math.sin(this.time * 0.16) * 0.6;
    this.axons.mat.uniforms.uBoost.value = this.boost.v;
    const bu = this.bgMat.uniforms;
    bu.uChaos.value = this.chaos.v;
    bu.uBoost.value = this.boost.v;
    const ms = this.mouseScreen;
    bu.uMouse.value.x += (ms[0] - bu.uMouse.value.x) * (1 - Math.exp(-dt * 4));
    bu.uMouse.value.y += (ms[1] - bu.uMouse.value.y) * (1 - Math.exp(-dt * 4));
    this.deepMat.uniforms.uPar.value.set((bu.uMouse.value.x - 0.5) * -1, (bu.uMouse.value.y - 0.5) * -0.6);
    this.applyAxonSpin();
    U.uEnergy.value += (this.energyTarget - U.uEnergy.value) * (1 - Math.exp(-dt * 3));
    U.uReality.value += (this.realityTarget - U.uReality.value) * (1 - Math.exp(-dt * 5));
    U.uFreeze.value += (this.freezeTarget - U.uFreeze.value) * (1 - Math.exp(-dt * 12));
    U.uCollapse.value = this.fx.collapse;
    U.uMouse.value.lerp(this.mouseTarget, 1 - Math.exp(-dt * 10));
    this.mouseStr *= Math.exp(-dt * 1.6);
    U.uMouseStr.value = 0.35 + this.mouseStr;
    this.pointsMat.uniforms.uHLActive.value = hlMax;
    this.pointsMat.uniforms.uRainbow.value = this.fx.rainbow;

    this.renderFrame(dt);
    U.uBurst.value = 0;
    this.listeners.forEach((fn) => fn(this));
  }

  renderFrame(dt) {
    const p = this.projector;
    this.gpu.compute();
    this.pointsMat.uniforms.uPos.value = this.gpu.getCurrentRenderTarget(this.posVar).texture;
    this.pointsMat.uniforms.uVel.value = this.gpu.getCurrentRenderTarget(this.velVar).texture;
    this.camera.position.set(p.camX, p.camY, p.z * this.zoom);
    if (this.final) {
      const f = this.final.uniforms;
      f.uTime.value = this.time;
      f.uStreak.value = Math.min(1, Math.max(this.chaos.v * 0.85, this.fx.streak));
      f.uMouse.value = this.mouseScreen;
      f.uLens.value += (this.lensTarget - f.uLens.value) * Math.min(1, dt * 4 + (this.calm ? 1 : 0));
      f.uFlash.value = this.fx.flash;
      f.uGrain.value = this.calm ? 0.03 : 0.055;
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  // Якщо стабільно < 40 FPS — крок за кроком знижуємо роздільність, потім кількість точок, що малюються.
  adaptQuality() {
    if (this.calm || document.hidden) return;
    if (this.qualityWait > 0) { this.qualityWait -= 0.5; return; }
    this.lowFps = this.fps < 40 ? this.lowFps + 1 : 0;
    // Вибір користувача не «з'їдаємо»: вручну — лише роздільність, без прорідження точок.
    if (this.lowFps < 6 || this.quality >= (this.manual ? 2 : 4)) return;
    this.lowFps = 0;
    this.qualityWait = 3;
    this.quality++;
    if (this.quality <= 2) {
      this.dpr = this.quality === 1 ? Math.max(1, this.dpr * 0.75) : 1;
      this.renderer.setPixelRatio(this.dpr);
      this.composer?.setPixelRatio(Math.min(this.dpr, 1.25));
      this.pointsMat.uniforms.uSize.value = (this.mobile ? 2.3 : 1.7) * this.dpr * this.sizeK;
    } else {
      this.drawFrac = this.quality === 3 ? 0.6 : 0.38;
      this.points.geometry.setDrawRange(0, Math.floor(this.N * this.drawFrac));
    }
    this.resize();
  }

  dispose() {
    this.stop();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.worker?.terminate();
    this.cache.forEach((t) => t.dispose());
    this.gpu?.dispose?.();
    this.renderer?.dispose();
  }
}

export { generateTarget };
