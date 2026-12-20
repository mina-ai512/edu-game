// ============================================================
// main.js — 入口：renderer、主迴圈、場景狀態機、把 world/ui/audio/input 接起來
// 流程：title → intro → (map → warp → level)×3 → ending → 再玩一次 → map
// ============================================================
import * as THREE from 'three';
import { QUALITY, RENDERER_HINTS } from './world/quality.js';
import { createUI } from './ui.js';
import { createInput } from './input.js';
import { audio } from './audio.js';
import { loadQuestions } from './questions.js';
import { CAMERA, LEVELS, PLANETS_PER_RUN, DEFAULT_QUESTIONS_URL } from './config.js';
import { runTitle } from './scenes/title.js';
import { runIntro } from './scenes/intro.js';
import { runMap } from './scenes/map.js';
import { runLevel } from './scenes/level.js';
import { runWarp } from './scenes/warp.js';
import { runEnding } from './scenes/ending.js';

const app = document.getElementById('app');
// 正式模式不載入任何 debug 程式；只有網址帶 ?debug=1 才動態載入 debug 模組（?auto= 等參數也只在此時生效）
const DEBUG_OFF = { on: false, scene: '', step: '', auto: '', keepEnding: false };
let debug = DEBUG_OFF;
let dbg = null;

// ---------- 友善錯誤畫面（不是白屏） ----------
function showFatal(title, message) {
  const old = document.getElementById('loading');
  if (old) old.remove();
  const box = document.createElement('div');
  box.className = 'overlay-msg';
  const inner = document.createElement('div');
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = message;
  inner.append(h, p);
  box.append(inner);
  app.append(box);
}

// ---------- renderer 與相機 ----------
function createRenderer() {
  const canvas = document.getElementById('stage');
  const r = new THREE.WebGLRenderer({ canvas, antialias: RENDERER_HINTS.antialias, powerPreference: 'high-performance' });
  // GPU 或分頁被系統回收時，不要留下一個凍結的畫面
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); showFatal('畫面中斷了', '請重新整理頁面。'); });
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY.pixelRatio));
  r.toneMapping = RENDERER_HINTS.toneMapping;
  r.toneMappingExposure = RENDERER_HINTS.toneMappingExposure;
  r.outputColorSpace = RENDERER_HINTS.outputColorSpace;
  r.shadowMap.enabled = QUALITY.shadows;
  r.shadowMap.type = RENDERER_HINTS.shadowMapType;
  return r;
}

// 釋放舊場景的幾何，避免換場景累積記憶體
// 共用快取的幾何與貼圖（userData.shared）不釋放，其餘一律釋放，避免每局漏 shadow map、材質與貼圖
function disposeMaterial(mat) {
  for (const v of Object.values(mat)) {
    if (v && v.isTexture && !v.userData.shared) v.dispose();
  }
  mat.dispose();
}

function disposeScene(scene) {
  if (!scene) return;
  scene.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(disposeMaterial);
    if (o.isLight && o.shadow) o.shadow.dispose();   // 釋放 2048 shadow map
  });
}

// debug 模式放寬 dt 上限：headless 渲染很慢，需要讓每幀推進更多時間
const DEBUG_MAX_DT = 0.25;

// ---------- 遊戲狀態 ----------
const newGame = () => ({
  score: 0, correct: 0, answered: 0, streak: 0, review: [],
  drawn: new Set(), completed: new Set(),
});

async function loadOptionalModels() {
  try {
    const { preloadModels } = await import('./world/models.js');
    await preloadModels();
  } catch {
    // 模型模組或資源不可用時，world 仍可用程序生成的角色。
  }
}

