// 新站共享的視覺元件。所有座標以公尺計，平台甲板頂面固定為 y = 0。
import * as THREE from 'three';
import { QUALITY, GLSL_NOISE, GLSL_OUTPUT, makeRng, glowTexture } from './quality.js';
import { createStarfield } from './sky.js';
import { getModel } from './models.js';

const TAU = 2 * Math.PI;
export const STATIONS = {
  mercury: {
    light: 0xffedce, sky: 0xbacfff, ground: 0x655047, horizon: 0x040409, fog: 0.008,
    rocks: [0x77675b, 0x9a8877, 0x5c514c, 0xbaa399],
  },
  venus: {
    light: 0xffd095, sky: 0xffddb2, ground: 0x9c4023, horizon: 0xf3a143, fog: 0.034,
    rocks: [0x38212a, 0x512927, 0x77331d], deck: '#70443a', trim: '#ffc456',
  },
  sun: {
    light: 0xffd9ad, sky: 0xffdfcb, ground: 0xaa4736, horizon: 0x240917, fog: 0.006,
    deck: '#572e39', trim: '#ffab43', shield: true, pattern: 'hex', steel: 0x5a3a3a,
  },
  jupiter: {
    light: 0xffebd2, sky: 0xffedf0, ground: 0x996a50, horizon: 0xf4c59a, fog: 0.009,
    deck: '#5a4244', trim: '#ffd792', pattern: 'bands', steel: 0x6b4a40, cloud: 0xaa523d, zenith: 0x512e58, wind: 0.055, spot: true,
  },
  uranus: {
    light: 0xd1faff, sky: 0xd1fff7, ground: 0x247780, horizon: 0x8be9e9, fog: 0.008,
    deck: '#1d5367', trim: '#71ffdb', pattern: 'crystal', steel: 0x3a6a7a, cloud: 0x289caf, zenith: 0x0e2349, wind: 0.033, rings: true,
  },
  neptune: {
    light: 0xc6dcff, sky: 0xc8dfff, ground: 0x523f92, horizon: 0x538ee6, fog: 0.009,
    deck: '#233472', trim: '#9fdcff', pattern: 'swirl', steel: 0x2a3a6a, cloud: 0x16288d, zenith: 0x090e3a, wind: 0.32,
  },
};

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const obj = new THREE.Mesh(geometry, material);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

// 每一圈的燈條、立柱和隔熱板各批次繪製，數量不影響 draw calls。
function radialParts(group, count, radius, y, size, material) {
  const parts = new THREE.InstancedMesh(new THREE.BoxGeometry(...size), material, count);
  const obj = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const angle = i * TAU / count;
    obj.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
    obj.rotation.y = angle;
    obj.updateMatrix();
    parts.setMatrixAt(i, obj.matrix);
  }
  group.add(parts);
}

