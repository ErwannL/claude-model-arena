'use strict';
/* ===== Petite couche WebGL2 maison ===== */
let gl, GLCANVAS;
function initGL(canvas) {
  GLCANVAS = canvas;
  gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 indisponible');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float manquant');
  gl.getExtension('OES_texture_float_linear');
  return gl;
}
class Prog {
  constructor(name, vs, fs) {
    this.name = name;
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s); const lines = src.split('\n');
        const m = /ERROR: \d+:(\d+)/.exec(log); let ctx = '';
        if (m) { const n = +m[1]; ctx = lines.slice(Math.max(0, n - 4), n + 2).map((l, i) => (n - 3 + i) + ': ' + l).join('\n'); }
        throw new Error(`[${name}] shader ${type === gl.VERTEX_SHADER ? 'VS' : 'FS'}: ${log}\n${ctx}`);
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`[${name}] link: ` + gl.getProgramInfoLog(p));
    this.p = p; this.loc = {};
  }
  use() { gl.useProgram(this.p); return this; }
  L(n) { let l = this.loc[n]; if (l === undefined) { l = gl.getUniformLocation(this.p, n); this.loc[n] = l; } return l; }
  f(n, v) { const l = this.L(n); if (l !== null) gl.uniform1f(l, v); return this; }
  i(n, v) { const l = this.L(n); if (l !== null) gl.uniform1i(l, v); return this; }
  v(n, a) { const l = this.L(n); if (l === null) return this; switch (a.length) { case 2: gl.uniform2fv(l, a); break; case 3: gl.uniform3fv(l, a); break; case 4: gl.uniform4fv(l, a); break; } return this; }
  m(n, a) { const l = this.L(n); if (l !== null) gl.uniformMatrix4fv(l, false, a); return this; }
  fv(n, a) { const l = this.L(n); if (l !== null) gl.uniform1fv(l, a); return this; }
  v4a(n, a) { const l = this.L(n); if (l !== null) gl.uniform4fv(l, a); return this; }
  tex(n, unit, t, target) { const l = this.L(n); if (l === null) return this; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target || gl.TEXTURE_2D, t); gl.uniform1i(l, unit); return this; }
}
function mkTex(w, h, ifmt, fmt, type, { filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, data = null, mip = false } = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}
function mkFBO(w, h, { color = true, depth = false, fmt = 'rgba16f', filter } = {}) {
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  const o = { fb, w, h, tex: null, depth: null };
  if (color) {
    const f = fmt === 'rgba16f' ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : fmt === 'rgba8' ? [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE] : [gl.RGBA32F, gl.RGBA, gl.FLOAT];
    o.tex = mkTex(w, h, f[0], f[1], f[2], { filter: filter || gl.LINEAR });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.tex, 0);
  } else { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
  if (depth) {
    o.depth = mkTex(w, h, gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT, { filter: gl.NEAREST });
    if (depth === 'shadow') { gl.bindTexture(gl.TEXTURE_2D, o.depth); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, o.depth, 0);
  }
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplet ' + st.toString(16));
  return o;
}
// FBO partageant le depth d'un autre
function mkFBOShared(colorTex, depthTex, w, h) {
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
  if (depthTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO partagé incomplet ' + st.toString(16));
  return { fb, w, h };
}
function bindFBO(f, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.fb : null); gl.viewport(0, 0, w || f.w, h || f.h); }
function mkVAO(layout, vbo, ibo) { // layout: [[loc, size, type, normalized, stride, offset, divisor]]
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  for (const [loc, size, type, norm, stride, off, div] of layout) {
    gl.enableVertexAttribArray(loc);
    if (type === gl.FLOAT || norm) gl.vertexAttribPointer(loc, size, type, norm, stride, off); else gl.vertexAttribIPointer(loc, size, type, stride, off);
    if (div) gl.vertexAttribDivisor(loc, div);
  }
  if (ibo) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bindVertexArray(null); return vao;
}
function mkBuf(data, target = gl.ARRAY_BUFFER) { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; }
