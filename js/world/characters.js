// ============================================================
// characters.js — 低多邊形卡通角色，小航優先使用預載的 GLB 外觀
// 約定：group 原點在腳底、模型面向本地 +Z；main.js 只需設 group.position / group.rotation.y。
// 垂直跳躍位移由內部 rig 節點處理，不會動到 group.position。
// ============================================================
import * as THREE from 'three';
import { QUALITY, makeRng, glowTexture, toonMat, GLSL_OUTPUT } from './quality.js';
import { createNewGuardian } from './guardians2.js';
import { getModel } from './models.js';

const TAU = Math.PI * 2;
const SHADOW = QUALITY.shadows;

// ---------- 小工具 ----------
/** 建立 mesh 並加入 parent；預設投射陰影 */
function part(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = SHADOW;
  parent.add(m);
  return m;
}
/** 空節點（關節樞軸） */
function pivot(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
/** 會發光（可被 mood 調亮度）的專屬材質，不走共用快取 */
function glowMat(color, emissive, intensity = 1) {
  return toonMat(color, { emissive, emissiveIntensity: intensity, unique: true, roughness: 0.35 });
}
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// ============================================================
// 太空人「小航」
// ============================================================
function buildAstronaut() {
  const group = new THREE.Group();
  const rig = pivot(group); // 所有身體零件掛在 rig 下：跳躍位移、慶祝旋轉、踉蹌後仰都改 rig

  const white = toonMat(0xf4f6fb), orange = toonMat(0xff8a2a, { emissive: 0xff5a00, emissiveIntensity: 0.28 }), grey = toonMat(0x6d7684);
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x35d9f5, emissive: 0x0e7fa3, emissiveIntensity: 0.9, roughness: 0.1, metalness: 0.65 });

  // 軀幹與背包
  const torso = part(rig, new THREE.CapsuleGeometry(0.34, 0.42, 3, 10), white, 0, 1.0, 0);
  part(rig, new THREE.BoxGeometry(0.28, 0.2, 0.06), toonMat(0x35d9f5, { emissive: 0x0e7fa3, emissiveIntensity: 0.8 }), 0, 1.08, 0.34);
  part(rig, new THREE.BoxGeometry(0.58, 0.72, 0.3), orange, 0, 1.05, -0.42);
  part(rig, new THREE.CylinderGeometry(0.07, 0.07, 0.16, 8), grey, -0.16, 0.62, -0.45);
  part(rig, new THREE.CylinderGeometry(0.07, 0.07, 0.16, 8), grey, 0.16, 0.62, -0.45);

  // 頭盔＋面罩（面罩只覆蓋前方一塊球面）
  const head = pivot(rig, 0, 1.62, 0);
  part(head, new THREE.SphereGeometry(0.46, 14, 10), white);
  part(head, new THREE.SphereGeometry(0.48, 14, 8, Math.PI / 2 - 0.95, 1.9, 0.95, 1.05), visorMat);
  part(head, new THREE.CylinderGeometry(0.03, 0.03, 0.26, 6), grey, 0.3, 0.46, -0.1).rotation.z = -0.4; // 小天線
  part(head, new THREE.SphereGeometry(0.06, 8, 6), toonMat(0xff4d4d, { emissive: 0xff2020, emissiveIntensity: 0.8 }), 0.37, 0.58, -0.1);

  // 手臂（樞軸在肩）與腿（樞軸在髖）
  const mkArm = (sx) => {
    const p = pivot(rig, sx * 0.47, 1.24, 0);
    part(p, new THREE.CapsuleGeometry(0.12, 0.3, 2, 8), white, 0, -0.27, 0);
    part(p, new THREE.SphereGeometry(0.13, 8, 6), orange, 0, -0.56, 0);
    return p;
  };
  const mkLeg = (sx) => {
    const p = pivot(rig, sx * 0.2, 0.7, 0);
    part(p, new THREE.CapsuleGeometry(0.15, 0.26, 2, 8), white, 0, -0.27, 0);
    part(p, new THREE.BoxGeometry(0.3, 0.17, 0.44), orange, 0, -0.62, 0.05);
    return p;
  };
  const armL = mkArm(1), armR = mkArm(-1), legL = mkLeg(1), legR = mkLeg(-1);
  return { group, rig, torso, head, armL, armR, legL, legR };
}

// GLB 與程序版共用關節和動畫。模型缺件時整隻退回程序版，避免只剩部分肢體。
function loadAstronautRig() {
  const group = getModel('xiaohang');
  const rig = group?.getObjectByName('rig');
  if (!rig) return null;
  const parts = { group, rig };
  for (const name of ['torso', 'head', 'armL', 'armR', 'legL', 'legR']) {
    const joint = rig.getObjectByName(name);
    if (!joint) return null;
    parts[name] = joint;
  }
  rig.traverse((o) => { if (o.isMesh) o.castShadow = SHADOW; });
  return parts;
}

