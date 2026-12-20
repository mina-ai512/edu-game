// ============================================================
// scenes/intro.js — 太陽系巡航動畫：彗星劃過、打亂星軌，嗶波與艦長對白
// ============================================================
import * as THREE from 'three';
import { createSolarSystem } from '../world/solarSystem.js';
import { createComet } from '../world/characters.js';
import { addSpaceBackdrop, orbitCamera, approach } from './common.js';
import { INTRO_LINES, SPEAKERS } from '../script.js';
import { sayLines } from './common.js';
import { audio } from '../audio.js';

export async function runIntro(ctx) {
  const scene = new THREE.Scene();
  const parts = addSpaceBackdrop(scene, 0x1b1250, 0x0a3a5e);
  const solar = createSolarSystem();
  const comet = createComet();
  scene.add(solar.group, comet.group);
  let restored = 1;       // 太陽系完整度；彗星經過後被打亂
  let restoreTarget = 1;
  let camRadius = 80;     // 鏡頭由遠拉近的飛越感
  ctx.camera.fov = 55; ctx.camera.updateProjectionMatrix();

  ctx.setStage(scene, (dt, t) => {
    restored = approach(restored, restoreTarget, 0.5, dt);
    solar.setRestored(restored);
    solar.update(dt, t);
    comet.update(dt, t);
    parts.forEach((p) => p.update(dt, t));
    camRadius = approach(camRadius, 46, 3, dt);
    orbitCamera(ctx.camera, t, { radius: camRadius, height: 18, speed: 0.06, phase: 0.6 });
  });
  ctx.ui.showHUD(false);
  ctx.ui.setTouchControlsVisible(false);
  audio.startBgm('space');

  // 第 1 句後彗星劃過、星軌被打亂
  const [first, ...rest] = INTRO_LINES;
  const speak = ctx.ui.say(SPEAKERS[first.who], first.text);
  comet.fly(new THREE.Vector3(-90, 18, 40), new THREE.Vector3(60, -4, -50), 5);
  setTimeout(() => { restoreTarget = 0; }, 1800);
  await speak;
  await sayLines(ctx.ui, SPEAKERS, rest);
}
