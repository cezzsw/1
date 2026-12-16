import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONTENT, SCENE_KEYS, CASES, TECHS, STUDIO } from './content.js';
import { Projector, getBox, getLayout, hitTest, sceneLinks, sceneAxons, serviceAccent, rootLines, entangledLines, ID } from './engine/shapes.js';
import { webglSupport, isMobileDevice, initialParticles, saveParticles, particleSide, PARTICLE_STEPS } from './engine/support.js';
import { Hud } from './components/Hud.jsx';
import { sound } from './engine/audio.js';
import { quantum } from './components/text.jsx';
import { Panel, Telemetry, CtaHist, TopIcons, SceneDots, NextButton, MobileBar } from './components/Chrome.jsx';
import { Scenes } from './components/Scenes.jsx';
import { DetailPanel, Tooltip, Loader, TemplateOverlay, FreezeLayer, QueryAnswer } from './components/Overlays.jsx';
import { FallbackCanvas } from './components/Fallback.jsx';

const pad = (n) => String(n).padStart(2, '0');
const inset = (mobile, collapsed) => (mobile ? { left: 12, right: 12, top: 84, bottom: 150 } : { left: collapsed ? 70 : 290, right: 70, top: 86, bottom: 96 });
const N_DESKTOP = 1024 * 1024;
const N_MOBILE = 256 * 256;

