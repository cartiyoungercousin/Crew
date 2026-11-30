// run in the office window (through scripts/e2e/rewards-live.mjs mode `alpha`).
(() => {
  const root = window.__office.scene.scene;
  const seen = new Map();
  const probeCanvas = document.createElement('canvas');
  const alphaOf = (map) => {
    const image = map.image;
    if (!image || !image.width || !image.height) return null;
    const w = Math.min(128, image.width);
    const h = Math.min(128, image.height);
    probeCanvas.width = w;
    probeCanvas.height = h;
    const g = probeCanvas.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, w, h);
    try {
      g.drawImage(image, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      let clear = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
      return clear / (w * h);
    } catch {
      return null;
    }
  };
  const pathOf = (o) => {
    const names = [];
    for (let n = o; n && n !== root; n = n.parent) names.unshift(n.name || n.type);
    return names.slice(-4).join('/');
  };
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline || !o.visible) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m || !m.map || m.transparent || m.alphaTest > 0 || m.isShaderMaterial) continue;
      if (seen.has(m.uuid)) {
        seen.get(m.uuid).count++;
        continue;
      }
      const clear = alphaOf(m.map);
      seen.set(m.uuid, { clear, path: pathOf(o), material: m.name || m.type, count: 1 });
    }
  });
  const bad = [...seen.values()].filter((r) => r.clear !== null && r.clear > 0.01);
  return JSON.stringify({
    materialsWithMaps: seen.size,
    offenders: bad.map((r) => ({
      path: r.path,
      material: r.material,
      clear: +r.clear.toFixed(3),
      meshes: r.count,
    })),
  });
})();
