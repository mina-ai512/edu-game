// ============================================================
// questions.js — 題庫讀取（CSV 解析）與抽題
// ============================================================

// 解析 CSV 文字 → 二維陣列。處理 BOM、雙引號、引號內逗號/換行、CRLF、空行。
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuote = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuote) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuote = false;
      else cell += ch;
    } else if (ch === '"') inQuote = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  // 忽略完全空白的行
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// 把表頭名稱對應到欄位索引（容錯：去空白與 BOM）
function headerIndex(header) {
  const map = {};
  header.forEach((h, i) => { map[h.replace(/^\uFEFF/, '').trim()] = i; });
  return map;
}

// 將一列資料轉成題目物件；缺必要欄位回傳 null
function rowToQuestion(r, idx, id) {
  const get = (name) => (idx[name] === undefined ? '' : (r[idx[name]] || '').trim());
  const options = ['選項A', '選項B', '選項C', '選項D'].map(get);
  const answer = get('答案').toUpperCase().charAt(0);
  if (!get('題目') || options.some((o) => !o) || !'ABCD'.includes(answer || '-')) return null;
  const g = parseInt(get('提問者'), 10);
  return {
    id,
    text: get('題目'),
    options,
    answer,
    hint: get('提示') || '再想想看，答案就在你學過的知識裡！',
    guardian: g >= 1 && g <= 9 ? g : null,
    difficulty: get('難度'),
    explain: get('解說'),
  };
}

// 讀取題庫；失敗時丟出含友善訊息的 Error
export async function loadQuestions(url) {
  let res;
  try {
    res = await fetch(url, { cache: 'no-cache' });
  } catch (e) {
    throw new Error('讀不到題庫檔案。請用 Live Server 或網頁伺服器開啟，不要直接雙擊 index.html。');
  }
  if (!res.ok) throw new Error(`題庫載入失敗（HTTP ${res.status}）：${url}`);
  const rows = parseCsv(await res.text());
  if (rows.length < 2) throw new Error('題庫是空的，請確認 questions.csv 內容。');
  const idx = headerIndex(rows[0]);
  if (idx['題目'] === undefined) throw new Error('題庫缺少「題目」欄位，請確認表頭。');
  const bank = rows.slice(1).map((r, i) => rowToQuestion(r, idx, i)).filter(Boolean);
  if (bank.length < 6) throw new Error('題庫有效題目不足 6 題，無法開始遊戲。');
  return bank;
}

// Fisher-Yates 洗牌（回傳新陣列，不改動原陣列）
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 為某位提問者抽 n 題。
// usedIds：歷史已用（跨局，用來讓重玩盡量換新題）；gameIds：本局已抽（同局絕對不重題）。
// 順序：①該提問者沒用過的題 → ②該提問者的舊題（清掉其歷史紀錄）→ ③整個題庫沒用過的題 → ④整個題庫其餘題。
// 不論走到哪一步，都永遠排除本局已抽的題。缺「提問者」欄則全題庫隨機。
export function drawForGuardian(bank, guardianId, n, usedIds, gameIds = new Set()) {
  const hasGuardian = bank.some((q) => q.guardian !== null);
  const pool = hasGuardian ? bank.filter((q) => q.guardian === guardianId) : bank;
  const picked = [];
  const taken = (q) => gameIds.has(q.id) || picked.some((p) => p.id === q.id);
  const take = (list) => {
    for (const q of shuffle(list)) {
      if (picked.length >= n) return;
      if (!taken(q)) picked.push(q);
    }
  };

  take(pool.filter((q) => !usedIds.has(q.id)));
  if (picked.length < n) {
    pool.forEach((q) => usedIds.delete(q.id));   // 該提問者的題用完了，重置其歷史紀錄
    take(pool);
  }
  if (picked.length < n) take(bank.filter((q) => !usedIds.has(q.id)));   // 該提問者題數不足：從全題庫補
  if (picked.length < n) take(bank);
  picked.forEach((q) => { usedIds.add(q.id); gameIds.add(q.id); });
  return picked;
}
