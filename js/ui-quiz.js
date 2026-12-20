// ============================================================
// ui-quiz.js — 題目面板（四選一）與答題回饋面板
// ============================================================
import { audio } from './audio.js';
import { icon } from './icons.js';

const LETTERS = ['A', 'B', 'C', 'D'];

const TEMPLATE = `
<div class="quiz glass" data-quiz hidden>
  <div class="quiz-head"><span class="chip" data-q-prog></span><span class="chip chip-diff" data-q-diff></span>
    <button class="quiz-hint" data-q-hint aria-label="提示 (H)">${icon('bulb', 1.15)}<span data-q-hint-text>提示</span></button></div>
  <h2 class="quiz-text" data-q-text></h2>
  <div class="hint-bubble" data-hint hidden role="status"><b>嗶波</b><span data-hint-text></span></div>
  <div class="quiz-opts" data-q-opts></div>
</div>
<div class="feedback glass" data-feedback hidden>
  <div class="fb-title" data-fb-title></div>
  <div class="fb-guard" data-fb-guard><span class="fb-who" data-fb-who></span><p class="fb-react" data-fb-react></p></div>
  <div class="fb-answers" data-fb-answers></div>
  <p class="fb-explain" data-fb-explain></p>
  <button class="btn-primary" data-fb-next>繼續</button>
</div>`;

// 把文字安全地設成 textContent 的小工具
function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function createQuiz(root, debugFlags = {}) {
  root.insertAdjacentHTML('beforeend', TEMPLATE);
  const $ = (s) => root.querySelector(s);
  const panel = $('[data-quiz]');
  const fb = $('[data-feedback]');
  let pick = null; // 目前作答的 pick 函式（debug 用）

  // 把提示放在題目和選項之間，轉向或縮小螢幕時不會跑出畫面。
  const hint = $('[data-hint]');
  function showHint(text) {
    $('[data-hint-text]').textContent = text;
    hint.hidden = false;
    panel.scrollTop = 0;
  }
  function hideHint() { hint.hidden = true; }
  function setAnswering(on) { root.classList.toggle('answering', !!on); }

  // 這題已用過提示：面板按鈕變成半透明「已使用」，再按仍可看提示但不再扣分
  function markHintUsed() {
    $('[data-q-hint]').classList.add('used');
    $('[data-q-hint-text]').textContent = '已使用';
  }

  // 顯示題目並等待玩家選擇；回傳 { choice: 'A'~'D' }
  function askQuestion(q, { onHint, onLock, index = 1, total = 2 } = {}) {
    hideHint();
    $('[data-q-prog]').textContent = `第 ${index} / ${total} 題`;
    $('[data-q-diff]').textContent = q.difficulty ? `難度：${q.difficulty}` : '';
    $('[data-q-text]').textContent = q.text;
    const box = $('[data-q-opts]');
    box.replaceChildren();
    const hintBtn = $('[data-q-hint]');
    hintBtn.disabled = false;
    hintBtn.classList.remove('used');
    $('[data-q-hint-text]').textContent = '提示';
    setAnswering(true);
    hintBtn.onclick = () => { audio.playClick(); if (onHint) onHint(); };
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.classList.remove('enter'); void panel.offsetWidth; panel.classList.add('enter');

    return new Promise((resolve) => {
      let done = false;
      const buttons = q.options.map((opt, i) => {
        const b = node('button', 'opt');
        const key = node('span', 'opt-key', LETTERS[i]);
        key.append(node('sup', 'opt-num', String(i + 1)));   // 角落小字：1～4 快捷鍵提示
        b.append(key, node('span', 'opt-text', opt));
        b.addEventListener('click', () => choose(i));
        box.append(b);
        return b;
      });
      const onKey = (e) => {
        if (e.repeat) return;   // 長按數字鍵不會連續作答
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= 4) { choose(n - 1); return; }
        const li = LETTERS.indexOf(e.key.toUpperCase());   // A～D 也能作答
        if (e.key.length === 1 && li >= 0) choose(li);
      };
      function choose(i) {
        if (done) return;
        done = true;
        hintBtn.disabled = true;   // 選定答案的當下就關掉提示入口
        if (onLock) onLock();
        audio.playClick();
        buttons[i].classList.add('picked');
        buttons.forEach((b) => { b.disabled = true; });
        window.removeEventListener('keydown', onKey);
        pick = null;
        setTimeout(() => { panel.hidden = true; resolve({ choice: LETTERS[i] }); }, 320);
      }
      pick = (letter) => choose(LETTERS.indexOf(letter));
      window.addEventListener('keydown', onKey);
    });
  }

  // 顯示答對/答錯回饋；extra: { choice, reaction, gain }
  function showFeedback(correct, q, extra = {}) {
    const opt = (l) => `${l}. ${q.options[LETTERS.indexOf(l)]}`;
    fb.classList.toggle('ok', correct);
    fb.classList.toggle('bad', !correct);
    $('[data-fb-title]').textContent = correct ? `答對了！${extra.gain ? ' +' + extra.gain : ''}` : '差一點點';
    $('[data-fb-react]').textContent = extra.reaction || '';
    const who = extra.who;
    const whoEl = $('[data-fb-who]');
    $('[data-fb-guard]').style.setProperty('--who', who ? who.color : 'var(--cyan)');
    whoEl.innerHTML = who ? icon(who.icon, 1.05) : '';
    if (who) whoEl.append(document.createTextNode(who.name));
    whoEl.hidden = !who;
    const ans = $('[data-fb-answers]');
    ans.replaceChildren();
    if (!correct && extra.choice) ans.append(node('div', 'fb-mine', `你選了　${opt(extra.choice)}`));
    ans.append(node('div', 'fb-right', `正確答案　${opt(q.answer)}`));
    $('[data-fb-explain]').textContent = q.explain ? `解說：${q.explain}` : '';
    fb.hidden = false;
    fb.scrollTop = 0;
    fb.classList.remove('enter'); void fb.offsetWidth; fb.classList.add('enter');

    return new Promise((resolve) => {
      const btn = $('[data-fb-next]');
      const finish = () => {
        btn.removeEventListener('click', finish);
        window.removeEventListener('keydown', onKey);
        fb.hidden = true;
        setAnswering(false);
        audio.playClick();
        resolve();
      };
      const onKey = (e) => {
        if (e.repeat || e.target === $('[data-mute-btn]') || !['Enter', ' '].includes(e.key)) return;
        e.preventDefault();
        finish();
      };
      btn.addEventListener('click', finish);
      window.addEventListener('keydown', onKey);
      if (debugFlags.feedbackAuto) setTimeout(finish, 300);
    });
  }

  return { askQuestion, showFeedback, showHint, hideHint, markHintUsed, setAnswering, debugChoose: (letter) => pick && pick(letter) };
}
