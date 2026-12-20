// ============================================================
// scenes/ending.js — 結局：成功（導航圖亮起、煙火）／失敗（彗星掃過、偏冷）
// ============================================================
import * as THREE from 'three';
import { createSolarSystem } from '../world/solarSystem.js';
import { createComet } from '../world/characters.js';
import { createEffects } from '../world/effects.js';
import { addSpaceBackdrop, orbitCamera, approach, sayLines } from './common.js';
import { ENDING_SUCCESS, ENDING_FAIL, SPEAKERS } from '../script.js';
import { PASS_CORRECT, PLANETS_PER_RUN, SCORE } from '../config.js';
import { audio } from '../audio.js';

const FIREWORK_COLORS = [0xffd75e, 0x5ef2e0, 0xff7ab8, 0x9b7bff, 0x6dffb0];
const RESTORE_RATE = 0.28;        // 成功：行星依序點亮的速度（約 3.6 秒全亮）
const CONFETTI_SECONDS = 2.5;     // 彩帶持續時間
const CONFETTI_EVERY = 0.35;      // 彩帶噴發間隔
const CELEBRATE_START = 0.35;     // restored 超過此值才開始放彩帶

// 回傳 Promise<void>：玩家按「再玩一次」時 resolve
export async function runEnding(ctx, game) {
  const success = game.correct >= PASS_CORRECT;
  const scene = new THREE.Scene();
  const parts = addSpaceBackdrop(scene, success ? 0x2a1a6e : 0x0b1a3a, success ? 0x0a4a6e : 0x050a1c);
  const solar = createSolarSystem();
  const comet = createComet();
  const fx = createEffects(scene);
  scene.add(solar.group, comet.group);
  let restored = success ? 0 : 0.15;
  const total = PLANETS_PER_RUN * SCORE.questionsPerGuardian;
  const target = success ? 1 : Math.min(0.5, game.correct / total * 0.6);
  let nextFire = 0, nextConfetti = 0, confettiLeft = CONFETTI_SECONDS;
  let celebrating = success;   // 成功：先讓太陽系全亮＋彩帶，再出對白與結算卡
  ctx.camera.fov = 55; ctx.camera.updateProjectionMatrix();

  ctx.setStage(scene, (dt, t) => {
    restored = approach(restored, target, success ? RESTORE_RATE : 0.1, dt);
    solar.setRestored(restored);
    solar.update(dt, t);
    comet.update(dt, t);
    fx.update(dt);
    parts.forEach((p) => p.update(dt, t));
    orbitCamera(ctx.camera, t, { radius: 48, height: success ? 20 : 12, speed: success ? 0.05 : 0.02 });
    // 成功：太陽系點亮的同時，在上空噴 2.5 秒彩帶
    if (celebrating && restored > CELEBRATE_START && confettiLeft > 0) {
      confettiLeft -= dt;
      if (t > nextConfetti) {
        nextConfetti = t + CONFETTI_EVERY;
        fx.confetti(new THREE.Vector3((Math.random() - 0.5) * 36, 4 + Math.random() * 6, (Math.random() - 0.5) * 36));
      }
    }
    if (celebrating && restored >= 1 && confettiLeft <= 0) celebrating = false;
    // 成功：定時在太陽系上空放煙火
    if (success && restored > 0.5 && t > nextFire) {
      nextFire = t + 0.55;
      const p = new THREE.Vector3((Math.random() - 0.5) * 50, 10 + Math.random() * 14, (Math.random() - 0.5) * 50);
      fx.burst(p, FIREWORK_COLORS[Math.floor(Math.random() * 5)], 60);
    }
  });

  ctx.ui.showHUD(false);
  ctx.ui.setTouchControlsVisible(false);
  audio.startBgm(success ? 'victory' : 'defeat');
  if (!success) comet.fly(new THREE.Vector3(-70, 14, 30), new THREE.Vector3(70, -6, -30), 6);

  if (success && !ctx.debug.auto) await new Promise((done) => { const iv = setInterval(() => { if (!celebrating) { clearInterval(iv); done(); } }, 100); });
  await sayLines(ctx.ui, SPEAKERS, success ? ENDING_SUCCESS : ENDING_FAIL);
  return new Promise((resolve) => {
    ctx.ui.showEnding({
      success, score: game.score, correct: game.correct, total: game.review.length, review: game.review,
    }, resolve);
    if (ctx.debug.auto && !ctx.debug.keepEnding) setTimeout(() => document.querySelector('[data-replay]').click(), 600);
  });
}