async function main() {
  if (new URLSearchParams(location.search).get('debug') === '1') {
    dbg = await import('./scenes/debug.js');
    debug = dbg.parseDebug();
    dbg.installErrorOverlay();
  }
  const renderer = createRenderer();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, RENDERER_HINTS.cameraFar);
  const ui = createUI(document.getElementById('ui'));
  const input = createInput(app);
  const ctx = {
    renderer, camera, ui, input, audio, debug, game: newGame(), bank: [], usedIds: new Set(),
    scene: null, update: null,
    setStage(scene, update) { disposeScene(this.scene); this.scene = scene; this.update = update; },
    debugAnswer: dbg ? dbg.debugAnswer : null,
  };
  input.setEnabled(false);
  setupResize(renderer, camera);
  setupAudioUnlock();
  // debug 模式才載入效能面板（正式模式不顯示）
  let perfTick = null;
  if (debug.on && new URLSearchParams(location.search).get('perf') !== '0') {   // ?perf=0 可隱藏（截圖用）
    const { createPerfOverlay } = await import('./scenes/perfOverlay.js');
    perfTick = createPerfOverlay(renderer, () => app.dataset.scene);
  }
  startLoop(ctx, perfTick);

  const qUrl = new URLSearchParams(location.search).get('q') || DEFAULT_QUESTIONS_URL;
  try {
    [ctx.bank] = await Promise.all([loadQuestions(qUrl), loadOptionalModels()]);
  } catch (e) {
    console.error('題庫載入失敗', e);
    showFatal('題庫讀取失敗', e.message);
    return;
  }
  const loading = document.getElementById('loading');
  if (loading) loading.remove();
  if (debug.on) { ui.debug.autoSay = !!debug.auto; window.__ctx = ctx; }
  await gameLoop(ctx);
}

// 視窗大小改變（含手機轉向）
function setupResize(renderer, camera) {
  const apply = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 200));
  apply();
}

// 第一次使用者手勢解鎖音效（iOS 必須）
function setupAudioUnlock() {
  const unlock = () => {
    audio.unlock();
    ['pointerdown', 'keydown', 'touchend'].forEach((t) => window.removeEventListener(t, unlock, true));
  };
  ['pointerdown', 'keydown', 'touchend'].forEach((t) => window.addEventListener(t, unlock, true));
}

// 主迴圈：dt 夾住上限，切回分頁時不會爆衝
function startLoop(ctx, perfTick) {
  const clock = new THREE.Clock();
  let t = 0;
  const frame = () => {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), ctx.debug.on ? DEBUG_MAX_DT : CAMERA.maxDt);
    t += dt;
    if (ctx.update) ctx.update(dt, t);
    if (ctx.scene) ctx.renderer.render(ctx.scene, ctx.camera);
    if (perfTick) perfTick();
  };
  frame();
}

// 完成一站才加入集合。跨局只保留 usedIds，優先抽前一局沒看過的題目。
async function playOnce(ctx, directLevel) {
  ctx.game = newGame();
  ctx.ui.setHUD({ score: 0, correct: 0, answered: 0, stationAnswered: 0 });
  const { completed } = ctx.game;
  while (completed.size < PLANETS_PER_RUN) {
    let level = directLevel;
    if (!level) {
      app.dataset.scene = 'map';
      level = await runMap(ctx, completed);
      app.dataset.scene = 'warp';
      await runWarp(ctx, level.name);
    }
    app.dataset.scene = level.id;
    await runLevel(ctx, level, completed.size);
    completed.add(level.id);
    directLevel = null;
  }
  app.dataset.scene = 'ending';
  await runEnding(ctx, ctx.game);
}

// 狀態機入口（含 debug 直達）
async function gameLoop(ctx) {
  const d = ctx.debug;
  // 直接預覽地圖或任一關卡，不需開啟完整 debug 工具。
  const scene = new URLSearchParams(location.search).get('scene');
  let directLevel = LEVELS.find((level) => level.id === scene);
  if (d.on && d.scene === 'warp') {
    app.dataset.scene = 'warp';
    for (;;) await runWarp(ctx, LEVELS[1].name);
  }
  if (d.on && ['success', 'fail'].includes(d.scene)) {
    ctx.game = dbg.fakeGame(ctx.bank, d.scene === 'success');
    app.dataset.scene = 'ending';
    await runEnding(ctx, ctx.game);
    ctx.ui.hideEnding();
  } else if (!directLevel && scene !== 'map') {
    if (d.scene !== 'intro') {
      app.dataset.scene = 'title';
      await runTitle(ctx);
    }
    app.dataset.scene = 'intro';
    await runIntro(ctx);
  }
  for (;;) {
    await playOnce(ctx, directLevel);
    directLevel = null;
    ctx.ui.hideEnding();
    if (d.auto && !d.keepEnding) return;
  }
}

main().catch((e) => {
  console.error('遊戲啟動失敗', e);
  showFatal('遊戲啟動失敗', `${e.message}。請用 Live Server 或網頁伺服器開啟，並使用較新的瀏覽器。`);
});
