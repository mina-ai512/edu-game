// ============================================================
// effects.js — 粒子特效（星星爆開、彩帶、光環）、傳送門、超空間隧道
// 全部用 pool（預先配置）避免執行中不斷 new 物件造成 GC 卡頓。
// ============================================================
import * as THREE from 'three';
import { QUALITY, makeRng, starTexture, glowTexture, GLSL_NOISE, GLSL_OUTPUT } from './quality.js';

const TAU = Math.PI * 2;
const WHITE = new THREE.Color(0xffffff);
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// ============================================================
// 特效管理器
// ============================================================
export function createEffects(scene) {
  const group = new THREE.Group();
  if (scene) scene.add(group);
  const rnd = Math.random; // 特效隨機性不需可重現

  // ---------- 星星粒子池（Points） ----------
  const MAXB = QUALITY.low ? 260 : 520;
  const bPos = new Float32Array(MAXB * 3), bVel = new Float32Array(MAXB * 3);
  const bCol = new Float32Array(MAXB * 3), bSize = new Float32Array(MAXB), bAlpha = new Float32Array(MAXB);
  const bLife = new Float32Array(MAXB), bMax = new Float32Array(MAXB), bBase = new Float32Array(MAXB);
  const bGeo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(bPos, 3), aCol = new THREE.BufferAttribute(bCol, 3);
  const aSize = new THREE.BufferAttribute(bSize, 1), aAlpha = new THREE.BufferAttribute(bAlpha, 1);
  for (const a of [aPos, aCol, aSize, aAlpha]) a.setUsage(THREE.DynamicDrawUsage);
  bGeo.setAttribute('position', aPos);
  bGeo.setAttribute('aColor', aCol);
  bGeo.setAttribute('aSize', aSize);
  bGeo.setAttribute('aAlpha', aAlpha);
  const bMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: starTexture() }, uScale: { value: 700 * QUALITY.pixelRatio } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
      uniform float uScale; varying vec3 vC; varying float vA;
      void main(){
        vC = aColor; vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; varying vec3 vC; varying float vA;
      void main(){
        vec4 t = texture2D(uMap, gl_PointCoord);
        gl_FragColor = vec4(vC * vec3(0.95, 0.72, 0.4), t.a * vA * 0.9);
        ${GLSL_OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(bGeo, bMat);
  points.frustumCulled = false;
  group.add(points);
  let bNext = 0;
  const tmpC = new THREE.Color();

  // ---------- 彩帶（InstancedMesh） ----------
  const MAXC = QUALITY.low ? 90 : 180;
  const cMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.1, 0.22), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), MAXC);
  cMesh.frustumCulled = false;
  const cData = Array.from({ length: MAXC }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: new THREE.Vector3(), ph: 0 }));
  const dummy = new THREE.Object3D();
  dummy.scale.setScalar(0);
  dummy.updateMatrix();
  for (let i = 0; i < MAXC; i++) { cMesh.setMatrixAt(i, dummy.matrix); cMesh.setColorAt(i, tmpC.set(0xffffff)); }
  group.add(cMesh);
  let cNext = 0;
  const confettiColors = [0xff5e7e, 0xffd166, 0x5df2c0, 0x6ab7ff, 0xc08bff, 0xffffff, 0xff9a3c];

  // ---------- 光環池 ----------
  const ringGeo = new THREE.RingGeometry(0.82, 1, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = Array.from({ length: 8 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.visible = false;
    group.add(m);
    return { mesh: m, life: 0, max: 1, delay: 0, size: 4 };
  });
  let rNext = 0;

  function spawnRing(pos, color, size, delay) {
    const r = rings[rNext++ % rings.length];
    r.mesh.material.color.set(color);
    r.mesh.position.copy(pos);
    r.mesh.position.y += 0.08;
    r.life = 0.001; r.max = 0.95; r.delay = delay; r.size = size;
    r.mesh.visible = false;
  }

  return {
    group,
    /** 星星爆開：count 顆粒子往四周噴出，受重力落下 */
    burst(pos, color = 0xffd54a, count = 28) {
      const base = new THREE.Color(color);
      for (let n = 0; n < count; n++) {
        const i = bNext++ % MAXB;
        // 球面隨機方向，偏向上半球
        const u = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - u * u);
        const sp = 2.5 + rnd() * 5.5;
        bPos[i * 3] = pos.x; bPos[i * 3 + 1] = pos.y; bPos[i * 3 + 2] = pos.z;
        bVel[i * 3] = Math.cos(a) * s * sp; bVel[i * 3 + 1] = Math.abs(u) * sp * 0.9 + 2.2; bVel[i * 3 + 2] = Math.sin(a) * s * sp;
        tmpC.copy(base).lerp(WHITE, rnd() * 0.15);
        bCol[i * 3] = tmpC.r; bCol[i * 3 + 1] = tmpC.g; bCol[i * 3 + 2] = tmpC.b;
        bBase[i] = 0.35 + rnd() * 0.4;
        bMax[i] = bLife[i] = 0.9 + rnd() * 0.8;
      }
    },
    /** 彩帶：從 pos 往上灑開再飄落 */
    confetti(pos) {
      const n = Math.min(MAXC, QUALITY.low ? 45 : 90);
      for (let k = 0; k < n; k++) {
        const d = cData[cNext++ % MAXC];
        d.p.set(pos.x + (rnd() - 0.5) * 0.6, pos.y + 0.5, pos.z + (rnd() - 0.5) * 0.6);
        const a = rnd() * TAU, sp = 1.0 + rnd() * 3.0;
        d.v.set(Math.cos(a) * sp, 5 + rnd() * 5, Math.sin(a) * sp);
        d.r.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
        d.s.set(rnd() * 8 + 4, rnd() * 8 + 4, rnd() * 8 + 4);
        d.max = d.life = 2.4 + rnd() * 1.4;
        d.ph = rnd() * TAU;
        d.idx = (cNext - 1) % MAXC;
        cMesh.setColorAt(d.idx, tmpC.set(confettiColors[Math.floor(rnd() * confettiColors.length)]));
      }
      if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
    },
    /** 擴散光環（雙圈） */
    ring(pos, color = 0x59ff9a) {
      spawnRing(pos, color, 5, 0);
      spawnRing(pos, color, 3.2, 0.12);
    },
    update(dt) {
      // 星星
      let any = false;
      for (let i = 0; i < MAXB; i++) {
        if (bLife[i] <= 0) { if (bSize[i] !== 0) { bSize[i] = 0; bAlpha[i] = 0; any = true; } continue; }
        any = true;
        bLife[i] -= dt;
        const k = clamp01(bLife[i] / bMax[i]);
        bVel[i * 3 + 1] -= 9 * dt; // 重力
        const drag = Math.exp(-0.9 * dt);
        bVel[i * 3] *= drag; bVel[i * 3 + 2] *= drag;
        bPos[i * 3] += bVel[i * 3] * dt; bPos[i * 3 + 1] += bVel[i * 3 + 1] * dt; bPos[i * 3 + 2] += bVel[i * 3 + 2] * dt;
        bSize[i] = bBase[i] * (0.4 + 0.6 * k);
        bAlpha[i] = Math.min(1, k * 2.2);
      }
      if (any) { aPos.needsUpdate = aSize.needsUpdate = aAlpha.needsUpdate = aCol.needsUpdate = true; }

      // 彩帶
      let cAny = false;
      for (let i = 0; i < MAXC; i++) {
        const d = cData[i];
        if (d.life <= 0) continue;
        cAny = true;
        d.life -= dt;
        const idx = i;
        d.v.y -= 5.5 * dt;
        d.v.multiplyScalar(Math.exp(-0.7 * dt));
        if (d.v.y < -1.6) d.v.y = -1.6; // 飄落終端速度
        d.p.addScaledVector(d.v, dt);
        d.p.x += Math.sin(d.ph + d.life * 5) * 0.8 * dt;
        d.r.x += d.s.x * dt; d.r.y += d.s.y * dt; d.r.z += d.s.z * dt * 0.5;
        dummy.position.copy(d.p);
        dummy.rotation.copy(d.r);
        dummy.scale.setScalar(d.life > 0 ? Math.min(1, d.life / 0.5) : 0);
        dummy.updateMatrix();
        cMesh.setMatrixAt(idx, dummy.matrix);
      }
      if (cAny) cMesh.instanceMatrix.needsUpdate = true;

      // 光環
      for (const r of rings) {
        if (r.life <= 0) continue;
        if (r.delay > 0) { r.delay -= dt; continue; }
        r.life += dt;
        const p = r.life / r.max;
        if (p >= 1) { r.life = 0; r.mesh.visible = false; continue; }
        r.mesh.visible = true;
        const e = 1 - Math.pow(1 - p, 3);
        r.mesh.scale.setScalar(0.3 + e * r.size);
        r.mesh.material.opacity = (1 - p) * 0.6;
      }
    },
    dispose() {
      group.removeFromParent();
      bGeo.dispose(); bMat.dispose(); cMesh.geometry.dispose(); cMesh.material.dispose(); cMesh.dispose();
      ringGeo.dispose(); rings.forEach((r) => r.mesh.material.dispose());
    },
  };
}

