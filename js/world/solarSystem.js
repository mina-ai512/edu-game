// ============================================================
// solarSystem.js — 程序生成太陽系（太陽 shader、8 行星、軌道線、土星環）
// 另外 export createPlanetBody 給 environments.js 做背景大行星。
// ============================================================
import * as THREE from 'three';
import { QUALITY, GLSL_NOISE, GLSL_OUTPUT, fbm3, glowTexture } from './quality.js';

// ---------- 行星資料（尺寸/距離為示意比例，非真實） ----------
const PLANET_DEFS = [
  { id: 'mercury', r: 0.55, orbit: 8, speed: 0.55, atmo: 0, tilt: 0.03, tint: 0xb8b0a8 },
  { id: 'venus', r: 0.95, orbit: 11, speed: 0.42, atmo: 0.55, atmoColor: 0xffd08a, tilt: 3.0, tint: 0xe8c07a },
  { id: 'earth', r: 1.05, orbit: 14.5, speed: 0.34, atmo: 1.0, atmoColor: 0x5fb4ff, tilt: 0.41, tint: 0x3d7fd8 },
  { id: 'mars', r: 0.75, orbit: 18, speed: 0.27, atmo: 0.45, atmoColor: 0xff9a70, tilt: 0.44, tint: 0xc4572f },
  { id: 'jupiter', r: 2.6, orbit: 24.5, speed: 0.18, atmo: 0.35, atmoColor: 0xffd8a8, tilt: 0.05, tint: 0xd9a066 },
  { id: 'saturn', r: 2.2, orbit: 31, speed: 0.14, atmo: 0.3, atmoColor: 0xffeab0, tilt: 0.47, tint: 0xe6cf92 },
  { id: 'uranus', r: 1.45, orbit: 36.5, speed: 0.1, atmo: 0.7, atmoColor: 0x9ff3ee, tilt: 1.4, tint: 0x8fe6e8 },
  { id: 'neptune', r: 1.4, orbit: 41.5, speed: 0.08, atmo: 0.8, atmoColor: 0x5a78ff, tilt: 0.5, tint: 0x3e5fe0 },
];

// ---------- 行星貼圖（用 3D 噪聲在 canvas 上畫，球面無接縫） ----------
const texCache = new Map();
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function paintPlanetTexture(kind) {
  const key = kind + (QUALITY.low ? 'L' : 'H');
  if (texCache.has(key)) return texCache.get(key);
  const W = QUALITY.low ? 192 : 384;
  const H = W / 2;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = (y / (H - 1) - 0.5) * Math.PI; // -90°..90°（y 向下，所以上方是北）
    const sy = -Math.sin(lat), cy = Math.cos(lat);
    for (let x = 0; x < W; x++) {
      const lon = (x / W) * Math.PI * 2;
      const sx = cy * Math.cos(lon), sz = cy * Math.sin(lon);
      const c = planetColor(kind, sx, sy, sz, lat);
      const i = (y * W + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, c[0] * 255));
      img.data[i + 1] = Math.max(0, Math.min(255, c[1] * 255));
      img.data[i + 2] = Math.max(0, Math.min(255, c[2] * 255));
      img.data[i + 3] = c[3] === undefined ? 255 : c[3] * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 2;
  texCache.set(key, tex);
  return tex;
}

