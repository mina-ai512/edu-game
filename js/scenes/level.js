// ============================================================
// scenes/level.js — 關卡場景：環境、玩家移動、跟隨/對話鏡頭、傳送門
// 出題流程在 encounter.js。
// ============================================================
import * as THREE from 'three';
import { createEnvironment } from '../world/environments.js';
import { createAstronaut, createGuardian, createHintBot } from '../world/characters.js';
import { createEffects, createPortal } from '../world/effects.js';
import { createGuidePath } from '../world/guidePath.js';
import { createGuardianMarker } from '../world/questMarker.js';
import { MOVE, CAMERA } from '../config.js';
import { runEncounter, useHint, recoverEncounter } from './encounter.js';
import { audio } from '../audio.js';

const UP = new THREE.Vector3(0, 1, 0);
const STEP_INTERVAL = 0.36;   // 腳步聲間隔（秒）
const CAM_MIN_CLEAR = 1.0;      // 鏡頭離地最小高度
const PUNCH_FOV = 7;          // 答對鏡頭推近的 fov 減少量（度）
const MIN_GUARDIAN_GAP = 1.5; // 與提問者最小距離，避免穿模
const PROP_GAP = 0.4;         // 與擋路道具外圈的距離（玩家身體半徑）
// 對話鏡頭：back 在玩家身後、side 往右偏、height 高度、shift 畫面上推比例（讓出下方面板）
const TALK_CAM = {
  landscape: { back: 1.7, side: 3.3, height: 2.1, shift: 0.14, shiftX: -0.03 },
  compact: { back: 3.0, side: 4.6, height: 3.0, shift: 0.3, shiftX: -0.03 },   // 手機橫式：面板佔去一半高度
  portrait: { back: 8, side: 5.4, height: 4, shift: 0.3, shiftX: 0.04 },
};

// 建立關卡中的所有物件，回傳狀態物件 L
function buildLevel(ctx, level) {
  const scene = new THREE.Scene();
  const env = createEnvironment(level.id);
  scene.add(env.group);
  if (env.background) scene.background = env.background;
  if (env.fog) scene.fog = env.fog;
  if (env.sunLight && !env.sunLight.parent) scene.add(env.sunLight);
  if (env.sunLight && env.sunLight.target && !env.sunLight.target.parent) scene.add(env.sunLight.target);
  scene.add(new THREE.HemisphereLight(0xaabbdd, 0x332a3a, 0.45));

  const astro = createAstronaut();
  const guardian = createGuardian(level.guardian);
  const bot = createHintBot();
  const portal = createPortal(level.id);
  const marker = createGuardianMarker(env.guardianPos);   // 守門人頭上的「？」
  const fx = createEffects(scene);
  const path = createGuidePath(env);   // 傳送門啟動後，地上的發光箭頭
  scene.add(path.group);
  guardian.group.position.copy(env.guardianPos);
  portal.group.position.copy(env.portalPos);
  scene.add(astro.group, guardian.group, bot.group, portal.group, marker.group);

  const toG = env.guardianPos.clone().sub(env.spawn);
  const L = {
    ctx, level, scene, env, astro, guardian, bot, portal, fx, path, marker,
    player: { pos: env.spawn.clone(), grounded: true, yaw: Math.atan2(toG.x, toG.z), stepT: 0 },
    camYaw: Math.atan2(toG.x, -toG.z),   // 鏡頭一開始朝向提問者
    camLook: new THREE.Vector3(),
    camMode: 'follow', shake: 0, punch: 0, viewShift: 0, viewShiftX: 0,
    phase: 'explore',                    // explore → talk → portal → leaving
    currentQ: null, hinted: new Set(),
    finish: null,
  };
  L.player.pos.y = env.heightAt(L.player.pos.x, L.player.pos.z);
  L.camLook.copy(L.player.pos);
  return L;
}

