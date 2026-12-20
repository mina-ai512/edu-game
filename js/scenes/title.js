// ============================================================
// scenes/title.js — 標題畫面：星空＋緩慢旋轉的太陽系＋「開始任務」
// ============================================================
import * as THREE from 'three';
import { createSolarSystem } from '../world/solarSystem.js';
import { addSpaceBackdrop, orbitCamera } from './common.js';
import { audio } from '../audio.js';

// 注視點偏左，讓太陽系落在畫面右側，不壓住標題文字
const LOOK_AT = new THREE.Vector3(-16, 0, 0);

export function runTitle(ctx) {
  const scene = new THREE.Scene();
  const parts = addSpaceBackdrop(scene, 0x1b1250, 0x0a3a5e);
  const solar = createSolarSystem();
  scene.add(solar.group);
  ctx.camera.fov = 55; ctx.camera.updateProjectionMatrix();

  ctx.setStage(scene, (dt, t) => {
    solar.update(dt, t);
    parts.forEach((p) => p.update(dt, t));
    // 鏡頭低角度盤旋，太陽系斜斜掠過標題後方
    orbitCamera(ctx.camera, t, { radius: 62, height: 16, speed: 0.045, look: LOOK_AT });
  });

  ctx.ui.showHUD(false);
  ctx.ui.setTouchControlsVisible(false);
  return new Promise((resolve) => {
    ctx.ui.showTitle(() => {
      audio.unlock();
      audio.playClick();
      audio.startBgm('space');
      resolve();
    });
    if (ctx.debug.auto) setTimeout(() => document.querySelector('[data-start]').click(), 300);
  });
}
