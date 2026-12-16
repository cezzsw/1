// Шари поверх сцен: права панель деталей, підказка, екран завантаження, «шаблон», зупинка часу, відповідь на запит.
import { forwardRef, useEffect, useRef } from 'react';
import { CASES } from '../content.js';
import { CloseIcon } from './Icons.jsx';
import { DecodeText, QuantumText } from './text.jsx';
import { fmtInt } from './Chrome.jsx';

const pad = (n) => String(n).padStart(2, '0');

export function DetailPanel({ T, detail, close, go, openDetail }) {
  const ref = useRef(null);
  const open = !!detail;
  useEffect(() => {
    if (open) ref.current?.querySelector('.detail-close')?.focus({ preventScroll: true });
  }, [open, detail?.type, detail?.index]);
  let body = null;
  const ui = T.ui;
  if (detail) {
    const { type, index: i } = detail;
    if (type === 'service') {
      const it = T.scenes[2].items[i];
      const related = CASES.map((c, k) => (c.type === i ? k : -1)).filter((k) => k >= 0);
      body = (
        <>
          <p className="detail-path mono">{T.scenes[2].name} / {pad(i + 1)}</p>
          <h2 className="detail-title">{it.name}</h2>
          <ul className="tags">{it.tags.map((t) => <li key={t} className="tag mono">{t}</li>)}</ul>
          <p className="detail-lead">{it.summary}</p>
          <h3 className="ph">{ui.includes}</h3>
          <ul className="detail-list">{it.includes.map((x) => <li key={x}>{x}</li>)}</ul>
          <dl className="detail-kv mono">
            <div><dt>{ui.term}</dt><dd>{it.term}</dd></div>
            <div><dt>{ui.price}</dt><dd className="accent-strong">{it.price}</dd></div>
          </dl>
          <h3 className="ph">{ui.related}</h3>
          <div className="related">
            {related.map((k) => (
              <button key={k} type="button" className="chip mono" onClick={() => { go(4, { force: true }); setTimeout(() => openDetail('case', k), 50); }}>
                [{ui.project} {pad(k + 1)}]
              </button>
            ))}
          </div>
        </>
      );
    } else if (type === 'stage') {
      const it = T.scenes[3].items[i];
      body = (
        <>
          <p className="detail-path mono">{T.scenes[3].name} / {pad(i + 1)}</p>
          <h2 className="detail-title">{it.name}</h2>
          <ul className="tags">{[...it.tags, ...it.nodes].map((t) => <li key={t} className="tag mono">{t}</li>)}</ul>
          <p className="detail-lead">{it.text}</p>
          <dl className="detail-kv mono">
            <div><dt>{ui.duration}</dt><dd>{it.term}</dd></div>
          </dl>
        </>
      );
    } else if (type === 'case') {
      const c = CASES[i];
      const s = T.scenes[4];
      const svc = T.scenes[2].items[c.type];
      const ent = CASES.map((d, k) => (k !== i && d.type === c.type ? k : -1)).filter((k) => k >= 0);
      body = (
        <>
          <p className="detail-path mono">{s.name} / {pad(i + 1)}</p>
          <h2 className="detail-title">[{ui.project} {pad(i + 1)}]</h2>
          <ul className="tags">
            <li className="tag mono">{s.industries[c.industry]}</li>
            <li className="tag mono">{s.years[c.year]}</li>
            <li className="tag mono">{svc.name}</li>
          </ul>
          {['task', 'solution', 'result'].map((k) => (
            <div key={k} className="detail-block">
              <h3 className="ph">{s.fields[k]}</h3>
              <p>[___]</p>
            </div>
          ))}
          <p className="detail-link mono">{s.fields.link} ↗ [посилання]</p>
          {ent.length ? (
            <>
              <h3 className="ph">{s.entangled}</h3>
              <div className="related">
                {ent.map((k) => (
                  <button key={k} type="button" className="chip mono" onClick={() => openDetail('case', k)}>
                    [{ui.project} {pad(k + 1)}]
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </>
      );
    }
  }
  return (
    <aside ref={ref} className={`detail ${open ? 'is-open' : ''}`} data-ui data-scroll aria-hidden={!open} inert={!open} aria-label={detail ? 'details' : undefined}>
      <button type="button" className="icon-btn detail-close" aria-label={ui.close} onClick={close}>
        <CloseIcon />
      </button>
      <div className="detail-body">{body}</div>
      {detail ? (
        <div className="detail-foot">
          <button type="button" className="btn btn--primary btn--wide" onClick={() => { close(); go(7, { force: true }); }}>
            {ui.cta}
          </button>
        </div>
      ) : null}
    </aside>
  );
}

export const Tooltip = forwardRef(function Tooltip({ tip }, ref) {
  return (
    <div ref={ref} className={`tooltip ${tip ? 'is-visible' : ''}`} role="tooltip" aria-hidden={!tip}>
      {tip ? (
        <>
          <span className="tooltip-title">{tip.title}</span>
          <span className="tooltip-path mono">{tip.path}</span>
        </>
      ) : null}
    </div>
  );
});

export function Loader({ T, progress, done, N, transparent }) {
  return (
    <div className={`loader ${done ? 'is-done' : ''} ${transparent ? 'is-see-through' : ''}`} aria-hidden={done} role="status">
      <div className="loader-inner mono">
        <p className="loader-title">{T.ui.loading}</p>
        <p className="loader-pct">{Math.round(progress * 100)}%</p>
        <div className="loader-bar"><span style={{ transform: `scaleX(${progress})` }} /></div>
        <p className="loader-count">{fmtInt(Math.round(N * progress))}</p>
        <p className="loader-sub">{T.ui.loadingSub}</p>
      </div>
    </div>
  );
}

// «Шаблонний» лендінг: те, яким сайт бути не мусить. Розсипається, коли слайдер іде праворуч.
export function TemplateOverlay({ T, reality }) {
  const visible = reality < 0.995;
  const t = T.template;
  const thr = 0.22 + reality * 0.62;
  const slope = 14;
  const disp = 20 + reality * 90;
  return (
    <>
      <svg className="svg-defs" width="0" height="0" aria-hidden="true">
        <filter id="dissolve" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.22" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${slope} 0 0 0 ${-slope * thr}`} result="mask" />
          <feComposite in="SourceGraphic" in2="mask" operator="in" result="cut" />
          <feDisplacementMap in="cut" in2="noise" scale={disp} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div
        className={`template ${visible ? 'is-visible' : ''}`}
        style={{ filter: reality > 0.01 ? 'url(#dissolve)' : 'none', opacity: visible ? 1 - Math.max(0, reality - 0.85) / 0.15 : 0 }}
        aria-hidden={!visible}
        inert={!visible}
      >
        <div className="tpl-header">
          <span className="tpl-logo">{t.logo}</span>
          <nav>{t.nav.map((n) => <span key={n}>{n}</span>)}</nav>
        </div>
        <div className="tpl-hero">
          <div>
            <h2>{t.h}</h2>
            <p>{t.p}</p>
            <span className="tpl-btn">{t.btn}</span>
          </div>
          <div className="tpl-img">{t.img}</div>
        </div>
        <div className="tpl-cards">
          {[1, 2, 3].map((k) => (
            <div key={k} className="tpl-card">
              <div className="tpl-img tpl-img--sm">{t.img}</div>
              <h3>{t.card} {k}</h3>
              <p>{t.cardText}</p>
            </div>
          ))}
        </div>
        <div className="tpl-footer">© {t.logo}. All rights reserved.</div>
      </div>
      <p className={`template-caption ${reality < 0.6 ? 'is-visible' : ''}`} aria-live="polite">
        {reality < 0.6 ? T.ui.templateCaption : ''}
      </p>
    </>
  );
}

export function FreezeLayer({ T, items }) {
  if (!items) return null;
  return (
    <div className="freeze" aria-hidden="true">
      <p className="freeze-flag mono">{T.ui.frozen}</p>
      {items.map((p) => (
        <span key={p.i} className="freeze-tag mono" style={{ left: p.px, top: p.py }}>
          <i />#{fmtInt(p.i)}
        </span>
      ))}
    </div>
  );
}

export function QueryAnswer({ T, query, close }) {
  const q = query ? T.queries[query] : null;
  return (
    <div className={`answer ${q ? 'is-visible' : ''}`} data-active={q ? 'true' : 'false'} aria-live="polite">
      {q ? (
        <>
          <p className="answer-q mono">{q.q}</p>
          <p className="thought">
            <DecodeText text={q.a} active />
          </p>
          <p className="thought-sub">
            <QuantumText text={q.sub} />
          </p>
          <button type="button" className="btn" data-ui onClick={close}>
            ← {T.ui.backToScene}
          </button>
        </>
      ) : null}
    </div>
  );
}
