// ============================================================
// warpTunnel.js — 超空間隧道：細長發光的星光拉線（加到相機底下；相機看向 -Z）
// 每條拉線是一張很窄的四邊形：頭亮尾淡，邊緣羽化，疊加發光。
// ============================================================
import * as THREE from 'three';
import { QUALITY, makeRng, glowTexture, GLSL_OUTPUT } from './quality.js';

const TAU = Math.PI * 2;
const RANGE = 70;            // 拉線沿 Z 的循環範圍
const PALETTE = [0xaee4ff, 0xffffff, 0xc9a6ff, 0x7fd0ff, 0xffe9b0].map((c) => new THREE.Color(c));

// 建立所有拉線的幾何：每條 4 個頂點（頭左右、尾左右）
function buildStreakGeometry(count) {
  const rng = makeRng(31337);
  const v = count * 4;
  const pos = new Float32Array(v * 3), end = new Float32Array(v), side = new Float32Array(v);
  const seed = new Float32Array(v), col = new Float32Array(v * 3), index = [];
  for (let i = 0; i < count; i++) {
    const a = rng() * TAU, r = 1.0 + Math.pow(rng(), 0.8) * 10;
    const z0 = rng() * RANGE, s = rng();
    const c = PALETTE[Math.floor(rng() * PALETTE.length)];
    for (let k = 0; k < 4; k++) {
      const n = i * 4 + k;
      pos.set([Math.cos(a) * r, Math.sin(a) * r, z0], n * 3);
      end[n] = k >> 1;            // 0,0,1,1：頭、頭、尾、尾
      side[n] = k % 2 ? 1 : -1;   // 左右
      seed[n] = s;
      col.set([c.r, c.g, c.b], n * 3);
    }
    const b = i * 4;
    index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setIndex(index);
  return geo;
}

const STREAK_VERT = /* glsl */ `
  attribute float aEnd; attribute float aSide; attribute float aSeed; attribute vec3 aColor;
  uniform float uPhase; uniform float uStreak; uniform float uRange;
  varying vec3 vC; varying float vA; varying float vSide; varying float vEnd;
  void main(){
    float depth = mod(position.z - uPhase * (0.6 + aSeed * 0.8), uRange);
    float len = uStreak * (0.5 + aSeed * 1.0);
    float z = -(depth + len * aEnd);
    vec2 radial = normalize(position.xy);
    vec2 tangent = vec2(-radial.y, radial.x);
    float width = (0.0012 + aSeed * 0.0014) * (depth + len * aEnd) + 0.003; // 線寬隨距離縮放，螢幕上保持纖細
    vec2 xy = position.xy + tangent * aSide * width;
    vA = smoothstep(uRange, uRange * 0.55, depth) * smoothstep(0.2, 2.5, depth);
    vC = aColor; vSide = aSide; vEnd = aEnd;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(xy, z, 1.0);
  }`;
const STREAK_FRAG = /* glsl */ `
  varying vec3 vC; varying float vA; varying float vSide; varying float vEnd;
  void main(){
    float tail = pow(1.0 - vEnd, 1.4);                  // 頭亮尾淡
    float core = 1.0 - abs(vSide) * 0.15;
    vec3 c = mix(vC, vec3(1.0), 0.25 * tail) * 1.6;      // 頭部偏白、發光
    gl_FragColor = vec4(c, vA * tail * core);
    ${GLSL_OUTPUT}
  }`;

export function createWarpTunnel() {
  const group = new THREE.Group();
  const count = QUALITY.low ? 240 : 460;
  const uni = { uPhase: { value: 0 }, uStreak: { value: 1 }, uRange: { value: RANGE } };
  const streaks = new THREE.Mesh(buildStreakGeometry(count), new THREE.ShaderMaterial({
    uniforms: uni, vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  streaks.frustumCulled = false;
  group.add(streaks);

  // 中央遠方的光暈：取代原本的方塊隧道壁，營造深度
  const makeGlow = (stops, z) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(`warp${z}`, stops), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    s.position.z = z;
    group.add(s);
    return s;
  };
  const far = makeGlow([[0, 'rgba(255,255,255,0.95)'], [0.2, 'rgba(160,210,255,0.55)'], [1, 'rgba(90,100,255,0)']], -300);
  const haze = makeGlow([[0, 'rgba(120,80,255,0.35)'], [0.5, 'rgba(60,40,200,0.12)'], [1, 'rgba(20,10,100,0)']], -120);

  let phase = 0;
  return {
    group,
    /** speed：0 = 靜止小點，1 = 全速長拉線；可略大於 1 */
    update(dt, t, speed = 1) {
      const s = Math.max(0, speed);
      phase += dt * (6 + s * 70);
      uni.uPhase.value = phase;
      uni.uStreak.value = 0.25 + s * 12;
      const g = 60 + s * 160 + Math.sin(t * 8) * 1.5;
      far.scale.set(g, g, 1);
      far.material.opacity = 0.18 + Math.min(1, s) * 0.4;
      haze.scale.set(g * 0.9, g * 0.9, 1);
      haze.material.opacity = 0.25 + Math.min(1, s) * 0.35;
    },
  };
}
