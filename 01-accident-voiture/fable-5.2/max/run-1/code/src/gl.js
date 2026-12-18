// gl.js — petites aides WebGL2 : programmes, maillages, cibles de rendu.

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 indisponible');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float indisponible');
  gl.getExtension('OES_texture_float_linear');
  return gl;
}

function compile(gl, type, src, name) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    const lines = src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n');
    throw new Error(`Shader ${name} (${type === gl.VERTEX_SHADER ? 'vs' : 'fs'}) : ${log}\n${lines}`);
  }
  return s;
}

export class Program {
  constructor(gl, name, vs, fs, attribs) {
    this.gl = gl; this.name = name;
    const p = this.p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs, name));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs, name));
    if (attribs) for (const k in attribs) gl.bindAttribLocation(p, attribs[k], k);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link ${name}: ${gl.getProgramInfoLog(p)}`);
    this.u = {}; this.samplers = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    let unit = 0;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      const base = info.name.replace(/\[0\]$/, '');
      const loc = gl.getUniformLocation(p, info.name);
      this.u[base] = { loc, type: info.type, size: info.size };
      if (info.type === gl.SAMPLER_2D || info.type === gl.SAMPLER_2D_SHADOW || info.type === gl.SAMPLER_CUBE) {
        this.samplers[base] = unit++;
      }
    }
  }
  use() { this.gl.useProgram(this.p); return this; }
  // set({uName: value, ...}) — nombre, tableau, Float32Array ou {tex}
  set(vals) {
    const gl = this.gl;
    for (const k in vals) {
      const d = this.u[k]; if (!d) continue;
      const v = vals[k];
      switch (d.type) {
        case gl.FLOAT: if (d.size > 1) gl.uniform1fv(d.loc, v); else gl.uniform1f(d.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(d.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(d.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(d.loc, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(d.loc, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(d.loc, false, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(d.loc, false, v); break;
        case gl.SAMPLER_2D: case gl.SAMPLER_2D_SHADOW: {
          const unit = this.samplers[k];
          gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex || v); gl.uniform1i(d.loc, unit); break;
        }
        default: throw new Error('type uniform non géré ' + k);
      }
    }
    return this;
  }
}

// Emplacements d'attributs fixes, partagés par tous les programmes.
export const ATTR = { aPos: 0, aNrm: 1, aCol: 2, aMat: 3, aI0: 4, aI1: 5, aI2: 6, aI3: 7 };

// Maillage : data = {pos:Float32Array, nrm, col, mat (2 comp.), idx?}
export class Mesh {
  constructor(gl, d, dynamic = false) {
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.count = d.pos.length / 3;
    this.buffers = {};
    const put = (arr, loc, size) => {
      if (!arr) return;
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    this.buffers.pos = put(d.pos, ATTR.aPos, 3);
    this.buffers.nrm = put(d.nrm, ATTR.aNrm, 3);
    this.buffers.col = put(d.col, ATTR.aCol, 3);
    this.buffers.mat = put(d.mat, ATTR.aMat, 2);
    if (d.idx) {
      this.ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.idx, gl.STATIC_DRAW);
      this.indexed = true; this.count = d.idx.length; this.idxType = d.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    }
    gl.bindVertexArray(null);
    this.instances = 0;
  }
  // Attributs par instance : tableau Float32Array de `stride` flottants → aI0.. (vec4 chacun)
  setInstances(data, stride, dynamic = false) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    if (!this.ibuf) this.ibuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ibuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    const n = stride / 4;
    for (let i = 0; i < n; i++) {
      const loc = ATTR.aI0 + i;
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, stride * 4, i * 16);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    this.instances = data.length / stride;
    return this;
  }
  update(name, arr) {
    const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[name]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr);
  }
  draw(instances) {
    const gl = this.gl; gl.bindVertexArray(this.vao);
    const n = instances !== undefined ? instances : this.instances;
    if (this.ibuf) {
      if (n <= 0) return;
      if (this.indexed) gl.drawElementsInstanced(gl.TRIANGLES, this.count, this.idxType, 0, n);
      else gl.drawArraysInstanced(gl.TRIANGLES, 0, this.count, n);
    } else if (this.indexed) gl.drawElements(gl.TRIANGLES, this.count, this.idxType, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, this.count);
  }
}

export function texture(gl, w, h, { internal = gl.RGBA16F, format = gl.RGBA, type = gl.HALF_FLOAT, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, data = null, compare = false } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (compare) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  return { tex, w, h };
}

// Cible de rendu : couleur (optionnelle) + profondeur (texture, optionnelle)
export function target(gl, w, h, { color = true, depth = false, internal, filter, depthCompare = false, colorTex = null } = {}) {
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const t = { fbo, w, h };
  if (colorTex) { t.color = colorTex; gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex.tex, 0); }
  else if (color) {
    const itl = internal || gl.RGBA16F;
    const fmt = { [gl.RGBA16F]: [gl.RGBA, gl.HALF_FLOAT], [gl.RGBA32F]: [gl.RGBA, gl.FLOAT], [gl.R16F]: [gl.RED, gl.HALF_FLOAT], [gl.R8]: [gl.RED, gl.UNSIGNED_BYTE], [gl.RGBA8]: [gl.RGBA, gl.UNSIGNED_BYTE] }[itl];
    t.color = texture(gl, w, h, { internal: itl, format: fmt[0], type: fmt[1], filter: filter || gl.LINEAR });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.color.tex, 0);
  } else { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
  if (depth) {
    t.depth = texture(gl, w, h, { internal: gl.DEPTH_COMPONENT32F, format: gl.DEPTH_COMPONENT, type: gl.FLOAT, filter: depthCompare ? gl.LINEAR : gl.NEAREST, compare: depthCompare });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t.depth.tex, 0);
  }
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplet ' + st.toString(16));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return t;
}

export function bind(gl, t, w, h) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
  gl.viewport(0, 0, t ? t.w : w, t ? t.h : h);
}

let fsTri = null;
export function drawFullscreen(gl) {
  if (!fsTri) {
    fsTri = gl.createVertexArray(); gl.bindVertexArray(fsTri);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(fsTri); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
