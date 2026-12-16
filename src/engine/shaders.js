// GLSL: GPGPU-симуляція (швидкість + позиція), рендер частинок, лінії зв'язків, фінальна постобробка.

const noise = /* glsl */ `
vec4 permute(vec4 x){ return mod(((x*34.0)+1.0)*x, 289.0); }
vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + 2.0 * C.xxx;
  vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0/7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
vec3 snoiseVec3(vec3 x){
  return vec3(snoise(x), snoise(vec3(x.y - 19.1, x.z + 33.4, x.x + 47.2)), snoise(vec3(x.z + 74.2, x.x - 124.5, x.y + 99.4)));
}
vec3 curlNoise(vec3 p){
  const float e = 0.1;
  vec3 dx = vec3(e, 0.0, 0.0), dy = vec3(0.0, e, 0.0), dz = vec3(0.0, 0.0, e);
  vec3 px0 = snoiseVec3(p - dx), px1 = snoiseVec3(p + dx);
  vec3 py0 = snoiseVec3(p - dy), py1 = snoiseVec3(p + dy);
  vec3 pz0 = snoiseVec3(p - dz), pz1 = snoiseVec3(p + dz);
  float x = py1.z - py0.z - pz1.y + pz0.y;
  float y = pz1.x - pz0.x - px1.z + px0.z;
  float z = px1.y - px0.y - py1.x + py0.x;
  return normalize(vec3(x, y, z) / (2.0 * e) + 1e-5);
}
`;

const common = /* glsl */ `
uniform sampler2D uTarget;
uniform sampler2D uHL;
uniform float uTime, uDelta, uChaos, uCalm, uFreeze, uRot, uBreath, uEnergy, uCollapse, uBurst, uReality, uMouseStr, uSpin;
uniform vec3 uMouse;
uniform vec4 uWave;
uniform vec2 uChamber, uBox;

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hl(float id){ return texture2D(uHL, vec2((id + 0.5) / 64.0, 0.5)).r; }

// Анімована ціль: обертання ока, висування секторів, енергія камери, вир диска, «пил» шаблону.
vec3 shapeTarget(vec2 uv, vec4 T, float id){
  vec3 p = T.xyz;
  float h = hash12(uv * 917.3);
  if (id == 1.0) {
    float c = cos(uRot), s = sin(uRot);
    p.xy = mat2(c, s, -s, c) * p.xy;
    p.xy *= 1.0 + uBreath;
  } else if (id >= 10.0 && id < 16.0) {
    // uChamber тут — центр колеса (рушій виставляє його під поточну форму).
    p.xy += normalize(p.xy - uChamber + 1e-4) * 0.14 * hl(id);
  } else if (id == 52.0) {
    vec2 c = uChamber;
    p.xy = c + (p.xy - c) * mix(1.45, 0.4, uEnergy);
    p.z *= mix(1.6, 0.4, uEnergy);
  } else if (id == 54.0) {
    // Мозок і нерви повільно повертаються навколо вертикальної осі (uChamber.x — вісь).
    float c = cos(uSpin), s = sin(uSpin);
    vec2 q = mat2(c, -s, s, c) * vec2(p.x - uChamber.x, p.z);
    p.x = uChamber.x + q.x;
    p.z = q.y;
  } else if (id == 53.0) {
    float r = length(p.xy);
    float a = atan(p.y, p.x) + (uTime * 0.09 + 0.35 * sin(uTime * 0.25) / (0.6 + r)) * (1.0 - uCalm);
    r *= 1.0 - 0.08 * (0.5 + 0.5 * sin(uTime * 0.6 + r * 2.4)) * (1.0 - uCalm);
    p.xy = vec2(cos(a), sin(a)) * r;
  }
  float ph = h * 6.2831;
  p += vec3(sin(uTime * 0.7 + ph), cos(uTime * 0.9 + ph * 1.3), 0.0) * 0.012 * (1.0 - uCalm);
  vec3 dust = vec3((hash12(uv * 13.1) - 0.5) * uBox.x * 1.4, (hash12(uv * 71.7) - 0.5) * uBox.y * 1.4, (hash12(uv * 5.3) - 0.5) * 3.0);
  p = mix(dust, p, uReality);
  p = mix(p, vec3(0.0), uCollapse);
  return p;
}
`;

