// Вісім сцен: справжній HTML поверх полотна (заголовки, «думки», підписи-виноски, тарифи, форма).
import { useEffect, useMemo, useRef, useState } from 'react';
import { SCENE_KEYS, CASES, TECHS, FORM_ENDPOINT } from '../content.js';
import { DecodeText, QuantumText } from './text.jsx';
import { eyeLayout } from '../engine/shapes.js';
import { sound } from '../engine/audio.js';

export const pad = (n) => String(n).padStart(2, '0');

function Scene({ i, active, T, className = '', children }) {
  return (
    <section
      id={SCENE_KEYS[i]}
      className={`scene scene--${SCENE_KEYS[i]} ${active ? 'is-active' : ''} ${className}`}
      data-active={active ? 'true' : 'false'}
      aria-labelledby={`h-${SCENE_KEYS[i]}`}
      aria-hidden={active ? undefined : 'true'}
      inert={!active}
    >
      <header className="scene-head mono">
        <span>{pad(i + 1)} / 08</span>
        <h2 id={`h-${SCENE_KEYS[i]}`}>{T.scenes[i].name}</h2>
      </header>
      {children}
    </section>
  );
}

// Підпис кластера: дрібний текст на кінці тонкої лінії-виноски.
function Callout({ pos, side = 'right', text, sub, onEnter, onLeave, onClick, active, interactive = true, className = '', path }) {
  const Tag = interactive ? 'button' : 'div';
  const props = interactive
    ? {
        type: 'button',
        onMouseEnter: onEnter,
        onMouseLeave: onLeave,
        onFocus: onEnter,
        onBlur: onLeave,
        onClick,
        'data-ui': true,
        'aria-describedby': undefined,
      }
    : { 'aria-hidden': 'true' };
  return (
    <Tag className={`callout callout--${side} ${active ? 'is-active' : ''} ${className}`} style={{ left: pos[0], top: pos[1] }} {...props}>
      <span className="callout-dot" />
      <svg className="callout-line" width="44" height="20" viewBox="0 0 44 20" aria-hidden="true">
        <path d="M0 20 L14 6 L44 6" fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="callout-text">
        <span className="callout-title">{text}</span>
        {sub ? <span className="callout-sub">{sub}</span> : null}
        {path ? <span className="sr-only">{path}</span> : null}
      </span>
    </Tag>
  );
}

function HourRing({ box, project, engineRef, active, mobile }) {
  const refs = useRef([]);
  const L = useMemo(() => eyeLayout(box), [box]);
  const hour = useRef(0);
  const [nowHour, setNowHour] = useState(-1);
  useEffect(() => {
    const h = new Date().getHours();
    hour.current = h;
    setNowHour(h);
  }, []);
  useEffect(() => {
    if (!active) return;
    const place = (rot) => {
      const c = Math.cos(rot), s = Math.sin(rot);
      L.hours.forEach((p, i) => {
        const el = refs.current[i];
        if (!el) return;
        const [sx, sy] = project(p.x * c - p.y * s, p.x * s + p.y * c);
        el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      });
    };
    const e = engineRef.current;
    place(e ? e.rot : 0);
    if (!e) return;
    return e.on((eng) => place(eng.rot));
  }, [active, box, project, engineRef, L.hours]);
  return (
    <div className="hour-ring mono" aria-hidden="true">
      {L.hours.map((_, i) => (
        <span key={i} ref={(el) => (refs.current[i] = el)} className={`hour ${i === nowHour ? 'is-now' : ''} ${mobile && i % 3 && i !== nowHour ? 'is-minor' : ''}`}>
          {pad(i)}:00
        </span>
      ))}
    </div>
  );
}

function Singularity({ T, active, go, onDive, box, project, engineRef, mobile }) {
  const s = T.scenes[0];
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (!active) return;
    setPhase(0);
    const id = setTimeout(() => setPhase(1), 2000);
    return () => clearTimeout(id);
  }, [active, T]);
  return (
    <Scene i={0} active={active} T={T}>
      <div className="thought-wrap is-center">
        <p className="thought thought--hero">
          <DecodeText text={s.thoughts[phase]} active={active} />
        </p>
        <p className="thought-sub">
          <QuantumText text={s.sub} />
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn--primary" onClick={onDive} data-ui>
            {s.dive}
          </button>
          <button type="button" className="btn" onClick={() => go(7)} data-ui>
            {T.ui.cta}
          </button>
        </div>
      </div>
      <div className="labels">
        <HourRing box={box} project={project} engineRef={engineRef} active={active} mobile={mobile} />
      </div>
    </Scene>
  );
}