export function createAstronaut() {
  const { group, rig, torso, head, armL, armR, legL, legR } = loadAstronautRig() ?? buildAstronaut();
  const headY = head.position.y;

  // ---- 動畫狀態 ----
  const G = 7, JUMP_V = 4.5; // 低重力
  let moveTarget = 0, spd = 0, phase = 0;
  let off = 0, vy = 0, air = false;
  let celT = -1, stuT = -1;
  const CEL_DUR = 1.25, STU_DUR = 0.95;

  return {
    group,
    setMoveSpeed(v) { moveTarget = clamp01(v); },
    jump() {
      if (air || stuT >= 0) return;
      vy = JUMP_V; air = true;
    },
    celebrate() {
      celT = 0; stuT = -1;
      vy = 5.6; air = true; // 慶祝跳得更高
    },
    stumble() { stuT = 0; celT = -1; },
    isJumping() { return air; },
    update(dt, t) {
      spd = damp(spd, moveTarget, 12, dt);
      if (spd > 0.03) phase += dt * (6 + 7 * spd);

      // 垂直拋物線
      if (air) {
        vy -= G * dt;
        off += vy * dt;
        if (off <= 0) { off = 0; vy = 0; air = false; }
      }
      rig.position.y = off;

      // 預設姿態（走路擺動＋待機呼吸）
      const sw = Math.sin(phase) * spd;
      const breath = Math.sin(t * 2.2);
      let aLx = -sw * 0.95, aRx = sw * 0.95, aLz = 0.1 + breath * 0.02, aRz = -0.1 - breath * 0.02;
      let lLx = sw * 0.85, lRx = -sw * 0.85;
      let leanX = spd * 0.12, spin = 0, leanZ = 0;
      torso.scale.y = 1 + breath * 0.02 * (1 - spd);
      head.position.y = headY + breath * 0.012 + Math.abs(Math.sin(phase)) * spd * 0.04;

      // 空中姿勢：手腳張開
      if (air && celT < 0) { lLx = 0.5; lRx = -0.25; aLz = 0.75; aRz = -0.75; aLx = aRx = -0.3; }

      // 慶祝：手舉高、轉一圈
      if (celT >= 0) {
        celT += dt;
        const p = clamp01(celT / CEL_DUR);
        spin = (1 - Math.pow(1 - p, 2)) * TAU;
        aLz = 2.6 + Math.sin(t * 22) * 0.15; aRz = -2.6 - Math.sin(t * 22) * 0.15; aLx = aRx = 0;
        lLx = 0.35; lRx = -0.35;
        if (celT >= CEL_DUR) celT = -1;
      }

      // 踉蹌：後仰＋手臂亂揮＋左右晃
      if (stuT >= 0) {
        stuT += dt;
        const p = clamp01(stuT / STU_DUR);
        const env = Math.sin(p * Math.PI);
        leanX = -0.6 * Math.pow(env, 0.7);
        leanZ = Math.sin(stuT * 28) * 0.1 * (1 - p);
        aLx = Math.sin(stuT * 24) * 1.0 * env; aRx = -Math.sin(stuT * 24) * 1.0 * env;
        aLz = 0.9 * env; aRz = -0.9 * env;
        lLx = Math.sin(stuT * 18) * 0.5 * env; lRx = -lLx;
        if (stuT >= STU_DUR) stuT = -1;
      }

      armL.rotation.set(aLx, 0, aLz);
      armR.rotation.set(aRx, 0, aRz);
      legL.rotation.x = lLx;
      legR.rotation.x = lRx;
      rig.rotation.set(leanX, spin, leanZ);
    },
  };
}

// ============================================================
// 守門人（共用「情緒引擎」）
// ============================================================
/**
 * 把角色的 rig/head/glow 材質與 mood 動畫接起來。
 * idleFn(dt,t) 為角色專屬的待機動畫（天線擺動、冰晶環繞等）。
 */