export const velocityShader = /* glsl */ `
${common}
${noise}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv);
  vec4 V = texture2D(textureVelocity, uv);
  vec4 T = texture2D(uTarget, uv);
  float id = floor(T.w);
  vec3 tgt = shapeTarget(uv, T, id);
  float h = hash12(uv * 317.7);
  float dt = uDelta;
  vec3 pos = P.xyz;
  vec3 vel = V.xyz;

  float k = mix(0.5, 1.5, h) * 15.0 * (1.0 - 0.94 * uChaos) * (1.0 + uCollapse * 4.0);
  vec3 acc = (tgt - pos) * k;

  if (uChaos > 0.002) {
    vec3 c = curlNoise(pos * 0.32 + vec3(0.0, 0.0, uTime * 0.2));
    acc += c * uChaos * 10.0;
    acc.x += uChaos * (3.0 + 9.0 * h) * (h > 0.35 ? 1.0 : -1.0);
  }

  // Спостерігач: відштовхування і закручування навколо курсора.
  vec2 d = pos.xy - uMouse.xy;
  float r2 = dot(d, d);
  float f = exp(-r2 / 0.45) * uMouseStr;
  acc.xy += normalize(d + 1e-5) * f * 6.0 + vec2(-d.y, d.x) * f * 10.0;

  // Хвиля від кліку.
  float wt = uTime - uWave.w;
  if (wt > 0.0 && wt < 3.0) {
    float R = wt * 5.0;
    float rr = length(pos.xy - uWave.xy);
    float band = exp(-pow(rr - R, 2.0) / 0.06) * exp(-wt * 1.2);
    acc.xy += normalize(pos.xy - uWave.xy + 1e-5) * band * 45.0;
    acc.z += band * 14.0 * (h - 0.5);
  }

  float damp = mix(6.5, 2.6, uChaos);
  vel = vel * exp(-damp * dt) + acc * dt;
  vel += normalize(pos + vec3(h - 0.5, hash12(uv * 3.1) - 0.5, hash12(uv * 8.7) - 0.5) * 0.4 + 1e-4) * uBurst * (5.0 + 16.0 * h);
  vel *= 1.0 - uFreeze;
  if (uCalm > 0.5) vel = vec3(0.0);
  gl_FragColor = vec4(vel, 1.0);
}
`;

export const positionShader = /* glsl */ `
${common}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(texturePosition, uv);
  vec4 V = texture2D(textureVelocity, uv);
  vec4 T = texture2D(uTarget, uv);
  float id = floor(T.w);
  float heat = T.w - id;
  vec3 pos = P.xyz + V.xyz * uDelta * (1.0 - uFreeze);
  float w = mix(P.w, heat, 1.0 - exp(-uDelta * 2.2));
  if (uCalm > 0.5) { pos = shapeTarget(uv, T, id); w = heat; }
  gl_FragColor = vec4(pos, w);
}
`;

