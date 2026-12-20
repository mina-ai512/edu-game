// 太陽系選站。3D 星球、鍵盤和按鈕共用同一個選取狀態。
import * as THREE from 'three';
import { LEVELS, UI_TEXT } from '../config.js';
import { createSolarSystem } from '../world/solarSystem.js';
import { addSpaceBackdrop } from './common.js';

const COLORS = {
  sun: '#ffc15e', mercury: '#b8b0a8', venus: '#efbb75', earth: '#70b6ff',
  mars: '#ef8056', jupiter: '#d9a066', saturn: '#ffe0a0', uranus: '#8fe6e8', neptune: '#7896ff',
};

function createPanel(completed) {
  const text = UI_TEXT.map;
  const panel = document.createElement('section');
  panel.className = 'map-screen';
  panel.dataset.map = '';
  panel.innerHTML = `
    <header class="map-head"><h2></h2><span class="map-progress"></span></header>
    <div class="map-viewport" aria-hidden="true"><span class="map-reticle"></span></div>
    <div class="map-dock">
      <div class="map-card glass">
        <div aria-live="polite" aria-atomic="true"><h3></h3><p></p></div>
        <button type="button" class="btn-primary" data-depart></button>
      </div>
      <div class="map-list" role="group"></div>
      <p class="map-controls"></p>
    </div>`;
  const find = (s) => panel.querySelector(s);
  find('h2').textContent = text.title;
  find('.map-progress').textContent = text.progress(completed.size);
  find('[data-depart]').textContent = text.depart;
  find('.map-controls').textContent = text.controls;
  const list = find('.map-list');
  list.setAttribute('aria-label', text.listLabel);
  const buttons = LEVELS.map(({ id, name }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-planet';
    button.style.setProperty('--planet', COLORS[id]);
    button.dataset.planetId = id;
    button.disabled = completed.has(id);
    button.textContent = button.disabled ? `✓ ${name}` : name;
    if (button.disabled) button.setAttribute('aria-label', `${name}，${text.completed}`);
    list.append(button);
    return button;
  });
  document.getElementById('ui').append(panel);
  return {
    panel, buttons, viewport: find('.map-viewport'), reticle: find('.map-reticle'),
    depart: find('[data-depart]'), name: find('h3'), blurb: find('.map-card p'),
  };
}

// 依地圖實際空間改變俯角及取景中心，橫向手機的資訊卡可放在側邊。
function frameMap(camera, canvas, viewport) {
  const frame = canvas.getBoundingClientRect();
  const box = viewport.getBoundingClientRect();
  const width = Math.max(1, box.width), height = Math.max(1, box.height);
  const distance = 205;
  const tilt = THREE.MathUtils.clamp(height / width, 0.32, 0.94);
  // 最外圈軌道半徑 41.5，留出行星半徑、近端透視和準星的空間。
  const scale = Math.min(width / 96, height / (100 * tilt));
  camera.position.set(0, distance * tilt, distance * Math.sqrt(1 - tilt * tilt));
  camera.lookAt(0, 0, 0);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(frame.height / (2 * distance * scale)));
  const x = box.left - frame.left, y = box.top - frame.top;
  const lift = 8 * tilt * Math.sqrt(1 - tilt * tilt) * scale;
  camera.setViewOffset(frame.width, frame.height,
    (frame.width - width) / 2 - x, (frame.height - height) / 2 - y + lift,
    frame.width, frame.height);
  camera.updateMatrixWorld();
  return { frame, x, y, focalLength: distance * scale };
}

