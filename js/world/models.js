// GLB 是可選外觀。即使載入器或某個檔案不可用，也讓其餘角色繼續載入。
// 角色模型（Blender 匯出，assets/models/<name>.glb）；缺檔時 getModel 回傳 null，自動退回程序版
const CHARACTER_NAMES = ['xiaohang', 'rocky', 'drred', 'queen', 'bipo',
  'g_sun', 'g_mercury', 'g_venus', 'g_jupiter', 'g_uranus', 'g_neptune'];
// 場景道具模型（由道具 agent 維護這一行）
const PROP_NAMES = ['p_sun_shield_wall', 'p_sun_telescope', 'p_mercury_solar_array', 'p_mercury_drill_rig', 'p_venus_rover', 'p_venus_heat_pod', 'p_earth_launch_tower', 'p_earth_observatory', 'p_earth_dish', 'p_mars_rover', 'p_mars_habitat', 'p_mars_arch', 'p_jupiter_balloon_tower', 'p_jupiter_storm_tower', 'p_saturn_ice_cluster', 'p_saturn_beacon', 'p_saturn_ring_rock', 'p_uranus_crystal_lamp', 'p_uranus_orrery', 'p_neptune_windvane', 'p_neptune_sail_tower'];
const MODEL_NAMES = [...CHARACTER_NAMES, ...PROP_NAMES];
const models = new Map();

export async function preloadModels() {
  try {
    // 舊版入口尚無 addons 映射時，改從同一份本機程式庫載入。
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
      .catch(() => import('../../lib/addons/loaders/GLTFLoader.js'));
    const loader = new GLTFLoader();
    await Promise.all(MODEL_NAMES.map(async (name) => {
      if (models.has(name)) return;
      try {
        const url = new URL(`../../assets/models/${name}.glb`, import.meta.url);
        const { scene } = await loader.loadAsync(url.href);
        models.set(name, scene);
      } catch {
        // 保留空缺，getModel 會回傳 null，呼叫端可直接改用程序版。
      }
    }));
  } catch {
    // 無法匯入 GLTFLoader 時，所有角色沿用程序版。
  }
}

function cloneMaterial(source) {
  const material = source.clone();
  for (const [key, value] of Object.entries(material)) {
    if (value?.isTexture) material[key] = value.clone();
  }
  return material;
}

export function getModel(name) {
  const source = models.get(name);
  if (!source) return null;

  // Object3D.clone 仍共用幾何、材質與貼圖。各場景持有自己的副本，
  // 讓 main.js 切換場景時能正常 dispose，且不會改動快取或其他實例。
  const group = source.clone();
  group.traverse((o) => {
    if (o.geometry) o.geometry = o.geometry.clone();
    if (o.material) o.material = Array.isArray(o.material)
      ? o.material.map(cloneMaterial) : cloneMaterial(o.material);
  });
  return group;
}