// ============================================================
// 傳送門
// ============================================================
// 自選航線沒有固定的下一站，依所在站決定漩渦、框燈、地面光暈與粒子的顏色。
const PORTAL_THEMES = {
  default: { a: [0.25, 0.08, 0.75], b: [0.15, 0.95, 1.0], frame: 0x00e5ff, lamp: 0x7ff6ff, pool: '120,230,255', spark: [0.6, 1.0, 1.0] },
  sun:     { a: [0.9, 0.02, 0.04], b: [1.0, 0.78, 0.12], frame: 0xff4022, lamp: 0xffefa0, pool: '255,92,32', spark: [1.0, 0.85, 0.35] },
  mercury: { a: [0.14, 0.2, 0.38], b: [0.8, 0.94, 1.0], frame: 0xb2c8ef, lamp: 0xf6fbff, pool: '192,216,255', spark: [0.9, 0.95, 1.0] },
  venus:   { a: [0.66, 0.04, 0.32], b: [1.0, 0.66, 0.36], frame: 0xff7195, lamp: 0xffe3c3, pool: '255,130,135', spark: [1.0, 0.75, 0.65] },
  earth:   { a: [0.8, 0.1, 0.03], b: [1.0, 0.5, 0.1], frame: 0xff5a1f, lamp: 0xffa066, pool: '255,120,60', spark: [1.0, 0.7, 0.45] },
  mars:    { a: [0.1, 0.3, 0.9], b: [0.65, 0.95, 1.0], frame: 0x6fc8ff, lamp: 0xcdeeff, pool: '150,215,255', spark: [0.8, 0.95, 1.0] },
  jupiter: { a: [0.42, 0.04, 0.12], b: [1.0, 0.56, 0.27], frame: 0xe75347, lamp: 0xffc099, pool: '255,117,81', spark: [1.0, 0.63, 0.38] },
  saturn:  { a: [0.85, 0.5, 0.05], b: [1.0, 0.9, 0.4], frame: 0xffc830, lamp: 0xffe9a0, pool: '255,210,90', spark: [1.0, 0.9, 0.55] },
  uranus:  { a: [0.01, 0.3, 0.43], b: [0.2, 1.0, 0.72], frame: 0x2effc3, lamp: 0xa2fff2, pool: '64,255,202', spark: [0.45, 1.0, 0.88] },
  neptune: { a: [0.15, 0.04, 0.73], b: [0.25, 0.63, 1.0], frame: 0x8570ff, lamp: 0xabbaff, pool: '112,104,255', spark: [0.65, 0.78, 1.0] },
};

