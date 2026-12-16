// Перевірка WebGL 2 + рендеру у float-текстури (потрібно для GPGPU). Без three.js — щоб не вантажити рушій зарано.
export function webglSupport() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return null;
    const full = !!gl.getExtension('EXT_color_buffer_float');
    const half = full || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (!half) return null;
    return { float: full };
  } catch {
    return null;
  }
}

export function isMobileDevice() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return window.innerWidth < 768 || (coarse && Math.min(window.screen.width, window.screen.height) < 820);
}