export function makeGuardian({ group, rig, head, body, glows, baseGlow = 0.8, headOffset, idleFn, floatY = 0, bobAmp = 0.03 }) {
  const w = { talk: 0, happy: 0, sad: 0 };
  let mood = 'idle';
  const headBase = head.position.clone();
  return {
    group,
    headOffset,
    setMood(m) { mood = m; },
    getMood() { return mood; },
    update(dt, t) {
      w.talk = damp(w.talk, mood === 'talk' ? 1 : 0, 8, dt);
      w.happy = damp(w.happy, mood === 'happy' ? 1 : 0, 8, dt);
      w.sad = damp(w.sad, mood === 'sad' ? 1 : 0, 6, dt);

      const breath = Math.sin(t * 1.9);
      // 開心：連續跳躍；難過：整個垮下來
      const hop = w.happy * Math.abs(Math.sin(t * 6.5)) * 0.55;
      rig.position.y = floatY + hop + breath * bobAmp - w.sad * 0.06;
      body.scale.set(1 + w.sad * 0.05, 1 - w.sad * 0.1 + breath * 0.015 + w.talk * Math.sin(t * 7) * 0.02, 1 + w.sad * 0.05);
      // 頭：說話點頭、難過低頭＋搖頭、開心左右晃
      head.rotation.x = w.talk * Math.sin(t * 7) * 0.13 + w.sad * 0.42;
      head.rotation.y = w.sad * Math.sin(t * 9) * 0.38 + w.happy * Math.sin(t * 8) * 0.22;
      head.rotation.z = w.happy * Math.sin(t * 6.5) * 0.12;
      head.position.y = headBase.y - w.sad * 0.06;
      rig.rotation.y = w.happy * Math.sin(t * 5) * 0.35;
      // 發光：說話閃亮、開心更亮、難過變暗
      const gl = baseGlow * (1 + w.talk * (0.7 + 0.5 * Math.sin(t * 11)) + w.happy * 1.0 - w.sad * 0.65);
      for (const m of glows) m.emissiveIntensity = Math.max(0.05, gl);
      if (idleFn) idleFn(dt, t, w);
    },
  };
}

// ============================================================
// 守門人 GLB 載入：節點齊全才採用，缺任何一個必要節點就回傳 null（整隻退回程序版）
// ============================================================
/**
 * @param {string} name 模型名稱（getModel 的 key）
 * @param {string[]} nodeNames 必要節點名稱（rig 一定要有）
 * @returns {null | {group, rig, glows, nodes}} nodes 以名稱索引；glows 為 glow_ 開頭的材質
 */
function loadGuardianModel(name, nodeNames) {
  const group = getModel(name);
  if (!group) return null;
  const nodes = {};
  for (const n of ['rig', ...nodeNames]) {
    const o = group.getObjectByName(n);
    if (!o) return null;
    nodes[n] = o;
  }
  const glows = new Set();
  group.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = SHADOW;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.name.startsWith('glow_')) glows.add(m);
    }
  });
  return { group, rig: nodes.rig, glows: [...glows], nodes };
}

/** 依名稱收集 glb 內的材質（例如女王的 crystal，需由 JS 控制發光強度） */
function modelMaterials(group, name) {
  const found = new Set();
  group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m.name === name) found.add(m);
  });
  return [...found];
}

// ---------- 1 岩岩：月岩石頭人 ----------
/** 岩岩待機動畫（GLB 與程序版共用） */
function rockyIdle(armL, armR, tufts) {
  return (dt, t, w) => {
    armL.rotation.z = 0.12 + Math.sin(t * 1.2) * 0.04 + w.happy * (1.8 + Math.sin(t * 12) * 0.2);
    armR.rotation.z = -0.12 - Math.sin(t * 1.2) * 0.04 - w.happy * (1.8 + Math.sin(t * 12) * 0.2);
    armL.rotation.x = w.talk * Math.sin(t * 5) * 0.5;
    tufts.forEach((c, i) => { c.rotation.x = Math.sin(t * 2.2 + i) * 0.18; });
  };
}

