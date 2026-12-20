// ============================================================
// environments.js — 九站共用地形、燈光與關卡介面
// 每個環境回傳 SPEC §8.1 規定的欄位。座標：y 向上，角色面向 +Z。
// 地形用極座標網格生成，網格每個頂點的 y 都直接取 heightAt()，保證一致。
// ============================================================
import * as THREE from 'three';
import { QUALITY, makeRng, noise3, fbm3, smoothstep, glowTexture, GLSL_OUTPUT } from './quality.js';
import { createStarfield, createNebulaBackground } from './sky.js';
import { createPlanetBody } from './solarSystem.js';
import { STATIONS, addDeck, addSolarVista, addCloudSea, addVenusBase, addProps } from './envArchetypes.js';

const TAU = Math.PI * 2;

// ---------- 小工具 ----------
/** 平滑 2D 噪聲（0~1），用 3D 噪聲固定 y 軸取得 */
const n2 = (x, z, s = 1, o = 4) => fbm3(x * s, 3.7, z * s, o);

/** 關鍵點（出生/守門人/傳送門）周圍壓平，避免角色站在斜坡或坑裡 */
function makeFlattener(points, inner = 3.5, outer = 8.5) {
  return (x, z) => {
    let f = 1;
    for (const p of points) f = Math.min(f, smoothstep(inner, outer, Math.hypot(x - p[0], z - p[1])));
    return f;
  };
}

/** 抖動過的低多邊形岩石幾何（頂點依位置雜湊抖動，重合頂點移動一致，不會裂縫） */
function rockGeometry(detail = 1, amount = 0.28, seed = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + (noise3(x * 2.1 + seed, y * 2.1, z * 2.1) - 0.5) * 2 * amount;
    p.setXYZ(i, x * k, y * k * 0.8, z * k);
  }
  g.computeVertexNormals();
  g.userData.shared = false;
  return g;
}

