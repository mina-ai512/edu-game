// ============================================================
// sky.js — 星空（Points shader）與星雲背景球
// ============================================================
import * as THREE from 'three';
import { QUALITY, makeRng, GLSL_NOISE, GLSL_OUTPUT } from './quality.js';

/**
 * 多層閃爍星空。三層：遠處密小星、中層彩色星、少量亮星（有十字光芒感）。
 * update(dt,t,camera?) 若傳入 camera 會讓星空跟著相機位置（避免走近邊界）。
 */
export function createStarfield({ count = QUALITY.starCount, radius = 380 } = {}) {
  const rng = makeRng(20240601);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  // 恆星色溫：藍白 → 白 → 黃 → 橘
  const palette = [
    new THREE.Color(0x9bb8ff), new THREE.Color(0xcfe0ff), new THREE.Color(0xffffff),
    new THREE.Color(0xfff1c8), new THREE.Color(0xffc98a), new THREE.Color(0xff9fd0),
  ];
  for (let i = 0; i < count; i++) {
    // 球面均勻分佈
    const u = rng() * 2 - 1;
    const a = rng() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = radius * (0.92 + rng() * 0.08);
    pos[i * 3] = Math.cos(a) * s * r;
    pos[i * 3 + 1] = u * r;
    pos[i * 3 + 2] = Math.sin(a) * s * r;
    const c = palette[Math.floor(rng() * rng() * palette.length)]; // 偏向冷色
    const bright = 0.55 + rng() * 0.45;
    col[i * 3] = c.r * bright;
    col[i * 3 + 1] = c.g * bright;
    col[i * 3 + 2] = c.b * bright;
    const layer = rng();
    size[i] = layer < 0.7 ? 1.2 + rng() * 1.2 : layer < 0.95 ? 2.4 + rng() * 1.6 : 5 + rng() * 3;
    phase[i] = rng() * 6.283;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: QUALITY.pixelRatio } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor; attribute float aSize; attribute float aPhase;
      uniform float uTime; uniform float uScale;
      varying vec3 vColor; varying float vTw;
      void main(){
        // 每顆星用自己的相位與頻率閃爍
        float tw = 0.65 + 0.35 * sin(uTime * (1.2 + aPhase * 0.5) + aPhase * 7.0);
        vTw = tw; vColor = aColor;
        gl_PointSize = aSize * uScale * (0.8 + 0.4 * tw);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor; varying float vTw;
      void main(){
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float core = smoothstep(0.5, 0.0, d);
        // 十字光芒（亮星才看得出來）
        float cross = max(0.0, 1.0 - abs(p.x) * 14.0) * max(0.0, 1.0 - abs(p.y) * 2.2)
                    + max(0.0, 1.0 - abs(p.y) * 14.0) * max(0.0, 1.0 - abs(p.x) * 2.2);
        float a = core * core + cross * 0.25;
        gl_FragColor = vec4(vColor * vTw * 1.6, a * vTw);
        ${GLSL_OUTPUT}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -9;

  const group = new THREE.Group();
  group.add(points);
  return {
    group,
    update(dt, t, camera) {
      mat.uniforms.uTime.value = t;
      group.rotation.y += dt * 0.004; // 極慢自轉
      if (camera) group.position.copy(camera.position);
    },
  };
}

/**
 * 星雲背景球：球體內側貼漸層＋fbm 噪聲雲氣。colorA/colorB 可為 THREE.Color 或 hex。
 */
export function createNebulaBackground(colorA = 0x1b1250, colorB = 0x0a3a5e) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uA: { value: new THREE.Color(colorA) },
      uB: { value: new THREE.Color(colorB) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uA; uniform vec3 uB; uniform float uTime;
      varying vec3 vDir;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vDir);
        float g = d.y * 0.5 + 0.5;
        vec3 base = mix(uB, uA, smoothstep(0.1, 0.9, g)) * 0.25;
        // 兩層雲氣：大尺度＋細節，隨時間極慢飄動
        float n1 = fbm3d(d * 2.2 + vec3(uTime * 0.004, 0.0, 0.0));
        float n2 = fbm3d(d * 5.0 - vec3(0.0, uTime * 0.006, 0.0) + 7.0);
        float cloud = smoothstep(0.38, 0.85, n1) * (0.55 + 0.7 * n2);
        vec3 col = base + mix(uA, uB, n2) * cloud * 0.85;
        // 銀河帶：沿一個傾斜大圓提亮
        float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.9, 0.2))) * 3.2, 2.0));
        col += vec3(0.5, 0.45, 0.7) * band * (0.25 + 0.5 * n2) * 0.5;
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUTPUT}
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(420, QUALITY.low ? 24 : 40, QUALITY.low ? 16 : 24), mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.add(mesh);
  return {
    group,
    update(dt, t, camera) {
      mat.uniforms.uTime.value = t;
      if (camera) group.position.copy(camera.position);
    },
  };
}