function buildRocky() {
  // GLB 版：節點齊全才使用
  const m = loadGuardianModel('rocky', ['body', 'head', 'armL', 'armR', 'tuft0', 'tuft1', 'tuft2', 'tuft3']);
  if (m) {
    const { nodes } = m;
    const tufts = [0, 1, 2, 3].map((i) => nodes['tuft' + i]);
    return makeGuardian({
      group: m.group, rig: m.rig, head: nodes.head, body: nodes.body, glows: m.glows, baseGlow: 1.0,
      headOffset: new THREE.Vector3(0, 2.7, 0), idleFn: rockyIdle(nodes.armL, nodes.armR, tufts),
    });
  }
  const group = new THREE.Group();
  const rig = pivot(group);
  const rock = toonMat(0x9a958d), rockDark = toonMat(0x77736c), rockLight = toonMat(0xb4afa6);
  const eyeMat = glowMat(0x7fe3ff, 0x2fb8ff, 1.2);
  const mossMat = glowMat(0x7dffe0, 0x3ff0c0, 1.1);

  const body = pivot(rig, 0, 0, 0);
  const torso = part(body, new THREE.IcosahedronGeometry(0.8, 1), rock, 0, 0.85, 0);
  torso.scale.set(1.08, 1, 0.95);
  part(body, new THREE.IcosahedronGeometry(0.34, 0), rockDark, -0.35, 1.2, 0.55);
  part(body, new THREE.IcosahedronGeometry(0.26, 0), rockLight, 0.4, 0.55, 0.62);

  const head = pivot(rig, 0, 1.45, 0.05);
  const skull = part(head, new THREE.IcosahedronGeometry(0.46, 1), rockLight, 0, 0.14, 0);
  skull.scale.set(1.05, 0.95, 1);
  part(head, new THREE.SphereGeometry(0.1, 10, 8), eyeMat, -0.2, 0.2, 0.4);
  part(head, new THREE.SphereGeometry(0.1, 10, 8), eyeMat, 0.2, 0.2, 0.4);
  // 苔藍光小撮
  const tufts = [];
  for (let i = 0; i < 4; i++) {
    const c = part(head, new THREE.ConeGeometry(0.07, 0.3 + (i % 2) * 0.1, 5), mossMat, (i - 1.5) * 0.1, 0.62, 0);
    c.rotation.z = (i - 1.5) * 0.25;
    tufts.push(c);
  }

  const mkArm = (sx) => {
    const p = pivot(rig, sx * 0.88, 1.05, 0);
    part(p, new THREE.IcosahedronGeometry(0.27, 0), rockDark, 0, -0.25, 0).scale.set(1, 1.5, 1);
    part(p, new THREE.IcosahedronGeometry(0.22, 0), rock, 0, -0.62, 0.05);
    return p;
  };
  const armL = mkArm(1), armR = mkArm(-1);
  part(rig, new THREE.IcosahedronGeometry(0.3, 0), rockDark, 0.4, 0.22, 0.05).scale.set(1, 0.8, 1.2);
  part(rig, new THREE.IcosahedronGeometry(0.3, 0), rockDark, -0.4, 0.22, 0.05).scale.set(1, 0.8, 1.2);

  return makeGuardian({
    group, rig, head, body, glows: [eyeMat, mossMat], baseGlow: 1.0, headOffset: new THREE.Vector3(0, 2.7, 0),
    idleFn: rockyIdle(armL, armR, tufts),
  });
}

// ---------- 2 紅沙博士：單眼紅褐外星科學家 ----------
/** 紅沙博士待機動畫（GLB 與程序版共用） */
function drRedIdle(ants, pupil, armL, armR) {
  return (dt, t, w) => {
    ants.forEach((a, i) => { a.rotation.x = Math.sin(t * 3 + i * 1.7) * 0.18 + w.talk * Math.sin(t * 12 + i) * 0.15; });
    pupil.position.x = Math.sin(t * 0.9) * 0.07; // 眼珠左右看
    // 話多：說話時手勢很大
    armL.rotation.z = 0.35 + w.talk * Math.sin(t * 6) * 0.5 + w.happy * (1.5 + Math.sin(t * 11) * 0.3);
    armR.rotation.z = -0.35 - w.talk * Math.sin(t * 6 + 1.3) * 0.5 - w.happy * (1.5 + Math.sin(t * 11) * 0.3);
    armL.rotation.x = Math.sin(t * 1.5) * 0.1;
  };
}

