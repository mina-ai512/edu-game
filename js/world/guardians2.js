// 六位浮空守門人。原點在地面，正面朝 +Z，情緒由 characters.js 的 makeGuardian 統一驅動。
import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/utils/BufferGeometryUtils.js';
import { QUALITY, toonMat } from './quality.js';
import { getModel } from './models.js';

const PI = Math.PI;
const SIDES = [-1, 1];

function pivot(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

// 同一關節、同材質的零件合成一次繪製，仍可單獨擺動翅膀、鯨尾等關節。
function shape(parent, material, ...pieces) {
  const geometry = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = QUALITY.shadows && !material.transparent;
  parent.add(mesh);
  return mesh;
}

function oval(x, y, z, rx, ry, rz, tilt = 0) {
  return new THREE.SphereGeometry(1, 16, 10).scale(rx, ry, rz)
    .rotateZ(tilt).translate(x, y, z);
}

function arc(r, tube, start = 0, length = 2 * PI) {
  return new THREE.TorusGeometry(r, tube, 6, 36, length).rotateZ(start);
}

function smile(x, y, z) {
  return arc(0.132, 0.022, 1.16 * PI, 0.68 * PI).translate(x, y, z);
}

// 眼睛與高光放在頭部前緣，兩頰隨同一個表情骨架點頭。
function face(parent, z, light, spacing = 0.235) {
  shape(parent, toonMat(0x12213d),
    ...SIDES.map(s => oval(s * spacing, 0.035, z, 0.073, 0.119, 0.063)),
    smile(0, -0.034, z + 0.055));
  shape(parent, light,
    ...SIDES.map(s => oval(s * spacing - 0.015, 0.083, z + 0.05, 0.026, 0.031, 0.021)));
}

// 炎炎：火舌以不同長度環繞外緣，墨鏡與日珥分別固定在頭部及傾斜的軌道上。
function sun({ body, light }) {
  const fire = toonMat(0xff6c13, { emissive: 0xff3300, emissiveIntensity: 0.6 });
  shape(body, fire, ...Array.from({ length: 13 }, (_, i) => {
    const a = i * 2 * PI / 13;
    const h = i === 0 ? 0.64 : i % 2 ? 0.42 : 0.32;
    return new THREE.ConeGeometry(0.215, h, 7).rotateZ(-0.24).translate(0, 0.55 + h / 2, -0.08).rotateZ(a);
  }));
  shape(body, light, oval(0, 0, 0, 0.71, 0.69, 0.65));
  shape(body, toonMat(0x10172e, { roughness: 0.22 }),
    ...SIDES.map(s => oval(s * 0.285, 0.094, 0.58, 0.27, 0.205, 0.115, 0.14 * s)),
    new THREE.BoxGeometry(1.22, 0.073, 0.1).translate(0, 0.209, 0.588),
    smile(0.06, -0.111, 0.62));
  shape(body, toonMat(0x80edff), ...SIDES.map(s =>
    oval(s * 0.285 - 0.055, 0.125, 0.69, 0.022, 0.086, 0.012, -0.52)));
  const orbit = pivot(body, 0, -0.4);
  orbit.rotation.set(1.72, 0, -0.18, 'ZXY');
  const flare = shape(orbit, light, arc(1.055, 0.038, 0.04, 4.8),
    arc(1.145, 0.022, 3.4, 2.27), oval(1.055, 0, 0, 0.08, 0.08, 0.08));
  return (dt, t, w) => { flare.rotation.z += dt * (1.1 + w.happy * 2 + w.talk); };
}

// 迅迅：銀色飛行信使，胸前的郵件封口和雙翼一起勾出剪影。
function mercury({ head, rig, light }) {
  const silver = toonMat(0xd7e7ff, { metalness: 0.36, roughness: 0.34 });
  const ink = toonMat(0x142742);
  const gold = toonMat(0xffa52d);
  shape(head, silver, oval(0, 0, 0, 0.624, 0.506, 0.53),
    new THREE.CylinderGeometry(0.024, 0.034, 0.26, 7).translate(0, 0.58, 0));
  shape(head, ink, oval(0, -0.025, 0.355, 0.542, 0.32, 0.226));
  shape(head, light, oval(0, 0.75, 0, 0.095, 0.095, 0.095),
    ...SIDES.map(s => oval(s * 0.205, -0.036, 0.566, 0.066, 0.14, 0.036)));
  shape(head, gold, ...SIDES.map(s => oval(s * 0.607, -0.04, 0, 0.092, 0.18, 0.172)));
  const suit = pivot(rig, 0, 0.89);
  shape(suit, silver, oval(0, 0, 0, 0.434, 0.46, 0.37),
    ...SIDES.map(s => oval(s * 0.447, -0.056, 0, 0.117, 0.24, 0.146, s * 0.34)));
  shape(suit, ink, ...SIDES.map(s => oval(s * 0.205, -0.382, 0.026, 0.129, 0.146, 0.166)));
  shape(suit, gold, new THREE.BoxGeometry(0.53, 0.31, 0.082).translate(0, -0.022, 0.356));
  shape(suit, ink, ...SIDES.map(s =>
    new THREE.BoxGeometry(0.3, 0.03, 0.018).rotateZ(s * 0.52).translate(0.124 * s, 0.039, 0.401)));
  const wings = SIDES.map(s => {
    const wing = pivot(suit, 0.36 * s, 0.094, -0.125);
    shape(wing, silver, ...[0, 1, 2].map(i =>
      oval((0.47 - i * 0.075) * s, 0.24 - i * 0.151, 0, 0.536 - i * 0.087, 0.109, 0.084, s * (0.56 - 0.14 * i))));
    return wing;
  });
  return (dt, t, w) => {
    wings.forEach((wing, i) => { wing.rotation.z = SIDES[i] * (Math.sin(t * 9) * 0.26 + w.happy * 0.48 - w.sad * 0.62); });
    suit.rotation.y = 0.14 * Math.sin(t * 2);
  };
}

// 霧霧：琥珀雲團外的護罩只畫薄薄一層，透過高光和邊緣圓弧表現厚度。
function venus({ body, rig, light }) {
  shape(body, toonMat(0xffc92e, { emissive: 0xff9800, emissiveIntensity: 0.25 }),
    oval(0, 0, 0, 0.595, 0.559, 0.556), oval(-0.14, 0.333, -0.064, 0.413, 0.42, 0.405),
    ...SIDES.map(s => oval(s * 0.51, -0.071, -0.045, 0.365, 0.355, 0.383)));
  face(body, 0.504, light);
  shape(body, toonMat(0xf47845), ...SIDES.map(s => oval(s * 0.365, -0.108, 0.434, 0.089, 0.053, 0.035)));
  const bubble = pivot(rig, 0, 1.27);
  shape(bubble, new THREE.MeshPhongMaterial({
    color: 0x92edff, shininess: 70, transparent: true, opacity: 0.14, depthWrite: false,
  }), new THREE.SphereGeometry(1.019, 32, 20));
  shape(bubble, light, arc(1.012, 0.017), arc(0.881, 0.037, 0.602 * PI, 0.146 * PI).translate(0, 0, 0.51),
    oval(-0.721, 0.486, 0.537, 0.044, 0.044, 0.042));
  return (dt, t) => { bubble.rotation.z = Math.sin(t * 1.16) * 0.205; };
}

// 旋旋：用球面緯度切片畫雲帶，鯨尾翹向側後方，風暴在下方繞行。
function jupiter({ body, light }) {
  const cinnamon = toonMat(0xce6446);
  const cream = toonMat(0xffe3ad);
  const belt = (start, end) => new THREE.SphereGeometry(1, 28, 8, 0, 2 * PI, start, end - start)
    .scale(0.908, 0.729, 0.71);
  shape(body, cinnamon, belt(0, 0.77), belt(1.034, 1.993));
  shape(body, cream, belt(0.77, 1.034), belt(1.993, PI));
  face(body, 0.668, light, 0.296);
  const fins = SIDES.map(s => {
    const fin = pivot(body, s * 0.74, -0.16, 0.054);
    shape(fin, cinnamon, oval(0.248 * s, -0.095, 0, 0.384, 0.132, 0.192, s * -0.392));
    return fin;
  });
  const tail = pivot(body, 0.524, 0.182, -0.405);
  shape(tail, cinnamon, oval(0.37, 0.173, -0.176, 0.524, 0.213, 0.249, 0.62),
    oval(0.82, 0.53, -0.215, 0.314, 0.117, 0.124, 0.32),
    oval(0.554, 0.655, -0.205, 0.28, 0.138, 0.12, -1.28));
  const storm = pivot(body, 0, -0.558);
  shape(storm, light, ...[0, 1, 2].map(i =>
    arc(0.109 + 0.08 * i, 0.023, i, PI * 1.645).rotateX(1.28).translate(1.074, i * 0.097, 0)));
  return (dt, t, w) => {
    storm.rotation.y += dt * (0.959 + w.talk * 1.3 + w.happy * 2.2);
    tail.rotation.z = 0.19 * Math.sin(t * 3.4);
    fins.forEach((fin, i) => { fin.rotation.z = SIDES[i] * (0.346 * Math.sin(t * 3) + w.happy); });
  };
}

// 滾滾：自轉軸近乎水平，臉留在獨立關節，對話時仍能看見表情。
function uranus({ body, light }) {
  const axis = pivot(body);
  axis.rotation.z = -0.158;
  const globe = pivot(axis);
  shape(globe, toonMat(0x67dce8), oval(0, 0, 0, 0.754, 0.775, 0.775));
  shape(globe, toonMat(0xc4f9ff),
    ...SIDES.map(s => oval(s * 0.651, 0, 0, 0.162, 0.396, 0.396)),
    ...SIDES.map(s => oval(s * 0.427, 0.623, 0, 0.13, 0.164, 0.142)));
  // 環面固定傾角，冰珠沿環運行，避免環邊在自轉時掃過眼睛。
  const orbit = pivot(axis);
  orbit.rotation.y = 0.88;
  const ring = shape(orbit, light, ...[0, PI * 0.88].map(a =>
    arc(1.028, 0.032, a, 0.765 * PI)), oval(1.028, 0, 0, 0.091, 0.091, 0.091));
  const expression = pivot(body);
  expression.rotation.z = -0.52;
  face(expression, 0.729, light);
  return (dt, t, w) => {
    globe.rotation.x += dt * (0.923 + w.happy * 2.89 + w.talk * 0.819);
    ring.rotation.z = globe.rotation.x;
    axis.rotation.z = -0.158 + 0.105 * Math.sin(t);
    expression.rotation.z = -0.52 + 0.17 * Math.sin(t * 1.9);
  };
}

// 颯颯：雙排金釦、船錨帽章和往側邊吹起的領巾。
function neptune({ body, rig, light }) {
  const navy = toonMat(0x102756);
  const gold = toonMat(0xffbf32);
  shape(body, toonMat(0x2462ce), oval(0, 0, 0, 0.617, 0.554, 0.55));
  face(body, 0.51, light);
  shape(body, toonMat(0xe9f8ff), oval(0, 0.495, -0.012, 0.717, 0.278, 0.602));
  shape(body, navy, new THREE.CylinderGeometry(0.61, 0.565, 0.148, 18).translate(0, 0.343, 0),
    oval(0, 0.27, 0.459, 0.543, 0.056, 0.338));
  shape(body, gold, arc(0.054, 0.017).translate(0, 0.643, 0.598),
    new THREE.BoxGeometry(0.036, 0.205, 0.036).translate(0, 0.501, 0.605),
    arc(0.146, 0.022, 1.108 * PI, 0.784 * PI).translate(0, 0.538, 0.608));
  const coat = pivot(rig, 0, 0.777);
  shape(coat, navy, new THREE.CylinderGeometry(0.468, 0.287, 0.587, 14),
    ...SIDES.map(s => oval(s * 0.46, 0, 0, 0.13, 0.316, 0.149, s * 0.656)));
  shape(coat, gold, ...SIDES.flatMap(s => [0, 1].map(i =>
    oval(s * 0.139, -0.125 + i * 0.173, 0.324 + i * 0.056, 0.042, 0.042, 0.041))));
  shape(coat, light, arc(0.438, 0.08).rotateX(PI / 2).translate(0, 0.253, 0));
  const scarf = pivot(coat, -0.324, 0.271, -0.166);
  shape(scarf, light, oval(-0.393, 0.055, 0, 0.515, 0.104, 0.061, -0.201),
    oval(-0.352, -0.094, 0, 0.445, 0.071, 0.057, 0.346));
  const wind = shape(coat, light, arc(0.854, 0.025, 0.34, 3.875).rotateX(1.39).translate(0, -0.271, 0),
    arc(0.734, 0.021, 3.62, 2.69).rotateX(1.46).translate(0, -0.359, 0));
  return (dt, t, w) => {
    scarf.rotation.z = Math.sin(t * 6.647) * 0.206 - 0.14 * w.happy;
    wind.rotation.y += dt * (2.05 + w.talk * 1.45 + w.happy * 2);
  };
}

// 高度是臉的中心；固定在地面的問號與浮空角色之間要留白。
const DESIGNS = {
  sun:     [sun,     1.34, 0xffbd22, 0xff6909],
  mercury: [mercury, 1.57, 0xa7ffff, 0x26c9ff],
  venus:   [venus,   1.27, 0xe6ffff, 0x7ee8ff],
  jupiter: [jupiter, 1.29, 0xfff1ce, 0xffb264],
  uranus:  [uranus,  1.28, 0xdcffff, 0x4fffe4],
  neptune: [neptune, 1.46, 0x74efff, 0x1cd3ff],
};

// ---------- Blender 匯出的 glb 外觀（g_<id>.glb），缺任何節點就整隻退回程序版 ----------
const SPIN_AXIS_URANUS = new THREE.Vector3(Math.sin(0.88), 0, Math.cos(0.88)); // 冰環自轉軸，與建模腳本一致

// 各守門人除 rig / head / body 之外，idle 動畫會動到的節點
const GLB_JOINTS = {
  sun: ['flare'],
  mercury: ['suit', 'wingN', 'wingP'],
  venus: ['bubble'],
  jupiter: ['finN', 'finP', 'tail', 'storm'],
  uranus: ['axis', 'globe', 'ring', 'expression'],
  neptune: ['coat', 'scarf', 'wind'],
};

// glb 版 idle：節點名稱對應程序版同名關節，動作參數與程序版相同
const GLB_IDLE = {
  sun: ({ flare }) => (dt, t, w) => { flare.rotation.y += dt * (1.1 + w.happy * 2 + w.talk); },
  mercury: ({ suit, wingN, wingP }) => (dt, t, w) => {
    [wingN, wingP].forEach((wing, i) => {
      wing.rotation.z = SIDES[i] * (Math.sin(t * 9) * 0.26 + w.happy * 0.48 - w.sad * 0.62);
    });
    suit.rotation.y = 0.14 * Math.sin(t * 2);
  },
  venus: ({ bubble }) => (dt, t) => { bubble.rotation.z = Math.sin(t * 1.16) * 0.205; },
  jupiter: ({ finN, finP, tail, storm }) => (dt, t, w) => {
    storm.rotation.y += dt * (0.959 + w.talk * 1.3 + w.happy * 2.2);
    tail.rotation.z = 0.19 * Math.sin(t * 3.4);
    [finN, finP].forEach((fin, i) => { fin.rotation.z = SIDES[i] * (0.346 * Math.sin(t * 3) + w.happy); });
  },
  uranus: ({ axis, globe, ring, expression }) => (dt, t, w) => {
    globe.rotation.x += dt * (0.923 + w.happy * 2.89 + w.talk * 0.819);
    ring.quaternion.setFromAxisAngle(SPIN_AXIS_URANUS, globe.rotation.x);
    axis.rotation.z = -0.158 + 0.105 * Math.sin(t);
    expression.rotation.z = -0.52 + 0.17 * Math.sin(t * 1.9);
  },
  neptune: ({ scarf, wind }) => (dt, t, w) => {
    scarf.rotation.z = Math.sin(t * 6.647) * 0.206 - 0.14 * w.happy;
    wind.rotation.y += dt * (2.05 + w.talk * 1.45 + w.happy * 2);
  },
};

function buildFromModel(id, makeGuardian) {
  const group = getModel(`g_${id}`);
  if (!group || !GLB_JOINTS[id]) return null;
  const nodes = {};
  for (const name of ['rig', 'head', 'body', ...GLB_JOINTS[id]]) {
    const node = group.getObjectByName(name);
    if (!node) return null; // 缺節點：整隻退回程序版，避免只剩部分肢體
    nodes[name] = node;
  }
  // 名稱以 glow_ 開頭的材質交給情緒系統調亮度；半透明件（泡泡）不投影
  const glows = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const material of mats) {
      if (material.name.startsWith('glow_') && !glows.includes(material)) glows.push(material);
      if (material.transparent) material.depthWrite = false;
    }
    o.castShadow = QUALITY.shadows && !mats.some((material) => material.transparent);
  });
  const { rig, head, body } = nodes;
  return makeGuardian({
    group, rig, head, body, glows, baseGlow: 0.85, bobAmp: 0.079,
    headOffset: new THREE.Vector3(0, 2.72, 0), idleFn: GLB_IDLE[id](nodes),
  });
}

export function createNewGuardian(id, makeGuardian) {
  if (!Object.hasOwn(DESIGNS, id)) return null;
  const fromModel = buildFromModel(id, makeGuardian); // 有 glb 就用 glb 外觀
  if (fromModel) return fromModel;
  const [build, height, color, emissive] = DESIGNS[id];
  const group = new THREE.Group();
  const rig = pivot(group);
  const head = pivot(rig, 0, height);
  const body = pivot(head);
  const light = toonMat(color, { emissive, unique: true });
  const idleFn = build({ head, body, rig, light });
  return makeGuardian({
    group, rig, head, body, glows: [light], baseGlow: 0.85, bobAmp: 0.079,
    headOffset: new THREE.Vector3(0, 2.72, 0), idleFn,
  });
}
