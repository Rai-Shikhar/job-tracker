/*
 * fx.js — the live background of the popup and the board, after a
 * photographic darkroom: black, a low red safelight glowing from above, a fine
 * dot grid, film grain, and a few specks of dust drifting up through the light.
 *
 * Colours come from CSS (--fx-* in base.css), so day and night each get their
 * own version, and switching modes blends smoothly.
 *
 * It is careful with the computer:
 *   - at most ~30 frames a second, and it stops completely when hidden
 *   - one still frame when the system asks for reduced motion
 *   - if WebGL isn't available, the canvas hides and the plain colour shows
 */
(() => {
  const canvas = document.getElementById("fx");
  if (!canvas) return;

  const gl =
    canvas.getContext("webgl", { antialias: false, premultipliedAlpha: false, powerPreference: "low-power" }) ||
    canvas.getContext("experimental-webgl");
  if (!gl) {
    canvas.hidden = true;
    return;
  }

  const VERTEX = `
    attribute vec2 a;
    void main() { gl_Position = vec4(a, 0.0, 1.0); }
  `;

  const FRAGMENT = `
    precision mediump float;
    uniform vec2 r;          // canvas size in pixels
    uniform float t;         // seconds
    uniform vec2 m;          // pointer 0..1, eased
    uniform vec3 bg;         // page background
    uniform vec3 ca;         // the one ink colour
    uniform vec3 cb;         // grid / rule colour
    uniform float strength;
    uniform float grain;
    uniform float light;     // unused here; kept so the CSS stays uniform
    uniform float scale;     // canvas pixels per CSS pixel

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 px = gl_FragCoord.xy / scale;           // CSS pixels
      vec2 uv = gl_FragCoord.xy / r;
      vec3 col = bg;

      // the safelight: a low glow from just above the top edge
      vec2 q = (uv - vec2(0.5 + (m.x - 0.5) * 0.15, 1.12)) * vec2(r.x / r.y, 1.0);
      col += ca * exp(-length(q) * 2.6) * 0.16 * strength;

      // a fine dot grid every 16 CSS pixels
      vec2 g = mod(px, 16.0);
      float dot = step(g.x, 1.0) * step(g.y, 1.0);
      col = mix(col, cb, dot * 0.9);

      // a few specks drifting upward, like dust in the developer tray
      vec2 cell = floor((px + vec2(0.0, t * 9.0)) / 48.0);
      vec2 f = fract((px + vec2(0.0, t * 9.0)) / 48.0);
      float h = hash(cell);
      if (h > 0.93) {
        vec2 o = vec2(hash(cell + 3.7), hash(cell + 9.1));
        float d = length((f - o) * 48.0);
        float tw = 0.5 + 0.5 * sin(t * (0.8 + h * 2.0) + h * 30.0);
        col = mix(col, ca, smoothstep(1.6, 0.2, d) * tw * 0.85 * strength);
      }

      // film grain
      col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) * grain;
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }

  let program;
  try {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch {
    canvas.hidden = true;
    return;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const u = {};
  for (const name of ["r", "t", "m", "bg", "ca", "cb", "strength", "grain", "light", "scale"]) u[name] = gl.getUniformLocation(program, name);

  /* ------------------------------ colours ------------------------------ */

  function hexToRgb(value) {
    let hex = String(value || "").trim().replace("#", "");
    if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
    const n = parseInt(hex, 16);
    if (Number.isNaN(n) || hex.length !== 6) return [0, 0, 0];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function readLook() {
    const css = getComputedStyle(document.documentElement);
    const num = (name, fallback) => {
      const value = parseFloat(css.getPropertyValue(name));
      return Number.isNaN(value) ? fallback : value;
    };
    return {
      bg: hexToRgb(css.getPropertyValue("--fx-bg")),
      ca: hexToRgb(css.getPropertyValue("--fx-a")),
      cb: hexToRgb(css.getPropertyValue("--fx-b")),
      strength: num("--fx-strength", 1),
      grain: num("--fx-grain", 0.05),
      light: num("--fx-light", 0),
    };
  }

  let from = readLook();
  let to = from;
  let blendStart = 0;
  const BLEND_MS = 600;
  const lerp = (x, y, e) => x + (y - x) * e;
  const lerp3 = (x, y, e) => x.map((v, i) => lerp(v, y[i], e));

  function currentLook(now) {
    const k = Math.min(1, (now - blendStart) / BLEND_MS);
    const e = k * k * (3 - 2 * k);
    return {
      bg: lerp3(from.bg, to.bg, e),
      ca: lerp3(from.ca, to.ca, e),
      cb: lerp3(from.cb, to.cb, e),
      strength: lerp(from.strength, to.strength, e),
      grain: lerp(from.grain, to.grain, e),
      light: e < 0.5 ? from.light : to.light,
      done: k >= 1,
    };
  }

  new MutationObserver(() => {
    const now = performance.now();
    from = currentLook(now);
    to = readLook();
    blendStart = now;
    wake();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  /* ------------------------------- sizing ------------------------------ */

  const SCALE = Math.min(window.devicePixelRatio || 1, 2); // full resolution: the dot grid needs sharp pixels
  function resize() {
    const width = Math.max(1, Math.round(canvas.clientWidth * SCALE));
    const height = Math.max(1, Math.round(canvas.clientHeight * SCALE));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
  }
  window.addEventListener("resize", () => {
    resize();
    wake();
  });

  /* ------------------------------ pointer ------------------------------ */

  const pointer = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
  window.addEventListener(
    "pointermove",
    (event) => {
      pointer.tx = event.clientX / Math.max(1, window.innerWidth);
      pointer.ty = 1 - event.clientY / Math.max(1, window.innerHeight);
    },
    { passive: true }
  );

  /* ------------------------------- drawing ----------------------------- */

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const startedAt = performance.now();
  let frame = 0;
  let lastDraw = 0;

  function draw(now) {
    resize();
    pointer.x += (pointer.tx - pointer.x) * 0.035;
    pointer.y += (pointer.ty - pointer.y) * 0.035;
    const look = currentLook(now);
    gl.uniform2f(u.r, canvas.width, canvas.height);
    gl.uniform1f(u.t, still.matches ? 20.0 : (now - startedAt) / 1000 + 20.0);
    gl.uniform2f(u.m, pointer.x, pointer.y);
    gl.uniform3fv(u.bg, look.bg);
    gl.uniform3fv(u.ca, look.ca);
    gl.uniform3fv(u.cb, look.cb);
    gl.uniform1f(u.strength, look.strength);
    gl.uniform1f(u.grain, look.grain);
    gl.uniform1f(u.light, look.light);
    gl.uniform1f(u.scale, SCALE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.classList.add("ready");
    return look.done;
  }

  function loop(now) {
    frame = 0;
    if (document.hidden) return;
    let settled = false;
    if (now - lastDraw >= 33) {
      settled = draw(now);
      lastDraw = now;
    }
    if (still.matches && settled) return;
    frame = requestAnimationFrame(loop);
  }

  function wake() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(loop);
  }

  document.addEventListener("visibilitychange", wake);
  still.addEventListener?.("change", wake);
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    canvas.hidden = true;
  });

  wake();
})();
