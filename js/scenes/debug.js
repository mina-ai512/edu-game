// ============================================================
// scenes/debug.js — 開發驗收用（只有網址帶 ?debug=1 才會載入）
// ?debug=1&scene=title|intro|map|任一站 id|warp|success|fail
//   &step=talk|ask|right|wrong|hint|portal   停在關卡中的特定畫面
//   &auto=win|lose|rand                      全自動遊玩（驗證整個流程）
// ============================================================
import { useHint } from './encounter.js';

const LETTERS = ['A', 'B', 'C', 'D'];

// 解析網址參數
export function parseDebug() {
  const p = new URLSearchParams(location.search);
  return {
    on: p.get('debug') === '1',
    scene: p.get('scene') || '',
    step: p.get('step') || '',
    auto: p.get('auto') || '',
    keepEnding: p.get('keep') === '1',
  };
}

// 把錯誤寫到畫面上，並在 #app 標記目前場景，供 --dump-dom 檢查
export function installErrorOverlay() {
  const box = document.createElement('pre');
  box.className = 'errlog';
  box.dataset.errlog = '1';
  box.hidden = true;
  document.body.append(box);
  const show = (msg) => { box.hidden = false; box.textContent += msg + '\n'; };
  window.addEventListener('error', (e) => show(`[error] ${e.message} @${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => show(`[rejection] ${e.reason && e.reason.stack || e.reason}`));
}

// 依 step/auto 決定該題的自動作答
export function debugAnswer(L, q) {
  const d = L.ctx.debug;
  const right = q.answer;
  const wrong = LETTERS.find((l) => l !== right);
  let letter = null;
  if (d.step === 'hint') { setTimeout(() => useHint(L), 700); return; }
  if (d.step === 'wrong') letter = wrong;
  else if (d.step === 'right' || d.step === 'portal') letter = right;
  else if (d.auto === 'win') letter = right;
  else if (d.auto === 'lose') letter = wrong;
  else if (d.auto === 'rand') letter = LETTERS[Math.floor(Math.random() * 4)];
  if (letter) setTimeout(() => L.ctx.ui.debugChoose(letter), 700);
}

// 關卡開始時的 debug 動作：瞬移、略過對白、自動走進傳送門
export function attachLevelDebug(L) {
  const { ctx, env } = L;
  const d = ctx.debug;
  const fast = d.auto || ['ask', 'right', 'wrong', 'hint', 'portal'].includes(d.step);
  ctx.ui.debug.autoSay = !!fast;
  ctx.ui.debug.feedbackAuto = !!d.auto || d.step === 'portal';
  if (!d.auto && !d.step) return;

  // 瞬移到提問者面前（走近會自動觸發）
  setTimeout(() => {
    const away = env.spawn.clone().sub(env.guardianPos).setY(0).normalize();
    L.player.pos.copy(env.guardianPos).addScaledVector(away, 2.8);
    L.player.pos.y = env.heightAt(L.player.pos.x, L.player.pos.z);
  }, 600);

  const timer = setInterval(() => {
    if (L.phase === 'leaving') { clearInterval(timer); return; }
    if (L.phase !== 'portal') return;
    const near = d.step === 'portal' ? 3.2 : 0.4;
    const off = env.spawn.clone().sub(env.portalPos).setY(0).normalize().multiplyScalar(near);
    L.player.pos.copy(env.portalPos).add(off);
    if (d.step === 'portal') clearInterval(timer);
  }, 300);
}

// 產生假的 6 題結果（直接看結局畫面用）
export function fakeGame(bank, success) {
  const qs = bank.slice(0, 6);
  const review = qs.map((q, i) => {
    const correct = success ? i !== 2 : i < 2;
    const choice = correct ? q.answer : LETTERS.find((l) => l !== q.answer);
    return { question: q, choice, correct };
  });
  const n = review.filter((r) => r.correct).length;
  return { score: n * 110, correct: n, answered: 6, streak: 0, review };
}
