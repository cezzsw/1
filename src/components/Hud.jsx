// HUD приладу: лінійки по краях з маркерами курсора, перехрестя, приціл із координатами поля, кутові скоби.
// Оновлюється напряму через DOM у власному rAF — без перерендерів React.
import { useEffect, useRef } from 'react';

const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const sgn = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3)}`;

export function Hud({ projector, N, sceneName, idx }) {
  const root = useRef(null);
  useEffect(() => {
    const el = root.current;
    if (!el || !window.matchMedia('(pointer: fine)').matches) return;
    const q = (s) => el.querySelector(s);
    const vx = q('.hud-vx'), hy = q('.hud-hy'), ret = q('.hud-ret'), rd = q('.hud-read'), mt = q('.hud-mark-t'), ml = q('.hud-mark-l');
    let x = window.innerWidth / 2, y = window.innerHeight / 2, tx = x, ty = y, raf = 0, f = 0;
    const move = (e) => { tx = e.clientX; ty = e.clientY; el.classList.add('is-live'); };
    const leave = () => el.classList.remove('is-live');
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (Math.abs(tx - x) + Math.abs(ty - y) < 0.05) return;
      x += (tx - x) * 0.28;
      y += (ty - y) * 0.28;
      vx.style.transform = `translateX(${x}px)`;
      hy.style.transform = `translateY(${y}px)`;
      ret.style.transform = `translate(${x}px, ${y}px)`;
      mt.style.transform = `translateX(${x}px)`;
      ml.style.transform = `translateY(${y}px)`;
      if (++f % 3 === 0) {
        const [wx, wy] = projector.unproject(x, y);
        rd.textContent = `${sgn(wx)}  ${sgn(wy)}`;
        mt.dataset.v = Math.round(x);
        ml.dataset.v = Math.round(y);
      }
    };
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, [projector]);

  return (
    <div ref={root} className="hud" aria-hidden="true">
      <div className="hud-ruler hud-ruler--t"><span className="hud-mark-t" data-v="0" /></div>
      <div className="hud-ruler hud-ruler--l"><span className="hud-mark-l" data-v="0" /></div>
      <span className="hud-vx" />
      <span className="hud-hy" />
      <div className="hud-ret">
        <svg viewBox="-40 -40 80 80" width="80" height="80">
          <circle r="22" className="hud-ring" />
          <circle r="33" className="hud-ring hud-ring--dash" />
          <path d="M-12 0H-5M5 0H12M0 -12V-5M0 5V12" className="hud-tick" />
        </svg>
        <span className="hud-read mono" />
      </div>
      <i className="hud-corner hud-corner--tl" />
      <i className="hud-corner hud-corner--tr" />
      <i className="hud-corner hud-corner--bl" />
      <i className="hud-corner hud-corner--br" />
      <span className="hud-tag hud-tag--r mono">
        NEURAL FIELD · {fmt(N)} PTS · {String(idx + 1).padStart(2, '0')}/08 {sceneName}
      </span>
      <span className="hud-scan" />
    </div>
  );
}
