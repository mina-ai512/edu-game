// ============================================================
// ui-ending.js — 結局畫面：緊湊結算卡（總分、答對數、星等），解說可展開
// ============================================================
import { audio } from './audio.js';
import { icon } from './icons.js';
import { PASS_CORRECT } from './config.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const FULL_STARS = 3;

const TEMPLATE = `
<div class="ending" data-ending hidden>
  <div class="ending-card glass">
    <div class="medal" data-medal></div>
    <h2 class="ending-title" data-e-title></h2>
    <div class="ending-stars" data-e-stars></div>
    <p class="ending-gap" data-e-gap></p>
    <div class="ending-stats"><div><b data-e-score>0</b><small>總分</small></div><div><b data-e-correct>0</b><small data-e-total></small></div></div>
    <ul class="review" data-review hidden></ul>
    <div class="ending-btns">
      <button class="btn-ghost" data-toggle-review></button>
      <button class="btn-primary" data-replay>再玩一次</button>
    </div>
  </div>
</div>`;

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// 星等：全對 3 星、錯 1 題 2 星、剛好過關 1 星
export function starCount(correct, total) {
  if (correct >= total) return FULL_STARS;
  if (correct >= total - 1) return FULL_STARS - 1;
  return 1;
}

// 建立單題回顧列
function reviewItem(r, i) {
  const q = r.question;
  const li = node('li', r.correct ? 'rv ok' : 'rv bad');
  const mark = node('span', 'rv-mark');
  mark.innerHTML = icon(r.correct ? 'check' : 'cross', 1.1);
  li.append(mark);
  const body = node('div', 'rv-body');
  body.append(node('div', 'rv-q', `${i + 1}. ${q.text}`));
  const mine = r.choice ? q.options[LETTERS.indexOf(r.choice)] : '（未作答）';
  const right = q.options[LETTERS.indexOf(q.answer)];
  body.append(node('div', 'rv-a', r.correct ? `你的答案：${r.choice}. ${mine}` : `你的答案：${r.choice || '-'}. ${mine}　正解：${q.answer}. ${right}`));
  if (q.explain) body.append(node('div', 'rv-e', q.explain));
  li.append(body);
  return li;
}

export function createEnding(root) {
  root.insertAdjacentHTML('beforeend', TEMPLATE);
  const $ = (s) => root.querySelector(s);
  const wrap = $('[data-ending]');

  // data: { success, score, correct, total, review }
  // 成功：解說預設收合（按鈕展開全部）；失敗：預設展開答錯的題目（按鈕切換是否連答對的一起看）
  function showEnding(data, onReplay) {
    const { success } = data;
    wrap.classList.toggle('success', success);
    wrap.classList.toggle('fail', !success);
    $('[data-medal]').innerHTML = icon(success ? 'medal' : 'comet', 1);
    $('[data-e-title]').textContent = success ? '導航圖修復成功！' : '導航圖還沒修好，再挑戰一次！';
    const stars = $('[data-e-stars]');
    stars.hidden = !success;
    const n = starCount(data.correct, data.total);
    stars.innerHTML = Array.from({ length: FULL_STARS }, (_, i) => `<span class="${i < n ? 'on' : ''}">${icon('star', 1)}</span>`).join('');
    const gap = $('[data-e-gap]');
    const need = PASS_CORRECT - data.correct;
    gap.hidden = success;
    gap.textContent = success ? '' : `答對 ${PASS_CORRECT} 題就能修好導航圖，還差 ${need} 題！`;
    $('[data-e-score]').textContent = data.score;
    $('[data-e-correct]').textContent = data.correct;
    $('[data-e-total]').textContent = `答對（共 ${data.total} 題）`;

    const list = $('[data-review]');
    const toggle = $('[data-toggle-review]');
    let expanded = !success;   // 失敗：答錯的題目先展開
    let showAll = success;     // 成功展開時就是全部
    const render = () => {
      const items = data.review.map((r, i) => [r, i]).filter(([r]) => showAll || !r.correct);
      list.replaceChildren(...items.map(([r, i]) => reviewItem(r, i)));
      list.hidden = !expanded || items.length === 0;
      wrap.classList.toggle('open', !list.hidden);
      toggle.hidden = false;
      if (success) toggle.textContent = expanded ? '收起解說' : '查看每題解說';
      else toggle.textContent = showAll ? '只看答錯的題目' : '也看答對的題目';
    };
    toggle.onclick = () => {
      audio.playClick();
      if (success) expanded = !expanded; else showAll = !showAll;
      render();
    };
    render();

    wrap.hidden = false;
    wrap.classList.remove('enter'); void wrap.offsetWidth; wrap.classList.add('enter');
    const btn = $('[data-replay]');
    const go = () => { btn.removeEventListener('click', go); audio.playClick(); wrap.hidden = true; onReplay(); };
    btn.addEventListener('click', go);
  }

  return { showEnding, hideEnding: () => { wrap.hidden = true; } };
}