// 各行星的像素顏色（回傳 [r,g,b(,a)]，0~1）
function planetColor(kind, x, y, z, lat) {
  switch (kind) {
    case 'mercury': {
      const n = fbm3(x * 4, y * 4, z * 4, 5);
      const crater = fbm3(x * 11 + 3, y * 11, z * 11, 2);
      const v = 0.42 + n * 0.5 - (crater > 0.62 ? 0.16 : 0);
      return [v * 1.02, v * 0.97, v * 0.92];
    }
    case 'venus': {
      const w = fbm3(x * 2 + 5, y * 3, z * 2, 3);
      const n = fbm3(x * 3 + w * 2, y * 5 + w, z * 3 - w * 2, 4);
      return mix3([0.93, 0.74, 0.42], [0.99, 0.9, 0.62], n);
    }
    case 'earth': {
      const e = fbm3(x * 2.1 + 9, y * 2.1, z * 2.1, 5);
      if (Math.abs(y) > 0.9) return [0.94, 0.97, 1];
      if (e < 0.5) return mix3([0.03, 0.16, 0.5], [0.08, 0.42, 0.72], Math.pow(e / 0.5, 2.5));
      if (e < 0.54) return [0.82, 0.76, 0.5]; // 海岸沙灘
      const h = (e - 0.54) / 0.3;
      return mix3([0.18, 0.5, 0.2], [0.5, 0.4, 0.26], Math.min(1, h * 1.2));
    }
    case 'clouds': {
      const w = fbm3(x * 2 + 1, y * 2.6, z * 2, 3);
      const n = fbm3(x * 3.2 + w * 1.5, y * 4 + w, z * 3.2, 5);
      const a = Math.max(0, Math.min(1, (n - 0.5) * 3.2));
      return [1, 1, 1, a * 0.92];
    }
    case 'mars': {
      const n = fbm3(x * 3 + 2, y * 3, z * 3, 5);
      const d = fbm3(x * 7, y * 7 + 4, z * 7, 3);
      if (Math.abs(y) > 0.93) return [0.95, 0.93, 0.92];
      return mix3([0.78, 0.36, 0.2], [0.42, 0.16, 0.1], Math.max(0, n * 1.3 - 0.35) * 0.9 + d * 0.15);
    }
    case 'jupiter': {
      const warp = fbm3(x * 4, y * 8, z * 4, 3) * 0.35;
      const b = Math.sin((y + warp) * 15.0) * 0.5 + 0.5;
      const b2 = Math.sin((y + warp) * 33.0 + 1.3) * 0.5 + 0.5;
      let c = mix3([0.9, 0.82, 0.68], [0.68, 0.4, 0.22], b * 0.8 + b2 * 0.2);
      // 大紅斑
      const dx = Math.atan2(z, x) - 3.9, dy = y + 0.3;
      const spot = Math.exp(-(dx * dx * 14 + dy * dy * 140));
      c = mix3(c, [0.78, 0.25, 0.14], Math.min(1, spot * 1.4));
      return c;
    }
    case 'saturn': {
      const warp = fbm3(x * 3, y * 6, z * 3, 3) * 0.2;
      const b = Math.sin((y + warp) * 20.0) * 0.5 + 0.5;
      return mix3([0.92, 0.82, 0.58], [0.78, 0.66, 0.42], b);
    }
    case 'uranus': {
      const b = Math.sin(y * 9) * 0.5 + 0.5;
      return mix3([0.55, 0.84, 0.88], [0.7, 0.93, 0.93], b * 0.6 + fbm3(x * 2, y * 4, z * 2, 2) * 0.3);
    }
    case 'neptune': {
      const w = fbm3(x * 3, y * 7, z * 3, 3) * 0.3;
      const b = Math.sin((y + w) * 12) * 0.5 + 0.5;
      const c = mix3([0.12, 0.25, 0.8], [0.25, 0.45, 0.95], b);
      const st = Math.exp(-Math.pow((y + 0.35 + w * 0.4) * 9, 2) * 1.0);
      return mix3(c, [0.75, 0.85, 1], st * 0.35);
    }
    default:
      return [0.5, 0.5, 0.5];
  }
}

