/* The threads: gold ribbons that lie down side by side and turn out to be a photograph. Scrolling turns
   every strip over to show the next one. Plain WebGL, no library.
   Threads(canvas, {photos:[url], rect(w,h) -> [x,y,w,h], strips}) returns {draw(s), ready}, or null where
   WebGL is missing; the page then keeps its ordinary pictures.
   s = 0: gold ribbons. s = 1: first photo. s = 2: second photo, and so on. */
function Threads(canvas, o) {
  "use strict";
  const gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) return null;
  const N = o.strips || 84, M = 56;
  const VS = `
attribute vec3 p; // strip 0..1, across -.5...5, along 0..1
uniform vec2 res; uniform vec4 rect; uniform float gather, turn, time, n, narrow;
varying vec2 uv; varying float side, light, gold;
const float PI = 3.14159265;
float ease(float x){ x = clamp(x, 0., 1.); return x*x*(3.-2.*x); }
void main(){
  float u = p.x, a = p.y, v = p.z, w = rect.z / n;
  // lying flat: one upright strip of the photograph
  float q = ease(turn * 1.7 - u * .7), ang = PI * q, bow = sin(PI * q);
  vec3 f = vec3(rect.x + (u + a / n) * rect.z, rect.y + v * rect.w, 0.);
  f.x += a * w * (cos(ang) - 1.) + bow * sin(v * 3.1 + u * 5. + .6) * rect.z * .055;
  f.y += bow * sin(u * 9. + v * 2.) * rect.w * .035;
  f.z = a * w * sin(ang) + bow * (60. + 90. * sin(u * 6.28 + v * 2.));
  side = q < .5 ? 0. : 1.;
  // flying: a ribbon that twists on its way across the page
  float k = v * 1.18 - .09, t = time * .22;
  vec2 c = mix(vec2(res.x * 1.06, -res.y * .10), vec2(res.x * .50, res.y * 1.12), k);
  c += vec2(sin(k * 4.4 + t) * res.x * .085, cos(k * 3.2 - t * .8) * res.y * .05);
  if (narrow > .5) { c = mix(vec2(res.x * 1.12, res.y * .30), vec2(-res.x * .12, res.y * .50), k); c += vec2(0., sin(k * 5. + t) * res.y * .07); }
  float tw = 1.1 + k * 4.1 + sin(t * .9) * .22 + sin(k * 3. + t) * .25, span = (narrow > .5 ? res.y * .36 : res.x * .40) * (.82 + .25 * sin(k * 3.3 + 1.));
  vec2 dir = narrow > .5 ? normalize(vec2(.25, 1.)) : normalize(vec2(1., .36));
  float off = (u - .5) * span + a * max(1.3, span / n * .62 * abs(cos(tw)) + .5);
  vec3 r = vec3(c + dir * off * cos(tw), off * sin(tw));
  r.y += sin(u * 11. + k * 6. + t * 1.6) * 7.;
  float g = ease(gather * 1.55 - u * .30 - (1. - v) * .25);
  vec3 P = mix(r, f, g);
  float persp = 1500. / (1500. - P.z);
  vec2 mid = res * .5, xy = mid + (P.xy - mid) * mix(persp, mix(1., persp, step(.001, bow)), g);
  light = mix(.66 + .42 * sin(tw * 1. + u * 2.2 + .4), 1. - .30 * bow, g);
  gold = 1. - ease((g - .45) / .5);
  uv = vec2(u + a / n * (side > .5 ? -1. : 1.) , v);
  gl_Position = vec4(xy / res * vec2(2., -2.) + vec2(-1., 1.), -P.z / 3000., 1.);
}`;
  const FS = `
precision mediump float;
varying vec2 uv; varying float side, light, gold;
uniform sampler2D ta, tb; uniform vec4 ca, cb; uniform float u0;
void main(){
  vec3 a = texture2D(ta, ca.xy + uv * ca.zw).rgb, b = texture2D(tb, cb.xy + uv * cb.zw).rgb;
  vec3 pic = side > .5 ? b : a;
  float l = clamp(light, 0., 1.1);
  vec3 m = l < .55 ? mix(vec3(.30,.20,.05), vec3(.72,.50,.13), l / .55) : mix(vec3(.72,.50,.13), vec3(.99,.86,.52), (l - .55) / .55);
  // one thread in six is ink
  float ink = step(5., mod(floor(uv.x * u0), 6.));
  m = mix(m, vec3(.12,.105,.08) + l * .10, ink);
  gl_FragColor = vec4(mix(pic * min(light, 1.), m, gold), 1.);
}`;
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram();
  try { gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null; } catch (e) { console.warn(e); return null; }
  gl.useProgram(pr);
  const V = [], I = [];
  for (let i = 0; i < N; i++) for (let j = 0; j <= M; j++) {
    const b = V.length / 3, u = (i + .5) / N;
    V.push(u, -.5, j / M, u, .5, j / M);
    if (j < M) I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
  const U = {}; for (const k of ["res", "rect", "gather", "turn", "time", "n", "narrow", "ta", "tb", "ca", "cb", "u0"]) U[k] = gl.getUniformLocation(pr, k);
  gl.enable(gl.DEPTH_TEST); gl.uniform1i(U.ta, 0); gl.uniform1i(U.tb, 1); gl.uniform1f(U.n, N); gl.uniform1f(U.u0, N);
  // pictures load when they are nearly needed; until then a strip is the page's own pale tone
  const T = o.photos.map(() => null);
  const load = (i) => {
    if (i < 0 || i >= T.length || T[i]) return;
    const t = T[i] = { tex: gl.createTexture(), w: 1, h: 1 };
    gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([232, 226, 212]));
    const im = new Image(); im.crossOrigin = "anonymous";
    im.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      t.w = im.naturalWidth; t.h = im.naturalHeight; t.ok = true; if (o.onload) o.onload();
    };
    im.src = o.photos[i];
  };
  const cover = (t, r) => { const A = r[2] / r[3], B = t.w / t.h; if (B > A) { const z = A / B; return [(1 - z) / 2, 0, z, 1]; } const z = B / A; return [0, (1 - z) / 2, 1, z]; };
  let W = 0, H = 0;
  const size = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, w < 760 ? 2 : 1.75);
    if (w === W && h === H && canvas.width === Math.round(w * d)) return; W = w; H = h;
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); gl.viewport(0, 0, canvas.width, canvas.height);
  };
  return {
    draw(s, time) {
      size(); if (!W || !H) return;
      const last = T.length, x = Math.max(0, Math.min(s, last)), i = x < 1 ? 0 : Math.min(Math.floor(x) - 1, last - 1), turn = x < 1 ? 0 : x - 1 - i;
      load(i); load(i + 1); load(i + 2);
      const r = o.rect(W, H), a = T[i], b = T[Math.min(i + 1, last - 1)];
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(U.res, W, H); gl.uniform4f(U.rect, ...r); gl.uniform1f(U.gather, Math.min(1, x)); gl.uniform1f(U.turn, turn); gl.uniform1f(U.time, time); gl.uniform1f(U.narrow, W < 760 ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a.tex); gl.uniform4f(U.ca, ...cover(a, r));
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.uniform4f(U.cb, ...cover(b, r));
      gl.drawElements(gl.TRIANGLES, I.length, gl.UNSIGNED_SHORT, 0);
    },
  };
}
