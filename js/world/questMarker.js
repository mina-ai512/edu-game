// ============================================================
// questMarker.js — 任務指引的 3D 標記
//   · 守門人頭頂：旋轉的「？」＋光環，答完題就消失
//   · 傳送門上方：未啟動時顯示「未啟動」小字
// ============================================================
import * as THREE from 'three';
import { glowTexture } from './quality.js';

const MARKER_Y = 3.7;      // 標記離守門人腳底的高度
const FONT = '"Microsoft JhengHei", "Noto Sans TC", sans-serif';

// 畫一張透明底的文字貼圖
function textTexture(text, { size, color, weight = 800, w = 128, h = 128, shadow = color, stroke = null }) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.font = `${weight} ${size}px ${FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = shadow; g.shadowBlur = size * 0.25;
  if (stroke) { g.lineWidth = size * 0.12; g.lineJoin = 'round'; g.strokeStyle = stroke; g.strokeText(text, w / 2, h / 2 + size * 0.05); }
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + size * 0.05);
  g.fillText(text, w / 2, h / 2 + size * 0.05);   // 疊兩次讓光暈更實
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 守門人頭頂的標記；update 每幀呼叫，setVisible 控制顯示
export function createGuardianMarker(guardianPos) {
  const group = new THREE.Group();
  group.position.copy(guardianPos).add(new THREE.Vector3(0, MARKER_Y, 0));

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('questHalo', [[0, 'rgba(255,196,64,0.8)'], [0.45, 'rgba(255,170,50,0.3)'], [1, 'rgba(255,150,40,0)']]),
    transparent: true, depthWrite: false, fog: false,
  }));
  halo.scale.setScalar(5);

  // 「？」用 Sprite，永遠正對鏡頭；用左右搖擺與光環旋轉帶出動感
  const mark = new THREE.Sprite(new THREE.SpriteMaterial({
    map: textTexture('?', { size: 104, color: '#ffd24a', shadow: '#ff9d00', stroke: '#6b3a00' }), transparent: true, depthWrite: false, fog: false,
  }));
  mark.scale.setScalar(2.1);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.05, 0.045, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0xffb000, transparent: true, opacity: 0.95, depthWrite: false, fog: false })
  );
  ring.rotation.x = 1.15;   // 斜擺的光環，從任何角度都看得到
  ring.scale.setScalar(1.25);
  group.add(halo, mark, ring);

  return {
    group,
    setVisible(on) { group.visible = on; },
    update(dt, t) {
      if (!group.visible) return;
      group.position.y = guardianPos.y + MARKER_Y + Math.sin(t * 2.2) * 0.18;
      mark.material.rotation = Math.sin(t * 2.4) * 0.22;
      ring.rotation.z = t * 1.2;
      halo.material.opacity = 0.75 + Math.sin(t * 3.4) * 0.25;
    },
  };
}

// 傳送門上方的小字（未啟動時才顯示）
export function createPortalLabel(portalPos) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: textTexture('未啟動', { size: 62, color: '#dbe6f2', weight: 800, w: 256, h: 96, shadow: '#000000' }),
    transparent: true, depthWrite: false, fog: false,
  }));
  sprite.scale.set(3.8, 1.43, 1);
  sprite.position.copy(portalPos).add(new THREE.Vector3(0, 5.2, 0));
  return { sprite, setVisible(on) { sprite.visible = on; } };
}
