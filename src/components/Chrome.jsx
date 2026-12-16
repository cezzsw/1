// Інтерфейс-прилад: панель керування, телеметрія, кнопка проєкту з гістограмою, іконки, індикатори.
import { useEffect, useRef, useState } from 'react';
import { QUERY_KEYS, STUDIO } from '../content.js';
import { SceneIcons, QueryIcons, SoundIcon, FullIcon, CalmIcon, MenuIcon, CloseIcon } from './Icons.jsx';
import { QuantumText } from './text.jsx';

const pad = (n) => String(n).padStart(2, '0');
export const fmtInt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

function Switch({ label, on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" onClick={() => onChange(!on)}>
      <span>{label}</span>
      <span className={`switch-track ${on ? 'is-on' : ''}`} aria-hidden="true">
        <span className="switch-knob" />
      </span>
    </button>
  );
}

// 262 тис. / 1 млн / 10,2 млн
const fmtShort = (n, ui) => (n >= 1e6 ? `${(Math.round(n / 1e5) / 10).toString().replace('.', ',')} ${ui.mega}` : `${Math.round(n / 1000)} ${ui.kilo}`);

// Регулятор частинок: тягнеш — бачиш число; відпускаєш — поле перебудовується.
function ParticleDial({ ui, p }) {
  const { steps, side, rec, busy, onChange } = p;
  const at = Math.max(0, steps.indexOf(side));
  const [idx, setIdx] = useState(at);
  useEffect(() => setIdx(at), [at]);
  const want = steps[idx];
  const commit = () => {
    if (steps[idx] !== side) onChange(steps[idx]);
  };
  useEffect(() => {
    if (steps[idx] === side) return;
    const t = setTimeout(commit, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);
  const n = want * want;
  return (
    <section className="panel-sec">
      <h3 className="ph">
        {ui.dial} <span className={`ph-val ${busy ? 'is-busy' : ''}`}>{busy ? ui.rebuilding : fmtInt(n)}</span>
      </h3>
      <div className="range-labels mono">
        <span>{fmtShort(steps[0] * steps[0], ui)}</span>
        <span>{fmtShort(steps[steps.length - 1] * steps[steps.length - 1], ui)}</span>
      </div>
      <input
        type="range"
        min="0"
        max={steps.length - 1}
        step="1"
        value={idx}
        aria-label={ui.dial}
        aria-valuetext={fmtInt(n)}
        onChange={(e) => setIdx(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        className={`range ${want > rec ? 'is-heavy' : ''}`}
        style={{ '--v': idx / (steps.length - 1) }}
      />
      <p className={`dial-note mono ${want > rec ? 'is-heavy' : ''}`}>
        {want > rec ? ui.heavy : `${ui.recommended}: ${fmtInt(rec * rec)}`}
      </p>
    </section>
  );
}

export function Panel(props) {
  const { T, scene, go, reality, setReality, particles, labelsOn, setLabelsOn, linksOn, setLinksOn, query, setQuery, collapsed, setCollapsed, hint, onTouch, setTip, mobileOpen, setMobileOpen } = props;
  const ui = T.ui;
  return (
    <>
      <aside
        className={`panel ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`}
        data-ui
        data-scroll
        aria-label={ui.controls}
        onPointerDown={onTouch}
        onFocus={onTouch}
      >
        <div className="panel-head">
          <span className="mono panel-title">{STUDIO}</span>
          <button type="button" className="icon-btn panel-collapse" aria-label={ui.collapse} onClick={() => { setCollapsed(true); setMobileOpen(false); }}>
            <span className="desk-only" aria-hidden="true">‹</span>
            <span className="mob-only"><CloseIcon /></span>
          </button>
        </div>

        <section className="panel-sec">
          <h3 className="ph">{ui.reality}</h3>
          <div className="range-labels mono">
            <span>{ui.template}</span>
            <span>{ui.future}</span>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={reality}
            aria-label={`${ui.reality}: ${ui.template} — ${ui.future}`}
            onChange={(e) => setReality(Number(e.target.value))}
            className="range"
            style={{ '--v': reality }}
          />
        </section>

        {particles && particles.steps ? <ParticleDial ui={ui} p={particles} /> : null}

        <section className="panel-sec">
          <h3 className="ph">
            {ui.form} <span className="ph-val">{T.scenes[scene].name}</span>
          </h3>
          <div className="icon-grid" role="group" aria-label={ui.sceneNav}>
            {SceneIcons.map((Icon, i) => (
              <button
                key={i}
                type="button"
                className={`grid-btn ${scene === i && !query ? 'is-active' : ''}`}
                aria-label={`${pad(i + 1)} ${T.scenes[i].name}`}
                aria-current={scene === i ? 'true' : undefined}
                onClick={() => { go(i); setMobileOpen(false); }}
                onMouseEnter={() => setTip({ title: T.scenes[i].name, path: `${ui.form} / ${pad(i + 1)}` })}
                onMouseLeave={() => setTip(null)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <p className="insight">
            <QuantumText text={T.scenes[scene].insight} />
          </p>
        </section>

        <section className="panel-sec panel-switches">
          <Switch label={ui.labels} on={labelsOn} onChange={setLabelsOn} />
          <Switch label={ui.links} on={linksOn} onChange={setLinksOn} />
        </section>

        <section className="panel-sec">
          <h3 className="ph">
            {ui.queries} {query ? <span className="ph-val">{T.queries[query].q}</span> : null}
          </h3>
          <div className="icon-grid icon-grid--q">
            {QUERY_KEYS.map((k) => {
              const Icon = QueryIcons[k];
              return (
                <button
                  key={k}
                  type="button"
                  className={`grid-btn ${query === k ? 'is-active' : ''}`}
                  aria-label={T.queries[k].q}
                  aria-pressed={query === k}
                  onClick={() => { setQuery(query === k ? null : k); setMobileOpen(false); }}
                  onMouseEnter={() => setTip({ title: T.queries[k].q, path: `${ui.queries} / ${k.toUpperCase()}` })}
                  onMouseLeave={() => setTip(null)}
                >
                  <Icon />
                </button>
              );
            })}
          </div>
          <ul className="q-list">
            {QUERY_KEYS.map((k) => (
              <li key={k}>
                <button type="button" className={`q-item ${query === k ? 'is-active' : ''}`} onClick={() => { setQuery(query === k ? null : k); setMobileOpen(false); }}>
                  {T.queries[k].q}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>

      <button
        type="button"
        className={`panel-tab ${collapsed ? 'is-visible' : ''}`}
        data-ui
        aria-label={ui.expand}
        onClick={() => setCollapsed(false)}
      >
        ›
      </button>

      {hint && !collapsed ? (
        <div className="panel-hint" aria-hidden="true">
          <span className="hint-pulse" />
          {ui.hint}
        </div>
      ) : null}
    </>
  );
}

export function Telemetry({ T, scene, go, engineRef, N, query }) {
  const fpsRef = useRef(null);
  const xyRef = useRef(null);
  useEffect(() => {
    const id = setInterval(() => {
      const e = engineRef.current;
      if (fpsRef.current) fpsRef.current.textContent = e ? String(Math.round(e.fps)).padStart(2, '0') : '—';
      const m = e?.U?.uMouse.value;
      if (xyRef.current && e) {
        const [x, y] = e.projector.unproject(e.mouseScreen[0] * e.projector.W, (1 - e.mouseScreen[1]) * e.projector.H);
        const f = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3);
        xyRef.current.textContent = m && m.x < 900 ? `X ${f(x)}  Y ${f(y)}` : 'X —  Y —';
      }
    }, 250);
    return () => clearInterval(id);
  }, [engineRef]);
  const ui = T.ui;
  return (
    <div className="telemetry mono" data-ui aria-label="telemetry">
      <div className="tel-line">
        {ui.particles}: <b>{fmtInt(N)}</b>. {ui.still}: <b>0</b>.
      </div>
      <div className="tel-line tel-sub">
        FPS <span ref={fpsRef}>—</span> · {ui.scene} {pad(scene + 1)}/08{query ? ' · Q' : ''} · <span ref={xyRef}>X —  Y —</span>
      </div>
      <ol className="toc">
        {T.scenes.map((s, i) => (
          <li key={i}>
            <button type="button" className={`toc-item ${i === scene ? 'is-active' : ''}`} onClick={() => go(i)} tabIndex={-1}>
              <span>{pad(i + 1)}</span>
              <span>{s.name}</span>
              <span className="toc-bar" style={{ '--w': `${30 + ((i * 37) % 60)}%` }} />
            </button>
          </li>
        ))}
      </ol>
      <div className="tel-line tel-hint">{ui.holdHint}</div>
    </div>
  );
}

export function CtaHist({ T, go, energyRef }) {
  const canvas = useRef(null);
  useEffect(() => {
    const c = canvas.current;
    const ctx = c.getContext('2d');
    const bars = new Array(28).fill(0);
    let raf = 0, t = 0;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (now - t < 60) return;
      t = now;
      bars.shift();
      bars.push(Math.min(1, energyRef.current));
      energyRef.current *= 0.55;
      ctx.clearRect(0, 0, c.width, c.height);
      const w = c.width / bars.length;
      bars.forEach((b, i) => {
        const h = Math.max(1, b * (c.height - 2));
        ctx.fillStyle = b > 0.6 ? '#FF5A3C' : `rgba(255,255,255,${0.25 + b * 0.6})`;
        ctx.fillRect(i * w, c.height - h, Math.max(1, w - 1), h);
      });
      ctx.fillStyle = 'rgba(255,255,255,.3)';
      ctx.fillRect(0, c.height - 1, c.width, 1);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [energyRef]);
  return (
    <div className="cta-wrap" data-ui>
      <canvas ref={canvas} width="84" height="22" className="hist" aria-hidden="true" />
      <button type="button" className="cta" onClick={() => go(7)}>
        {T.ui.cta}
      </button>
    </div>
  );
}

export function TopIcons({ T, lang, setLang, soundOn, setSoundOn, calm, setCalm }) {
  const ui = T.ui;
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  return (
    <div className="top-icons" data-ui>
      <button type="button" className="icon-btn" aria-label={ui.sound} aria-pressed={soundOn} title={ui.sound} onClick={() => setSoundOn(!soundOn)}>
        <SoundIcon on={soundOn} />
      </button>
      <button type="button" className="icon-btn mono lang-btn" aria-label={ui.lang} title={ui.lang} onClick={() => setLang(lang === 'uk' ? 'en' : 'uk')}>
        {lang === 'uk' ? 'UA' : 'EN'}
      </button>
      <button type="button" className="icon-btn" aria-label={ui.fullscreen} title={ui.fullscreen} onClick={full}>
        <FullIcon />
      </button>
      <button type="button" className="icon-btn" aria-label={ui.calm} aria-pressed={calm} title={ui.calm} onClick={() => setCalm(!calm)}>
        <CalmIcon on={calm} />
      </button>
    </div>
  );
}

export function SceneDots({ T, scene, go }) {
  return (
    <nav className="dots" data-ui aria-label={T.ui.sceneNav}>
      {T.scenes.map((s, i) => (
        <button key={i} type="button" className={`dot ${i === scene ? 'is-active' : ''}`} aria-label={`${pad(i + 1)} ${s.name}`} aria-current={i === scene ? 'true' : undefined} onClick={() => go(i)} />
      ))}
    </nav>
  );
}

// «Далі →» на сценах 03–07: веде на наступну форму (на 01 і 02 — свої кнопки, 08 — остання).
export function NextButton({ T, scene, go, query }) {
  if (query || scene < 2 || scene > 6) return null;
  const n = scene + 1;
  return (
    <button type="button" className="next-btn mono" data-ui onClick={() => go(n)} aria-label={`${T.ui.next}: ${pad(n + 1)} ${T.scenes[n].name}`}>
      <span className="nb-label">{T.ui.next}</span> → <span className="nb-to">{pad(n + 1)} {T.scenes[n].name}</span>
    </button>
  );
}

export function MobileBar({ T, scene, go, openPanel }) {
  return (
    <div className="mobile-bar" data-ui>
      <button type="button" className="icon-btn mb-menu" aria-label={T.ui.controls} onClick={openPanel}>
        <MenuIcon />
      </button>
      <div className="mb-scenes" role="group" aria-label={T.ui.sceneNav}>
        {SceneIcons.map((Icon, i) => (
          <button key={i} type="button" className={`grid-btn ${scene === i ? 'is-active' : ''}`} aria-label={`${pad(i + 1)} ${T.scenes[i].name}`} onClick={() => go(i)}>
            <Icon />
          </button>
        ))}
      </div>
      <button type="button" className="cta cta--mob" onClick={() => go(7)}>
        {T.ui.cta}
      </button>
    </div>
  );
}