export default function App() {
  const [lang, setLang] = useState('uk');
  const T = CONTENT[lang];
  const [scene, setScene] = useState(0);
  const [query, setQuery] = useState(null);
  const [caseMode, setCaseMode] = useState('grid');
  const [labelsOn, setLabelsOn] = useState(true);
  const [linksOn, setLinksOn] = useState(false);
  const [reality, setReality] = useState(1);
  const [calm, setCalm] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [hover, setHover] = useState(-1);
  const [tipOverride, setTipOverride] = useState(null);
  const [tier, setTier] = useState(-1);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState('pending');
  const [engineReady, setEngineReady] = useState(false);
  const [hint, setHint] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [box, setBox] = useState(() => ({ w: 10, h: 6, wide: true }));
  const [vp, setVp] = useState({ W: 1440, H: 900 });
  const [frozen, setFrozen] = useState(null);
  const [manifestoIdx, setManifestoIdx] = useState(0);
  const [prefill, setPrefill] = useState('');
  const [mounted, setMounted] = useState(false);

  const projector = useMemo(() => new Projector(), []);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const tipRef = useRef(null);
  const energyRef = useRef(0);
  const lockRef = useRef(0);
  const prevSceneRef = useRef(0);
  const [engineN, setEngineN] = useState(0);
  // Регулятор частинок: кроки, поточне значення, рекомендоване для пристрою, чи йде перебудова.
  const [pDial, setPDial] = useState(null);
  const pReq = useRef(0);
  const mobDev = useRef(false);
  const N = engineN || (mobile ? N_MOBILE : N_DESKTOP);

  const layouts = useMemo(() => [0, 1, 2, 3, 4, 5, 6].map((i) => getLayout(i, box, caseMode)), [box, caseMode]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const project = useCallback((x, y) => projector.project(x, y), [projector, vp, box, collapsed]);

  const live = useRef({});
  live.current = { scene, query, layouts, calm, reality, hover, detail, mobile };

  // ---------- Навігація ----------
  const go = useCallback((i, opts = {}) => {
    const L = live.current;
    i = Math.max(0, Math.min(7, i));
    const now = performance.now();
    if (i === L.scene && !L.query) return;
    if (!opts.force && now < lockRef.current) return;
    lockRef.current = now + (L.calm ? 350 : 1350);
    setQuery(null);
    setDetail(null);
    setHover(-1);
    setTipOverride(null);
    setTier(-1);
    if (opts.push !== false) {
      try {
        history.pushState({ s: i }, '', `#${SCENE_KEYS[i]}`);
      } catch {
        /* file:// */
      }
    }
    sound.breath(1.5);
    const eng = engineRef.current;
    if (opts.dive && eng && !L.calm) eng.dive(() => setScene(i));
    else setScene(i);
  }, []);

  const openDetail = useCallback((type, index) => {
    setDetail({ type, index });
    sound.click();
  }, []);

  const setHoverItem = useCallback((k) => {
    setHover((prev) => {
      if (prev !== k && k >= 0) sound.click();
      return k;
    });
  }, []);

  const onDive = useCallback(() => go(1, { dive: true }), [go]);

  // ---------- Старт: хеш, налаштування, рушій ----------
  useEffect(() => {
    setMounted(true);
    const idx = SCENE_KEYS.indexOf(location.hash.slice(1));
    if (idx > 0) setScene(idx);
    const savedLang = localStorage.getItem('qs-lang');
    if (savedLang === 'en' || savedLang === 'uk') setLang(savedLang);
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (rm.matches) setCalm(true);
    const onRm = (e) => setCalm(e.matches);
    rm.addEventListener?.('change', onRm);
    if (!localStorage.getItem('qs-seen')) {
      setHint(true);
      setTimeout(() => setHint(false), 16000);
    }
    quantum.fine = window.matchMedia('(pointer: fine)').matches;
    const onPop = () => {
      const i = SCENE_KEYS.indexOf(location.hash.slice(1));
      go(i >= 0 ? i : 0, { push: false, force: true });
    };
    window.addEventListener('popstate', onPop);
    return () => {
      rm.removeEventListener?.('change', onRm);
      window.removeEventListener('popstate', onPop);
    };
  }, [go]);

  useEffect(() => {
    let disposed = false;
    const support = webglSupport();
    const mob = isMobileDevice();
    const box0 = getBox(window.innerWidth, window.innerHeight);
    if (!support) {
      setMode('fallback');
      (document.fonts?.ready || Promise.resolve()).then(() => {
        setProgress(1);
        setTimeout(() => setLoaded(true), 300);
      });
      return;
    }
    (async () => {
      setProgress(0.04);
      await (document.fonts?.ready || Promise.resolve());
      setProgress(0.18);
      const { Engine } = await import('./engine/Engine.js');
      if (disposed) return;
      setProgress(0.38);
      mobDev.current = mob;
      const start = initialParticles(mob, support);
      const steps = mob ? PARTICLE_STEPS.mobile : PARTICLE_STEPS.desktop;
      // Рекомендоване — найбільший крок, що не перевищує можливості пристрою.
      const rec = particleSide(mob, support);
      const recStep = steps.filter((s) => s <= rec).pop() || steps[0];
      setEngineN(start.side * start.side);
      const eng = new Engine({ canvas: canvasRef.current, mobile: mob, projector, support, side: start.side, manual: start.manual });
      eng.box = box0;
      await eng.init((p) => !disposed && setProgress(0.38 + p * 0.62));
      if (disposed) return eng.dispose();
      eng.setBox(box0);
      engineRef.current = eng;
      setMode('webgl');
      setEngineN(eng.N);
      setPDial({ steps, side: eng.size, rec: recStep, busy: false });
      setEngineReady(true);
      setTimeout(() => setLoaded(true), 450);
      const rest = SCENE_KEYS.map((_, i) => `scene:${i}`).concat(['q:price', 'q:time', 'q:mobile', 'q:seo', 'q:support', 'cases:industry', 'cases:year', 'cases:type']);
      const idle = window.requestIdleCallback || ((f) => setTimeout(f, 600));
      idle(() => eng.prefetch(rest));
    })().catch((err) => {
      console.error(err);
      if (!disposed) {
        setMode('fallback');
        setProgress(1);
        setLoaded(true);
      }
    });
    return () => {
      disposed = true;
      engineRef.current?.dispose();
      engineRef.current = null;
      setEngineReady(false);
    };
  }, [projector]);

  const changeParticles = useCallback(async (side) => {
    const eng = engineRef.current;
    if (!eng) return;
    const req = ++pReq.current;
    setPDial((d) => d && { ...d, side, busy: true });
    saveParticles(mobDev.current, side);
    const n = await eng.setParticleSide(side, true);
    if (req !== pReq.current) return;
    setEngineN(n);
    setPDial((d) => d && { ...d, side: eng.size, busy: false });
  }, []);
  const particlesProp = useMemo(() => (pDial ? { ...pDial, onChange: changeParticles } : null), [pDial, changeParticles]);

  // ---------- Розміри ----------
  useEffect(() => {
    const onResize = () => {
      const W = window.innerWidth, H = window.innerHeight;
      const mob = W < 768;
      const b = getBox(W, H);
      projector.update(W, H, b, inset(mob, collapsed));
      setMobile(mob);
      setBox((prev) => (prev.w === b.w && prev.h === b.h ? prev : b));
      setVp({ W, H });
      const eng = engineRef.current;
      if (eng) {
        eng.setBox(b);
        eng.resize();
      }
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [collapsed, projector, engineReady]);

  // ---------- Синхронізація з рушієм ----------
  const targetKey = query ? `q:${query}` : scene === 4 && caseMode !== 'grid' ? `cases:${caseMode}` : `scene:${scene}`;
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const soft = prevSceneRef.current === scene;
    prevSceneRef.current = scene;
    eng.setTarget(targetKey, { soft });
  }, [targetKey, engineReady, scene]);

  useEffect(() => {
    engineRef.current?.setLinks(query ? [] : sceneLinks(scene, box, caseMode));
  }, [scene, box, caseMode, query, engineReady]);

  // Світні аксони з імпульсами — завжди видимі (не залежать від перемикача «Зв'язки»).
  useEffect(() => {
    engineRef.current?.setAxons(query ? null : sceneAxons(scene, box, caseMode));
  }, [scene, box, caseMode, query, engineReady]);

  useEffect(() => {
    engineRef.current?.setLinksVisible(linksOn);
  }, [linksOn, engineReady]);

  const highlight = useMemo(() => {
    if (scene === 6 && tier >= 0 && !query) return { [ID.tier + tier]: 1 };
    if (hover < 0 || query) return null;
    if (scene === 2) return { [ID.service + hover]: 1 };
    if (scene === 3) return { [ID.stage + hover]: 1 };
    if (scene === 4) {
      const m = { [ID.cell + hover]: 1 };
      CASES.forEach((c, i) => {
        if (i !== hover && c.type === CASES[hover].type) m[ID.cell + i] = 0.6;
      });
      return m;
    }
    if (scene === 5) {
      const r = Math.floor(hover / TECHS.length), c = hover % TECHS.length;
      return r === c ? { [ID.tech + r]: 1 } : { [ID.tech + r]: 1, [ID.tech + c]: 0.6 };
    }
    return null;
  }, [hover, scene, query, tier]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setHighlight(highlight);
    if (hover >= 0 && !query && scene === 2) eng.setAccent(serviceAccent(box, hover), 'amber');
    else if (hover >= 0 && !query && scene === 3) eng.setAccent(rootLines(layouts[3], hover), 'roots');
    else if (hover >= 0 && !query && scene === 4) eng.setAccent(entangledLines(layouts[4], hover), 'amber');
    else eng.setAccent(null);
  }, [highlight, hover, scene, query, layouts, box, engineReady]);

  useEffect(() => {
    engineRef.current?.setEnergy(tier < 0 ? 0.4 : [0.08, 0.5, 1][tier]);
  }, [tier, engineReady]);

  useEffect(() => {
    engineRef.current?.setLens(scene === 0 && !query ? 1 : 0.3);
  }, [scene, query, engineReady]);

  useEffect(() => {
    engineRef.current?.setReality(reality);
  }, [reality, engineReady]);

  useEffect(() => {
    quantum.calm = calm;
    engineRef.current?.setCalm(calm);
  }, [calm, engineReady]);

  useEffect(() => {
    sound.setOn(soundOn);
  }, [soundOn]);

  useEffect(() => {
    document.documentElement.lang = lang === 'uk' ? 'uk' : 'en';
    document.title = T.meta.title;
    if (mounted) localStorage.setItem('qs-lang', lang);
  }, [lang, T, mounted]);

  // ---------- Вказівник: спостерігач, хвиля, зупинка часу, свайпи ----------
  useEffect(() => {
    let down = null;
    let holdTimer = 0;
    let frozenNow = false;
    let last = { x: 0, y: 0, t: 0 };
    const isUI = (t) => !!(t && t.closest && t.closest('[data-ui], .detail, .panel, input, textarea, button, a, label, .template.is-visible'));
    const hitAt = (x, y) => {
      const L = live.current;
      if (L.query || L.reality < 0.5 || ![2, 3, 4, 5].includes(L.scene)) return -1;
      const [wx, wy] = projector.unproject(x, y);
      return hitTest(L.scene, L.layouts[L.scene], wx, wy);
    };
    const move = (e) => {
      const x = e.clientX, y = e.clientY, now = performance.now();
      const dt = Math.max(1, now - last.t);
      const sp = (Math.hypot(x - last.x, y - last.y) / dt) * 16;
      last = { x, y, t: now };
      quantum.pointer.x = x;
      quantum.pointer.y = y;
      energyRef.current = Math.min(1.2, energyRef.current + sp / 70);
      if (tipRef.current) tipRef.current.style.transform = `translate(${Math.min(x + 14, window.innerWidth - 260)}px, ${y + 18}px)`;
      engineRef.current?.setMouse(x, y, sp);
      if (down && Math.hypot(x - down.x, y - down.y) > 10) {
        down.moved = true;
        if (!frozenNow) clearTimeout(holdTimer);
      }
      if (e.pointerType === 'touch' || isUI(e.target)) return;
      const k = hitAt(x, y);
      if (k !== live.current.hover) setHoverItem(k);
    };
    const pdown = (e) => {
      if (isUI(e.target) || e.button > 0) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, type: e.pointerType };
      holdTimer = setTimeout(() => {
        if (!down || down.moved) return;
        frozenNow = true;
        const eng = engineRef.current;
        eng?.setFreeze(true);
        setFrozen(eng ? eng.nearParticles(down.x, down.y, live.current.mobile ? 8 : 14) : []);
      }, 320);
    };
    const release = () => {
      clearTimeout(holdTimer);
      if (frozenNow) {
        frozenNow = false;
        engineRef.current?.setFreeze(false);
        setFrozen(null);
        down = null;
        return true;
      }
      return false;
    };
    const pup = (e) => {
      const d = down;
      if (release() || !d) return;
      down = null;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      const dur = performance.now() - d.t;
      if (d.type !== 'mouse' && dur < 800 && Math.max(Math.abs(dx), Math.abs(dy)) > 50) {
        const dir = Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? 1 : -1) : dx < 0 ? 1 : -1;
        goRef.current(live.current.scene + dir);
        return;
      }
      if (d.moved) return;
      const L = live.current;
      const k = hitAt(e.clientX, e.clientY);
      if (k >= 0 && L.scene >= 2 && L.scene <= 4) {
        openDetail(L.scene === 2 ? 'service' : L.scene === 3 ? 'stage' : 'case', k);
        return;
      }
      if (k >= 0 && L.scene === 5) setHoverItem(k);
      engineRef.current?.wave(e.clientX, e.clientY);
    };
    const cancel = () => {
      release();
      down = null;
    };
    const leave = (e) => {
      if (!e.relatedTarget) engineRef.current?.mouseLeave();
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', pdown);
    window.addEventListener('pointerup', pup);
    window.addEventListener('pointercancel', cancel);
    document.addEventListener('pointerout', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', pdown);
      window.removeEventListener('pointerup', pup);
      window.removeEventListener('pointercancel', cancel);
      document.removeEventListener('pointerout', leave);
    };
  }, [projector, openDetail, setHoverItem]);

  const goRef = useRef(go);
  goRef.current = go;

  // ---------- Коліщатко і клавіатура: рівно одна сцена за рух ----------
  useEffect(() => {
    let armed = true, acc = 0, lastWheel = 0;
    const wheel = (e) => {
      if (e.target.closest?.('[data-scroll]') || e.ctrlKey) return;
      e.preventDefault();
      const now = performance.now();
      const gap = now - lastWheel;
      lastWheel = now;
      if (gap > 220) acc = 0;
      if (!armed) {
        if (gap > 200 && now > lockRef.current) armed = true;
        else return;
      }
      acc += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(acc) > 24) {
        const L = live.current;
        if (L.detail || L.reality < 0.5) return;
        goRef.current(L.scene + Math.sign(acc));
        armed = false;
        acc = 0;
      }
    };
    const key = (e) => {
      const t = e.target;
      if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const L = live.current;
      if (e.key === 'Escape') {
        if (L.detail) setDetail(null);
        else if (L.query) setQuery(null);
        setMobileOpen(false);
        return;
      }
      if (/^[1-8]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        goRef.current(Number(e.key) - 1);
        return;
      }
      if (['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)) {
        e.preventDefault();
        goRef.current(L.scene + 1);
      } else if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) {
        e.preventDefault();
        goRef.current(L.scene - 1);
      }
    };
    window.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
    };
  }, []);

  // ---------- Підказка ----------
  const tip = useMemo(() => {
    if (tipOverride) return tipOverride;
    if (hover < 0 || query) return null;
    const s = T.scenes[scene];
    if (scene === 2) return { title: s.items[hover].name, path: `${s.name} / ${s.items[hover].name} / ${s.items[hover].term}` };
    if (scene === 3) return { title: s.items[hover].name, path: `${s.name} / ${pad(hover + 1)} / ${s.items[hover].nodes.join(' · ')}` };
    if (scene === 4) {
      const c = CASES[hover];
      return { title: `[${T.ui.project} ${pad(hover + 1)}] · ${T.scenes[2].items[c.type].name}`, path: `${s.name} / ${s.industries[c.industry]} / ${s.years[c.year]}` };
    }
    if (scene === 5) {
      const r = Math.floor(hover / TECHS.length), c = hover % TECHS.length;
      return { title: r === c ? TECHS[r] : `${TECHS[r]} × ${TECHS[c]}`, path: `${s.name} / ${pad(r + 1)}×${pad(c + 1)}` };
    }
    return null;
  }, [tipOverride, hover, query, scene, T]);

  const touchPanel = useCallback(() => {
    if (hint) {
      setHint(false);
      localStorage.setItem('qs-seen', '1');
    }
  }, [hint]);

  const chooseTier = useCallback(
    (k) => {
      const t = T.scenes[6].tiers[k];
      setPrefill(`${t.name} — ${t.kind}`);
      go(7, { force: true });
    },
    [T, go]
  );

  const onLaunched = useCallback(() => {
    engineRef.current?.bigBang();
    sound.bang();
  }, []);

  const selectQuery = useCallback((q) => {
    setQuery(q);
    setDetail(null);
    setHover(-1);
    sound.breath(1.2);
  }, []);

  const rootClass = [
    'app',
    mounted ? 'is-mounted' : '',
    loaded ? 'is-loaded' : 'is-loading',
    reality < 0.5 ? 'is-template' : '',
    calm ? 'is-calm' : '',
    mobile ? 'is-mobile' : '',
    collapsed ? 'is-collapsed' : '',
    hover >= 0 ? 'is-hovering' : '',
    detail ? 'has-detail' : '',
    query ? 'has-query' : '',
  ].join(' ');

  return (
    <div className={rootClass}>
      {mode === 'fallback' ? (
        <FallbackCanvas targetKey={targetKey} box={box} projector={projector} vp={vp} highlight={highlight} />
      ) : (
        <canvas ref={canvasRef} className="stage-canvas" aria-hidden="true" />
      )}

      {mounted && mode !== 'fallback' ? <Hud projector={projector} N={N} sceneName={T.scenes[scene].name} idx={scene} /> : null}
      <div className="frame" aria-hidden="true" />
      <header className="frame-bar">
        <span className="traffic" aria-hidden="true">
          <i /> <i /> <i />
        </span>
        <h1 className="frame-title mono">
          {STUDIO} <span>— {T.ui.tagline}</span>
        </h1>
      </header>

      <main className="stage">
        <Scenes
          T={T}
          scene={scene}
          query={query}
          layouts={layouts}
          go={go}
          onDive={onDive}
          box={box}
          project={project}
          ppu={projector.ppu}
          engineRef={engineRef}
          mobile={mobile}
          labelsOn={labelsOn}
          hover={hover}
          setHover={setHoverItem}
          openDetail={openDetail}
          caseMode={caseMode}
          setCaseMode={setCaseMode}
          manifestoIdx={manifestoIdx}
          setManifestoIdx={setManifestoIdx}
          tier={tier}
          setTier={setTier}
          chooseTier={chooseTier}
          prefill={prefill}
          onLaunched={onLaunched}
        />
        <QueryAnswer T={T} query={query} close={() => setQuery(null)} />
      </main>

      <Panel
        T={T}
        scene={scene}
        go={go}
        reality={reality}
        setReality={setReality}
        labelsOn={labelsOn}
        setLabelsOn={setLabelsOn}
        linksOn={linksOn}
        setLinksOn={setLinksOn}
        query={query}
        setQuery={selectQuery}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        hint={hint && loaded}
        onTouch={touchPanel}
        setTip={setTipOverride}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        particles={particlesProp}
      />
      <Telemetry T={T} scene={scene} go={go} engineRef={engineRef} N={mode === 'fallback' ? 0 : N} query={query} />
      <CtaHist T={T} go={go} energyRef={energyRef} />
      <TopIcons T={T} lang={lang} setLang={setLang} soundOn={soundOn} setSoundOn={setSoundOn} calm={calm} setCalm={setCalm} />
      <SceneDots T={T} scene={scene} go={go} />
      <NextButton T={T} scene={scene} go={go} query={query} />
      <MobileBar T={T} scene={scene} go={go} openPanel={() => { setMobileOpen(true); touchPanel(); }} />
      {mode === 'fallback' && loaded ? <p className="fallback-note mono">{T.ui.noWebgl}</p> : null}

      <DetailPanel T={T} detail={detail} close={() => setDetail(null)} go={go} openDetail={openDetail} />
      <TemplateOverlay T={T} reality={reality} />
      <FreezeLayer T={T} items={frozen} />
      <Tooltip ref={tipRef} tip={tip} />
      <Loader T={T} progress={progress} done={loaded} N={N} transparent={progress > 0.75} />
    </div>
  );
}