function buildDrRed() {
  const m = loadGuardianModel('drred', ['body', 'head', 'armL', 'armR', 'antL', 'antR', 'pupil']);
  if (m) {
    const { nodes } = m;
    return makeGuardian({
      group: m.group, rig: m.rig, head: nodes.head, body: nodes.body, glows: m.glows, baseGlow: 1.0,
      headOffset: new THREE.Vector3(0, 2.55, 0),
      idleFn: drRedIdle([nodes.antL, nodes.antR], nodes.pupil, nodes.armL, nodes.armR),
    });
  }
  const group = new THREE.Group();
  const rig = pivot(group);
  const skin = toonMat(0xb4503a), skinDark = toonMat(0x8f3a2a), cloth = toonMat(0xf3ece0);
  const gold = toonMat(0xd9a23a, { metalness: 0.5, roughness: 0.35 });
  const tipMat = glowMat(0xffd36a, 0xffa820, 1.3);

  const body = pivot(rig);
  part(body, new THREE.SphereGeometry(0.78, 14, 10), skin, 0, 0.88, 0).scale.set(1, 1.08, 1);
  const cape = part(body, new THREE.CylinderGeometry(0.58, 0.95, 0.5, 12, 1, true), cloth, 0, 1.12, 0);
  cape.material = toonMat(0xf3ece0, { unique: false });
  cape.material.side = THREE.DoubleSide;
  part(body, new THREE.BoxGeometry(0.34, 0.18, 0.05), toonMat(0x4de0b0, { emissive: 0x20c090, emissiveIntensity: 0.6 }), 0, 0.82, 0.76); // 胸前小面板

  const head = pivot(rig, 0, 1.38, 0);
  part(head, new THREE.SphereGeometry(0.52, 14, 10), skin, 0, 0.1, 0);
  // 單眼＋護目鏡
  part(head, new THREE.SphereGeometry(0.25, 12, 10), toonMat(0xffffff, { roughness: 0.3 }), 0, 0.12, 0.42);
  const pupil = part(head, new THREE.SphereGeometry(0.11, 10, 8), toonMat(0x1d1a2c), 0, 0.12, 0.62);
  part(head, new THREE.TorusGeometry(0.29, 0.055, 6, 16), gold, 0, 0.12, 0.45);
  part(head, new THREE.TorusGeometry(0.53, 0.04, 5, 18), toonMat(0x5a3a2a), 0, 0.12, 0).rotation.x = Math.PI / 2;
  // 兩根天線
  const ants = [-1, 1].map((sx) => {
    const p = pivot(head, sx * 0.22, 0.52, 0);
    p.rotation.z = -sx * 0.35;
    part(p, new THREE.CylinderGeometry(0.025, 0.03, 0.4, 6), skinDark, 0, 0.2, 0);
    part(p, new THREE.SphereGeometry(0.095, 10, 8), tipMat, 0, 0.44, 0);
    return p;
  });

  const mkArm = (sx) => {
    const p = pivot(rig, sx * 0.76, 0.95, 0.1);
    part(p, new THREE.SphereGeometry(0.17, 8, 6), skinDark, 0, -0.12, 0).scale.set(1, 1.5, 1);
    return p;
  };
  const armL = mkArm(1), armR = mkArm(-1);
  part(rig, new THREE.SphereGeometry(0.2, 8, 6), skinDark, 0.3, 0.1, 0.15).scale.set(1, 0.6, 1.4);
  part(rig, new THREE.SphereGeometry(0.2, 8, 6), skinDark, -0.3, 0.1, 0.15).scale.set(1, 0.6, 1.4);

  return makeGuardian({
    group, rig, head, body, glows: [tipMat], baseGlow: 1.0, headOffset: new THREE.Vector3(0, 2.55, 0),
    idleFn: drRedIdle(ants, pupil, armL, armR),
  });
}

