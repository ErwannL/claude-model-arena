// Debris: glass shards (pre-simulated ballistics with bounces), the runaway hubcap
// (flight, roll, then the accelerating wobble of a spinning disc), skid marks and furrows,
// and the visible headlight beams.
import * as THREE from 'three';
import { mulberry32, smoothstep, clamp, lerp } from '../lib/rng.js';
import { groundHeight } from '../world/layout.js';
import { patchMaterial } from '../world/fog.js';
import { CAR } from '../car/model.js';

// ------------------------------------------------------------ shards ------
export function createShards(track, bursts) {
  const R = mulberry32(31337);
  const rate = 120, dur = 5;
  const shards = [];
  const q = new THREE.Quaternion(), v = new THREE.Vector3();
  for (const b of bursts) {
    const st = track.sample(b.t);
    const vel = track.velocity(b.t);
    q.set(st.q[0], st.q[1], st.q[2], st.q[3]);
    for (let i = 0; i < b.n; i++) {
      // a point on the greenhouse (model space), to world
      const lx = lerp(-1.6, 0.6, R()), ly = lerp(0.95, 1.25, R()), lz = (R() < 0.5 ? -1 : 1) * lerp(0.45, 0.75, R());
      v.set(lx - CAR.com.x, ly - CAR.com.y, lz - CAR.com.z).applyQuaternion(q);
      let p = [st.p[0] + v.x, st.p[1] + v.y, st.p[2] + v.z];
      let u = [vel[0] * (0.45 + 0.4 * R()) + (R() - 0.5) * 5, Math.abs(vel[1]) * 0.3 + 1.0 + R() * 3.5, vel[2] * (0.45 + 0.4 * R()) + (R() - 0.5) * 5];
      const traj = new Float32Array(rate * dur * 3);
      let rest = false;
      for (let k = 0; k < rate * dur; k++) {
        if (!rest) {
          const dt = 1 / rate;
          u[1] -= 9.81 * dt;
          u = u.map((c) => c * (1 - 0.4 * dt));
          p = [p[0] + u[0] * dt, p[1] + u[1] * dt, p[2] + u[2] * dt];
          const g = groundHeight(p[0], p[2]) + 0.005;
          if (p[1] < g) {
            p[1] = g; u[1] = -u[1] * 0.22; u[0] *= 0.45; u[2] *= 0.45;
            if (Math.hypot(u[0], u[1], u[2]) < 0.35) rest = true;
          }
        }
        traj.set(p, k * 3);
      }
      shards.push({ t0: b.t, traj, axis: new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), spin: 8 + R() * 30, s: 0.012 + R() * R() * 0.05 });
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0.1, 0.2, 0.3, 0.05, 1.0], 3));
  geo.computeVertexNormals();
  const mat = patchMaterial(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.35, 0.45, 0.45), metalness: 0.6, roughness: 0.04, side: THREE.DoubleSide, envMapIntensity: 2.0, emissive: new THREE.Color(0.0, 0.0, 0.0) }), { key: 'shard' });
  const mesh = new THREE.InstancedMesh(geo, mat, shards.length);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  function update(t) {
    shards.forEach((s, i) => {
      const age = t - s.t0;
      if (age < 0) { m.makeScale(0, 0, 0); mesh.setMatrixAt(i, m); return; }
      const f = Math.min(age * rate, rate * dur - 1.001);
      const k = Math.floor(f), u = f - k;
      pos.set(lerp(s.traj[k * 3], s.traj[k * 3 + 3], u), lerp(s.traj[k * 3 + 1], s.traj[k * 3 + 4], u), lerp(s.traj[k * 3 + 2], s.traj[k * 3 + 5], u));
      const moving = Math.hypot(s.traj[k * 3] - s.traj[k * 3 + 3], s.traj[k * 3 + 1] - s.traj[k * 3 + 4]) > 1e-5;
      qq.setFromAxisAngle(s.axis, Math.min(age, 1.6) * s.spin);
      sc.setScalar(s.s);
      m.compose(pos, qq, sc);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}

// ------------------------------------------------------------ hubcap ------
export function createHubcap(hubGeometry, material, plan) {
  // plan: { t0, p0:[x,y,z], v0:[..], land:[x,z], rollEnd:[x,z], tEnd }
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(hubGeometry, material);
  mesh.castShadow = true;
  // hubGeometry has its axle along Z; we want the disc normal along local Y for "lying flat"
  mesh.rotation.x = -Math.PI / 2;
  group.add(mesh);
  group.visible = false;
  const P = plan;
  const flightEnd = P.t0 + P.flight;
  const rollEnd = flightEnd + P.roll;
  const wobEnd = rollEnd + P.wobble;
  const up = new THREE.Vector3(0, 1, 0);
  function update(t) {
    group.visible = t >= P.t0;
    if (!group.visible) return;
    const r = 0.18;
    if (t < flightEnd) {
      const a = t - P.t0;
      const x = P.p0[0] + P.v0[0] * a, z = P.p0[2] + P.v0[2] * a;
      const y = P.p0[1] + P.v0[1] * a - 4.9 * a * a;
      group.position.set(x, Math.max(y, groundHeight(x, z) + r), z);
      group.quaternion.setFromEuler(new THREE.Euler(a * 14, a * 3, Math.PI / 2 + a * 9));
      return;
    }
    if (t < rollEnd) {
      // roll on the rim along a tightening curve, slowing down, leaning more and more
      const u = (t - flightEnd) / P.roll;
      const e = 1 - (1 - u) * (1 - u);
      const ang = P.arc0 + (P.arc1 - P.arc0) * e;
      const rad = lerp(P.rad0, P.rad1, e);
      const x = P.c[0] + Math.cos(ang) * rad, z = P.c[1] + Math.sin(ang) * rad;
      const lean = lerp(0.12, 0.75, u * u);
      const yaw = -ang;
      const spin = P.spin0 * (t - flightEnd) * (1 - 0.5 * u);
      const gy = groundHeight(x, z);
      group.position.set(x, gy + r * Math.cos(lean), z);
      const qa = new THREE.Quaternion().setFromAxisAngle(up, yaw);
      const qb = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - lean);
      const qc = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin);
      group.quaternion.copy(qa).multiply(qb).multiply(qc);
      return;
    }
    // Euler's disk: tilt decays, precession accelerates (∝ 1/sqrt(tilt)), then it lies still
    const x = P.c[0] + Math.cos(P.arc1) * P.rad1, z = P.c[1] + Math.sin(P.arc1) * P.rad1;
    const gy = groundHeight(x, z);
    const u = clamp((t - rollEnd) / P.wobble, 0, 1);
    const tilt = 0.75 * Math.pow(1 - u, 1.6);
    // integrate the precession phase analytically-ish: phi = ∫ w0 / sqrt(tilt) dt
    const w0 = 7.0;
    const phi = P.arc1 + w0 * P.wobble * (1 - Math.pow(1 - u, 0.2)) / 0.2;
    group.position.set(x, gy + 0.005 + r * Math.sin(tilt) * 0.95, z);
    const axis = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi));
    group.quaternion.setFromAxisAngle(axis, tilt);
    group.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(up, P.restYaw));
  }
  return { group, update, times: { flightEnd, rollEnd, wobEnd } };
}