export const pointsVertex = /* glsl */ `
uniform sampler2D uPos;
uniform sampler2D uVel;
uniform sampler2D uTarget;
uniform sampler2D uHL;
uniform float uSize, uScale, uTime, uRainbow, uHLActive, uEnergy, uReality, uOpacity, uAlpha;
attribute vec2 ref;
varying vec3 vColor;
varying float vA;

vec3 palette(float h){
  vec3 c0 = vec3(0.478, 0.118, 0.071);
  vec3 c1 = vec3(0.851, 0.467, 0.227);
  vec3 c2 = vec3(1.0, 0.698, 0.361);
  vec3 c3 = vec3(1.0, 0.886, 0.69);
  vec3 c = mix(c0, c1, smoothstep(0.0, 0.4, h));
  c = mix(c, c2, smoothstep(0.38, 0.72, h));
  c = mix(c, c3, smoothstep(0.8, 1.0, h));
  return c;
}
vec3 hsv2rgb(vec3 c){
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
void main(){
  vec4 P = texture2D(uPos, ref);
  vec4 V = texture2D(uVel, ref);
  vec4 T = texture2D(uTarget, ref);
  float id = floor(T.w);
  float h = fract(sin(dot(ref, vec2(12.9898, 78.233))) * 43758.5453);
  float heat = clamp(P.w, 0.0, 1.0);
  vec3 col = palette(heat);
  float bright = mix(0.1, 1.6, heat * heat);
  bright *= 1.0 + smoothstep(0.78, 0.92, heat) * 0.9;
  float spd = length(V.xyz);
  bright *= 1.0 + min(spd * 0.12, 1.6);
  float hv = texture2D(uHL, vec2((id + 0.5) / 64.0, 0.5)).r;
  bright *= mix(1.0, mix(0.22, 2.1, hv), uHLActive);
  if (id == 52.0) bright *= mix(0.45, 2.6, uEnergy);
  bright *= 0.72 + 0.28 * sin(uTime * (0.8 + h * 3.0) + h * 40.0);
  vec3 rb = hsv2rgb(vec3(fract(h * 0.25 + atan(P.y, P.x) / 6.2831 + uTime * 0.08), 0.85, 1.0));
  col = mix(col, rb * 1.3, uRainbow);
  vColor = col;
  vA = bright * uOpacity * uAlpha * mix(0.12, 1.0, uReality);
  vec4 mv = modelViewMatrix * vec4(P.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  float s = uSize * (0.55 + h * 0.9) * (1.0 + smoothstep(0.86, 1.0, heat) * 0.7) * (1.0 + hv * uHLActive * 0.4);
  gl_PointSize = clamp(s * (uScale / max(-mv.z, 0.05)), 0.0, 64.0);
}
`;

export const pointsFragment = /* glsl */ `
varying vec3 vColor;
varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  a *= a;
  gl_FragColor = vec4(vColor * vA * a, 1.0);
}
`;

export const linesVertex = /* glsl */ `
attribute float t;
attribute vec3 color;
varying float vT;
varying vec3 vC;
void main(){
  vT = t;
  vC = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const linesFragment = /* glsl */ `
