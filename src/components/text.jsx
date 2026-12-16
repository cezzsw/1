// Квантовий текст: декодування з шуму символів і суперпозиція, що колапсує біля спостерігача.
import { useEffect, useRef } from 'react';

const GLYPHS = '░▒▓<>/\\|#%&*+=01ΨΔΣΩλ∞≈АБВГДЖЗИЛПФЦЧШЯ';
const rnd = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

export const quantum = { calm: false, pointer: { x: -1e4, y: -1e4 }, fine: true };

function scramble(text, keep) {
  let s = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    s += c === ' ' || c === '\n' || keep(i) ? c : rnd();
  }
  return s;
}

// Велика фраза: декодується, коли стає активною, і розсипається на символи, коли зникає.
export function DecodeText({ text, active = true, delay = 0, duration = 900, className = '', as: Tag = 'span' }) {
  const ref = useRef(null);
  const state = useRef({ shown: text, raf: 0, first: true });

  useEffect(() => {
    const el = ref.current;
    const st = state.current;
    cancelAnimationFrame(st.raf);
    if (quantum.calm) {
      el.textContent = active ? text : st.shown;
      st.shown = text;
      return;
    }
    const start = performance.now();
    if (!active) {
      // розсипання
      const from = el.textContent;
      const tick = (now) => {
        const p = Math.min(1, (now - start) / 380);
        el.textContent = scramble(from, () => Math.random() > p);
        if (p < 1) st.raf = requestAnimationFrame(tick);
      };
      st.raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(st.raf);
    }
    const prev = el.textContent;
    const reveal = Array.from(text, (_, i) => delay + (i / Math.max(1, text.length)) * duration * 0.65 + Math.random() * duration * 0.35);
    const outDur = prev && prev !== text && !st.first ? 260 : 0;
    st.first = false;
    const tick = (now) => {
      const t = now - start;
      if (t < outDur) {
        el.textContent = scramble(prev, () => Math.random() > t / outDur);
      } else {
        const tt = t - outDur;
        el.textContent = scramble(text, (i) => tt >= reveal[i]);
        if (tt >= delay + duration) {
          el.textContent = text;
          st.shown = text;
          return;
        }
      }
      st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(st.raf);
  }, [text, active, delay, duration]);

  return (
    <Tag className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" ref={ref}>
        {text}
      </span>
    </Tag>
  );
}

// ---- Суперпозиція: другорядний текст мерехтить, доки поруч немає спостерігача ----
const instances = new Set();
let loop = 0;
let lastTick = 0;

function tickAll(now) {
  loop = requestAnimationFrame(tickAll);
  if (now - lastTick < 70) return;
  const dt = (now - lastTick) / 1000;
  lastTick = now;
  const { x, y } = quantum.pointer;
  instances.forEach((inst) => {
    const el = inst.el;
    if (!el || !el.isConnected) return;
    const hidden = el.closest('[data-active="false"]') || el.offsetParent === null;
    if (hidden) {
      inst.since = 0;
      inst.c = 0;
      return;
    }
    if (!inst.since) inst.since = now;
    let target = 0;
    if (quantum.calm) target = 1;
    else {
      const r = el.getBoundingClientRect();
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      const focused = el.parentElement?.matches(':focus-within') || el.closest(':focus-within, :hover');
      if (d < 150 || focused) target = 1;
      else if (!quantum.fine && now - inst.since > 1200) target = 1;
    }
    inst.c += (target - inst.c) * Math.min(1, dt * (target > inst.c ? 6 : 2));
    const frac = (1 - inst.c) * 0.34;
    const text = inst.text;
    const out = frac < 0.01 ? text : scramble(text, () => Math.random() > frac);
    if (out !== inst.last) {
      inst.span.textContent = out;
      inst.last = out;
    }
  });
}

export function QuantumText({ text, className = '', as: Tag = 'span' }) {
  const ref = useRef(null);
  const span = useRef(null);
  useEffect(() => {
    const inst = { el: ref.current, span: span.current, text, c: 0, since: 0, last: text };
    instances.add(inst);
    if (!loop) loop = requestAnimationFrame(tickAll);
    return () => {
      instances.delete(inst);
      if (!instances.size) {
        cancelAnimationFrame(loop);
        loop = 0;
      }
    };
  }, [text]);
  return (
    <Tag className={`quantum ${className}`} ref={ref}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" ref={span}>
        {text}
      </span>
    </Tag>
  );
}
