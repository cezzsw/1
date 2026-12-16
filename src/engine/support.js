// Перевірка WebGL 2 + рендеру у float-текстури (потрібно для GPGPU). Без three.js — щоб не вантажити рушій зарано.
export function webglSupport() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return null;
    const full = !!gl.getExtension('EXT_color_buffer_float');
    const half = full || !!gl.getExtension('EXT_color_buffer_half_float');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (!half) return null;
    return { float: full, gpu };
  } catch {
    return null;
  }
}

export function isMobileDevice() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return window.innerWidth < 768 || (coarse && Math.min(window.screen.width, window.screen.height) < 820);
}

// Скільки частинок потягне пристрій: сторона квадратної текстури (N = side²).
// ?particles=512 у адресі — ручне перевизначення (до 3200 → 10 240 000 частинок, для потужних відеокарт).
export function particleSide(mobile, support) {
  const q = Number(new URLSearchParams(window.location.search).get('particles'));
  if (q >= 64 && q <= 3200) return Math.round(q);
  const hc = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const gpu = (support && support.gpu || '').toLowerCase();
  if (/swiftshader|llvmpipe|software|microsoft basic/.test(gpu)) return mobile ? 192 : 256;
  if (mobile) return hc >= 8 && mem >= 8 ? 512 : hc >= 8 && mem >= 6 ? 384 : hc >= 6 ? 320 : 256;
  if (/intel|uhd|iris|mali|adreno/.test(gpu)) return 640;
  if (/rtx|radeon rx [67]\d{3}|radeon pro|apple m[2-9]|gtx 10[78]0|gtx 16\d0/.test(gpu)) return 2048;
  if (/nvidia|geforce|gtx|radeon|amd|apple m|apple gpu/.test(gpu)) return 1448;
  return hc >= 8 ? 768 : 640;
}
