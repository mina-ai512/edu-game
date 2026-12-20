// ============================================================
// scenes/warp.js — 超空間轉場（1.8 秒星光拉線），顯示下一站名稱
// ============================================================
import * as THREE from 'three';
import { createWarpTunnel } from '../world/warpTunnel.js';
import { WARP_SECONDS } from '../config.js';
import { audio } from '../audio.js';

export function runWarp(ctx, nextName) {
  const scene = new THREE.Scene();
  const tunnel = createWarpTunnel();
  const cam = ctx.camera;
  cam.position.set(0, 0, 0);
  cam.rotation.set(0, 0, 0);
  scene.add(cam);          // 星光隧道掛在相機底下，相機必須在場景中
  cam.add(tunnel.group);
  let elapsed = 0;

  ctx.setStage(scene, (dt, t) => {
    elapsed += dt;
    const k = Math.min(1, elapsed / WARP_SECONDS);
    const speed = 0.3 + Math.sin(k * Math.PI) * 2.2; // 先加速再減速
    tunnel.update(dt, t, speed);
    cam.fov = 55 + Math.sin(k * Math.PI) * 35;      // 加速時視野拉寬
    cam.updateProjectionMatrix();
  });

  ctx.ui.showHUD(false);
  ctx.ui.setTouchControlsVisible(false);
  ctx.ui.showWarpCard(nextName);
  audio.playWarp();
  return new Promise((resolve) => {
    setTimeout(() => {
      cam.remove(tunnel.group);
      scene.remove(cam);
      cam.fov = 55; cam.updateProjectionMatrix();
      ctx.ui.showWarpCard('');
      resolve();
    }, WARP_SECONDS * 1000);
  });
}