function Manifesto({ T, active, project, L, idx, setIdx, go }) {
  const s = T.scenes[1];
  const last = idx >= s.thoughts.length - 1;
  // Повертаючись на сцену, починаємо з першої фрази.
  useEffect(() => {
    if (!active) {
      const t = setTimeout(() => setIdx(0), 900);
      return () => clearTimeout(t);
    }
  }, [active, setIdx]);
  return (
    <Scene i={1} active={active} T={T}>
      <div className="thought-wrap is-side">
        <p className="thought" aria-live="polite">
          <DecodeText text={s.thoughts[idx]} active={active} />
        </p>
        <div className="btn-row">
          <span className="mono counter">{pad(idx + 1)} / {pad(s.thoughts.length)}</span>
          <button type="button" className="btn" data-ui onClick={() => (last ? go(2) : setIdx(idx + 1))}>
            {last ? `${T.ui.next}: ${T.scenes[2].name}` : T.ui.next} →
          </button>
        </div>
      </div>
      <div className="labels">
        {/* Виноски, що впираються в мозок і в нервовий стовбур. */}
        <svg className="leaders" aria-hidden="true">
          {L.tags.map((t, k) => {
            const [x1, y1] = project(t.at.x, t.at.y);
            const [x2, y2] = project(t.to.x, t.to.y);
            return <line key={k} className={k >= 6 ? 'is-minor' : ''} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </svg>
        {L.tags.map((t, k) => {
          const [x, y] = project(t.at.x, t.at.y);
          return (
            <span key={k} className={`neuro-tag mono uncertain ${t.side === 'left' ? 'is-left' : ''} ${k >= 6 ? 'is-minor' : ''}`} style={{ left: x, top: y }} aria-hidden="true">
              {s.nodes[k % s.nodes.length]}
            </span>
          );
        })}
        <Callout pos={project(L.left.x, L.left.y)} text={s.left} interactive={false} />
        <Callout pos={project(L.right.x, L.right.y)} text={s.right} interactive={false} className="is-hot" />
      </div>
    </Scene>
  );
}

function Services({ T, active, project, L, hover, setHover, openDetail }) {
  const s = T.scenes[2];
  return (
    <Scene i={2} active={active} T={T}>
      <div className="thought-wrap is-top">
        <p className="thought thought--sm">
          <DecodeText text={s.thoughts[0]} active={active} />
        </p>
      </div>
      <div className="labels">
        {L.sectors.map((sec, k) => (
          <Callout
            key={k}
            pos={project(sec.label.x, sec.label.y)}
            side={sec.label.x < -0.1 ? 'left' : 'right'}
            text={s.items[k].name}
            sub={s.items[k].price}
            path={`${s.name} / ${s.items[k].name} / ${s.items[k].term}`}
            active={hover === k}
            onEnter={() => setHover(k)}
            onLeave={() => setHover(-1)}
            onClick={() => openDetail('service', k)}
          />
        ))}
      </div>
      <div className="svc-chips" data-ui>
        {s.items.map((it, k) => (
          <button key={it.name} type="button" className={`chip mono ${hover === k ? "is-active" : ""}`} onClick={() => openDetail("service", k)}>
            {it.name}
          </button>
        ))}
      </div>
      <ul className="sr-only">
        {s.items.map((it) => (
          <li key={it.name}>
            {it.name}: {it.summary} {it.price}
          </li>
        ))}
      </ul>
    </Scene>
  );
}

function Process({ T, active, project, L, hover, setHover, openDetail, mobile }) {
  const s = T.scenes[3];
  return (
    <Scene i={3} active={active} T={T}>
      <div className="thought-wrap is-top">
        <p className="thought thought--sm">
          <DecodeText text={s.thoughts[0]} active={active} />
        </p>
      </div>
      <div className="labels">
        {L.cols.map((col, k) => {
          const [x, y] = project(col.label.x, col.label.y);
          return (
            <button
              key={k}
              type="button"
              data-ui
              className={`stage-label mono ${hover === k ? 'is-active' : ''}`}
              style={{ left: x, top: y }}
              onMouseEnter={() => setHover(k)}
              onMouseLeave={() => setHover(-1)}
              onFocus={() => setHover(k)}
              onBlur={() => setHover(-1)}
              onClick={() => openDetail('stage', k)}
            >
              <span className="stage-num">{pad(k + 1)}</span>
              {s.items[k].name}
            </button>
          );
        })}
        {!mobile &&
          L.cols.map((col, k) =>
            col.nodes.map((n, j) => {
              const [x, y] = project(n.x, n.y);
              return (
                <span key={`${k}-${j}`} className={`node-label mono uncertain ${hover === k ? 'is-active' : ''}`} style={{ left: x + 8, top: y - 6 }} aria-hidden="true">
                  {s.items[k].nodes[j]}
                </span>
              );
            })
          )}
        {!mobile && (
          <ol className="log-list mono" style={{ left: project(L.cols[0].x, 0)[0] - 150, top: project(0, L.yTop)[1] }} aria-hidden="true">
            {s.items.flatMap((it, k) =>
              it.nodes.map((n, j) => (
                <li key={`${k}${j}`} className={hover === k ? 'is-active' : ''}>
                  {pad(k + 1)}.{j + 1} {n}
                </li>
              ))
            )}
          </ol>
        )}
      </div>
      <ol className="sr-only">
        {s.items.map((it) => (
          <li key={it.name}>
            {it.name}: {it.text}
          </li>
        ))}
      </ol>
    </Scene>
  );
}

function Cases({ T, active, project, L, hover, setHover, openDetail, mode, setMode, ppu }) {
  const s = T.scenes[4];
  const svc = T.scenes[2].items;
  const groupName = (key) => (mode === 'industry' ? s.industries[key] : mode === 'year' ? s.years[key] : svc[key]?.name);
  return (
    <Scene i={4} active={active} T={T}>
      <div className="thought-wrap is-top">
        <p className="thought thought--sm">
          <DecodeText text={s.thoughts[0]} active={active} />
        </p>
      </div>
      <div className="labels">
        {CASES.map((c, i) => {
          const cell = L.cells[i];
          const [x, y] = project(cell.x, cell.y);
          const size = Math.max(28, cell.r * 2.3 * ppu);
          const entangled = hover >= 0 && hover !== i && CASES[hover].type === c.type;
          return (
            <button
              key={i}
              type="button"
              data-ui
              className={`cell-btn ${cell.flip ? 'is-flip' : ''} ${hover === i ? 'is-active' : ''} ${entangled ? 'is-entangled' : ''}`}
              style={{ left: x, top: y, width: size, height: size }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(-1)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(-1)}
              onClick={() => openDetail('case', i)}
            >
              <span className="cell-tag mono">
                <span className="cell-name">[{T.ui.project} {pad(i + 1)}]</span>
                <span className="cell-meta"> · {svc[c.type].name}</span>
              </span>
            </button>
          );
        })}
        {L.groups.map((g) => {
          const [x, y] = project(g.x, g.y);
          return (
            <span key={g.key} className={`group-label mono ${g.align === 'left' ? 'is-left' : ''}`} style={{ left: x, top: y }} aria-hidden="true">
              {groupName(g.key)}
            </span>
          );
        })}
      </div>
      <div className="filters" data-ui role="group" aria-label={s.name}>
        {Object.entries(s.filters).map(([k, label]) => (
          <button key={k} type="button" className={`chip mono ${mode === k ? 'is-active' : ''}`} aria-pressed={mode === k} onClick={() => setMode(k)}>
            {label}
          </button>
        ))}
      </div>
    </Scene>
  );
}

function Tech({ T, active, project, L, hoverCell, mobile }) {
  const s = T.scenes[5];
  const [cx, cy] = project(L.caption.x, L.caption.y);
  const hr = hoverCell >= 0 ? Math.floor(hoverCell / L.n) : -1;
  const hc = hoverCell >= 0 ? hoverCell % L.n : -1;
  return (
    <Scene i={5} active={active} T={T}>
      <div className="thought-wrap is-top">
        <p className="thought thought--sm">
          <DecodeText text={s.thoughts[0]} active={active} />
        </p>
      </div>
      <div className="labels">
        <ul className="tech-list mono">
          {TECHS.map((t, r) => {
            const [x, y] = project(L.rows[r].x, L.rows[r].y);
            return (
              <li key={t} className={`tech-row ${r === hr || r === hc ? 'is-active' : ''}`} style={{ left: x, top: y }}>
                {t}
              </li>
            );
          })}
        </ul>
        <p className="tech-caption" style={{ left: cx, top: cy }}>
          <span className="mono accent">{mobile ? '' : '— '}</span>
          {s.caption}
        </p>
      </div>
    </Scene>
  );
}

function Pricing({ T, active, tier, setTier, choose }) {
  const s = T.scenes[6];
  return (
    <Scene i={6} active={active} T={T}>
      <div className="thought-wrap is-top">
        <p className="thought thought--sm">
          <DecodeText text={s.thoughts[0]} active={active} />
        </p>
      </div>
      <div className="tiers" data-ui>
        {s.tiers.map((t, k) => (
          <article
            key={t.name}
            className={`tier ${tier === k ? 'is-active' : ''}`}
            onMouseEnter={() => setTier(k)}
            onMouseLeave={() => setTier(-1)}
            onFocus={() => setTier(k)}
            onBlur={() => setTier(-1)}
          >
            <header className="tier-head">
              <span className="mono tier-idx">{pad(k + 1)}</span>
              <h3 className="tier-name mono">{t.name}</h3>
              <span className="tier-kind">{t.kind}</span>
            </header>
            <p className="tier-price">{t.price}</p>
            <ul className="tier-feats">
              {t.features.map((f) => (
                <li key={f}>
                  <QuantumText text={f} />
                </li>
              ))}
            </ul>
            <div className="tier-energy mono" aria-hidden="true">
              <span>{T.ui.energy}</span>
              <span className="tier-meter">
                <span style={{ width: `${[22, 58, 100][k]}%` }} />
              </span>
            </div>
            <button type="button" className="btn btn--sm" onClick={() => choose(k)}>
              {s.choose} →
            </button>
          </article>
        ))}
      </div>
    </Scene>
  );
}

function Launch({ T, active, prefill, onLaunched }) {
  const s = T.scenes[7];
  const f = s.form;
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [what, setWhat] = useState('');
  const [budget, setBudget] = useState(-1);
  const [status, setStatus] = useState('idle');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (prefill) setWhat((w) => (w ? w : prefill));
  }, [prefill]);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !contact.trim()) {
      setErr(f.required);
      return;
    }
    setErr('');
    setStatus('sending');
    const payload = { name, contact, what, budget: budget >= 0 ? f.budgets[budget] : '', sentAt: new Date().toISOString() };
    try {
      if (/^https?:\/\//.test(FORM_ENDPOINT)) {
        const res = await fetch(FORM_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
        if (!res.ok) throw new Error(String(res.status));
      } else {
        console.info('[form] FORM_ENDPOINT не задано — заявка:', payload);
      }
      onLaunched();
      setStatus('sent');
    } catch {
      setStatus('error');
      setErr(f.error);
    }
  };

  return (
    <Scene i={7} active={active} T={T}>
      <div className="thought-wrap is-top">
        <p className="thought thought--sm">
          <DecodeText text={status === 'sent' ? f.success : s.thoughts[0]} active={active} />
        </p>
      </div>
      <div className="launch-card" data-ui data-scroll>
        {status === 'sent' ? (
          <div className="launch-done">
            <p className="mono accent">SIGNAL / OK</p>
            <button type="button" className="btn" onClick={() => { setStatus('idle'); setName(''); setContact(''); setWhat(''); setBudget(-1); }}>
              {f.again}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <label className="field">
              <span className="field-label mono">{f.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </label>
            <label className="field">
              <span className="field-label mono">{f.contact}</span>
              <input value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="email" required />
            </label>
            <label className="field">
              <span className="field-label mono">{f.what}</span>
              <textarea value={what} rows={2} placeholder={f.whatPh} onChange={(e) => setWhat(e.target.value)} />
            </label>
            <fieldset className="field">
              <legend className="field-label mono">{f.budget}</legend>
              <div className="budget">
                {f.budgets.map((b, k) => (
                  <button key={b} type="button" className={`chip mono ${budget === k ? 'is-active' : ''}`} aria-pressed={budget === k} onClick={() => setBudget(budget === k ? -1 : k)}>
                    {b}
                  </button>
                ))}
              </div>
            </fieldset>
            {err ? (
              <p className="form-err mono" role="alert">
                {err}
              </p>
            ) : null}
            <button type="submit" className="btn btn--primary btn--wide" disabled={status === 'sending'} onClick={() => sound.click()}>
              {status === 'sending' ? f.sending : f.submit}
            </button>
          </form>
        )}
      </div>
    </Scene>
  );
}

export function Scenes(p) {
  const { T, scene, query, layouts } = p;
  const on = (i) => scene === i && !query;
  return (
    <div className={`scenes ${p.labelsOn ? '' : 'labels-off'}`}>
      <Singularity T={T} active={on(0)} go={p.go} onDive={p.onDive} box={p.box} project={p.project} engineRef={p.engineRef} mobile={p.mobile} />
      <Manifesto T={T} active={on(1)} project={p.project} L={layouts[1]} idx={p.manifestoIdx} setIdx={p.setManifestoIdx} go={p.go} />
      <Services T={T} active={on(2)} project={p.project} L={layouts[2]} hover={scene === 2 ? p.hover : -1} setHover={p.setHover} openDetail={p.openDetail} />
      <Process T={T} active={on(3)} project={p.project} L={layouts[3]} hover={scene === 3 ? p.hover : -1} setHover={p.setHover} openDetail={p.openDetail} mobile={p.mobile} />
      <Cases T={T} active={on(4)} project={p.project} L={layouts[4]} hover={scene === 4 ? p.hover : -1} setHover={p.setHover} openDetail={p.openDetail} mode={p.caseMode} setMode={p.setCaseMode} ppu={p.ppu} />
      <Tech T={T} active={on(5)} project={p.project} L={layouts[5]} hoverCell={scene === 5 ? p.hover : -1} mobile={p.mobile} />
      <Pricing T={T} active={on(6)} tier={p.tier} setTier={p.setTier} choose={p.chooseTier} />
      <Launch T={T} active={on(7)} prefill={p.prefill} onLaunched={p.onLaunched} />
    </div>
  );
}