uniform float uOpacity, uGrow, uTime, uFlow;
varying float vT;
varying vec3 vC;
void main(){
  if (vT > uGrow) discard;
  float flow = 0.55 + 0.45 * sin((vT * 18.0 - uTime * 3.0) * uFlow);
  float head = smoothstep(uGrow - 0.15, uGrow, vT) * step(uGrow, 0.999);
  gl_FragColor = vec4(vC * uOpacity * (flow + head * 2.0), 1.0);
}
`;

// Аксони: світні нитки, по яких біжать імпульси (від початку ламаної до кінця).
export const axonVertex = /* glsl */ `
attribute float t;
attribute float s;
attribute float seed;
attribute vec3 color;
varying float vT;
varying float vS;
varying float vSeed;
varying vec3 vC;
void main(){
  vT = t;
  vS = s;
  vSeed = seed;
  vC = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const axonFragment = /* glsl */ `
uniform float uOpacity, uGrow, uTime, uReality, uBoost;
varying float vT;
varying float vS;
varying float vSeed;
varying vec3 vC;
void main(){
  if (vT > uGrow) discard;
  float sp = 1.0 + uBoost * 1.5;
  float p1 = pow(0.5 + 0.5 * sin(vS * 0.8 - uTime * 1.5 * sp + vSeed * 40.0), 48.0);
  float p2 = pow(0.5 + 0.5 * sin(vS * 2.1 - uTime * 2.4 * sp + vSeed * 17.0), 90.0) * 0.55;
  float head = smoothstep(uGrow - 0.1, uGrow, vT) * step(uGrow, 0.999);
  vec3 spark = vec3(1.0, 0.86, 0.62) * (p1 + p2) * (1.6 + uBoost * 2.0) * max(length(vC), 0.22);
  vec3 c = vC * (0.55 + head * 2.5 + uBoost * 0.6) + spark;
  gl_FragColor = vec4(c * uOpacity * uReality, 1.0);
}
`;

// Фінальний прохід: лінза біля курсора, хроматична аберація по краях, шлейфи, піксель-сортинг, зерно.
export const finalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uStreak: { value: 0 },
    uMouse: { value: [0.5, 0.5] },
    uLens: { value: 0 },
    uAspect: { value: 1 },
    uGrain: { value: 0.06 },
    uFlash: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uStreak, uLens, uAspect, uGrain, uFlash;
    uniform vec2 uMouse;
    varying vec2 vUv;
    float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      // Гравітаційна лінза біля курсора.
      vec2 dm = uv - uMouse;
      dm.x *= uAspect;
      float r = length(dm);
      float lens = uLens * 0.045 * exp(-r * r / 0.012);
      uv -= normalize(dm + 1e-5) * lens * vec2(1.0 / uAspect, 1.0);

      // Піксель-сортинг: горизонтальні смуги, де світло «тягнеться».
      float band = floor(uv.y * 90.0);
      float bandOn = step(1.0 - uStreak * 0.55, rand(vec2(band, floor(uTime * 12.0))));
      vec2 sortUv = uv;
      if (bandOn > 0.5) sortUv.x -= uStreak * 0.08 * rand(vec2(band, 3.0));

      // Хроматична аберація зростає до країв.
      vec2 cc = sortUv - 0.5;
      float edge = dot(cc, cc);
      vec2 off = cc * (0.006 + edge * 0.02 + uStreak * 0.01);
      vec3 col;
      col.r = texture2D(tDiffuse, sortUv + off).r;
      col.g = texture2D(tDiffuse, sortUv).g;
      col.b = texture2D(tDiffuse, sortUv - off).b;

      // Горизонтальні шлейфи під час переходів.
      if (uStreak > 0.01) {
        vec3 acc = vec3(0.0);
        for (int i = 1; i <= 10; i++) {
          float o = float(i) * 0.006 * uStreak;
          acc += texture2D(tDiffuse, sortUv - vec2(o, 0.0)).rgb + texture2D(tDiffuse, sortUv + vec2(o * 0.4, 0.0)).rgb;
        }
        col = max(col, acc / 20.0 * 1.4 * uStreak + col * (1.0 - uStreak * 0.3));
      }
      // Віньєтка, спалах, зерно.
      col *= 1.0 - edge * 0.55;
      col += uFlash;
      float g = rand(vUv * vec2(1931.0, 2113.0) + fract(uTime * 7.0)) - 0.5;
      col += g * uGrain;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

// ---------- Фон: живий багатошаровий простір ----------
// Туманність (domain warp) · нейронна сітка (Вороний) з імпульсами · CAD-сітка з хрестами ·
// скан-промінь · сонарні кільця. Курсор «підсвічує» структуру, клік і переходи її збуджують.
export const bgVertex = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = vec4(position.xy, 0.999, 1.0);
}
`;

export const bgFragment = /* glsl */ `
uniform float uTime, uChaos, uBoost, uReality, uAspect, uLite;
uniform vec2 uMouse, uRes;
varying vec2 vUv;

float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p){ float n = h21(p); return vec2(n, h21(p + n)); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
// x: відстань до межі клітин, y: id клітини, z: відстань до центру клітини
vec3 voro(vec2 p, float t){
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  vec2 id1 = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = h22(i + g);
    o = 0.5 + 0.42 * sin(t * 0.25 + 6.2831 * o);
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id1 = i + g; } else if (d < d2) { d2 = d; }
  }
  return vec3(sqrt(d2) - sqrt(d1), h21(id1), sqrt(d1));
}

