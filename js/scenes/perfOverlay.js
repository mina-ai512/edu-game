// ============================================================
// scenes/perfOverlay.js — 效能小面板（只有 ?debug=1 才會載入）
// 顯示 FPS 與 renderer.info.render.calls（draw calls）、三角形數，
// 並把每個場景的最大 draw calls 記在 window.__perf，方便量測。
// ============================================================
const REFRESH_MS = 500;   // 面板更新間隔
const CALL_BUDGET = 150;  // 規格的 draw call 預算

export function createPerfOverlay(renderer, getSceneId) {
  const box = document.createElement('div');
  box.dataset.perf = '1';
  box.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:70;padding:2px 10px;'
    + 'font:12px/1.4 Consolas,monospace;color:#9ff;background:rgba(0,0,0,.6);border-radius:6px;pointer-events:none;white-space:pre';
  document.body.append(box);
  const stats = (window.__perf = {});
  let frames = 0, last = performance.now();

  // 每個畫面繪製完呼叫一次
  return function tick() {
    frames++;
    const info = renderer.info;
    const id = getSceneId() || 'boot';
    const rec = stats[id] || (stats[id] = { maxCalls: 0, fps: 0, tris: 0 });
    rec.maxCalls = Math.max(rec.maxCalls, info.render.calls);
    rec.tris = info.render.triangles;
    const now = performance.now();
    if (now - last < REFRESH_MS) return;
    const fps = Math.round((frames * 1000) / (now - last));
    frames = 0; last = now;
    rec.fps = fps;
    const warn = info.render.calls > CALL_BUDGET ? ' !' : '';
    box.textContent = `${id}  FPS ${fps}  calls ${info.render.calls}${warn}  tris ${info.render.triangles}`;
  };
}
