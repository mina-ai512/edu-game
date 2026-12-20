// ============================================================
// icons.js — 統一的行內 SVG 圖示（取代系統 emoji）
// 線條粗細與青色調跟 HUD 一致：stroke=currentColor、寬 1.8、圓角端點
// ============================================================

// 各圖示的 path（viewBox 24×24）
const PATHS = {
  medal: '<circle cx="12" cy="9" r="5.5"/><path d="M8.6 13.6 7 21l5-3 5 3-1.6-7.4"/><path d="m12 6.6.8 1.7 1.8.2-1.3 1.2.4 1.8-1.7-.9-1.7.9.4-1.8L9.4 8.5l1.8-.2z"/>',
  comet: '<circle cx="16.5" cy="7.5" r="3.6"/><path d="M13.8 10.2 4 20M11.5 7.2 3.5 8M16.6 12 15.6 20.5"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2.2h5.2c0-1 .4-1.7 1-2.2A6 6 0 0 0 12 3z"/>',
  speaker: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.4a8 8 0 0 1 0 11.2"/>',
  speakerOff: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="m16.5 9.5 5 5M21.5 9.5l-5 5"/>',
  captain: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  astro: '<circle cx="12" cy="12" r="8.5"/><rect x="6.5" y="9" width="11" height="6" rx="3"/>',
  bot: '<rect x="5" y="8" width="14" height="11" rx="3.5"/><path d="M12 8V4.5"/><circle cx="12" cy="3.6" r="1"/><circle cx="9.2" cy="13" r="1.1"/><circle cx="14.8" cy="13" r="1.1"/>',
  rock: '<path d="m4 17 3-8 5-3.5L18 9l2 7.5-4 3.5H8z"/><path d="m7 9 5 3.5L18 9M12 12.5V20"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9.5A1.8 1.8 0 0 0 6.6 21h10.8a1.8 1.8 0 0 0 1.6-2.5L14 9V3"/><path d="M7.5 15h9"/>',
  gem: '<path d="M6 4h12l3 5-9 11L3 9z"/><path d="M3 9h18M9 4 7 9l5 11 5-11-2-5"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  cross: '<path d="M6 6l12 12M18 6 6 18"/>',
  star: '<path d="m12 3.5 2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.5l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
};

// 取得 SVG 字串；size 單位為 em（跟隨文字大小）
export function icon(name, size = 1.1) {
  const body = PATHS[name] || '';
  return `<svg class="ico" viewBox="0 0 24 24" width="${size}em" height="${size}em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