// ------------------------------------------------------- skid marks -------
export function createSkidMarks(sim) {
  const pos = [], att = [], idx = [];
  let base = 0;
  for (const list of sim.skid) {
    let prev = null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const nxt = list[i + 1] || null;
      const ref = nxt || prev;
      if (!ref) continue;
      if (prev && Math.hypot(s.x - prev.x, s.z - prev.z) > 1.6) prev = null;
      const dx = (nxt ? nxt.x - s.x : s.x - prev.x), dz = (nxt ? nxt.z - s.z : s.z - prev.z);
      const l = Math.hypot(dx, dz) || 1;
      const w = s.road ? 0.09 : 0.15;
      const nx = -dz / l * w, nz = dx / l * w;
      const y = groundHeight(s.x, s.z) + (s.road ? 0.05 : 0.02);
      pos.push(s.x + nx, y, s.z + nz, s.x - nx, y, s.z - nz);
      const a = s.a * (s.road ? 0.55 : 0.6);
      att.push(s.t, a, s.road ? 1 : 0, s.t, a, s.road ? 1 : 0);
      if (prev) { const b = base - 2; idx.push(b, b + 1, base, b + 1, base + 1, base); }
      base += 2;
      prev = s;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(att, 3));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uT: { value: 0 } },
    vertexShader: `attribute vec3 aS; varying vec3 vS; void main(){ vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uT; varying vec3 vS; void main(){ if (vS.x > uT) discard; float a = vS.y; gl_FragColor = vec4(vS.z > 0.5 ? vec3(0.004) : vec3(0.02, 0.012, 0.008), a); }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, uniforms: mat.uniforms };
}

// ------------------------------------------------- volumetric beams -------
export function createBeam() {
  const L = 34, ang = 0.30;
  const g = new THREE.CylinderGeometry(0.07, Math.tan(ang) * L, L, 40, 24, true);
  g.translate(0, -L / 2, 0);
  g.rotateZ(Math.PI / 2); // apex at the origin, opening toward +X (the lamp's forward)
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uI: { value: 0 }, uT: { value: 0 }, uLen: { value: L } },
    vertexShader: `varying vec3 vP; varying vec3 vW; varying vec3 vN; varying vec3 vAx; void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vAx = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0)); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uI, uT, uLen; varying vec3 vP; varying vec3 vW; varying vec3 vN; varying vec3 vAx;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        float x = vP.x / uLen;                  // 0 at the lamp, 1 at the end
        vec3 V = normalize(cameraPosition - vW);
        float edge = pow(abs(dot(V, vN)), 1.5);  // thicker look through the middle of the cone
        float fall = exp(-x * 3.2) * smoothstep(0.0, 0.03, x);
        float dust = 0.55 + 0.45 * n3(vW * 0.9 + vec3(uT * 0.35, uT * 0.12, 0.0)) * n3(vW * 2.7 - vec3(0.0, uT * 0.2, uT * 0.3));
        // looking down the beam: leave the glare to the lamp itself
        float axial = abs(dot(V, normalize(vAx)));
        float I = uI * fall * edge * dust * (1.0 - 0.85 * smoothstep(0.65, 0.95, axial));
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.76) * I, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 11;
  return { mesh, mat };
}
