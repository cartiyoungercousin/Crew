export const TRACK = `(() => {
  if (window.__gpu) return 'already';
  const scene = window.__office.scene.scene;
  let tex = null;
  scene.traverse((o) => { if (!tex && o.material) { const m = Array.isArray(o.material) ? o.material[0] : o.material; if (m && m.map) tex = m.map; } });
  let geo = null;
  scene.traverse((o) => { if (!geo && o.geometry) geo = o.geometry; });
  if (!tex || !geo) return 'no sample';
  const gpu = { textures: new Set(), geometries: new Set() };
  const dispatcher = Object.getPrototypeOf(Object.getPrototypeOf(tex));
  // textures and geometries share EventDispatcher.prototype: one hook files each into its own set by what it is
  const add = dispatcher.addEventListener, remove = dispatcher.removeEventListener;
  dispatcher.addEventListener = function (type, fn, ...rest) {
    if (type === 'dispose') { if (fn.name === 'onTextureDispose') gpu.textures.add(this); else if (fn.name === 'onGeometryDispose') gpu.geometries.add(this); }
    return add.call(this, type, fn, ...rest);
  };
  dispatcher.removeEventListener = function (type, fn, ...rest) {
    if (type === 'dispose') { if (fn.name === 'onTextureDispose') gpu.textures.delete(this); else if (fn.name === 'onGeometryDispose') gpu.geometries.delete(this); }
    return remove.call(this, type, fn, ...rest);
  };
  window.__gpu = gpu;
  return 'installed';
})()`;

export const ORPHANS = `(() => {
  const gpu = window.__gpu;
  const scene = window.__office.scene.scene;
  const liveT = new Set(), liveG = new Set();
  const addMat = (m) => { if (!m) return; for (const k of Object.keys(m)) { const v = m[k]; if (v && v.isTexture) liveT.add(v); } if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u && u.value && u.value.isTexture) liveT.add(u.value); };
  scene.traverse((o) => { if (o.geometry) liveG.add(o.geometry); const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(addMat); });
  if (scene.background && scene.background.isTexture) liveT.add(scene.background);
  if (scene.environment && scene.environment.isTexture) liveT.add(scene.environment);
  const describeT = (t) => ({ name: t.name || '', uuid: t.uuid.slice(0, 6), size: t.image ? [t.image.width, t.image.height] : null, kind: t.constructor.name, userData: Object.keys(t.userData || {}) });
  const describeG = (g) => ({ name: g.name || '', type: g.type, verts: g.attributes.position ? g.attributes.position.count : 0 });
  const t = [...gpu.textures].filter((x) => !liveT.has(x));
  const g = [...gpu.geometries].filter((x) => !liveG.has(x));
  const tally = (arr, key) => { const o = {}; for (const x of arr) { const k = key(x); o[k] = (o[k] || 0) + 1; } return o; };
  return JSON.stringify({ tracked: { textures: gpu.textures.size, geometries: gpu.geometries.size }, orphanTextures: t.length, orphanGeometries: g.length,
    texturesBy: tally(t.map(describeT), (d) => d.kind + ':' + (d.size ? d.size.join('x') : '-') + ':' + d.name),
    geometriesBy: tally(g.map(describeG), (d) => d.type + ':' + d.verts + ':' + d.name) });
})()`;
