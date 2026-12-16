// Запасна версія без WebGL: статичний кадр кожної сцени, намальований у 2D з тих самих форм.
import { useEffect, useRef } from 'react';
import { generateTarget, ID } from '../engine/shapes.js';

const STOPS = [
  [0, [122, 30, 18]],
  [0.4, [217, 119, 58]],
  [0.72, [255, 178, 92]],
  [1, [255, 226, 176]],
];
function color(h) {
  for (let i = 1; i < STOPS.length; i++) {
    if (h <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
      const t = (h - a) / (b - a);
      return ca.map((v, k) => Math.round(v + (cb[k] - v) * t));
    }
  }
  return STOPS[3][1];
}

export function FallbackCanvas({ targetKey, box, projector, vp, highlight }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = vp.W * dpr;
    c.height = vp.H * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, vp.W, vp.H);
    ctx.globalCompositeOperation = 'lighter';
    const N = 36000;
    const d = generateTarget(targetKey, N, box, { hour: new Date().getHours() });
    const hasHL = highlight && Object.keys(highlight).length > 0;
    for (let i = 0; i < N; i++) {
      const w = d[i * 4 + 3];
      const id = Math.floor(w);
      const heat = w - id;
      const [sx, sy] = projector.project(d[i * 4], d[i * 4 + 1]);
      const [r, g, b] = color(heat);
      let a = 0.18 + heat * heat * 0.8;
      if (hasHL) a *= highlight[id] ? 1.8 : 0.35;
      if (id === ID.chamber) a *= 1.2;
      ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(1, a)})`;
      const s = heat > 0.85 ? 1.6 : 1.1;
      ctx.fillRect(sx, sy, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }, [targetKey, box, projector, vp, highlight]);
  return <canvas ref={ref} className="stage-canvas" aria-hidden="true" />;
}
