// ============================================================
// scenes/encounter.js — 提問者互動流程：開場白 → 2 題 → 結束台詞 → 傳送門啟動
// 以及計分、提示、答對/答錯演出
// ============================================================
import * as THREE from 'three';
import { SCORE, COLORS, UI_TEXT } from '../config.js';
import { SPEAKERS, GUARDIAN_LINES, BANNERS } from '../script.js';
import { drawForGuardian } from '../questions.js';
import { audio } from '../audio.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const FEEDBACK_DELAY_MS = 650;   // 先讓玩家看見演出，再跳出回饋面板
const SHAKE_STRENGTH = 0.5;

// 只在作答中開放提示，每題第一次扣分。
export function useHint(L) {
  const { ui, game } = L.ctx;
  const q = L.currentQ;
  if (!q || L.locked) return;
  L.bot.present(true);
  if (!L.hinted.has(q.id)) {
    L.hinted.add(q.id);
    ui.markHintUsed();
    game.score = Math.max(0, game.score - SCORE.hintPenalty);
    ui.setHUD({ score: game.score });
    ui.showBanner(BANNERS.hintPenalty(SCORE.hintPenalty), 1400);
  }
  ui.showHint(q.hint);
}

function clearHint(L) {
  L.bot.present(false);
  L.ctx.ui.hideHint();
}

// 作答結果演出（特效、角色動作、音效）
function playResult(L, correct) {
  const { env, fx, astro, guardian, ctx } = L;
  const at = env.guardianPos.clone().add(new THREE.Vector3(0, 1.2, 0));
  if (correct) {
    fx.ring(at, COLORS.greenHex);
    fx.burst(at, COLORS.goldHex, 70);
    fx.confetti(at);
    astro.celebrate();
    guardian.setMood('happy');
    audio.playCorrect();
    L.punch = 1;            // 鏡頭推近
    ctx.ui.glow('#ffd75e'); // 金色光暈
  } else {
    ctx.ui.flash('#ff5d73');
    ctx.ui.aberrate();      // 輕微色差
    L.shake = SHAKE_STRENGTH;
    astro.stumble();
    guardian.setMood('sad');
    audio.playWrong();
  }
}

// 計分：答對 +100，連續答對第 2 題起再 +50；回傳本題得分
function applyScore(game, correct) {
  if (!correct) { game.streak = 0; return 0; }
  game.streak += 1;
  const gain = SCORE.correct + (game.streak >= 2 ? SCORE.comboBonus : 0);
  game.score += gain;
  game.correct += 1;
  return gain;
}

// 問一題
async function askOne(L, q, index, who, lines) {
  const { ctx } = L;
  const { ui, game } = ctx;
  L.currentQ = q;
  L.locked = false;
  ctx.input.clearFlags();   // 換題時清掉殘留的提示／跳躍旗標
  L.guardian.setMood('talk');
  const asked = ui.askQuestion(q, { onHint: () => useHint(L), onLock: () => { L.locked = true; }, index: index + 1, total: SCORE.questionsPerGuardian });
  if (ctx.debug.on) ctx.debugAnswer(L, q);
  const { choice } = await asked;
  L.currentQ = null;
  L.locked = false;
  clearHint(L);

  const correct = choice === q.answer;
  const gain = applyScore(game, correct);
  game.answered += 1;
  game.review.push({ question: q, choice, correct });
  ui.setHUD({ score: game.score, correct: game.correct, answered: game.answered, stationAnswered: index + 1 });
  playResult(L, correct);
  if (gain > SCORE.correct) ui.showBanner(BANNERS.combo(SCORE.comboBonus), 1400);

  await new Promise((r) => setTimeout(r, FEEDBACK_DELAY_MS));
  await ui.showFeedback(correct, q, { choice, gain, who, reaction: pick(correct ? lines.right : lines.wrong) });
  L.guardian.setMood('talk');
}

// 提問者互動主流程
export async function runEncounter(L) {
  const { ctx, level } = L;
  const { ui, input } = ctx;
  const who = SPEAKERS[level.id] ??
    { name: level.guardianName, color: COLORS.cyan, icon: 'astro' };
  const lines = GUARDIAN_LINES[level.id] ?? UI_TEXT.guardianFallback;
  const questions = drawForGuardian(ctx.bank, level.questioner, SCORE.questionsPerGuardian, ctx.usedIds, ctx.game.drawn);

  clearHint(L);
  input.setEnabled(false);
  ui.setTouchControlsVisible(false);
  L.camMode = 'talk';
  L.bot.setSide(-1);   // 嗶波移到鏡頭另一側
  L.player.yaw = Math.atan2(L.env.guardianPos.x - L.player.pos.x, L.env.guardianPos.z - L.player.pos.z);
  L.guardian.setMood('talk');

  await ui.say(who, lines.open);
  for (let i = 0; i < questions.length; i++) await askOne(L, questions[i], i, who, lines);
  await ui.say(who, lines.close);

  // 結束：開傳送門、恢復自由移動
  L.guardian.setMood('idle');
  L.camMode = 'follow';
  L.bot.setSide(1);
  L.phase = 'portal';
  L.portal.setActive(true);
  input.setEnabled(true);
  ui.setTouchControlsVisible(true);
}

// 出題流程出錯時的保底：恢復探索並直接開傳送門，不讓遊戲卡死在對話狀態
export function recoverEncounter(L) {
  const { ui, input } = L.ctx;
  clearHint(L);
  L.currentQ = null;
  L.locked = false;
  L.guardian.setMood('idle');
  L.camMode = 'follow';
  L.phase = 'portal';
  L.portal.setActive(true);
  ui.setAnswering(false);
  input.setEnabled(true);
  ui.setTouchControlsVisible(true);
}
