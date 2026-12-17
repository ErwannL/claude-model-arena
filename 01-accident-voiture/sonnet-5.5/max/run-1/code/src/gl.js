// ───────────────────────────────────────────────────────────────────────────
//  gl.js — petite couche WebGL2 : programmes, tampons, textures, cibles de rendu, UBO.
// ───────────────────────────────────────────────────────────────────────────
(function (G) {
  const F = G.F;

  F.GL = class GLHelper {
    constructor(canvas, opts = {}) {
      const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', ...opts });
      if (!gl) throw new Error('WebGL2 indisponible');
      this.canvas = canvas;
      this.ext = {
        cbf: gl.getExtension('EXT_color_buffer_float'),
        cbh: gl.getExtension('EXT_color_buffer_half_float'),
        flin: gl.getExtension('OES_texture_float_linear'),
        fblend: gl.getExtension('EXT_float_blend'),
        clip: gl.getExtension('EXT_clip_control'),
        aniso: gl.getExtension('EXT_texture_filter_anisotropic'),
      };
      if (!this.ext.cbf) throw new Error('EXT_color_buffer_float manquant');
      this.programs = new Map();
      this.quadVAO = gl.createVertexArray();
      this.emptyVAO = this.quadVAO;
      this.stats = { draws: 0, tris: 0 };
      if (this.ext.clip) this.ext.clip.clipControlEXT(this.ext.clip.LOWER_LEFT_EXT, this.ext.clip.ZERO_TO_ONE_EXT);
      else throw new Error('EXT_clip_control manquant (reversed-Z)');
    }

    // ── programmes ─────────────────────────────────────────────────────────
    program(name, vs, fs, defines = '') {
      const gl = this.gl;
      const key = name;
      const mk = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const log = gl.getShaderInfoLog(s);
          const lines = src.split('\n');
          const m = /ERROR: \d+:(\d+)/.exec(log); let ctx = '';
          if (m) { const ln = +m[1]; ctx = lines.slice(Math.max(0, ln - 4), ln + 2).map((l, i) => (Math.max(0, ln - 4) + i + 1) + ': ' + l).join('\n'); }
          throw new Error(`Shader ${name} (${type === gl.VERTEX_SHADER ? 'VS' : 'FS'}) : ${log}\n${ctx}`);
        }
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link ${name} : ${gl.getProgramInfoLog(p)}`);
      const prog = { p, name, u: {}, gl };
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(p, i); const nm = info.name.replace(/\[0\]$/, '');
        prog.u[nm] = gl.getUniformLocation(p, info.name);
      }
      const bi = gl.getUniformBlockIndex(p, 'G');
      if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
      this.programs.set(key, prog);
      return prog;
    }
    use(prog) { this.gl.useProgram(prog.p); this.cur = prog; return prog; }

    // ── tampons ────────────────────────────────────────────────────────────
    buffer(data, target = this.gl.ARRAY_BUFFER, usage = this.gl.STATIC_DRAW) {
      const gl = this.gl, b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage); return b;
    }
    // VAO avec attributs entrelacés : layout = [{loc, size, type?, norm?, offset}], stride en octets
    vao(vbo, layout, stride, ibo = null, instVbo = null, instLayout = null, instStride = 0) {
      const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      for (const a of layout) { gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, a.type || gl.FLOAT, !!a.norm, stride, a.offset); }
      if (instVbo) {
        gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
        for (const a of instLayout) { gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, a.type || gl.FLOAT, !!a.norm, instStride, a.offset); gl.vertexAttribDivisor(a.loc, 1); }
      }
      if (ibo) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bindVertexArray(null);
      return v;
    }

    // ── textures ───────────────────────────────────────────────────────────
    tex2D(w, h, internal, format, type, data = null, o = {}) {
      const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.min || o.filter || gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, o.filter || gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.wrap || gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.wrap || gl.CLAMP_TO_EDGE);
      if (o.aniso && this.ext.aniso) gl.texParameterf(gl.TEXTURE_2D, this.ext.aniso.TEXTURE_MAX_ANISOTROPY_EXT, o.aniso);
      if (o.mips) gl.generateMipmap(gl.TEXTURE_2D);
      return t;
    }
    // cible de rendu : { fbo, tex[], depth, w, h }
    target(w, h, { colors = [{ internal: this.gl.RGBA16F, format: this.gl.RGBA, type: this.gl.HALF_FLOAT }], depth = false, filter = this.gl.LINEAR, mips = false } = {}) {
      const gl = this.gl, fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const tex = colors.map((c, i) => {
        const t = this.tex2D(w, h, c.internal, c.format, c.type, null, { filter: c.filter || filter, min: mips ? gl.LINEAR_MIPMAP_LINEAR : undefined, mips: false });
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); return t;
      });
      gl.drawBuffers(colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      let dtex = null;
      if (depth) {
        dtex = this.tex2D(w, h, gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT, null, { filter: gl.NEAREST });
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dtex, 0);
      }
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplet 0x' + st.toString(16) + ` (${w}x${h})`);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, tex, depth: dtex, w, h };
    }
    shadowTarget(size) {
      const gl = this.gl, fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const t = this.tex2D(size, size, gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT, null, { filter: gl.LINEAR });
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Shadow FBO incomplet 0x' + st.toString(16));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, depth: t, w: size, h: size };
    }
    bindTex(unit, tex, target = this.gl.TEXTURE_2D) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, tex); }
    setTargets(t) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null); if (t) gl.viewport(0, 0, t.w, t.h); }

    // dessin plein écran (triangle)
    fsq() { const gl = this.gl; gl.bindVertexArray(this.quadVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); this.stats.draws++; }
  };

  // ── Écriture à plat d'un UBO std140 (tout en vec4/mat4) ───────────────────
  F.UBO = class {
    constructor(gl, floats, binding = 0) {
      this.gl = gl; this.data = new Float32Array(floats); this.buf = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.buf); gl.bufferData(gl.UNIFORM_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, binding, this.buf);
    }
    upload() { const gl = this.gl; gl.bindBuffer(gl.UNIFORM_BUFFER, this.buf); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.data); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
