// ============================================================
// guidePath.js — 傳送門啟動後，地面上一路發光的箭頭，從玩家指向傳送門
// 用單一 InstancedMesh（1 個 draw call），箭頭依序亮起像水流一樣往前跑。
// ============================================================
import * as THREE from 'three';

const COUNT = 8;          // 箭頭數量
const SPACING = 3.2;       // 箭頭間距（公尺）
const HIDE_NEAR = 3.0;     // 離傳送門這麼近就不再顯示
const LIFT = 0.25;         // 離地高度，避免被地面吃掉
const TILT = 0.7;          // 箭頭向後仰的角度，從低視角看過去才不會變成一條線
const ARROW_SCALE = 1.5;   // 箭頭大小
const FLOW_SPEED = 1.6;    // 亮點流動速度（箭頭/秒）

// 單個箭頭（尖端朝 -Z，平躺在地上）
function arrowGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0.55); s.lineTo(0.45, -0.1); s.lineTo(0.16, -0.1); s.lineTo(0.16, -0.45);
  s.lineTo(-0.16, -0.45); s.lineTo(-0.16, -0.1); s.lineTo(-0.45, -0.1); s.closePath();
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  return g;
}

export function createGuidePath(env) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff, side: THREE.DoubleSide, toneMapped: false, // 實色箭頭：淺色月面上疊加發光會被洗白，所以不用 additive
  });
  const mesh = new THREE.InstancedMesh(arrowGeometry(), mat, COUNT);
  mesh.frustumCulled = false;
  mesh.visible = false;
  group.add(mesh);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const bright = new THREE.Color(0xffc21f), dim = new THREE.Color(0xff7a00);
  const dir = new THREE.Vector3();
  dummy.rotation.order = 'YXZ';

  return {
    group,
    /** from：玩家位置；to：傳送門位置；active：是否顯示 */
    update(dt, t, from, to, active) {
      dir.set(to.x - from.x, 0, to.z - from.z);
      const dist = dir.length();
      mesh.visible = active && dist > HIDE_NEAR;
      if (!mesh.visible) return;
      dir.divideScalar(dist);
      dummy.rotation.set(TILT, Math.atan2(-dir.x, -dir.z), 0);
      for (let i = 0; i < COUNT; i++) {
        const d = SPACING * (i + 1.2);
        const along = Math.min(d, dist - HIDE_NEAR * 0.5);
        const x = from.x + dir.x * along, z = from.z + dir.z * along;
        dummy.position.set(x, env.heightAt(x, z) + LIFT, z);
        dummy.scale.setScalar(d > dist - HIDE_NEAR * 0.5 ? 0.001 : ARROW_SCALE);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        // 顏色沿路徑流動（橘 ↔ 金）
        const wave = 0.5 + 0.5 * Math.sin((i - t * FLOW_SPEED * 3) * 0.9);
        mesh.setColorAt(i, tint.copy(dim).lerp(bright, wave));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
