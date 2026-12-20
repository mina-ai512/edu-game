// ============================================================
// quality.js — 畫質分級與共用小工具（world 模組都會 import 這支）
// 只依賴 three core，不載入任何外部資源。
// ============================================================
import * as THREE from 'three';

// ---------- 裝置偵測：手機/低階裝置自動降級 ----------
const nav = typeof navigator !== 'undefined' ? navigator : { userAgent: '', hardwareConcurrency: 8 };
const isTouchDevice =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false;
const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '');
const weakCpu = (nav.hardwareConcurrency || 8) <= 4;
const lowEnd = isMobileUA || isTouchDevice || weakCpu;

// URL 參數 ?quality=low|high 可手動強制（方便測試）
let forced = null;
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'low' || q === 'high') forced = q;
}
const LOW = forced ? forced === 'low' : lowEnd;

/** 畫質設定：low=手機降級；pixelRatio=建議 renderer.setPixelRatio；shadows=是否開陰影；starCount=星星數 */
export const QUALITY = {
  low: LOW,
  pixelRatio: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, LOW ? 1.5 : 2),
  shadows: !LOW,
  starCount: LOW ? 1200 : 3200,
};

/** 給 main.js 的 renderer 建議值（照著設就能得到預期的色彩與光影） */
export const RENDERER_HINTS = {
  toneMapping: THREE.ACESFilmicToneMapping,
  toneMappingExposure: 1.05,
  outputColorSpace: THREE.SRGBColorSpace,
  shadowMapType: THREE.PCFSoftShadowMap,
  antialias: !LOW,
  cameraFar: 1500, // 星空球 380、星雲球 420、土星背景更遠，相機 far 至少 1000
};

// ---------- 可重現亂數（同一個 seed 產生同樣的地形/隨機散佈） ----------
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- JS 端 3D 值噪聲（畫 CanvasTexture 用，球面無接縫） ----------
function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const fade = (t) => t * t * (3 - 2 * t);
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), xf), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), xf), yf),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), xf), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), xf), yf),
    zf
  );
}
export function fbm3(x, y, z, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x * f, y * f, z * f);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- GLSL 共用噪聲（sun / 星雲 / 傳送門 shader 共用） ----------
export const GLSL_NOISE = /* glsl */ `
float hash31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm3d(vec3 p){
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
`;

/** 讓 ShaderMaterial 輸出和內建材質一致的 tone mapping 與 sRGB 轉換（放在 fragment 最後） */
export const GLSL_OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

// ---------- 共用貼圖（快取，避免重複建立） ----------
const textureCache = new Map();

/** 柔邊圓形光暈貼圖（Sprite / Points 通用）。stops: [[offset, cssColor], ...] */
export function glowTexture(key = 'white', stops = [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]) {
  const id = 'glow:' + key;
  if (textureCache.has(id)) return textureCache.get(id);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;   // 共用快取，場景釋放時不 dispose
  textureCache.set(id, tex);
  return tex;
}

/** 金色發光五角星貼圖（爆開粒子用）：柔光暈打底，實心亮星疊在上面 */
export function starTexture() {
  if (textureCache.has('star')) return textureCache.get('star');
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const halo = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  halo.addColorStop(0, 'rgba(255,255,255,0.9)');
  halo.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 128, 128);
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 52 : 22;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = 'rgba(255,255,255,1)';
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.shared = true;
  textureCache.set('star', tex);
  return tex;
}

// ---------- 共用材質快取（角色、岩石等重複顏色共用同一材質） ----------
const matCache = new Map();
export function toonMat(color, opts = {}) {
  const key = color + '|' + (opts.emissive || 0) + '|' + (opts.emissiveIntensity || 0) + '|' + (opts.roughness ?? 0.7) + '|' + (opts.metalness ?? 0) + '|' + (opts.noFlat ? 1 : 0);
  if (opts.unique !== true && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color,
    flatShading: !opts.noFlat,
    roughness: opts.roughness ?? 0.7,
    metalness: opts.metalness ?? 0,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
  });
  if (opts.unique !== true) matCache.set(key, m);
  return m;
}

/** 釋放一個物件樹底下的幾何與材質（共用快取的貼圖/材質不會被釋放） */
export function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
  });
}