export function createPortal(levelId = 'default') {
  const theme = PORTAL_THEMES[levelId === 'moon' ? 'earth' : levelId] || PORTAL_THEMES.default;
  const group = new THREE.Group();
  const GATE_Y = 2.1;
  const uniforms = {
    uTime: { value: 0 }, uActive: { value: 0 }, uFlash: { value: 0 },
    uColA: { value: new THREE.Vector3(...theme.a) }, uColB: { value: new THREE.Vector3(...theme.b) },
  };

  // 漩渦面（圓盤，面向 +Z；雙面可見）
  const vortex = new THREE.Mesh(
    new THREE.CircleGeometry(1.68, 48),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uActive; uniform float uFlash; uniform vec3 uColA; uniform vec3 uColB; varying vec2 vUv;
        ${GLSL_NOISE}
        void main(){
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float a = atan(p.y, p.x);
          float spin = uTime * (0.35 + uActive * 2.4);
          float sw = a + r * 5.5 - spin;
          float bands = 0.5 + 0.5 * sin(sw * 3.0);
          float n = fbm3d(vec3(p * 2.2, uTime * 0.25));
          float core = pow(1.0 - r, 1.6);
          vec3 vivid = mix(uColA, uColB, bands * 0.8 + n * 0.4);
          vivid += mix(vec3(1.0), uColB, 0.4) * core * 0.35;
          vec3 dim = vec3(0.1, 0.11, 0.15) * (0.5 + 1.2 * bands * n);
          vec3 col = mix(dim, vivid, uActive) + vec3(1.0) * uFlash * core;
          float alpha = smoothstep(1.0, 0.82, r) * (0.4 + 0.5 * uActive);
          gl_FragColor = vec4(col, alpha);
          ${GLSL_OUTPUT}
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })
  );
  vortex.position.y = GATE_Y;
  group.add(vortex);

  // 外框（金屬環＋兩座底座）
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x4a5160, roughness: 0.4, metalness: 0.7, emissive: theme.frame, emissiveIntensity: 0, flatShading: true });
  const frame = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.17, 8, 28), frameMat);
  frame.position.y = GATE_Y;
  frame.castShadow = QUALITY.shadows;
  group.add(frame);
  for (const sx of [-1, 1]) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.46, 0.5, 8), frameMat);
    base.position.set(sx * 1.55, 0.25, 0);
    base.castShadow = QUALITY.shadows;
    group.add(base);
  }
  // 環上的小符文燈（8 顆，啟動後亮起）
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x3a3f4c });
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 5), lampMat, 8);
  const lampMatrix = new THREE.Matrix4();
  for (let i = 0; i < lamps.count; i++) {
    const a = (i / lamps.count) * TAU;
    lamps.setMatrixAt(i, lampMatrix.makeTranslation(Math.cos(a) * 1.78, GATE_Y + Math.sin(a) * 1.78, 0.15));
  }
  group.add(lamps);

  // 光柱（啟動時從地面衝天）
  const beamH = 11;
  const beamGeo = new THREE.CylinderGeometry(1.45, 1.9, beamH, 28, 1, true);
  beamGeo.translate(0, beamH / 2, 0);
  const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uActive; uniform float uFlash; uniform vec3 uColA; uniform vec3 uColB; varying vec2 vUv; varying vec3 vP;
      void main(){
        float y = vUv.y;
        float fall = pow(1.0 - y, 1.3);
        float streak = 0.55 + 0.45 * sin(vUv.x * 40.0 + sin(y * 9.0 - uTime * 2.0) * 2.0 - uTime * 3.0);
        float a = fall * streak * 0.28 * uActive + uFlash * fall * 0.4;
        vec3 col = mix(uColB, uColA * 1.6, y);
        gl_FragColor = vec4(col, a);
        ${GLSL_OUTPUT}
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  group.add(beam);

  // 光柱內向上飄的亮點
  const sc = QUALITY.low ? 30 : 70;
  const rng = makeRng(77);
  const sg = new THREE.BufferGeometry();
  const sp = new Float32Array(sc * 3), ss = new Float32Array(sc * 2);
  for (let i = 0; i < sc; i++) { ss[i * 2] = rng(); ss[i * 2 + 1] = rng() * TAU; const rr = 0.2 + rng() * 1.3; sp[i * 3] = rr; }
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('aSeed', new THREE.BufferAttribute(ss, 2));
  const sparks = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uActive: uniforms.uActive, uScale: { value: 620 * QUALITY.pixelRatio }, uSpark: { value: new THREE.Vector3(...theme.spark) } },
    vertexShader: /* glsl */ `
      attribute vec2 aSeed; uniform float uTime; uniform float uScale; uniform float uActive; varying float vA;
      void main(){
        float age = fract(aSeed.x + uTime * 0.18);
        float ang = aSeed.y + uTime * 0.8;
        vec3 p = vec3(cos(ang) * position.x, age * 9.0, sin(ang) * position.x * 0.5);
        vA = sin(age * 3.1416) * uActive;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = 0.22 * uScale / max(0.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSpark; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uSpark, smoothstep(0.5, 0.0, d) * vA); ${GLSL_OUTPUT} }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sparks.frustumCulled = false;
  group.add(sparks);

  // 地面光暈
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(2.6, 28),
    new THREE.MeshBasicMaterial({ map: glowTexture('portalPool:' + levelId, [[0, `rgba(${theme.pool},0.7)`], [1, `rgba(${theme.pool},0)`]]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.06;
  group.add(pool);

  let active = false, act = 0, flash = 0;
  const gray = new THREE.Color(0x3a3f4c), lampOn = new THREE.Color(theme.lamp);
  return {
    group,
    setActive(on) {
      if (on && !active) flash = 1; // 啟動瞬間閃一下
      active = !!on;
    },
    isActive() { return active; },
    update(dt, t) {
      act = damp(act, active ? 1 : 0, 3.2, dt);
      flash = Math.max(0, flash - dt * 1.8);
      uniforms.uTime.value = t;
      uniforms.uActive.value = act;
      uniforms.uFlash.value = flash;
      frameMat.emissiveIntensity = act * (0.9 + Math.sin(t * 5) * 0.15);
      lampMat.color.copy(gray).lerp(lampOn, act);
      pool.material.opacity = act * (0.8 + Math.sin(t * 3) * 0.1);
      beam.visible = act > 0.01;
      sparks.visible = act > 0.01;
      vortex.scale.setScalar(1 + flash * 0.12);
    },
  };
}

function damp(cur, target, rate, dt) { return cur + (target - cur) * (1 - Math.exp(-rate * dt)); }

// 超空間隧道已拆到 warpTunnel.js；這裡轉出口，維持舊的 import 路徑可用
export { createWarpTunnel } from './warpTunnel.js';