void main(){
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  vec2 m = (uMouse - 0.5) * vec2(uAspect, 1.0);
  float t = uTime;
  vec2 par = m * 0.05;
  float md = length(p - m);
  float reveal = 0.4 + 1.5 * exp(-md * md * 7.0);

  // 1. Туманність
  vec2 q = p * 1.5 + par;
  vec2 w = vec2(fbm(q + t * 0.02), fbm(q + vec2(5.2, 1.3) - t * 0.015));
  float neb = fbm(q * 1.3 + w * 1.8 + t * 0.012);
  vec3 col = vec3(0.11, 0.03, 0.01) * smoothstep(0.36, 0.95, neb);
  col += vec3(0.05, 0.012, 0.004) * smoothstep(0.6, 1.0, neb);

  // 2. Нейронна сітка з імпульсами
  vec3 v = voro(p * (uLite > 0.5 ? 3.6 : 4.6) + par * 3.0 + w * 0.55, t);
  float edge = 1.0 - smoothstep(0.0, 0.04 + 0.03 * uChaos, v.x);
  float pulse = pow(0.5 + 0.5 * sin(v.z * 14.0 - t * (2.2 + uBoost * 4.0) + v.y * 40.0), 16.0);
  float webI = (0.068 + 0.1 * uChaos + 0.12 * uBoost) * reveal * smoothstep(0.2, 0.75, neb + 0.25);
  col += vec3(1.0, 0.42, 0.14) * edge * webI * (0.5 + 1.8 * pulse);
  col += vec3(1.0, 0.62, 0.28) * exp(-v.z * v.z * 700.0) * 0.1 * reveal;

  // 3. Інженерна сітка: дрібна, крупна, хрести у вузлах
  vec2 px = uv * uRes;
  vec2 g1 = abs(fract(px / 48.0 - 0.5) - 0.5) * 48.0;
  vec2 g2 = abs(fract(px / 240.0 - 0.5) - 0.5) * 240.0;
  float minor = 1.0 - smoothstep(0.0, 1.0, min(g1.x, g1.y));
  float major = 1.0 - smoothstep(0.0, 1.2, min(g2.x, g2.y));
  float cross = (1.0 - smoothstep(0.0, 1.2, g2.x)) * step(g2.y, 7.0) + (1.0 - smoothstep(0.0, 1.2, g2.y)) * step(g2.x, 7.0);
  col += vec3(1.0, 0.82, 0.66) * (minor * 0.01 + major * 0.016 + cross * 0.06) * reveal;

  // 4. Скан-промінь, що підпалює сітку
  float sy = 1.0 - fract(t * 0.055);
  float scan = exp(-pow((uv.y - sy) * 70.0, 2.0));
  col += vec3(1.0, 0.45, 0.18) * scan * (0.035 + edge * 0.35);

  // 5. Сонарні кільця з центру
  float rt = fract(t / 7.0);
  float ring = exp(-pow((length(p) - rt * 1.5) * 55.0, 2.0)) * (1.0 - rt);
  col += vec3(1.0, 0.4, 0.15) * ring * (0.07 + 0.25 * edge);

  col *= 1.0 - 0.55 * dot(p, p);
  gl_FragColor = vec4(col * uReality, 1.0);
}
`;

// Глибокий пил: тисячі тьмяних іскор далеко позаду сцени, з паралаксом від курсора.
export const deepVertex = /* glsl */ `
uniform float uTime, uSize, uReality;
uniform vec2 uPar;
attribute vec4 seed;
varying float vA;
varying vec3 vC;
void main(){
  vec3 p = position;
  float depth = clamp((-p.z - 2.0) / 40.0, 0.0, 1.0);
  p.x = mod(p.x + uTime * (0.04 + seed.x * 0.12) + 30.0, 60.0) - 30.0;
  p.y += sin(uTime * 0.2 + seed.y * 6.28) * 0.3;
  p.xy += uPar * (1.0 - depth) * 2.2;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.55 + 0.45 * sin(uTime * (0.6 + seed.z * 2.5) + seed.w * 30.0);
  vA = (0.1 + 0.25 * seed.w) * tw * (1.0 - depth * 0.6) * uReality;
  vC = mix(vec3(0.85, 0.35, 0.12), vec3(1.0, 0.8, 0.55), seed.z);
  gl_PointSize = uSize * (0.6 + seed.y * 1.6) * (1.0 - depth * 0.55);
}
`;

export const deepFragment = /* glsl */ `
varying float vA;
varying vec3 vC;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vC * vA * a * a, 1.0);
}
`;