// 玩家移動與物理：相對鏡頭方向、低重力、半徑邊界
function updatePlayer(L, dt) {
  const { input } = L.ctx;
  const p = L.player;
  input.sync();
  const mx = input.move.x, my = input.move.y;
  const mag = Math.min(1, Math.hypot(mx, my));
  if (mag > 0.05) {
    const fwd = new THREE.Vector3(Math.sin(L.camYaw), 0, -Math.cos(L.camYaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const dir = fwd.multiplyScalar(my).add(right.multiplyScalar(mx)).normalize();
    p.pos.addScaledVector(dir, MOVE.walkSpeed * mag * dt);
    const want = Math.atan2(dir.x, dir.z);
    let d = ((want - p.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    p.yaw += d * Math.min(1, MOVE.turnLerp * dt);
  }
  if (input.jumpPressed() && p.grounded) L.astro.jump();
  applyBounds(L);
  applyGravity(L, dt, mag);
  L.astro.group.position.copy(p.pos);
  L.astro.group.rotation.y = p.yaw;
  L.astro.setMoveSpeed(p.grounded ? mag : 0);
}

// 半徑邊界與提問者碰撞圈
function applyBounds(L) {
  const p = L.player.pos;
  const r = Math.hypot(p.x, p.z);
  if (r > L.env.radius) { p.x *= L.env.radius / r; p.z *= L.env.radius / r; }
  // 擋路道具（目前只有土星站有 blockers）：玩家走進道具範圍就推回外圈，不會穿過道具
  for (const b of L.env.blockers ?? []) {
    const bx = p.x - b.x, bz = p.z - b.z;
    const bd = Math.hypot(bx, bz);
    const min = b.r + PROP_GAP;
    if (bd < min && bd > 0.001) { p.x = b.x + bx / bd * min; p.z = b.z + bz / bd * min; }
  }
  if (L.phase !== 'explore') return;
  const g = L.env.guardianPos;
  const dx = p.x - g.x, dz = p.z - g.z;
  const d = Math.hypot(dx, dz);
  if (d < MIN_GUARDIAN_GAP && d > 0.001) { p.x = g.x + dx / d * MIN_GUARDIAN_GAP; p.z = g.z + dz / d * MIN_GUARDIAN_GAP; }
}

// 貼地（跳躍的上下位移由角色 rig 自己演出）與腳步聲
function applyGravity(L, dt, mag) {
  const p = L.player;
  p.pos.y = L.env.heightAt(p.pos.x, p.pos.z);
  p.grounded = !L.astro.isJumping();
  if (p.grounded && mag > 0.2) {
    p.stepT += dt;
    if (p.stepT > STEP_INTERVAL) { p.stepT = 0; audio.playStep(); }
  }
}

// 把畫面整體往上推（題目面板蓋住下半部，提問者要落在上半部可見區）
function applyViewShift(L, camera) {
  const w = window.innerWidth, h = window.innerHeight;
  if (L.viewShift < 0.002 && Math.abs(L.viewShiftX) < 0.002) { if (camera.view && camera.view.enabled) camera.clearViewOffset(); return; }
  camera.setViewOffset(w, h, -L.viewShiftX * w, L.viewShift * h, w, h);
}

// 鏡頭：跟隨（第三人稱）或對話（過肩）
function updateCamera(L, dt) {
  const { camera } = L.ctx;
  const p = L.player.pos;
  const zoom = camera.aspect < 1 ? 1.6 : 1; // 直式螢幕視野窄，鏡頭拉遠些
  let pos, look, k;
  if (L.camMode === 'talk') {
    const g = L.env.guardianPos;
    const dir = new THREE.Vector3(g.x - p.x, 0, g.z - p.z).normalize();
    const right = new THREE.Vector3().crossVectors(dir, UP);
    // 過肩鏡頭：鏡頭在玩家身後偏右，看向提問者；玩家只剩左側一個肩膀
    const portrait = camera.aspect < 1;
    const cfg = portrait ? TALK_CAM.portrait : (window.innerHeight < 500 ? TALK_CAM.compact : TALK_CAM.landscape);
    pos = p.clone().addScaledVector(dir, -cfg.back).addScaledVector(right, cfg.side).add(new THREE.Vector3(0, cfg.height, 0));
    look = g.clone().add(new THREE.Vector3(0, 0.9, 0));
    k = CAMERA.talkLerp;
    const kk = 1 - Math.exp(-3 * dt);
    L.viewShift += (cfg.shift - L.viewShift) * kk;
    L.viewShiftX += (cfg.shiftX - L.viewShiftX) * kk;
  } else {
    L.viewShift *= Math.exp(-6 * dt);
    L.viewShiftX *= Math.exp(-6 * dt);
    L.camYaw += L.ctx.input.consumeLook(dt);
    const fwd = new THREE.Vector3(Math.sin(L.camYaw), 0, -Math.cos(L.camYaw));
    pos = p.clone().addScaledVector(fwd, -CAMERA.followDist * zoom).add(new THREE.Vector3(0, CAMERA.followHeight * zoom, 0));
    look = p.clone().add(new THREE.Vector3(0, CAMERA.lookHeight, 0));
    k = CAMERA.followLerp;
  }
  const a = 1 - Math.exp(-k * dt);
  camera.position.lerp(pos, a);
  L.camLook.lerp(look, a);
  // 鏡頭不得鑽進地形：至少離地面 CAM_MIN_CLEAR
  const floor = L.env.heightAt(camera.position.x, camera.position.z) + CAM_MIN_CLEAR;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(L.camLook);
  // 答對時的鏡頭推近：fov 先收窄再慢慢回彈
  L.punch *= Math.exp(-3.2 * dt);
  const fov = CAMERA.fov - L.punch * PUNCH_FOV;
  if (Math.abs(fov - camera.fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  applyViewShift(L, camera);
  if (L.shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * L.shake;
    camera.position.y += (Math.random() - 0.5) * L.shake;
    L.shake *= Math.exp(-CAMERA.shakeDecay * dt);
  }
}

// 每幀：觸發判定（提問者／傳送門）
function checkTriggers(L) {
  const d = L.player.pos.distanceTo(L.env.guardianPos);
  if (L.phase === 'explore' && d < MOVE.triggerDist) {
    L.phase = 'talk';
    runEncounter(L).catch((e) => {
      console.error('出題流程錯誤', e);
      recoverEncounter(L);   // 不讓遊戲卡死在 talk
    });
  }
  if (L.phase === 'portal' && L.player.pos.distanceTo(L.env.portalPos) < MOVE.portalDist) {
    L.phase = 'leaving';
    L.finish();
  }
}

// 跑一個關卡；玩家走進傳送門時 resolve
export function runLevel(ctx, level, index) {
  const L = buildLevel(ctx, level);
  ctx.camera.fov = 55; ctx.camera.updateProjectionMatrix();
  ctx.camera.position.copy(L.player.pos).add(new THREE.Vector3(0, 6, 9));
  ctx.setStage(L.scene, (dt, t) => {
    updatePlayer(L, dt);
    L.env.update(dt, t);
    L.guardian.update(dt, t);
    L.bot.update(dt, t, L.astro.group);
    L.astro.update(dt, t);
    L.portal.update(dt, t);
    L.marker.setVisible(L.phase === 'explore');
    L.marker.update(dt, t);
    L.path.update(dt, t, L.player.pos, L.env.portalPos, L.phase === 'portal');
    L.fx.update(dt);
    if (ctx.input.hintPressed()) useHint(L);
    updateCamera(L, dt);
    checkTriggers(L);
  });

  ctx.ui.setHUD({ planetName: `第 ${index + 1} 站　${level.name}`, stationAnswered: 0 });
  ctx.ui.showHUD(true);
  ctx.ui.setTouchControlsVisible(true);
  ctx.input.setEnabled(true);   // 同時清掉序章／標題殘留的空白鍵與 H 旗標
  audio.startBgm(level.bgm);

  return new Promise((resolve) => {
    L.finish = () => {
      ctx.ui.hideHint();
      ctx.ui.showHUD(false);
      ctx.ui.setTouchControlsVisible(false);
      ctx.ui.setAnswering(false);
      L.bot.present(false);
      ctx.currentLevel = null;
      ctx.input.setEnabled(false);
      ctx.camera.clearViewOffset();
      resolve();
    };
    ctx.currentLevel = L;
    if (ctx.debug.on) import('./debug.js').then((m) => m.attachLevelDebug(L));
  });
}
