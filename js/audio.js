// ============================================================
// audio.js — 音效與即時合成 BGM（WebAudio）
// 答對/答錯使用範例素材 wav；其餘（BGM、warp、腳步、點擊）程式合成。
// 第一次使用者手勢時呼叫 unlock()（iOS Safari 必須）。
// ============================================================
import { SOUND_FILES } from './config.js';

let ctx = null;          // AudioContext
let master = null;       // 總音量
let bgmGain = null;      // BGM 音量
let muted = false;
const buffers = {};      // 解碼後的 wav
let bgmTimer = null;
let bgmStep = 0;
let bgmMood = null;
let bgmNext = 0;         // 下一步 BGM 的排程時間

try { muted = localStorage.getItem('xh-muted') === '1'; } catch (e) { /* 隱私模式讀不到就用預設 */ }

// 各情境 BGM：和弦（Hz 陣列）、每步秒數、琶音密度、波形
const MOODS = {
  space:   { step: 0.5,  chords: [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]], arp: 0.5, wave: 'sine', vol: 0.5 },
  level:   { step: 0.32, chords: [[196, 246.9, 293.7], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]], arp: 0.85, wave: 'triangle', vol: 0.55 },
  victory: { step: 0.22, chords: [[261.6, 329.6, 392], [349.2, 440, 523.3], [392, 493.9, 587.3], [261.6, 329.6, 392]], arp: 1, wave: 'triangle', vol: 0.65 },
  defeat:  { step: 0.7,  chords: [[130.8, 155.6, 196], [116.5, 146.8, 174.6], [103.8, 130.8, 155.6], [98, 116.5, 146.8]], arp: 0.35, wave: 'sine', vol: 0.5 },
};

// 建立 AudioContext 並解碼音效檔；必須在使用者手勢中呼叫
function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);
    bgmGain = ctx.createGain();
    bgmGain.gain.value = 0.22;
    bgmGain.connect(master);
    Object.entries(SOUND_FILES).forEach(([k, url]) => loadBuffer(k, url));
  }
  resumeIfNeeded();
}

// iOS 還有 'interrupted' 狀態，所以用「不是 running」判斷；失敗就等下一次手勢再試
function resumeIfNeeded() {
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
}

// 分頁回到前景：重新啟動 AudioContext，並把 BGM 排程追到現在，避免一串過期音符同時爆出
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    resumeIfNeeded();
    if (ctx && bgmTimer) bgmNext = Math.max(bgmNext, ctx.currentTime + 0.1);
  });
}

// 載入並解碼 wav，失敗時退回 HTMLAudio
async function loadBuffer(key, url) {
  try {
    const res = await fetch(encodeURI(url));
    const data = await res.arrayBuffer();
    buffers[key] = await new Promise((ok, no) => ctx.decodeAudioData(data, ok, no));
  } catch (e) {
    console.error('音效載入失敗，改用 HTMLAudio：', key, e);
  }
}

// 播放 wav（優先 WebAudio，失敗用 HTMLAudio）
// 各音效檔的音量（1 = 原音量）；答錯音效原檔太刺耳，使用者要求調小
const FILE_VOLUME = { correct: 1, wrong: 0.3 };

function playFile(key) {
  if (muted) return;
  const vol = FILE_VOLUME[key] ?? 1;
  if (ctx && buffers[key]) {
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    g.gain.value = vol;
    src.buffer = buffers[key];
    src.connect(g);
    g.connect(master);
    src.start();
    return;
  }
  const a = new Audio(encodeURI(SOUND_FILES[key]));
  a.volume = vol;
  a.play().catch(() => {});
}

// 單音：頻率、起始時間、長度、波形、音量
function tone(freq, when, dur, type, vol, dest) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(vol, when + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  o.connect(g); g.connect(dest || master);
  o.start(when); o.stop(when + dur + 0.05);
}

// 一小段白噪音（腳步、warp 使用）
function noise(when, dur, vol, freqFrom, freqTo) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freqFrom, when);
  f.frequency.exponentialRampToValueAtTime(freqTo, when + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(when);
}

// 排程一步 BGM：每 8 步換一個和弦，墊音（pad）＋琶音
function scheduleStep(m, when) {
  const chord = m.chords[Math.floor(bgmStep / 8) % m.chords.length];
  if (bgmStep % 8 === 0) {
    chord.forEach((f) => tone(f / 2, when, m.step * 8.2, m.wave, 0.07 * m.vol, bgmGain));
  }
  if (Math.random() < m.arp) {
    const f = chord[bgmStep % chord.length] * (bgmStep % 4 === 3 ? 2 : 1);
    tone(f, when, m.step * 1.6, m.wave, 0.05 * m.vol, bgmGain);
  }
  bgmStep++;
}

// 開始 BGM；同情境重複呼叫不重啟
function startBgm(mood) {
  if (!ctx || bgmMood === mood) return;
  stopBgm();
  const m = MOODS[mood] || MOODS.space;
  bgmMood = mood;
  bgmStep = 0;
  bgmNext = ctx.currentTime + 0.1;
  bgmTimer = setInterval(() => {
    // 計時器被背景分頁節流後，排程時間可能落在過去：先追到現在，不補播過期的音
    if (bgmNext < ctx.currentTime) bgmNext = ctx.currentTime + 0.05;
    while (bgmNext < ctx.currentTime + 0.6) { scheduleStep(m, bgmNext); bgmNext += m.step; }
  }, 150);
}

function stopBgm() {
  if (bgmTimer) clearInterval(bgmTimer);
  bgmTimer = null;
  bgmMood = null;
}

function setMuted(v) {
  muted = !!v;
  if (master) master.gain.value = muted ? 0 : 0.9;
  try { localStorage.setItem('xh-muted', muted ? '1' : '0'); } catch (e) { /* 忽略 */ }
}

export const audio = {
  unlock,
  startBgm,
  stopBgm,
  setMuted,
  isMuted: () => muted,
  playCorrect: () => playFile('correct'),
  playWrong: () => playFile('wrong'),
  // 點擊：短促兩連音
  playClick() {
    resumeIfNeeded();   // 每次按鈕點擊都順便重試解鎖
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    tone(880, t, 0.08, 'square', 0.05);
    tone(1320, t + 0.05, 0.1, 'square', 0.04);
  },
  // 腳步：低頻短噪音
  playStep() {
    if (!ctx || muted) return;
    noise(ctx.currentTime, 0.07, 0.12, 700, 150);
  },
  // 跳進超空間：上升掃頻＋噪音
  playWarp() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(1400, t + 1.7);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 2);
    noise(t, 1.8, 0.2, 300, 6000);
  },
};
