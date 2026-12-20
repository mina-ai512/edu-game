// ============================================================
// input.js — 鍵盤＋虛擬搖桿＋按鈕 → 統一輸入狀態
// move.x：右為正；move.y：前進為正（皆 -1～1）
// ============================================================

const STICK_RADIUS = 48;     // 搖桿旋鈕最大位移（px）
const DRAG_LOOK_SPEED = 0.006; // 拖曳轉鏡頭（弧度/px）
const KEY_LOOK_SPEED = 1.8;  // Q/E 轉鏡頭（弧度/秒）

export function createInput(root) {
  const keys = new Set();
  const move = { x: 0, y: 0 };
  let enabled = false; // 進入探索階段才接管移動鍵，選單與地圖各自處理操作。
  let jumpFlag = false;
  let hintFlag = false;
  let lookAcc = 0;
  const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  const lookDrag = { id: null, lastX: 0 };
  const disposers = [];

  // 小工具：加事件並記錄，供 dispose 移除
  const on = (target, type, fn, opt) => {
    target.addEventListener(type, fn, opt);
    disposers.push(() => target.removeEventListener(type, fn, opt));
  };

  // 鍵盤
  on(window, 'keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (k === 'h' && !e.repeat) hintFlag = true; // 作答時移動已停用，仍可叫提示。
    if (!enabled || e.target.closest?.('dialog, input, select, textarea')) return;
    if (k === ' ' && e.target.closest?.('button')) return;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    if (k === ' ') jumpFlag = true;
  });
  on(window, 'keyup', (e) => keys.delete(e.key.toLowerCase()));
  on(window, 'blur', resetMovement);

  // 虛擬搖桿
  const base = root.querySelector('[data-joy]');
  const knob = root.querySelector('[data-joy-knob]');
  const jumpBtn = root.querySelector('[data-jump]');

  function resetStick() {
    stick.id = null; stick.x = 0; stick.y = 0;
    if (knob) knob.style.transform = 'translate(-50%,-50%)';
  }
  // 切到對話、地圖或別的分頁時，放開上一個場景的方向、跳躍與鏡頭。
  function resetMovement() {
    keys.clear();
    move.x = move.y = lookAcc = 0;
    jumpFlag = hintFlag = false;
    lookDrag.id = null;
    resetStick();
    jumpBtn?.classList.remove('down');
  }
  function updateStick(e) {
    const dx = e.clientX - stick.ox;
    const dy = e.clientY - stick.oy;
    const len = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, len / STICK_RADIUS);
    stick.x = (dx / len) * k;
    stick.y = (dy / len) * k;
    knob.style.transform = `translate(calc(-50% + ${stick.x * STICK_RADIUS}px), calc(-50% + ${stick.y * STICK_RADIUS}px))`;
  }
  if (base && knob) {
    on(base, 'pointerdown', (e) => {
      if (!enabled || stick.id !== null) return;
      e.preventDefault();
      try { base.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件無法捕捉，忽略 */ }
      const r = base.getBoundingClientRect();
      stick.id = e.pointerId;
      stick.ox = r.left + r.width / 2;
      stick.oy = r.top + r.height / 2;
      updateStick(e);
    });
    on(base, 'pointermove', (e) => { if (e.pointerId === stick.id) updateStick(e); });
    ['pointerup', 'pointercancel'].forEach((t) => on(base, t, (e) => { if (e.pointerId === stick.id) resetStick(); }));
  }
  if (jumpBtn) {
    on(jumpBtn, 'pointerdown', (e) => { e.preventDefault(); if (enabled) jumpFlag = true; jumpBtn.classList.add('down'); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => on(jumpBtn, t, () => jumpBtn.classList.remove('down')));
  }

  // 拖曳畫布轉動鏡頭（滑鼠與觸控；只認 canvas 為目標，不影響 UI 按鈕）
  on(window, 'pointerdown', (e) => {
    if (!enabled || e.target.tagName !== 'CANVAS' || lookDrag.id !== null) return;
    lookDrag.id = e.pointerId; lookDrag.lastX = e.clientX;
  });
  on(window, 'pointermove', (e) => {
    if (e.pointerId !== lookDrag.id || !enabled) return;   // 輸入停用時不累積鏡頭旋轉
    lookAcc += (e.clientX - lookDrag.lastX) * DRAG_LOOK_SPEED;
    lookDrag.lastX = e.clientX;
  });
  ['pointerup', 'pointercancel'].forEach((t) => on(window, t, (e) => { if (e.pointerId === lookDrag.id) lookDrag.id = null; }));

  // 禁止手勢縮放與長按選單（iOS）
  ['gesturestart', 'contextmenu'].forEach((t) => on(document, t, (e) => e.preventDefault()));

  // 每次讀取時由鍵盤與搖桿合成 move
  function sync() {
    if (!enabled) { move.x = 0; move.y = 0; return; }
    let x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let y = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    x += stick.x;
    y += -stick.y;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    move.x = x; move.y = y;
  }

  return {
    move,
    // 每幀呼叫一次以更新 move
    sync,
    jumpPressed() { const v = jumpFlag; jumpFlag = false; return v; },
    // 提示鍵不受 enabled 影響（作答時也要能用）
    hintPressed() { const v = hintFlag; hintFlag = false; return v; },
    // 鏡頭旋轉量（弧度）：拖曳＋Q/E
    consumeLook(dt) {
      const v = lookAcc + ((keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0)) * KEY_LOOK_SPEED * dt;
      lookAcc = 0;
      return v;
    },
    // 清掉殘留的跳／提示旗標（換關、換題、重新啟用輸入時呼叫）
    clearFlags() { jumpFlag = false; hintFlag = false; lookAcc = 0; },
    setEnabled(v) {
      enabled = !!v;
      jumpFlag = false; hintFlag = false; lookAcc = 0;   // 不論開關都清掉舊旗標
      if (!enabled) resetMovement();
    },
    dispose() { disposers.forEach((d) => d()); },
  };
}
