// ============================================================
// ui.js — UI 總成：HUD、對白框、提示泡泡、橫幅、閃框、標題、觸控控制
// 題目面板在 ui-quiz.js，結局畫面在 ui-ending.js。
// ============================================================
import { TITLE } from './script.js';
import { createQuiz } from './ui-quiz.js';
import { createEnding } from './ui-ending.js';
import { audio } from './audio.js';
import { icon } from './icons.js';
import { PASS_CORRECT, SCORE, UI_TEXT } from './config.js';

const TYPE_MS = 26; // 打字機每字毫秒
const SCORE_TWEEN_MS = 700; // 分數跳動時間

const TEMPLATE = `
<div class="hud" data-hud-card hidden>
  <div class="hud-card glass">
    <div class="hud-planet" data-planet></div>
    <div class="hud-score"><span data-score>0</span><small>分</small></div>
    <div class="hud-meta">本站 <b data-answered>0</b>／${SCORE.questionsPerGuardian} 題</div>
    <div class="hud-meta">答對 <b data-correct>0</b>／過關需 ${PASS_CORRECT} 題</div>
  </div>
</div>
<div class="hud-btns">
  <button class="icon-btn glass" data-mute-btn aria-label="音量"></button>
</div>
<div class="banner" data-banner hidden></div>
<div class="flash" data-flash></div>
<div class="glow-pop" data-glow></div>
<div class="dialog glass" data-dialog hidden>
  <div class="nameplate" data-name></div>
  <p class="dialog-text" data-text></p>
  <span class="dialog-next" aria-hidden="true"><svg viewBox="0 0 10 12" width="14" height="16"><path d="M1 1l8 5-8 5z" fill="currentColor"/></svg></span>
</div>
<div class="title-screen" data-title hidden>
  <svg class="title-orbit" viewBox="0 0 400 400" aria-hidden="true"><ellipse cx="200" cy="200" rx="190" ry="70" transform="rotate(-18 200 200)"/><circle cx="352" cy="140" r="9"/></svg>
  <div class="title-block">
    <h1><span class="t-main">${TITLE.name}</span><span class="t-sub">${TITLE.sub}</span></h1>
    <div class="title-menu">
      <button class="btn-primary" data-start>${UI_TEXT.start}</button>
      <button class="btn-ghost" data-help aria-haspopup="dialog">${UI_TEXT.howToPlay}</button>
    </div>
  </div>
  <dialog class="how-to glass" data-guide aria-labelledby="guide-title">
    <h2 id="guide-title">${UI_TEXT.howToPlay}</h2>
    <ol>${UI_TEXT.instructions.map(step => `<li>${step}</li>`).join('')}</ol>
    <form method="dialog"><button class="btn-primary">返回選單</button></form>
  </dialog>
</div>
<div class="warp-card" data-warp hidden><small>前往</small><strong data-warp-name></strong></div>
<div class="touch" data-touch>
  <div class="joy" data-joy><div class="joy-knob" data-joy-knob></div></div>
  <button class="jump-btn" data-jump aria-label="跳">跳</button>
</div>`;