// ---------- 行星 shader：自帶「太陽方向」光照＋fresnel 邊緣光＋灰階還原 ----------
const planetVert = /* glsl */ `
  varying vec3 vNW; varying vec3 vWP; varying vec2 vUv;
  void main(){
    vUv = uv;
    vNW = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWP = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const planetFrag = /* glsl */ `
  uniform sampler2D uMap; uniform vec3 uSunPos; uniform vec3 uAtmoColor;
  uniform float uAtmo; uniform float uRestore; uniform float uUseAlpha; uniform float uAmbient;
  varying vec3 vNW; varying vec3 vWP; varying vec2 vUv;
  void main(){
    vec4 tex = texture2D(uMap, vUv);
    vec3 N = normalize(vNW);
    vec3 V = normalize(cameraPosition - vWP);
    vec3 L = normalize(uSunPos - vWP);
    float ndl = dot(N, L);
    float diff = smoothstep(-0.08, 0.75, ndl);
    // 未修復：去飽和＋壓暗，像失去能量的灰色行星
    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 base = mix(vec3(luma * 0.55), tex.rgb, uRestore);
    vec3 col = base * (uAmbient + 1.15 * diff);
    // fresnel 邊緣光（大氣）
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    float lit = 0.25 + 0.75 * smoothstep(-0.35, 0.45, ndl);
    col += uAtmoColor * rim * uAtmo * lit * mix(0.15, 1.0, uRestore) * 1.3;
    gl_FragColor = vec4(col, mix(1.0, tex.a, uUseAlpha));
    ${GLSL_OUTPUT}
  }`;

// 大氣光暈外殼（BackSide，往外柔和衰減）
const haloVert = /* glsl */ `
  varying vec3 vNV; varying vec3 vVV; varying vec3 vNW; varying vec3 vWP;
  void main(){
    vNV = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vVV = -mv.xyz;
    vNW = normalize(mat3(modelMatrix) * normal);
    vWP = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const haloFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uStrength; uniform vec3 uSunPos;
  varying vec3 vNV; varying vec3 vVV; varying vec3 vNW; varying vec3 vWP;
  void main(){
    float f = pow(clamp(-dot(normalize(vNV), normalize(vVV)), 0.0, 1.0), 1.6);
    float lit = 0.3 + 0.7 * smoothstep(-0.5, 0.5, dot(normalize(vNW), normalize(uSunPos - vWP)));
    gl_FragColor = vec4(uColor * f * uStrength * lit, f * uStrength * lit);
    ${GLSL_OUTPUT}
  }`;

/** 土星環貼圖：橫向條紋＋缺口，alpha 通道決定透明度（UV 會被改成「徑向」） */
function ringTexture() {
  if (texCache.has('ring')) return texCache.get('ring');
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 4;
  const g = cv.getContext('2d');
  const img = g.createImageData(512, 4);
  for (let x = 0; x < 512; x++) {
    const u = x / 511;
    let a = 0.85 + 0.15 * Math.sin(u * 61) * Math.sin(u * 17 + 1);
    a *= 0.75 + 0.5 * fbm3(u * 40, 1.3, 0.5, 3);
    if (u > 0.58 && u < 0.64) a *= 0.08; // 卡西尼縫
    if (u < 0.06) a *= u / 0.06;
    if (u > 0.92) a *= (1 - u) / 0.08;
    const tone = 0.75 + 0.25 * Math.sin(u * 23);
    for (let y = 0; y < 4; y++) {
      const i = (y * 512 + x) * 4;
      img.data[i] = 235 * tone; img.data[i + 1] = 214 * tone; img.data[i + 2] = 170 * tone;
      img.data[i + 3] = Math.max(0, Math.min(1, a)) * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set('ring', tex);
  return tex;
}

/** 土星環：RingGeometry，把 UV.x 改成「半徑比例」讓條紋同心 */
function makeRing(planetR, tintHex = 0xffffff, opacity = 1) {
  const inner = planetR * 1.35, outer = planetR * 2.45;
  const geo = new THREE.RingGeometry(inner, outer, QUALITY.low ? 64 : 112, 1);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i));
    uv.setXY(i, (r - inner) / (outer - inner), 0.5);
  }
  const mat = new THREE.MeshBasicMaterial({
    map: ringTexture(), color: tintHex, transparent: true, opacity,
    side: THREE.DoubleSide, depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2 + 0.42; // 傾斜
  mesh.rotation.z = 0.25;
  return mesh;
}

/**
 * 建立單顆行星（含光暈、土星環、地球雲層）。
 * 回傳 { group, body, update(dt,t), setSunPosition(v3), setRestore(0..1), setAtmosphere(k) }
 */
export function createPlanetBody(kind, radius, { sunPos = new THREE.Vector3(0, 0, 0), spin = 0.15 } = {}) {
  const def = PLANET_DEFS.find((d) => d.id === kind) || {};
  const seg = QUALITY.low ? 24 : 40;
  const group = new THREE.Group();
  const uniforms = {
    uMap: { value: paintPlanetTexture(kind) },
    uSunPos: { value: sunPos.clone() },
    uAtmoColor: { value: new THREE.Color(def.atmoColor || 0xffffff) },
    uAtmo: { value: def.atmo ?? 0.4 },
    uRestore: { value: 1 },
    uUseAlpha: { value: 0 },
    uAmbient: { value: 0.07 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: planetVert, fragmentShader: planetFrag });
  const body = new THREE.Mesh(new THREE.SphereGeometry(radius, seg, seg * 0.75), mat);
  body.rotation.z = def.tilt || 0;
  group.add(body);

  const shared = [uniforms];
  let clouds = null;
  if (kind === 'earth') {
    const cu = { ...uniforms, uMap: { value: paintPlanetTexture('clouds') }, uUseAlpha: { value: 1 }, uAtmo: { value: 0.0 } };
    // 雲層與本體共用 sunPos / restore（每幀同步）
    clouds = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.015, seg, seg * 0.75),
      new THREE.ShaderMaterial({ uniforms: cu, vertexShader: planetVert, fragmentShader: planetFrag, transparent: true, depthWrite: false })
    );
    clouds.rotation.z = body.rotation.z;
    group.add(clouds);
    shared.push(cu);
  }

  let halo = null;
  if ((def.atmo ?? 0.4) > 0.2) {
    halo = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.2, 24, 16),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(def.atmoColor || 0xaaccff) },
          uStrength: { value: (def.atmo ?? 0.4) * 1.1 },
          uSunPos: uniforms.uSunPos,
        },
        vertexShader: haloVert, fragmentShader: haloFrag,
        side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    group.add(halo);
  }

  let ring = null;
  if (kind === 'saturn') {
    ring = makeRing(radius);
    group.add(ring);
  }

  const haloBase = halo ? halo.material.uniforms.uStrength.value : 0;
  return {
    group, body, ring, clouds, halo,
    update(dt) {
      body.rotation.y += dt * spin;
      if (clouds) clouds.rotation.y += dt * spin * 1.25;
    },
    setSunPosition(v) {
      for (const u of shared) u.uSunPos.value.copy(v);
    },
    setRestore(k) {
      for (const u of shared) u.uRestore.value = k;
      if (halo) halo.material.uniforms.uStrength.value = haloBase * (0.15 + 0.85 * k);
      if (ring) {
        ring.material.color.setRGB(0.35 + 0.65 * k, 0.35 + 0.65 * k, 0.38 + 0.62 * k);
        ring.material.opacity = 0.55 + 0.45 * k;
      }
    },
  };
}

// ---------- 太陽 ----------
function createSun(radius) {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main(){
        vP = position; vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      ${GLSL_NOISE}
      void main(){
        vec3 p = normalize(vP);
        // 翻滾的對流細胞：兩層 fbm 相互扭曲，隨時間流動
        float n1 = fbm3d(p * 3.0 + vec3(0.0, uTime * 0.12, 0.0));
        float n2 = fbm3d(p * 7.0 - vec3(uTime * 0.18, 0.0, uTime * 0.1) + n1 * 1.5);
        float heat = clamp(n1 * 0.9 + n2 * 0.6, 0.0, 1.5);
        vec3 deep = vec3(0.95, 0.28, 0.02);
        vec3 mid  = vec3(1.0, 0.62, 0.08);
        vec3 hot  = vec3(1.0, 0.95, 0.6);
        vec3 col = mix(deep, mid, smoothstep(0.25, 0.75, heat));
        col = mix(col, hot, smoothstep(0.7, 1.15, heat));
        // 黑子
        float spot = smoothstep(0.62, 0.7, fbm3d(p * 2.2 + 31.0));
        col *= 1.0 - spot * 0.45;
        // 邊緣變暗再加亮橘光暈（limb darkening + corona）
        float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        col *= 0.55 + 0.6 * pow(f, 0.6);
        col += vec3(1.0, 0.45, 0.08) * pow(1.0 - f, 3.0) * 0.8;
        gl_FragColor = vec4(col * 1.35, 1.0);
        ${GLSL_OUTPUT}
      }`,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(radius, QUALITY.low ? 32 : 48, QUALITY.low ? 24 : 32), mat);
  group.add(core);

  // 加亮光暈 sprite（兩層：內暖白、外橘紅）
  const mk = (size, stops, opacity) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('sun' + size, stops), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity, fog: false,
    }));
    s.scale.set(size, size, 1);
    return s;
  };
  const glowA = mk(radius * 5.2, [[0, 'rgba(255,230,160,0.95)'], [0.3, 'rgba(255,160,40,0.5)'], [1, 'rgba(255,90,0,0)']], 1);
  const glowB = mk(radius * 11, [[0, 'rgba(255,170,60,0.4)'], [0.4, 'rgba(255,100,20,0.15)'], [1, 'rgba(255,60,0,0)']], 1);
  group.add(glowA, glowB);

  return {
    group, core,
    update(dt, t) {
      mat.uniforms.uTime.value = t;
      core.rotation.y += dt * 0.03;
      const k = 1 + Math.sin(t * 1.7) * 0.03 + Math.sin(t * 0.9) * 0.02; // 呼吸
      glowA.scale.setScalar(radius * 5.2 * k);
    },
  };
}

