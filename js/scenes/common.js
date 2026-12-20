// ============================================================
// scenes/common.js — 各場景共用的小工具（太空背景、軌道鏡頭、補間）
// ============================================================
import * as THREE from 'three';
import { createStarfield, createNebulaBackground } from '../world/sky.js';
import { QUALITY } from '../world/quality.js';

// 建立太空背景（星空＋星雲球），回傳需要每幀 update 的物件陣列
export function addSpaceBackdrop(scene, colorA, colorB) {
  const stars = createStarfield({ count: QUALITY.starCount });
  const nebula = createNebulaBackground(colorA, colorB);
  scene.add(nebula.group, stars.group);
  return [stars, nebula];
}

// 讓鏡頭繞著原點緩慢盤旋並看向中心
export function orbitCamera(camera, t, { radius, height, speed, phase = 0, look = new THREE.Vector3() }) {
  const a = phase + t * speed;
  camera.position.set(Math.cos(a) * radius, height + Math.sin(t * 0.3) * 1.5, Math.sin(a) * radius);
  camera.lookAt(look);
}

// 把數值平滑推向目標（每秒速率 rate），回傳新值
export function approach(value, target, rate, dt) {
  const step = rate * dt;
  if (Math.abs(target - value) <= step) return target;
  return value + Math.sign(target - value) * step;
}

// 等待秒數（以真實 setTimeout 計）
export const wait = (sec) => new Promise((r) => setTimeout(r, sec * 1000));

// 嗶波／艦長等對白序列：依序 say
export async function sayLines(ui, speakers, lines) {
  for (const l of lines) await ui.say(speakers[l.who], l.text);
}