export function createUI(root) {
  root.insertAdjacentHTML('beforeend', TEMPLATE);
  const $ = (s) => root.querySelector(s);
  const el = {
    hudCard: $('[data-hud-card]'), planet: $('[data-planet]'), score: $('[data-score]'),
    correct: $('[data-correct]'), answered: $('[data-answered]'),
    hudBtns: $('.hud-btns'), muteBtn: $('[data-mute-btn]'),
    banner: $('[data-banner]'), flash: $('[data-flash]'), glow: $('[data-glow]'),
    dialog: $('[data-dialog]'), name: $('[data-name]'), text: $('[data-text]'),
    title: $('[data-title]'), start: $('[data-start]'),
    menu: $('.title-menu'), help: $('[data-help]'), guide: $('[data-guide]'),
    warp: $('[data-warp]'), warpName: $('[data-warp-name]'),
  };
  const debug = { autoSay: false, feedbackAuto: false };   // 由 debug 模組注入
  const quiz = createQuiz(root, debug);
  const ending = createEnding(root);
  let hintCb = () => {};
  let muteCb = () => {};
  let bannerTimer = 0;
  let sayToken = 0;

  // 觸控裝置才顯示虛擬控制（或 ?touch=1）
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || /[?&]touch=1/.test(location.search);
  root.classList.toggle('is-touch', isTouch);

  el.muteBtn.addEventListener('click', () => {
    audio.setMuted(!audio.isMuted());
    refreshMute();
    audio.playClick();
    muteCb(audio.isMuted());
  });
  function refreshMute() {
    const muted = audio.isMuted();
    el.muteBtn.innerHTML = icon(muted ? 'speakerOff' : 'speaker', 1.2)
      + `<span>音量${muted ? '關' : '開'}</span>`;
    el.muteBtn.setAttribute('aria-pressed', String(!muted));
  }
  refreshMute();

  el.help.addEventListener('click', () => {
    audio.playClick();
    el.guide.showModal();
    el.guide.scrollTop = 0;
  });
  // 同一顆音量鍵在首頁顯示文字，進入遊戲後移到右上角。
  function hideTitle() {
    el.guide.close();
    el.title.hidden = true;
    el.hudBtns.append(el.muteBtn);
    el.start.onclick = null;
    window.removeEventListener('keydown', startByKey);
  }
  function startByKey(e) {
    if (e.key !== 'Enter' || e.repeat || el.guide.open || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    el.start.click();
  }

  // 對白：打字機效果，點擊/Enter/空白 先補完再下一句
  function say(speaker, text) {
    const token = ++sayToken;
    return new Promise((resolve) => {
      const chars = [...text];
      let shown = 0;
      el.dialog.hidden = false;
      el.dialog.style.setProperty('--who', speaker.color);
      el.name.innerHTML = icon(speaker.icon, 1.1);
      el.name.append(document.createTextNode(speaker.name));
      el.text.textContent = '';
      el.dialog.classList.add('typing');
      const finishTyping = () => {
        clearInterval(timer);
        shown = chars.length;
        el.text.textContent = text;
        el.dialog.classList.remove('typing');
      };
      const timer = setInterval(() => {
        shown++;
        el.text.textContent = chars.slice(0, shown).join('');
        if (shown >= chars.length) finishTyping();
      }, TYPE_MS);
      const advance = () => {
        if (shown < chars.length) { finishTyping(); return; }
        cleanup();
        audio.playClick();
        resolve();
      };
      const onKey = (e) => {
        if (e.repeat || e.target === el.muteBtn || !['Enter', ' '].includes(e.key)) return;
        e.preventDefault();
        advance();
      };
      const cleanup = () => {
        clearInterval(timer);
        el.dialog.removeEventListener('click', advance);
        window.removeEventListener('keydown', onKey);
        // 若沒有緊接下一句才收起對白框，避免連續對白閃爍
        setTimeout(() => { if (token === sayToken) el.dialog.hidden = true; }, 0);
      };
      el.dialog.addEventListener('click', advance);
      window.addEventListener('keydown', onKey);
      if (debug.autoSay) setTimeout(() => { finishTyping(); advance(); }, 120);
    });
  }

  function showBanner(text, ms = 2200) {
    el.banner.textContent = text;
    el.banner.hidden = false;
    el.banner.classList.remove('show');
    void el.banner.offsetWidth; // 重啟動畫
    el.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { el.banner.hidden = true; }, ms);
  }

  // 全螢幕色彩閃框（答錯紅框等）
  function flash(color = '#ff5d73') {
    el.flash.style.setProperty('--flash', color);
    el.flash.classList.remove('go');
    void el.flash.offsetWidth;
    el.flash.classList.add('go');
  }

  // 答對的金色光暈（畫面邊緣暖光一閃）
  function glow(color = '#ffd75e') {
    el.glow.style.setProperty('--glow', color);
    el.glow.classList.remove('go');
    void el.glow.offsetWidth;
    el.glow.classList.add('go');
  }

  // 答錯的輕微色差：畫布短暫偏色＋微抖，不要太重
  function aberrate() {
    const stage = document.getElementById('stage');
    if (!stage) return;
    stage.classList.remove('aberrate');
    void stage.offsetWidth;
    stage.classList.add('aberrate');
  }

  // 分數數字跳動：從舊值數到新值
  let scoreShown = 0, scoreRaf = 0;
  function tweenScore(to) {
    cancelAnimationFrame(scoreRaf);
    const from = scoreShown, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / SCORE_TWEEN_MS);
      scoreShown = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      el.score.textContent = scoreShown;
      if (k < 1) scoreRaf = requestAnimationFrame(step);
    };
    scoreRaf = requestAnimationFrame(step);
  }

  return {
    say,
    glow,
    aberrate,
    debug,
    askQuestion: (q, options) => quiz.askQuestion(q, { onHint: hintCb, ...options }),
    markHintUsed: quiz.markHintUsed,
    setAnswering: quiz.setAnswering,
    showFeedback: quiz.showFeedback,
    debugChoose: quiz.debugChoose,
    showEnding: ending.showEnding,
    hideEnding: ending.hideEnding,
    showBanner,
    flash,
    // 選單按鈕保留原生鍵盤操作，未聚焦時 Enter 直接開始。
    showTitle(onStart) {
      el.menu.append(el.muteBtn);
      el.title.hidden = false;
      el.start.onclick = () => {
        hideTitle();
        onStart();
      };
      window.addEventListener('keydown', startByKey);
    },
    hideTitle,
    showHint: quiz.showHint,
    hideHint: quiz.hideHint,
    // HUD：只更新有傳入的欄位
    setHUD({ score, correct, stationAnswered, planetName }) {
      if (score !== undefined && score !== scoreShown) {
        tweenScore(score);
        el.score.classList.remove('pop'); void el.score.offsetWidth; el.score.classList.add('pop');
      }
      if (correct !== undefined) el.correct.textContent = correct;
      if (stationAnswered !== undefined) el.answered.textContent = stationAnswered;
      if (planetName !== undefined) el.planet.textContent = planetName;
    },
    showHUD(on) { el.hudCard.hidden = !on; },
    showWarpCard(name) { el.warpName.textContent = name; el.warp.hidden = !name; },
    setTouchControlsVisible(on) { root.classList.toggle('touch-on', !!on); },
    onHintButton(cb) { hintCb = cb; },
    onMuteButton(cb) { muteCb = cb; },
  };
}