// 一張甲板貼圖包含同心接縫、分艙、定位燈與外側警戒線。
function deckMap(station) {
  const canvas = document.createElement('canvas');
  const n = QUALITY.low ? 512 : 1024;
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  ctx.translate(n / 2, n / 2);
  ctx.scale(n / 1024, n / 1024);
  ctx.fillStyle = station.deck;
  ctx.fillRect(-512, -512, 1024, 1024);
  function ring(r, width, color, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
  }
  for (let i = 0; i < 24; i++) {
    ctx.rotate(TAU / 24);
    ctx.fillStyle = '#172234';
    ctx.fillRect(-1.3, 92, 2.6, 417);
    ctx.fillStyle = '#ffffff28';
    ctx.fillRect(1.3, 92, 1.5, 417);
    ctx.fillStyle = station.trim;
    ctx.fillRect(-8, 445, 16, 4);
    ctx.fillStyle = '#161d33';
    for (let j = 0; j < 5; j++) ctx.fillRect(-24, 380 + j * 6, 48, 3);
  }
  for (const r of [90, 182, 275, 368, 433, 458, 495]) {
    ring(r, 3, '#162035');
    ring(r + 2.5, 1.5, '#ffffff42');
  }
  ring(82, 3, station.trim, [30, 13]);
  ring(270, 1.8, '#ffffff73', [48, 8]);
  ring(478, 16, station.trim, [20, 11.29]);
  deckPattern(ctx, station);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// 每站疊上自己的紋樣，讓四座浮空平台一眼就能分辨。座標原點在甲板中心，半徑 512。
function deckPattern(ctx, station) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 500, 0, TAU);
  ctx.clip();
  ctx.setLineDash([]);
  ctx.strokeStyle = station.trim;
  if (station.pattern === 'hex') {
    // 太陽：蜂巢狀隔熱瓦，縫隙透出橘光
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    const s = 52, h = s * Math.sqrt(3);
    for (let row = -10; row <= 10; row++) {
      for (let col = -10; col <= 10; col++) {
        const cx = col * s * 1.5, cy = row * h + (col & 1 ? h / 2 : 0);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = k * TAU / 6;
          ctx.lineTo(cx + Math.cos(a) * s * 0.92, cy + Math.sin(a) * s * 0.92);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (station.pattern === 'bands') {
    // 木星：橫向雲帶，彷彿甲板塗成行星條紋
    const colors = ['#00000033', '#ffffff22', '#a0502840', '#00000026'];
    for (let y = -512, i = 0; y < 512; y += 64, i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(-512, y, 1024, 64 - (i % 3) * 14);
    }
  } else if (station.pattern === 'crystal') {
    // 天王星：六角冰晶放射線與菱形刻面
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3;
    for (let k = 0; k < 6; k++) {
      ctx.rotate(TAU / 6);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 500); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, 250); ctx.lineTo(60, 320); ctx.lineTo(0, 390); ctx.lineTo(-60, 320); ctx.closePath(); ctx.stroke();
    }
    ctx.lineWidth = 2;
    for (const r of [140, 230, 330, 420]) {
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(Math.cos(k * TAU / 6) * r, Math.sin(k * TAU / 6) * r);
      ctx.closePath(); ctx.stroke();
    }
  } else if (station.pattern === 'swirl') {
    // 海王星：強風旋渦，三條對數螺旋臂
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 5;
    for (let arm = 0; arm < 3; arm++) {
      ctx.beginPath();
      for (let t = 0; t < 6.5; t += 0.05) {
        const r = 40 * Math.exp(0.3 * t), a = t + arm * TAU / 3;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

// 站外圍的背景道具：列出 { name, a(度，0=出生點方向), r, scale } 即可。
// 沒有對應 glb 時直接略過；道具一律放在玩家走不到的外圍（radius 之外），所以不需要碰撞圈。
// 回傳每個道具在地面上的圓形範圍 [{ x, z, r }]，需要擋路的站（目前只有土星）可以拿去做碰撞；其他站忽略回傳值。
export function addProps(group, heightAt, specs) {
  const footprints = [];
  for (const spec of specs) {
    const model = getModel(spec.name);
    if (!model) continue;
    const a = spec.a * Math.PI / 180;
    const x = Math.sin(a) * spec.r, z = Math.cos(a) * spec.r;
    // 取腳印範圍內最高的地面，避免道具陷進坡面
    let y = heightAt(x, z);
    for (let i = 0; i < 4; i++) {
      y = Math.max(y, heightAt(x + Math.cos(i * Math.PI / 2) * 1.2, z + Math.sin(i * Math.PI / 2) * 1.2));
    }
    // sink：道具往下沉一點，凹凸地面上的底座才不會懸空（沒設定就是 0，其他站不受影響）
    model.position.set(x, y - (spec.sink ?? 0), z);
    model.rotation.y = Math.atan2(-x, -z) + (spec.yaw ?? 0);   // 正面朝向場地中心
    model.scale.setScalar(spec.scale ?? 1);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = QUALITY.shadows;
    });
    // 量道具的水平大小（含縮放），取較寬的一邊的一半當作地面上的圓形範圍
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    footprints.push({ x, z, r: Math.max(size.x, size.z) / 2 });
    group.add(model);
  }
  return footprints;
}

export function addDeck(group, station, radius) {
  const r = radius + 1;
  const steel = new THREE.MeshStandardMaterial({ color: station.steel ?? 0x36435a, metalness: 0.4, roughness: 0.45 });
  const trim = new THREE.MeshBasicMaterial({ color: station.trim, toneMapped: false });
  const floor = mesh(group, new THREE.CircleGeometry(r, 96),
    new THREE.MeshStandardMaterial({ map: deckMap(station), metalness: 0.14, roughness: 0.65 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = QUALITY.shadows;
  mesh(group, new THREE.CylinderGeometry(r, r - 1.4, 1.45, 96, 1, true), steel, 0, -0.725);
  radialParts(group, 48, r - 0.4, 0.36, [0.19, 0.72, 0.26], steel);
  radialParts(group, 48, r - 0.4, 0.76, [0.23, 0.09, 0.3], trim);
  mesh(group, new THREE.TorusGeometry(r - 0.4, 0.055, 5, 96), trim, 0, 0.55).rotation.x = Math.PI / 2;
  if (station.shield) {
    // 金色隔熱瓦向外包覆，瓦片之間露出發光的冷卻層。
    radialParts(group, 48, r, -0.37, [2.32, 1.25, 0.55],
      new THREE.MeshStandardMaterial({ color: 0xffb846, roughness: 0.38, metalness: 0.45 }));
    radialParts(group, 48, r, 0.3, [2.25, 0.08, 0.55], trim);
  }
}

// 金星探測基地被玄武岩包圍，隔熱艙與觀測天線設在活動半徑外。
export function addVenusBase(group, heightAt) {
  const shell = new THREE.MeshStandardMaterial({ color: 0xffcea1, flatShading: true, metalness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x553533 });
  const windowMat = new THREE.MeshBasicMaterial({ color: 0xffed93 });
  for (const [x, z] of [[-12, -19], [19, -12], [-22, 4]]) {
    const y = heightAt(x, z);
    mesh(group, new THREE.CylinderGeometry(2.5, 3.3, 5, 10), dark, x, y + 1, z);
    mesh(group, new THREE.CylinderGeometry(2.53, 2.55, 0.65, 10), windowMat, x, y + 3.3, z);
    mesh(group, new THREE.SphereGeometry(2.7, 10, 5, 0, TAU, 0, Math.PI / 2), shell, x, y + 3.6, z);
    mesh(group, new THREE.CylinderGeometry(0.08, 0.14, 3, 6), dark, x, y + 7.2, z);
    mesh(group, new THREE.SphereGeometry(0.21, 8, 6), windowMat, x, y + 8.7, z);
  }
}

// 太陽站近看沸騰的光球，水星上則保留完整的太陽圓盤。
export function addSolarVista(group, close) {
  const stars = createStarfield();
  group.add(stars.group);
  const sun = new THREE.Group();
  sun.position.set(...(close ? [-45, -60, -158] : [-41, 18, -148]));
  sun.lookAt(0, 3, 14);
  group.add(sun);
  const radius = close ? 80 : 18;
  const time = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { time },
    vertexShader: `varying vec3 vP;
      void main(){vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);}`,
    fragmentShader: `
      varying vec3 vP; uniform float time;
      ${GLSL_NOISE}
      void main() {
        vec3 p = normalize(vP);
        float cells = fbm3d(p * 7.0 + vec3(time * 0.035, 0., 0.));
        float heat = fbm3d(p * 29.0 + 2.4 * cells - vec3(0., 0., time * 0.085));
        vec3 color = mix(vec3(1.7, 0.07, 0.005), vec3(3., 1.6, 0.25), smoothstep(0.23, 0.78, heat * 0.65 + cells * 0.35));
        gl_FragColor = vec4(color, 1.);
        ${GLSL_OUTPUT}
      }`,
  });
  mesh(sun, new THREE.SphereGeometry(radius, 64, 40), mat);
  const corona = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('solar-corona', [[0, '#fff0bb'], [0.48, '#ff8222cd'], [0.65, '#ff4b0060'], [1, '#ff180000']]),
    fog: false, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  corona.scale.setScalar(radius * 4);
  sun.add(corona);
  if (close) {
    // 從日面邊緣升起的電漿拱。每束有熱白核心與橘紅外暈。
    const plasma = new THREE.MeshBasicMaterial({ color: 0xffe67a, fog: false });
    const halo = new THREE.MeshBasicMaterial({ color: 0xff5116, transparent: true, opacity: 0.56,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    for (const [angle, height, width] of [[-0.48, 11, 9], [0.32, 15, 13], [0.85, 10, 8]]) {
      const curve = new THREE.CatmullRomCurve3([
        [-width, 68, 20], [-width * 0.8, 79, 28], [-width * 0.94, 79 + height, 32],
        [0, 81 + height, 31], [width * 0.8, 81, 29], [width, 68, 20],
      ].map(v => new THREE.Vector3(...v)));
      for (const [thickness, material] of [[0.55, plasma], [1.6, halo]]) {
        mesh(sun, new THREE.TubeGeometry(curve, 32, thickness, 5), material).rotation.z = angle;
      }
    }
  }
  return t => { time.value = t; stars.update(0, t); };
}

// 天空與腳下雲海在同一球面上連續取樣，視線轉過整圈也沒有貼圖接縫。
export function addCloudSea(group, station) {
  const time = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      time, horizon: { value: new THREE.Color(station.horizon) }, zenith: { value: new THREE.Color(station.zenith) },
      cloud: { value: new THREE.Color(station.cloud) }, speed: { value: station.wind },
    },
    defines: station.spot ? { RED_SPOT: 1 } : {},
    vertexShader: `varying vec3 vDir;
      void main(){
        vDir = position - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform float time, speed;
      uniform vec3 horizon, zenith, cloud;
      ${GLSL_NOISE}
      void main(){
        vec3 d = normalize(vDir);
        vec3 p = d * vec3(3., 16., 3.);
        p.x += speed * time;
        float wisps = fbm3d(p);
        float band = sin(d.y * 104. + wisps * 5.);
        float light = smoothstep(0.17, 0.87, wisps + 0.22 * band);
        vec3 sea = mix(cloud, horizon * 1.35, light);
        vec3 sky = mix(horizon, zenith, smoothstep(0., 0.56, d.y));
        vec3 color = mix(sea, sky, smoothstep(0.03, 0.19, d.y + wisps * 0.07));
        #ifdef RED_SPOT
          // 大紅斑以扭曲的橢圓雲帶構成，放在人物視線左側。
          vec2 q = (d.xy - vec2(-0.37, 0.036)) * vec2(5.7, 16.);
          float r = length(q) + (wisps - 0.5) * 0.2;
          float swirl = cos(23. * r + 2. * atan(q.y, q.x) + time * 0.32);
          vec3 red = mix(vec3(0.52, 0.048, 0.02), vec3(1., 0.38, 0.13), 0.32 + 0.19 * swirl + 0.28 * r);
          color = mix(color, red, (1. - smoothstep(0.74, 1.25, r)) * step(d.z, 0.));
        #endif
        gl_FragColor = vec4(color, 1.);
        ${GLSL_OUTPUT}
      }`,
  });
  mesh(group, new THREE.SphereGeometry(400, 32, 20), mat).renderOrder = -10;
  if (station.rings) {
    // 直立環放在左側雲層後方，留出整段頂弧，避免與右前方傳送門重疊。
    const ice = new THREE.MeshBasicMaterial({ color: 0xe4ffff, fog: false, toneMapped: false });
    const blue = new THREE.MeshBasicMaterial({ color: 0x388bc9, fog: false, toneMapped: false });
    for (const [r, width, material] of [[22, 0.7, ice], [24, 1.1, blue], [25.1, 2.1, ice], [27.2, 0.5, blue], [30, 0.8, ice]]) {
      const ring = mesh(group, new THREE.RingGeometry(r, r + width, 128), material, -60, -2, -151);
      ring.rotation.set(0, -0.57, -0.16, 'ZYX');
    }
  }
  // 近景雲層只用一次批次繪製。相機繞到平台邊緣時會看見下方流雲。
  const rng = makeRng(634);
  const count = QUALITY.low ? 80 : 160;
  const clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
  const obj = new THREE.Object3D();
  const light = new THREE.Color(station.horizon);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = rng() * TAU, r = 26 + rng() * 68;
    obj.position.set(Math.sin(a) * r, -6 - rng() * 10, Math.cos(a) * r);
    obj.rotation.y = a;
    obj.scale.set(6 + rng() * 17, 1 + rng() * 3, 4 + rng() * 5);
    obj.updateMatrix();
    clouds.setMatrixAt(i, obj.matrix);
    clouds.setColorAt(i, tint.set(station.cloud).lerp(light, rng() * 0.85));
  }
  group.add(clouds);
  return t => { time.value = t; clouds.rotation.y = t * station.wind * 0.32; };
}