/**
 * 太陽系：太陽＋八大行星＋軌道線。
 * setRestored(0..1)：0=全灰暗（導航圖壞掉），1=全彩；行星依序（水星→海王星）點亮。
 */
export function createSolarSystem() {
  const group = new THREE.Group();
  const sunObj = createSun(4);
  group.add(sunObj.group);

  const sunWorld = new THREE.Vector3();
  const planets = {};
  const entries = [];
  const orbitSeg = QUALITY.low ? 96 : 160;

  PLANET_DEFS.forEach((def, i) => {
    const pivot = new THREE.Group(); // 繞太陽公轉的軸
    pivot.rotation.y = (i / PLANET_DEFS.length) * Math.PI * 2 + 0.7; // 起始角度錯開
    const holder = new THREE.Group(); // planets[...] 就是這個：位置＝軌道上的點
    holder.position.x = def.orbit;
    pivot.add(holder);
    const body = createPlanetBody(def.id, def.r, { spin: 0.2 + (i % 3) * 0.05 });
    holder.add(body.group);

    // 地球的月亮
    let moon = null;
    if (def.id === 'earth') {
      const mp = new THREE.Group();
      moon = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 14, 10),
        new THREE.MeshStandardMaterial({ color: 0xb9b9bd, flatShading: true, roughness: 1 })
      );
      moon.position.x = 2.1;
      mp.add(moon);
      holder.add(mp);
      moon = mp;
    }

    // 軌道線（細）
    const pts = [];
    for (let k = 0; k < orbitSeg; k++) {
      const a = (k / orbitSeg) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * def.orbit, 0, Math.sin(a) * def.orbit));
    }
    const orbitMat = new THREE.LineBasicMaterial({ color: 0x3a4050, transparent: true, opacity: 0.55, depthWrite: false });
    const orbit = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), orbitMat);
    group.add(orbit, pivot);

    planets[def.id] = holder;
    entries.push({ def, pivot, body, orbitMat, moon, tint: new THREE.Color(def.tint) });
  });

  const gray = new THREE.Color(0x3a4050);
  const lit = new THREE.Color();
  let restored = 1;

  function setRestored(p) {
    restored = Math.min(1, Math.max(0, p));
    const n = entries.length;
    entries.forEach((e, i) => {
      // 每顆行星依序在 p*(n+1) 的區段點亮，到 p=1 全部點亮
      const k = Math.min(1, Math.max(0, restored * (n + 1) - i));
      e.body.setRestore(k);
      lit.copy(e.tint).lerp(new THREE.Color(0xbfe8ff), 0.35);
      e.orbitMat.color.copy(gray).lerp(lit, k);
      e.orbitMat.opacity = 0.2 + 0.3 * k;
    });
  }
  setRestored(1);

  return {
    group,
    sun: sunObj.group,
    planets,
    setRestored,
    update(dt, t) {
      sunObj.update(dt, t);
      sunObj.group.getWorldPosition(sunWorld);
      for (const e of entries) {
        e.pivot.rotation.y += dt * e.def.speed * 0.35;
        e.body.setSunPosition(sunWorld);
        e.body.update(dt);
        if (e.moon) e.moon.rotation.y += dt * 1.6;
      }
    },
  };
}