export function runMap(ctx, completed) {
  const { camera, ui, audio } = ctx;
  const canvas = ctx.renderer.domElement;
  ui.showHUD(false);
  ui.setTouchControlsVisible(false);
  ctx.input.setEnabled(false);
  audio.startBgm('space');
  const scene = new THREE.Scene();
  const parts = addSpaceBackdrop(scene);
  const solar = createSolarSystem();
  scene.add(solar.group);
  const view = createPanel(completed);
  const available = LEVELS.filter((level) => !completed.has(level.id));
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const geometry = new THREE.SphereGeometry(1, 20, 12);
  const material = new THREE.MeshBasicMaterial({ visible: false });
  const targets = LEVELS.map((level) => {
    const body = level.id === 'sun' ? solar.sun : solar.planets[level.id];
    const radius = body.getObjectByProperty('isMesh', true).geometry.parameters.radius;
    // 只放大選星畫面的小行星，公轉軌道和關卡內的比例不變。
    if (level.id !== 'sun') body.scale.setScalar(Math.max(1.35, 1.25 / radius));
    const hit = new THREE.Mesh(geometry, material);
    scene.add(hit);
    hit.userData = { level, body, radius: radius * body.scale.x, screen: new THREE.Vector3() };
    return hit;
  });

  let selected = available[0];
  function select(level) {
    if (completed.has(level.id)) return;
    selected = level;
    view.name.textContent = level.name;
    view.blurb.textContent = level.blurb;
    view.buttons.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.planetId === level.id)));
  }
  select(selected);
  let layout;
  function resize() { layout = frameMap(camera, canvas, view.viewport); }
  const observer = new ResizeObserver(resize);
  observer.observe(view.viewport);
  observer.observe(canvas);
  resize();

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  ctx.setStage(scene, (dt, t) => {
    solar.update(reduced ? 0 : dt * 0.24, reduced ? 0 : t);
    parts.forEach((p) => p.update(dt, t, camera));
    const { frame, x, y, focalLength } = layout;
    for (const hit of targets) {
      const { level, body, radius, screen } = hit.userData;
      body.getWorldPosition(hit.position);
      screen.copy(hit.position).applyMatrix4(camera.matrixWorldInverse);
      const pxPerUnit = focalLength / -screen.z;
      // 至少 48 CSS px 的點擊直徑，觸控區跟著公轉位置和相機深度移動。
      hit.scale.setScalar(Math.max(radius * 1.35, 24 / pxPerUnit));
      screen.applyMatrix4(camera.projectionMatrix);
      screen.x = (1 + screen.x) * frame.width / 2;
      screen.y = (1 - screen.y) * frame.height / 2;
      if (level === selected) {
        const ring = view.reticle.style;
        ring.left = `${screen.x - x}px`;
        ring.top = `${screen.y - y}px`;
        ring.width = ring.height = `${Math.max(32, 2 * radius * pxPerUnit + 16)}px`;
      }
    }
  });

  return new Promise((resolve) => {
    const events = new AbortController();
    const options = { signal: events.signal };
    let timer;
    function depart() {
      clearTimeout(timer);
      events.abort();
      observer.disconnect();
      view.panel.remove();
      camera.clearViewOffset();
      audio.playClick();
      resolve(selected);
    }
    view.depart.addEventListener('click', depart, options);
    view.buttons.forEach((button, i) => {
      button.addEventListener('click', () => { select(LEVELS[i]); audio.playClick(); }, options);
    });
    canvas.addEventListener('click', (event) => {
      const { frame } = layout;
      const x = event.clientX - frame.left, y = event.clientY - frame.top;
      pointer.set(x / frame.width * 2 - 1, 1 - y / frame.height * 2);
      raycaster.setFromCamera(pointer, camera);
      // 觸控球相交時，以點到的螢幕中心距離判斷，避免大星球攔截小星球。
      let nearest = Infinity, choice;
      for (const { object } of raycaster.intersectObjects(targets, false)) {
        const { screen, level } = object.userData;
        const d = Math.hypot(screen.x - x, screen.y - y);
        if (d < nearest) { nearest = d; choice = level; }
      }
      if (choice && !completed.has(choice.id)) { select(choice); audio.playClick(); }
    }, options);
    window.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (step) {
        event.preventDefault();
        select(available[(available.indexOf(selected) + step + available.length) % available.length]);
        view.buttons[LEVELS.indexOf(selected)].focus({ preventScroll: true });
      } else if (event.key === 'Enter' && !event.repeat) {
        // Tab 移到音量鍵或尚未選取的按鈕時，保留按鈕原生的 Enter 行為。
        if (event.target instanceof HTMLButtonElement && event.target !== view.buttons[LEVELS.indexOf(selected)]) return;
        event.preventDefault();
        depart();
      }
    }, options);
    if (ctx.debug.auto) timer = setTimeout(depart, 300);
  });
}
