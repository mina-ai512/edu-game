// ============================================================
// config.js — 遊戲常數（分數、距離門檻、顏色、關卡表）
// 角色台詞集中在 js/script.js，選單與地圖介面用語放在 UI_TEXT。
// ============================================================

// 計分與規則
export const PLANETS_PER_RUN = 3;
export const PASS_CORRECT = 4;
export const SCORE = {
  correct: 100,        // 答對基本分
  comboBonus: 50,      // 連續答對第 2 題起，每題額外加分
  hintPenalty: 30,     // 每題第一次叫提示扣分（最低 0）
  passCount: PASS_CORRECT,
  questionsPerGuardian: 2,
};

// 距離與移動（單位：場景公尺）
export const MOVE = {
  triggerDist: 3.2,    // 走近提問者多近會觸發出題
  portalDist: 1.6,     // 走進傳送門的判定距離
  walkSpeed: 5.2,      // 步行速度
  turnLerp: 12,        // 角色轉向平滑係數
  accel: 14,           // 移動加速平滑係數
};

// 鏡頭設定
export const CAMERA = {
  fov: 55,
  followDist: 10,      // 跟隨鏡頭距離（v2：往後拉，看得到背景）
  followHeight: 3.8,   // 跟隨鏡頭高度
  lookHeight: 2.0,     // 注視點高度（抬高讓地平線入鏡）
  followLerp: 5,       // 跟隨平滑係數
  talkLerp: 3.2,       // 切到對話鏡頭的平滑係數
  maxDt: 0.05,         // tab 切走時 dt 上限（避免爆衝）
  shakeDecay: 3.2,
};

// 顏色
export const COLORS = {
  cyan: '#5ef2e0',
  amber: '#ffc15e',
  mint: '#6dffb0',
  coral: '#ff5d73',
  violet: '#9b7bff',
  goldHex: 0xffd75e,
  greenHex: 0x6dffb0,
  redHex: 0xff5d73,
};

// questioner 對應 CSV 的提問者編號，場景與守門人一律用同一個英文 id。
export const LEVELS = [
  { id: 'sun', name: '太陽', questioner: 1, guardianName: '炎炎', archetype: 'sunStation',
    blurb: '太陽是離地球最近的恆星，從隔熱觀測站可以看見日珥。' },
  { id: 'mercury', name: '水星', questioner: 2, guardianName: '迅迅', archetype: 'surface',
    blurb: '水星離太陽最近，只要約 88 個地球日就能繞太陽一圈。' },
  { id: 'venus', name: '金星', questioner: 3, guardianName: '霧霧', archetype: 'surface',
    blurb: '金星的大氣困住熱量，讓它的地表比水星還熱。' },
  { id: 'earth', name: '地球', questioner: 4, guardianName: '岩岩', archetype: 'surface',
    blurb: '地球是太陽系中目前唯一已知有生命的星球，表面約七成是海洋。' },
  { id: 'mars', name: '火星', questioner: 5, guardianName: '紅沙博士', archetype: 'surface',
    blurb: '火星的沙土含有氧化鐵，看起來就像生了鏽一樣紅。' },
  { id: 'jupiter', name: '木星', questioner: 6, guardianName: '旋旋', archetype: 'cloudPlatform',
    blurb: '木星是最大的行星，雲帶間的大紅斑是一場巨大的風暴。' },
  { id: 'saturn', name: '土星', questioner: 7, guardianName: '環環女王', archetype: 'rings',
    blurb: '土星環由無數大小不一的冰塊和岩石碎片組成。' },
  { id: 'uranus', name: '天王星', questioner: 8, guardianName: '滾滾', archetype: 'cloudPlatform',
    blurb: '天王星的自轉軸傾斜得很厲害，就像側躺著轉動。' },
  { id: 'neptune', name: '海王星', questioner: 9, guardianName: '颯颯', archetype: 'cloudPlatform',
    blurb: '海王星離太陽最遠，雲層裡的強風比音速還快。' },
].map((level) => ({ ...level, guardian: level.id, bgm: 'level' }));

// 題庫路徑（可用 ?q=其他路徑 覆蓋，方便開發測試）
export const DEFAULT_QUESTIONS_URL = 'data/questions.csv';

// 音效檔（相對路徑）
export const SOUND_FILES = {
  correct: 'assets/範例素材/sounds/correct.wav',
  wrong: 'assets/範例素材/sounds/wrong.wav',
};

export const WARP_SECONDS = 1.8;

// 玩法集中在首頁，遊戲中只顯示操作所需的資訊。
export const UI_TEXT = {
  start: '開始遊戲',
  howToPlay: '玩法說明',
  instructions: [
    '點星球或下方的站名，選好後按「出發」。也可以用左右鍵選站，按 Enter 出發。',
    '用 WASD、方向鍵或搖桿走近「？」守門人。按空白鍵或「跳」跳躍，拖動畫面轉動視角。',
    `點一下或按 Enter 繼續對話。點選答案或按 1～4 作答。按 H 或提示鈕找嗶波，每題首次提示扣 ${SCORE.hintPenalty} 分。`,
    `每站答完 ${SCORE.questionsPerGuardian} 題就走進發光的傳送門。完成 ${PLANETS_PER_RUN} 個不同的站，累計答對至少 ${PASS_CORRECT} 題就能修好導航圖！`,
  ],
  map: {
    title: '選擇下一站',
    progress: (count) => `已完成 ${count}/${PLANETS_PER_RUN}`,
    depart: '出發',
    completed: '已完成',
    controls: '',   // v2：操作說明只放在「玩法說明」頁，地圖上不重複
    listLabel: '太陽系觀測站',
  },
  // 劇本尚未提供某一站的台詞時，仍能完成對話與作答。
  guardianFallback: {
    open: '歡迎來到觀測站！我準備了兩個問題。',
    right: ['答對了！'],
    wrong: ['差一點，再看一次解說吧。'],
    close: '兩題完成，傳送門已經亮起來了。',
  },
};