/** 極座標地形網格：中心一點＋rings 圈 × segs 段 */
function buildTerrainGeometry({ meshR, rings, segs, curve = 1.4, heightAt, colorAt }) {
  const count = 1 + rings * segs;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  const put = (idx, x, z) => {
    const h = heightAt(x, z);
    pos[idx * 3] = x; pos[idx * 3 + 1] = h; pos[idx * 3 + 2] = z;
    const rgb = colorAt(x, z, h, Math.hypot(x, z));
    c.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
    col[idx * 3] = c.r; col[idx * 3 + 1] = c.g; col[idx * 3 + 2] = c.b;
  };
  put(0, 0, 0);
  for (let i = 1; i <= rings; i++) {
    const r = meshR * Math.pow(i / rings, curve);
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * TAU;
      put(1 + (i - 1) * segs + j, Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  const idx = [];
  const at = (i, j) => 1 + (i - 1) * segs + (j % segs);
  for (let j = 0; j < segs; j++) idx.push(0, at(1, j + 1), at(1, j)); // 中心扇形（朝上）
  for (let i = 1; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      idx.push(at(i, j), at(i + 1, j + 1), at(i + 1, j));
      idx.push(at(i, j), at(i, j + 1), at(i + 1, j + 1));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 岩石幾何的半高係數（rockGeometry 把 y 壓成 0.8），整顆高度 = 2 × ROCK_HALF × sy
const ROCK_HALF = 0.8;
const ROCK_SINK_MIN = 0.2, ROCK_SINK_VAR = 0.1;   // 埋進地面 20～30% 的高度

/** 腳印範圍內最低的地形高度（兩圈取樣），岩石以它為準才不會浮空 */
function lowestGround(heightAt, x, z, rad) {
  let lo = heightAt(x, z);
  for (const k of [0.5, 1]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      lo = Math.min(lo, heightAt(x + Math.cos(a) * rad * k, z + Math.sin(a) * rad * k));
    }
  }
  return lo;
}

/** 在環形區域內散佈 InstancedMesh（岩石、石柱、水晶等）。fitGround=true：貼合腳印最低點並下沉 20～30% */
function scatterInstances({ geometry, material, count, minR, maxR, rng, heightAt, avoid = [], avoidR = 6, scale, colors, sink = 0, yTilt = 0, castShadow = true, fitGround = false }) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const m = new THREE.Object3D();
  const col = new THREE.Color();
  let placed = 0, guard = 0;
  while (placed < count && guard++ < count * 30) {
    const a = rng() * TAU;
    const r = minR + (maxR - minR) * Math.sqrt(rng());
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (avoid.some((p) => Math.hypot(x - p[0], z - p[1]) < avoidR)) continue;
    const s = scale(rng);
    let y = heightAt(x, z) - sink * (Array.isArray(s) ? s[1] : s);
    if (fitGround && Array.isArray(s)) {
      const h = 2 * ROCK_HALF * s[1];
      const bottom = lowestGround(heightAt, x, z, Math.max(s[0], s[2])) - h * (ROCK_SINK_MIN + ROCK_SINK_VAR * rng());
      y = bottom + h / 2;
    }
    m.position.set(x, y, z);
    m.rotation.set((rng() - 0.5) * yTilt, rng() * TAU, (rng() - 0.5) * yTilt);
    if (Array.isArray(s)) m.scale.set(s[0], s[1], s[2] ?? s[0]); else m.scale.setScalar(s);
    m.updateMatrix();
    mesh.setMatrixAt(placed, m.matrix);
    col.set(colors[Math.floor(rng() * colors.length)]);
    col.offsetHSL(0, 0, (rng() - 0.5) * 0.06);
    mesh.setColorAt(placed, col);
    placed++;
  }
  mesh.count = placed;
  mesh.castShadow = castShadow && QUALITY.shadows;
  mesh.receiveShadow = QUALITY.shadows;
  mesh.frustumCulled = false;
  return mesh;
}

/** 飄浮粒子（沙塵/冰塵）：完全在 GPU 上以 uTime 循環，CPU 零負擔 */
function createDrift({ count, color, box = [60, 9, 60], wind = [1, 0, 0.3], size = 0.6, opacity = 0.4, yBase = 0.3, seed = 7 }) {
  const rng = makeRng(seed);
  const base = new Float32Array(count * 3);
  const sd = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    base[i * 3] = rng(); base[i * 3 + 1] = rng(); base[i * 3 + 2] = rng();
    sd[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uBox: { value: new THREE.Vector3(...box) }, uWind: { value: new THREE.Vector3(...wind) },
      uSize: { value: size }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity },
      uYBase: { value: yBase }, uScale: { value: 620 * QUALITY.pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aBase; attribute float aSeed;
      uniform float uTime; uniform vec3 uBox; uniform vec3 uWind; uniform float uSize; uniform float uScale; uniform float uYBase;
      varying float vFade;
      void main(){
        vec3 f = fract(aBase + uWind * uTime / uBox);
        vec3 p = (f - 0.5) * uBox;
        p.y = f.y * uBox.y + uYBase + sin(uTime * 0.8 + aSeed * 20.0) * 0.25;
        vFade = smoothstep(0.0, 0.12, f.x) * smoothstep(1.0, 0.88, f.x) * smoothstep(0.0, 0.12, f.z) * smoothstep(1.0, 0.88, f.z)
              * smoothstep(0.0, 0.15, f.y) * smoothstep(1.0, 0.85, f.y);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * (0.5 + aSeed) * uScale / max(0.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity; varying float vFade;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * uOpacity * vFade;
        gl_FragColor = vec4(uColor, a);
        ${GLSL_OUTPUT}
      }`,
    transparent: true, depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { points: pts, update: (t) => { mat.uniforms.uTime.value = t; } };
}

/** 共用燈光：半球光＋方向光（含陰影設定） */
function createLights({ sunColor, sunIntensity, sunPos, skyColor, groundColor, hemiIntensity, shadowSize }) {
  const group = new THREE.Group();
  const hemi = new THREE.HemisphereLight(skyColor, groundColor, hemiIntensity);
  const sun = new THREE.DirectionalLight(sunColor, sunIntensity);
  sun.position.copy(sunPos);
  sun.castShadow = QUALITY.shadows;
  if (QUALITY.shadows) {
    sun.shadow.mapSize.set(QUALITY.low ? 1024 : 2048, QUALITY.low ? 1024 : 2048);
    const c = sun.shadow.camera;
    c.left = -shadowSize; c.right = shadowSize; c.top = shadowSize; c.bottom = -shadowSize;
    c.near = 1; c.far = sunPos.length() * 2.2;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
  }
  group.add(hemi, sun, sun.target);
  return { group, sun };
}

// 每個環境都從同一個「出生 → 守門人 → 傳送門」直線佈局出發
function layout(points, heightAt) {
  const v = (p) => new THREE.Vector3(p[0], heightAt(p[0], p[1]), p[1]);
  return { spawn: v(points.spawn), guardianPos: v(points.guardian), portalPos: v(points.portal) };
}

// 各站背景道具（polar：a 為角度，0 = 出生點方向，180 = 守門人後方）。
// 全部放在 radius 之外，玩家碰不到；缺 glb 時 addProps 會略過。
const PROPS = {
  sun: [{ name: 'p_sun_shield_wall', a: 200, r: 22.5 }, { name: 'p_sun_telescope', a: -105, r: 21.8 }],
  mercury: [{ name: 'p_mercury_solar_array', a: -115, r: 30 }, { name: 'p_mercury_drill_rig', a: 135, r: 30 }],
  venus: [{ name: 'p_venus_rover', a: -125, r: 30 }, { name: 'p_venus_heat_pod', a: 140, r: 31 }],
  earth: [{ name: 'p_earth_lander', a: -125, r: 31 }, { name: 'p_earth_rover', a: 115, r: 30 }, { name: 'p_earth_dish', a: 178, r: 30 }],
  // 地球站（海邊發射基地）：發射塔、天文台、雷達天線
  earthSite: [{ name: 'p_earth_launch_tower', a: -152, r: 33, scale: 1.2 }, { name: 'p_earth_observatory', a: 120, r: 31, scale: 1.1 }, { name: 'p_earth_dish', a: 178, r: 30, scale: 1.3 }],
  mars: [{ name: 'p_mars_rover', a: -105, r: 30 }, { name: 'p_mars_habitat', a: 75, r: 33 }, { name: 'p_mars_arch', a: 200, r: 33 }],
  jupiter: [{ name: 'p_jupiter_balloon_tower', a: -125, r: 21 }, { name: 'p_jupiter_storm_tower', a: 130, r: 21 }],
  // 土星站：島的平台只到半徑 21.5，再往外就是往下掉的懸崖。
  // 道具整個放在平台上（中心 r 約 18～19，加上道具半徑也不超過 21），不會伸出島緣懸空；
  // 玩家走得到平台，所以 buildSaturn 會把道具範圍交給 level.js 擋住玩家，避免穿過道具。
  // a 接近 ±155：傳送門左右兩側，出生點往前看就在視野內，手機直立也看得到。
  saturn: [
    { name: 'p_saturn_ice_cluster', a: -155, r: 18.2, scale: 1.6 },              // 傳送門左後方（放大，才不會和地上的冰晶混在一起）
    { name: 'p_saturn_beacon', a: 152, r: 18.2, scale: 1.4 },                    // 傳送門右後方
    { name: 'p_saturn_ring_rock', a: 115, r: 19.0, scale: 1.4, sink: 0.15 },     // 右側，往右看就看得到（地面較凹凸，稍微下沉才不會有一角懸空）
  ],
  uranus: [{ name: 'p_uranus_crystal_lamp', a: 150, r: 21 }, { name: 'p_uranus_orrery', a: -80, r: 21.5 }],
  neptune: [{ name: 'p_neptune_windvane', a: -130, r: 21 }, { name: 'p_neptune_sail_tower', a: 140, r: 21.2 }],
};

// ============================================================
// 固體表面共用隕石坑網格。地球站保留原月面，金星只開放隔熱基地內部。
// ============================================================
function buildSurface(id) {
  const venus = id === 'venus', mercury = id === 'mercury';
  const R = 26;
  const P = id === 'earth' ? { spawn: [-4, 14], guardian: [2, 0], portal: [8, -13] } : STATION_POINTS;
  const flat = makeFlattener(Object.values(P));
  const rng = makeRng(venus ? 62 : mercury ? 88 : 1969);

  // 程序隕石坑：避開關鍵點
  const craters = [];
  let guard = 0;
  const craterCount = venus ? 0 : mercury ? 25 : 15;
  while (craters.length < craterCount && guard++ < 400) {
    const cr = 1.6 + rng() * 4.2;
    const a = rng() * TAU, r = 5 + rng() * 31;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Object.values(P).some((p) => Math.hypot(x - p[0], z - p[1]) < cr * 1.4 + 6)) continue;
    craters.push({ x, z, r: cr, d: 0.35 + cr * 0.16 });
  }

  const heightAt = (x, z) => {
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);
    let h = 0.55 * Math.sin(x * 0.11 + 1) * Math.cos(z * 0.13) + 0.35 * Math.sin(x * 0.27 + z * 0.19 + 2) + (n2(x, z, 0.18, 3) - 0.5) * 0.7;
    for (const c of craters) {
      const d = Math.hypot(x - c.x, z - c.z) / c.r;
      if (d > 2.2) continue;
      if (d < 1) h -= c.d * (1 - d * d);
      h += c.d * 0.45 * Math.exp(-Math.pow((d - 1.05) * 3.2, 2));
    }
    h *= flat(x, z);
    // 外圍：環形山壁往上抬、遠方變遠山、最外緣沉下去（看不到接縫）
    const wall = smoothstep(24, 44, r) * (9 + 4.5 * Math.sin(ang * 5 + 1.3) * Math.cos(ang * 3) + 5 * n2(x, z, 0.08, 3));
    if (venus) return h - 1.8 + wall * 0.85 + smoothstep(20, 32, r) * n2(x, z, 0.36) * 4;
    // 水星壓低遠山，讓黑色天空與太陽盤從出生點就能看見。
    return h + wall * (mercury ? 0.24 : 1) + smoothstep(44, 85, r) * 5 - smoothstep(80, 98, r) * 30;
  };

  const colorAt = (x, z, h, r) => {
    const n = n2(x, z, 0.35, 4);
    let v = 0.5 + n * 0.32;
    v *= h < -0.2 ? 0.86 : 1; // 坑底較暗
    v *= 1 + Math.max(0, h) * 0.015;
    v *= 1 - smoothstep(30, 90, r) * 0.25;
    if (mercury) return [v * 0.89, v * 0.77, v * 0.69];
    if (venus) return [v * 0.64, v * 0.35, v * 0.27];
    return [v * 0.97, v * 0.98, v * 1.04];
  };

  const terrain = new THREE.Mesh(
    buildTerrainGeometry({ meshR: 100, rings: QUALITY.low ? 44 : 64, segs: QUALITY.low ? 84 : 128, curve: 1.55, heightAt, colorAt }),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: QUALITY.low })
  );
  terrain.receiveShadow = QUALITY.shadows;

  const group = new THREE.Group();
  group.add(terrain);

  // 石頭：大小混合，圍邊緣＋散落
  const rockGeo = rockGeometry(1, 0.3, 3);
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
  const rocks = scatterInstances({
    geometry: rockGeo, material: rockMat, count: QUALITY.low ? 55 : 110, minR: venus ? 21 : 6, maxR: 46, rng, heightAt,
    avoid: Object.values(P), avoidR: 5, colors: STATIONS[id]?.rocks ?? [0x8d8f96, 0xa5a7ad, 0x777a82, 0xb7b8be],
    scale: (rg) => { const s = 0.25 + Math.pow(rg(), 3) * 2.4; return [s * 1.2, s * 0.8, s]; }, fitGround: true, yTilt: 0.3,
  });
  group.add(rocks);
  addProps(group, heightAt, PROPS[id]);   // 背景道具（外圍）

  if (venus) {
    addVenusBase(group, heightAt);
    const haze = createDrift({ count: QUALITY.low ? 90 : 190, color: 0xffc565, size: 0.65, wind: [1.3, 0.1, 0.4], opacity: 0.18 });
    group.add(haze.points);
    return finishStation(id, group, t => haze.update(t));
  }
  if (mercury) {
    const solar = addSolarVista(group, false);
    return finishStation(id, group, solar, heightAt, R);
  }

  // 背景：近乎純黑的星空（月球幾乎沒有大氣，天空是黑的）＋天空中的藍色地球
  const stars = createStarfield({ radius: 380 });
  group.add(stars.group);

  const lights = createLights({
    sunColor: 0xfff6ea, sunIntensity: 3.2, sunPos: new THREE.Vector3(48, 34, 22),
    skyColor: 0x9db4ff, groundColor: 0x4a4a58, hemiIntensity: 0.95, shadowSize: 34,
  });
  group.add(lights.group);

  const earth = createPlanetBody('earth', 14, { sunPos: lights.sun.position.clone().multiplyScalar(40), spin: 0.03 });
  earth.group.position.set(-34, 40, -125);
  group.add(earth.group);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('earthGlow', [[0, 'rgba(120,190,255,0.35)'], [0.4, 'rgba(70,140,255,0.08)'], [1, 'rgba(40,90,255,0)']]),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  glow.scale.set(40, 40, 1);
  glow.position.copy(earth.group.position);
  group.add(glow);

  return {
    group, heightAt, radius: R, ...layout(P, heightAt),
    background: new THREE.Color(0x000000),
    fog: new THREE.Fog(0x15161a, 50, 150),   // 地面遠處淡淡的深灰霧
    sunLight: lights.sun,
    update(dt, t) {
      earth.update(dt);
      stars.update(dt, t);
    },
  };
}

// ============================================================
// 地球站：海邊太空發射基地（藍天白雲、草地步道、遠方海洋、白天的月亮）
// ============================================================
const EARTH_SEA_Y = -1.6;   // 海平面高度

/** 點到線段的距離（步道用） */
function distToSegment(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

/** 漸層天空球：天頂深藍 → 地平線淡藍（不受霧影響） */
function createDaySky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color(0x1f6fd8) }, uHorizon: { value: new THREE.Color(0xc4e4fa) } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop; uniform vec3 uHorizon; varying vec3 vDir;
      void main(){ float k = pow(clamp(vDir.y, 0.0, 1.0), 0.4); gl_FragColor = vec4(mix(uHorizon, uTop, k), 1.0); ${GLSL_OUTPUT} }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 12), mat);
  sky.renderOrder = -10;
  return sky;
}

/** 雲：一個 InstancedMesh（1 個 draw call），一朵雲由數片柔邊圓片疊成 */
function createClouds(rng) {
  const puffs = [];
  for (let c = 0; c < 11; c++) {
    const az = rng() * TAU, el = 0.06 + rng() * 0.36, dist = 420;
    const cx = Math.cos(az) * Math.cos(el) * dist, cy = Math.sin(el) * dist, cz = Math.sin(az) * Math.cos(el) * dist;
    const size = 50 + rng() * 40;
    for (let k = 0; k < 5; k++) puffs.push([cx + (rng() - 0.5) * size * 1.6, cy + (rng() - 0.5) * size * 0.2, cz + (rng() - 0.5) * size * 1.6, size * (0.6 + rng() * 0.6)]);
  }
  const mat = new THREE.MeshBasicMaterial({
    map: glowTexture('cloudPuff', [[0, 'rgba(255,255,255,0.95)'], [0.55, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]),
    transparent: true, depthWrite: false, fog: false,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, puffs.length);
  const o = new THREE.Object3D();
  puffs.forEach((p, i) => {
    o.position.set(p[0], p[1], p[2]);
    o.lookAt(0, 0, 0);
    o.scale.set(p[3], p[3] * 0.5, 1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.frustumCulled = false;
  return mesh;
}

/** 白天的半透明月亮：畫布貼圖畫出月海斑塊，放在出生點前方偏左的天空 */
function createDayMoon() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#f2f3f6';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(150,158,176,0.55)';
  for (const [x, y, r] of [[92, 90, 34], [150, 70, 22], [140, 140, 40], [80, 170, 24], [185, 175, 18], [60, 120, 14]]) {
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(30, 32, 20),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.82, fog: false, depthWrite: false })
  );
  moon.position.set(90, 50, -300);
  return moon;
}

function buildEarthGround() {
  const R = 26;
  const P = { spawn: [-4, 14], guardian: [2, 0], portal: [8, -13] };
  const flat = makeFlattener(Object.values(P));
  const path = [P.spawn, P.guardian, P.portal];   // 步道：出生 → 守門人 → 傳送門
  const heightAt = (x, z) => {
    const r = Math.hypot(x, z);
    const hills = (n2(x, z, 0.09, 3) - 0.5) * 2.2 + 0.25 * Math.sin(x * 0.16) * Math.cos(z * 0.14);
    // 島的外圍緩降成海灘，再沉入海面下
    return hills * flat(x, z) - smoothstep(44, 66, r) * 3.6 - smoothstep(66, 110, r) * 6;
  };
  const colorAt = (x, z, h, r) => {
    const n = n2(x, z, 0.3, 4);
    if (h < EARTH_SEA_Y + 0.9) return [0.86, 0.78, 0.58];                   // 沙灘
    const onPath = Math.min(...path.map((s, i) => (i ? distToSegment(x, z, path[i - 1], s) : 9))) < 1.1
      || Math.hypot(x - P.guardian[0], z - P.guardian[1]) < 3.6;
    if (onPath) return [0.74, 0.7, 0.62];                                    // 步道石板
    const v = 0.85 + n * 0.3;
    return [0.3 * v, 0.62 * v, 0.2 * v];                                     // 草地
  };
  const terrain = new THREE.Mesh(
    buildTerrainGeometry({ meshR: 130, rings: QUALITY.low ? 44 : 64, segs: QUALITY.low ? 84 : 128, curve: 1.5, heightAt, colorAt }),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
  );
  terrain.receiveShadow = QUALITY.shadows;

  const group = new THREE.Group();
  group.add(createDaySky(), terrain);
  const rng = makeRng(2026);

  // 海面：單一大圓盤，遠處被淡藍霧融進地平線
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(700, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x2a86c8, roughness: 0.18, metalness: 0.1 })
  );
  sea.position.y = EARTH_SEA_Y;
  group.add(sea);

  // 草叢（InstancedMesh，1 個 draw call），避開步道與關鍵點
  const bushes = scatterInstances({
    geometry: rockGeometry(1, 0.2, 5), material: new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    count: QUALITY.low ? 30 : 60, minR: 8, maxR: 42, rng, heightAt, avoid: Object.values(P), avoidR: 5,
    colors: [0x3f8a34, 0x4e9a3c, 0x2f7a30, 0x62a645], scale: (rg) => { const s = 0.4 + rg() * 0.7; return [s * 1.3, s, s * 1.1]; }, sink: 0.15,
  });
  group.add(bushes);
  addProps(group, heightAt, PROPS.earthSite);

  const clouds = createClouds(rng);
  group.add(clouds, createDayMoon());

  // 溫暖的白天陽光與淡藍天光
  const lights = createLights({
    sunColor: 0xffe9c4, sunIntensity: 3.0, sunPos: new THREE.Vector3(46, 58, 30),
    skyColor: 0xbfe0ff, groundColor: 0x6f9a4a, hemiIntensity: 1.2, shadowSize: 34,
  });
  group.add(lights.group);

  return {
    group, heightAt, radius: R, ...layout(P, heightAt),
    background: new THREE.Color(0xc4e4fa),
    fog: new THREE.Fog(0xc4e4fa, 70, 330),   // 淡藍色霧
    sunLight: lights.sun,
    update(dt) { clouds.rotation.y += dt * 0.004; },   // 雲緩緩飄
  };
}

// ============================================================
// 火星
// ============================================================
function buildMars() {
  const R = 26;
  const P = { spawn: [6, 13], guardian: [0, 0], portal: [-7, -13] };
  const flat = makeFlattener(Object.values(P));
  const rng = makeRng(4242);

  const heightAt = (x, z) => {
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);
    // 沙丘：尖脊（1-|sin|）疊兩個方向，再加低頻起伏
    const u1 = (x * 0.92 + z * 0.4) * 0.21 + 1.4 * Math.sin(z * 0.06);
    const u2 = (x * -0.35 + z * 0.9) * 0.33;
    let h = 0.85 * (1 - Math.abs(Math.sin(u1))) + 0.35 * (1 - Math.abs(Math.sin(u2))) + (n2(x, z, 0.12, 3) - 0.5) * 1.2;
    h *= flat(x, z);
    // 峽谷壁：階梯狀抬升
    const t = smoothstep(23, 52, r);
    const terr = t + 0.05 * Math.sin(t * 26);
    const wall = terr * (15 + 6 * Math.sin(ang * 4 + 0.6) + 6 * n2(x, z, 0.07, 3));
    return h + wall - smoothstep(82, 100, r) * 35;
  };

  const colorAt = (x, z, h, r) => {
    const n = n2(x, z, 0.3, 4);
    const crest = Math.max(0, Math.min(1, h * 0.5));
    let c = [0.72 - n * 0.2 + crest * 0.06, 0.32 - n * 0.1 + crest * 0.04, 0.18 - n * 0.06];
    if (r > 25) { // 峽谷壁岩層條紋
      const strata = 0.5 + 0.5 * Math.sin(h * 2.6 + n * 3);
      const k = smoothstep(25, 45, r) * 0.55;
      c = [c[0] * (1 - k * 0.35 * strata), c[1] * (1 - k * 0.3 * strata), c[2] * (1 - k * 0.2 * strata)];
    }
    return c;
  };

  const terrain = new THREE.Mesh(
    buildTerrainGeometry({ meshR: 100, rings: QUALITY.low ? 46 : 68, segs: QUALITY.low ? 88 : 132, curve: 1.5, heightAt, colorAt }),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
  );
  terrain.receiveShadow = QUALITY.shadows;

  const group = new THREE.Group();
  group.add(terrain);

  // 岩柱（桌山）：遠處高大，近處矮小
  const pillarGeo = new THREE.CylinderGeometry(0.62, 1, 1, 7, 2);
  pillarGeo.translate(0, 0.5, 0);
  const pillarMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
  const far = scatterInstances({
    geometry: pillarGeo, material: pillarMat, count: QUALITY.low ? 14 : 24, minR: 30, maxR: 70, rng, heightAt, avoid: [], colors: [0x9a4a30, 0x84391f, 0xb05a38, 0x6f3322],
    scale: (rg) => { const s = 2 + rg() * 3.5; return [s, 6 + rg() * 11, s]; }, sink: 0.9,
  });
  const near = scatterInstances({
    geometry: pillarGeo, material: pillarMat, count: QUALITY.low ? 6 : 10, minR: 15, maxR: 25, rng, heightAt, avoid: Object.values(P), avoidR: 8, colors: [0x9a4a30, 0xb05a38, 0x84391f],
    scale: (rg) => { const s = 0.9 + rg() * 1.1; return [s, 2.2 + rg() * 3.2, s]; }, sink: 0.3,
  });
  const rocks = scatterInstances({
    geometry: rockGeometry(1, 0.25, 9), material: new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    count: QUALITY.low ? 40 : 80, minR: 5, maxR: 40, rng, heightAt, avoid: Object.values(P), avoidR: 5,
    colors: [0x8a3d26, 0xa14a2c, 0x6d2f1e], scale: (rg) => { const s = 0.25 + Math.pow(rg(), 3) * 1.6; return [s * 1.2, s * 0.9, s]; }, fitGround: true, yTilt: 0.3,
  });
  group.add(far, near, rocks);
  addProps(group, heightAt, PROPS.mars);   // 背景道具（外圍）

  // 天空穹頂：地平線橘褐 → 天頂暗紅，加一顆小太陽盤與光暈
  const sunDir = new THREE.Vector3(0.55, 0.38, 0.35).normalize();
  const horizon = new THREE.Color(0xc77752);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: horizon }, uMid: { value: new THREE.Color(0x9a5238) }, uZenith: { value: new THREE.Color(0x4c2a2a) },
      uSunDir: { value: sunDir }, uTime: { value: 0 },
    },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon; uniform vec3 uMid; uniform vec3 uZenith; uniform vec3 uSunDir; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
        col = mix(col, uZenith, smoothstep(0.2, 0.85, h));
        float s = max(dot(d, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.75, 0.5) * (pow(s, 8.0) * 0.35 + pow(s, 120.0) * 0.8);
        col += vec3(1.0, 0.9, 0.75) * smoothstep(0.9993, 0.9997, s) * 1.6; // 小小的太陽盤
        gl_FragColor = vec4(col, 1.0);
        ${GLSL_OUTPUT}
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 24, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  group.add(sky);

  const lights = createLights({
    sunColor: 0xffd2a6, sunIntensity: 2.9, sunPos: sunDir.clone().multiplyScalar(80),
    skyColor: 0xe0a07a, groundColor: 0x5a2c1e, hemiIntensity: 0.95, shadowSize: 36,
  });
  group.add(lights.group);

  const dust = createDrift({ count: QUALITY.low ? 120 : 260, color: 0xe3a878, box: [64, 8, 64], wind: [3.2, 0, 1.0], size: 0.42, opacity: 0.28, seed: 11 });
  group.add(dust.points);

  return {
    group, heightAt, radius: R, ...layout(P, heightAt),
    background: horizon.clone(),
    fog: new THREE.FogExp2(horizon.getHex(), 0.019),
    sunLight: lights.sun,
    update(dt, t) { dust.update(t); },
  };
}

// ============================================================
// 土星冰晶浮島
// ============================================================
function buildSaturn() {
  const R = 24;
  const P = { spawn: [0, 12], guardian: [0, -2.5], portal: [0, -16] };
  const flat = makeFlattener(Object.values(P), 3.5, 7);
  const rng = makeRng(2026);

  const heightAt = (x, z) => {
    const r = Math.hypot(x, z);
    let h = 0.28 * Math.sin(r * 1.2 + n2(x, z, 0.2, 2) * 4) + (n2(x, z, 0.14, 3) - 0.5) * 1.3;
    h *= flat(x, z);
    // 島緣：圓潤的唇口然後急降
    const lip = smoothstep(21.5, 28, r);
    return h - lip * lip * 9;
  };

  const colorAt = (x, z, h, r) => {
    const n = n2(x, z, 0.25, 3);
    const swirl = 0.5 + 0.5 * Math.sin(r * 0.7 + n * 5);
    let c = [0.5 + swirl * 0.16, 0.72 + swirl * 0.08 - n * 0.1, 0.95];
    const edge = smoothstep(19, 24, r);
    c = [c[0] * (1 - edge * 0.2), c[1] + edge * 0.1, c[2]]; // 邊緣偏青亮
    const under = smoothstep(-0.5, -6, h);
    return [c[0] * (1 - under * 0.55), c[1] * (1 - under * 0.6), c[2] * (1 - under * 0.2)];
  };

  const terrain = new THREE.Mesh(
    buildTerrainGeometry({ meshR: 28.5, rings: QUALITY.low ? 30 : 44, segs: QUALITY.low ? 72 : 104, curve: 1.1, heightAt, colorAt }),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.12, flatShading: true, emissive: 0x16304a, emissiveIntensity: 0.22 })
  );
  terrain.receiveShadow = QUALITY.shadows;

  const group = new THREE.Group();
  group.add(terrain);

  // 島底：倒錐狀碎岩（頂點抖動成凹凸）
  const cone = new THREE.ConeGeometry(28.4, 30, QUALITY.low ? 18 : 28, 5, true);
  cone.rotateX(Math.PI);
  const cp = cone.attributes.position;
  const key = new Map();
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
    const k = Math.round(x * 10) + ',' + Math.round(y * 10) + ',' + Math.round(z * 10);
    if (!key.has(k)) key.set(k, 1 + (noise3(x * 0.18, y * 0.18, z * 0.18) - 0.5) * 0.55);
    const f = y > 14 ? 1 : key.get(k); // 頂部保持貼合島緣
    cp.setXYZ(i, x * f, y + (y > 14 ? 0 : (f - 1) * 6), z * f);
  }
  cone.computeVertexNormals();
  const under = new THREE.Mesh(cone, new THREE.MeshStandardMaterial({ color: 0x5b4aa8, roughness: 0.9, flatShading: true, emissive: 0x1a1250, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
  under.position.y = -9 - 15 + 0.2;
  under.castShadow = false;
  group.add(under);

  // 冰晶叢：沿邊緣＋島上散佈
  const crystalGeo = new THREE.ConeGeometry(0.4, 1, 5, 1);
  crystalGeo.translate(0, 0.5, 0);
  const crystalMat = new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0.15, flatShading: true, emissive: 0x2a6a95, emissiveIntensity: 0.8 });
  const crystalsEdge = scatterInstances({
    geometry: crystalGeo, material: crystalMat, count: QUALITY.low ? 36 : 70, minR: 17, maxR: 23, rng, heightAt, avoid: Object.values(P), avoidR: 5,
    colors: [0x8fe8ff, 0xb9a0ff, 0xe3f6ff, 0x72d6f5], scale: (rg) => { const s = 0.6 + rg() * 0.9; return [s, 1.2 + rg() * 3.3, s]; }, sink: 0.1, yTilt: 0.5,
  });
  const crystalsIn = scatterInstances({
    geometry: crystalGeo, material: crystalMat, count: QUALITY.low ? 14 : 28, minR: 4, maxR: 17, rng, heightAt, avoid: Object.values(P), avoidR: 5.5,
    colors: [0x8fe8ff, 0xb9a0ff, 0xe3f6ff], scale: (rg) => { const s = 0.4 + rg() * 0.5; return [s, 0.7 + rg() * 1.8, s]; }, sink: 0.1, yTilt: 0.5,
  });
  group.add(crystalsEdge, crystalsIn);
  const propBlockers = addProps(group, heightAt, PROPS.saturn);   // 平台上的道具；回傳的範圍用來擋住玩家

  // 周圍懸浮冰塊（會緩緩漂動自轉）
  const chunkCount = QUALITY.low ? 24 : 44;
  const chunks = new THREE.InstancedMesh(
    rockGeometry(0, 0.2, 5),
    new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.1, flatShading: true, emissive: 0x244a78, emissiveIntensity: 0.6 }),
    chunkCount
  );
  const chunkData = [];
  const col = new THREE.Color();
  const tints = [0xa9ecff, 0xc8b6ff, 0xeaf8ff, 0x86d4f4];
  for (let i = 0; i < chunkCount; i++) {
    const a = rng() * TAU, r = 34 + rng() * 60;
    const s = 0.7 + Math.pow(rng(), 2) * 4.5;
    chunkData.push({ x: Math.cos(a) * r, y: -22 + rng() * 40, z: Math.sin(a) * r, s, ph: rng() * TAU, sp: 0.1 + rng() * 0.3, ax: new THREE.Vector3(rng(), rng(), rng()).normalize() });
    chunks.setColorAt(i, col.set(tints[i % tints.length]));
  }
  chunks.frustumCulled = false;
  group.add(chunks);
  const dummy = new THREE.Object3D();
  const placeChunks = (t) => {
    for (let i = 0; i < chunkCount; i++) {
      const d = chunkData[i];
      dummy.position.set(d.x, d.y + Math.sin(t * 0.4 + d.ph) * 0.8, d.z);
      dummy.scale.setScalar(d.s);
      dummy.quaternion.setFromAxisAngle(d.ax, t * d.sp + d.ph);
      dummy.updateMatrix();
      chunks.setMatrixAt(i, dummy.matrix);
    }
    chunks.instanceMatrix.needsUpdate = true;
  };
  placeChunks(0);

  // 背景：青紫星雲＋星空＋巨大斜掛土星
  const stars = createStarfield({ radius: 380 });
  const nebula = createNebulaBackground(0x4a1d8a, 0x0a5a78);
  group.add(nebula.group, stars.group);

  const lights = createLights({
    sunColor: 0xd8ecff, sunIntensity: 2.6, sunPos: new THREE.Vector3(38, 40, 20),
    skyColor: 0x7fe6ff, groundColor: 0x6a4aff, hemiIntensity: 0.75, shadowSize: 30,
  });
  group.add(lights.group);

  const saturn = createPlanetBody('saturn', 30, { sunPos: lights.sun.position.clone().multiplyScalar(40), spin: 0.02 });
  saturn.group.position.set(84, 40, -190);   // 偏右上，避開左上角的 HUD
  saturn.group.rotation.set(0.55, 0, 0.28); // 斜掛
  group.add(saturn.group);

  const motes = createDrift({ count: QUALITY.low ? 80 : 180, color: 0xbfeaff, box: [70, 22, 70], wind: [0.4, 0.35, 0.2], size: 0.35, opacity: 0.55, yBase: -4, seed: 21 });
  group.add(motes.points);

  return {
    group, heightAt, radius: R, ...layout(P, heightAt),
    blockers: propBlockers,   // 只有土星站有：玩家走到道具旁會被擋住（level.js 的 applyBounds）
    background: new THREE.Color(0x070617),
    fog: new THREE.FogExp2(0x160f3a, 0.0042),
    sunLight: lights.sun,
    update(dt, t) {
      saturn.update(dt);
      stars.update(dt, t); nebula.update(dt, t);
      motes.update(t);
      placeChunks(t);
    },
  };
}

// 新站的守門人與傳送門左右錯開，避免從出生點看去兩者重疊。
const STATION_POINTS = { spawn: [0, 12], guardian: [0, -1], portal: [4.5, -12] };

function finishStation(id, group, animate, heightAt = () => 0, radius = 18) {
  const station = STATIONS[id];
  if (station.deck) addDeck(group, station, radius);
  const lights = createLights({
    sunColor: station.light, sunIntensity: 2.65, sunPos: new THREE.Vector3(-38, 47, 24),
    skyColor: station.sky, groundColor: station.ground, hemiIntensity: 1.35, shadowSize: 30,
  });
  group.add(lights.group);
  return {
    group, heightAt, radius, ...layout(STATION_POINTS, heightAt),
    background: new THREE.Color(station.horizon),
    fog: new THREE.FogExp2(station.horizon, station.fog), sunLight: lights.sun,
    update(dt, t) { animate(t); },
  };
}

function buildPlatform(id) {
  const group = new THREE.Group();
  const animate = id === 'sun' ? addSolarVista(group, true) : addCloudSea(group, STATIONS[id]);
  addProps(group, () => 0, PROPS[id]);   // 平台外緣道具，依站不同
  return finishStation(id, group, animate);
}

/**
 * 建立關卡環境。保留 v1 的 moon 別名。
 * 回傳 { group, update(dt,t), heightAt(x,z), radius, spawn, guardianPos, portalPos, background, fog, sunLight }
 */
export function createEnvironment(levelId) {
  switch (levelId) {
    case 'mercury':
    case 'venus': return buildSurface(levelId);
    case 'sun':
    case 'jupiter':
    case 'uranus':
    case 'neptune': return buildPlatform(levelId);
    case 'mars': return buildMars();
    case 'saturn': return buildSaturn();
    case 'earth': return buildEarthGround();
    case 'moon':   // v1 別名：保留原本的月球場景
    default: return buildSurface('earth');
  }
}