// ---------- 3 環環女王：漂浮紫水晶＋冰晶環 ----------
/** 地面光斑（暗示漂浮），GLB 與程序版共用 */
function makeQueenSpot(group) {
  const spot = new THREE.Mesh(
    new THREE.CircleGeometry(1.1, 20),
    new THREE.MeshBasicMaterial({ map: glowTexture('queenSpot', [[0, 'rgba(190,140,255,0.55)'], [1, 'rgba(120,70,255,0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  spot.rotation.x = -Math.PI / 2;
  spot.position.y = 0.03;
  group.add(spot);
  return spot;
}

/** 環環女王待機動畫（GLB 與程序版共用）；crystalMats 為會被調發光強度的水晶材質陣列 */
function queenIdle({ ringSpin, core, crown, crystalMats, spot }) {
  return (dt, t, w) => {
    ringSpin.rotation.y += dt * (0.9 + w.talk * 1.2 + w.happy * 3);
    core.rotation.y += dt * 1.5;
    crown.forEach((c, i) => { c.position.y = 0.86 + (i % 2) * 0.06 + Math.sin(t * 2 + i) * 0.03; });
    const e = 0.6 + w.talk * 0.5 + w.happy * 0.8 - w.sad * 0.3;
    for (const cm of crystalMats) cm.emissiveIntensity = e;
    spot.scale.setScalar(1 + Math.sin(t * 1.9) * 0.06);
  };
}

function buildQueen() {
  const m = loadGuardianModel('queen', ['head', 'body', 'core', 'ringTilt', 'ringSpin',
    'crown0', 'crown1', 'crown2', 'crown3', 'crown4']);
  const crystalMats = m ? modelMaterials(m.group, 'crystal') : [];
  if (m && crystalMats.length) {
    const { nodes } = m;
    nodes.ringTilt.rotation.set(0.38, 0, 0.22); // 土星環傾角由 JS 決定
    const crown = [0, 1, 2, 3, 4].map((i) => nodes['crown' + i]);
    const spot = makeQueenSpot(m.group);
    return makeGuardian({
      group: m.group, rig: m.rig, head: nodes.head, body: nodes.body, glows: m.glows, baseGlow: 1.0,
      headOffset: new THREE.Vector3(0, 2.75, 0), floatY: 0, bobAmp: 0.1,
      idleFn: queenIdle({ ringSpin: nodes.ringSpin, core: nodes.core, crown, crystalMats, spot }),
    });
  }
  const group = new THREE.Group();
  const rig = pivot(group);
  const crystalMat = toonMat(0x9a63e8, { emissive: 0x5a22c0, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.25, unique: true });
  const coreMat = glowMat(0xf2e8ff, 0xcaa8ff, 1.6);
  const eyeMat = glowMat(0xffffff, 0xffffff, 1.4);
  const iceMats = [glowMat(0xcdf3ff, 0x6fd6ff, 0.9), glowMat(0xe6d4ff, 0xa986ff, 0.9)];

  const floatBase = 1.28;
  const head = pivot(rig, 0, floatBase, 0); // 整顆水晶就是「頭」
  const body = pivot(head);
  const gem = part(body, new THREE.OctahedronGeometry(0.62, 0), crystalMat);
  gem.scale.set(0.82, 1.5, 0.82);
  const core = part(body, new THREE.OctahedronGeometry(0.2, 0), coreMat);
  core.scale.set(1, 1.4, 1);
  // 兩條細長發光眼
  part(body, new THREE.BoxGeometry(0.17, 0.04, 0.03), eyeMat, -0.17, 0.3, 0.37).rotation.z = 0.25;
  part(body, new THREE.BoxGeometry(0.17, 0.04, 0.03), eyeMat, 0.17, 0.3, 0.37).rotation.z = -0.25;
  // 頭頂皇冠小水晶
  const crown = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    const c = part(body, new THREE.OctahedronGeometry(0.1, 0), iceMats[i % 2], Math.cos(a) * 0.2, 0.86 + (i % 2) * 0.06, Math.sin(a) * 0.2);
    c.scale.set(0.8, 1.7, 0.8);
    crown.push(c);
  }
  // 繞身冰晶環（整個環傾斜）
  const ringTilt = pivot(head);
  ringTilt.rotation.set(0.38, 0, 0.22);
  const ringSpin = pivot(ringTilt);
  const ringBits = [];
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    const s = 0.1 + (i % 3) * 0.04;
    const b = part(ringSpin, new THREE.OctahedronGeometry(s, 0), iceMats[i % 2], Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2);
    b.scale.set(1, 1.6, 1);
    b.rotation.y = a;
    ringBits.push(b);
  }
  const spot = makeQueenSpot(group);

  return makeGuardian({
    group, rig, head, body, glows: [coreMat, eyeMat, ...iceMats], baseGlow: 1.0, headOffset: new THREE.Vector3(0, 2.75, 0),
    floatY: 0, bobAmp: 0.1,
    idleFn: queenIdle({ ringSpin, core, crown, crystalMats: [crystalMat], spot }),
  });
}

/** 接受九站名稱，並保留舊關卡編號與月球別名。 */
export function createGuardian(id) {
  if (id === 1 || id === 'earth' || id === 'moon') return buildRocky();
  if (id === 2 || id === 'mars') return buildDrRed();
  if (id === 3 || id === 'saturn') return buildQueen();
  return createNewGuardian(id, makeGuardian) ?? buildRocky();
}

// ============================================================
// 嗶波（提示無人機）
// ============================================================
const coneVert = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vV;
  void main(){ vP = position; vN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const coneFrag = /* glsl */ `
  uniform float uTime; uniform float uLen; uniform float uOpacity; varying vec3 vP; varying vec3 vN; varying vec3 vV;
  void main(){
    float z = vP.z / uLen;                       // 0 = 眼睛（錐尖）, 1 = 錐底
    float scan = 0.5 + 0.5 * sin(vP.z * 26.0 - uTime * 5.0);
    float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
    float a = (0.12 + 0.2 * scan + 0.35 * rim) * (1.0 - 0.45 * z) * smoothstep(0.0, 0.08, z) * uOpacity;
    gl_FragColor = vec4(vec3(0.3, 0.95, 1.0) * (0.9 + 0.5 * scan), a);
    ${GLSL_OUTPUT}
  }`;

export function createHintBot() {
  // GLB 版：外殼、面罩、側翼、天線都在 glb 裡；只需 rig、prop、flame（eye 一併檢查）
  const m = loadGuardianModel('bipo', ['prop', 'flame', 'eye']);
  const group = m ? m.group : new THREE.Group();
  const rig = m ? m.rig : pivot(group);
  let prop, flame;
  if (m) {
    prop = m.nodes.prop;
    flame = m.nodes.flame;
    flame.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  } else {
    const shellMat = toonMat(0xf1f6fb, { roughness: 0.4 });
    const dark = toonMat(0x14233b, { roughness: 0.2, metalness: 0.4 });
    const cyan = toonMat(0x35d9f5, { emissive: 0x0e9fc0, emissiveIntensity: 0.7 });
    const eyeMat = glowMat(0x7ff6ff, 0x38e8ff, 1.6);
    const flameMat = glowMat(0x9ff4ff, 0x38d8ff, 1.5);

    part(rig, new THREE.SphereGeometry(0.34, 14, 10), shellMat);
    part(rig, new THREE.SphereGeometry(0.35, 14, 10, Math.PI / 2 - 0.85, 1.7, 0.75, 1.45), dark);
    const eye = part(rig, new THREE.SphereGeometry(0.1, 10, 8), eyeMat, 0, 0.03, 0.33);
    eye.scale.set(1.3, 1, 0.5);
    // 側翼與天線
    part(rig, new THREE.BoxGeometry(0.1, 0.16, 0.26), cyan, 0.36, 0, 0);
    part(rig, new THREE.BoxGeometry(0.1, 0.16, 0.26), cyan, -0.36, 0, 0);
    part(rig, new THREE.CylinderGeometry(0.015, 0.015, 0.22, 5), dark, -0.14, 0.4, -0.08);
    part(rig, new THREE.SphereGeometry(0.04, 6, 5), eyeMat, -0.14, 0.52, -0.08);
    // 螺旋槳
    part(rig, new THREE.CylinderGeometry(0.035, 0.035, 0.14, 6), dark, 0, 0.4, 0);
    prop = pivot(rig, 0, 0.48, 0);
    part(prop, new THREE.BoxGeometry(0.78, 0.018, 0.09), cyan);
    part(prop, new THREE.BoxGeometry(0.09, 0.018, 0.78), cyan);
    // 底部噴口
    flame = part(rig, new THREE.ConeGeometry(0.1, 0.24, 8), flameMat, 0, -0.43, 0);
    flame.rotation.x = Math.PI;
    flame.castShadow = false;
  }

  // 全像光錐：錐尖在眼睛，開口朝 +Z
  const LEN = 1.5;   // 縮小的全像光錐：只是眼前的小投影，不再包住玩家
  const coneGeo = new THREE.ConeGeometry(0.5, LEN, 28, 1, true);
  coneGeo.translate(0, -LEN / 2, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLen: { value: LEN }, uOpacity: { value: 0.5 } },
    vertexShader: coneVert, fragmentShader: coneFrag,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const holo = pivot(rig, 0, 0.03, 0.36);
  holo.add(new THREE.Mesh(coneGeo, coneMat));
  // 投影面（錐底的小光盤）
  const screen = new THREE.Mesh(
    new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({ color: 0x4deaff, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  );
  screen.position.z = LEN;
  holo.add(screen);
  holo.visible = false;

  // ---- 跟隨狀態 ----
  let presenting = false, presentK = 0, inited = false, yaw = 0, side = 1; // side：+1 在玩家右側，-1 在左側
  const tp = new THREE.Vector3(), want = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3();
  const tq = new THREE.Quaternion(), prev = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  return {
    group,
    present(on) { presenting = !!on; },
    /** 嗶波停靠在玩家哪一側（+1 右 / -1 左）；對話鏡頭時移到鏡頭的另一邊，避免擋住提問者 */
    setSide(v) { side = v < 0 ? -1 : 1; },
    update(dt, t, followTarget) {
      presentK = damp(presentK, presenting ? 1 : 0, 6, dt);
      holo.visible = presentK > 0.02;
      holo.scale.setScalar(Math.max(0.001, presentK));
      coneMat.uniforms.uTime.value = t;
      prop.rotation.y += dt * 38;
      flame.scale.set(1, 0.8 + Math.sin(t * 40) * 0.2, 1);

      if (followTarget) {
        followTarget.getWorldPosition(tp);
        followTarget.getWorldQuaternion(tq);
        fwd.set(0, 0, 1).applyQuaternion(tq).setY(0).normalize();
        right.crossVectors(UP, fwd).multiplyScalar(-1); // 角色面向 +Z 時，他的右手是 -X
        // 呈現時：飛到玩家側前上方（不擋玩家與提問者之間的視線）；平時跟在側後方
        if (presenting) want.copy(tp).addScaledVector(right, 1.1 * side).addScaledVector(fwd, side < 0 ? 2.2 : 1.7).setY(tp.y + (side < 0 ? 2.2 : 2.0));
        else want.copy(tp).addScaledVector(right, 1.0 * side).addScaledVector(fwd, -1.1).setY(tp.y + 1.55);
        want.y += Math.sin(t * 2.4) * 0.09;
        if (!inited) { group.position.copy(want); inited = true; }
        prev.copy(group.position);
        const k = 1 - Math.exp(-(presenting ? 7 : 5) * dt);
        group.position.lerp(want, k);
        // 朝向：和玩家同向，光錐指向前方
        const targetYaw = Math.atan2(fwd.x, fwd.z); // 光錐永遠指向前方
        let d = targetYaw - yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        yaw += d * (1 - Math.exp(-8 * dt));
        group.rotation.y = yaw;
        // 飛行時微微前傾
        const v = prev.distanceTo(group.position) / Math.max(dt, 1e-4);
        rig.rotation.x = damp(rig.rotation.x, Math.min(0.35, v * 0.05), 6, dt);
      }
      rig.rotation.z = Math.sin(t * 1.6) * 0.06;
    },
  };
}

// ============================================================
// 混沌彗星（紫色粒子長尾）
// ============================================================
export function createComet() {
  const group = new THREE.Group();
  const count = QUALITY.low ? 160 : 320;
  const rng = makeRng(666);
  const seed = new Float32Array(count), rad = new Float32Array(count), ang = new Float32Array(count);
  for (let i = 0; i < count; i++) { seed[i] = rng(); rad[i] = Math.sqrt(rng()); ang[i] = rng() * TAU; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aRad', new THREE.BufferAttribute(rad, 1));
  geo.setAttribute('aAng', new THREE.BufferAttribute(ang, 1));
  const tailMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLen: { value: 12 }, uSize: { value: 1.7 }, uScale: { value: 620 * QUALITY.pixelRatio } },
    vertexShader: /* glsl */ `
      attribute float aSeed; attribute float aRad; attribute float aAng;
      uniform float uTime; uniform float uLen; uniform float uSize; uniform float uScale;
      varying float vAge;
      void main(){
        float age = fract(aSeed + uTime * 0.32);
        vAge = age;
        float spread = (0.1 + age * 1.5) * aRad;
        vec3 p = vec3(cos(aAng) * spread, sin(aAng) * spread, -age * uLen);
        p.xy += vec2(sin(uTime * 2.0 + aSeed * 40.0), cos(uTime * 1.7 + aSeed * 31.0)) * 0.25 * age;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * (1.0 - age * 0.7) * uScale / max(0.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAge;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * pow(1.0 - vAge, 1.4);
        vec3 col = mix(vec3(1.0, 0.85, 1.0), vec3(0.62, 0.25, 1.0), smoothstep(0.0, 0.35, vAge));
        col = mix(col, vec3(0.2, 0.1, 0.65), smoothstep(0.35, 1.0, vAge));
        gl_FragColor = vec4(col * 1.5, a * 0.9);
        ${GLSL_OUTPUT}
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const tail = new THREE.Points(geo, tailMat);
  tail.frustumCulled = false;
  group.add(tail);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), new THREE.MeshBasicMaterial({ color: 0xf1dcff }));
  group.add(head);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('cometGlow', [[0, 'rgba(255,230,255,0.95)'], [0.3, 'rgba(190,110,255,0.5)'], [1, 'rgba(110,40,255,0)']]),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  halo.scale.set(4.2, 4.2, 1);
  group.add(halo);

  // 飛行狀態
  const from = new THREE.Vector3(), to = new THREE.Vector3(), tmp = new THREE.Vector3();
  let dur = 0, el = 0, flying = false;
  return {
    group,
    fly(a, b, seconds = 3) {
      from.copy(a); to.copy(b); dur = Math.max(0.01, seconds); el = 0; flying = true;
      group.visible = true;
      group.position.copy(from);
      group.lookAt(tmp.copy(to));
    },
    update(dt, t) {
      tailMat.uniforms.uTime.value = t;
      head.rotation.y += dt * 2;
      halo.scale.setScalar(4.2 + Math.sin(t * 7) * 0.2);
      if (!flying) return;
      el += dt;
      const p = clamp01(el / dur);
      group.position.lerpVectors(from, to, p);
      group.position.y += Math.sin(p * Math.PI) * 2.5; // 微微弧線
      group.lookAt(tmp.copy(to).setY(to.y + Math.sin(p * Math.PI) * 2.5));
      if (p >= 1) flying = false;
    },
  };
}
