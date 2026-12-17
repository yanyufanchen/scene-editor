async function resolveAsset(uri) {
  if (!uri) return null;
  try {
    const response = await fetch(uri);
    if (!response.ok) return null;
    return await response.arrayBuffer();
  } catch {
    return null;
  }
}

async function boot() {
  const statusEl = document.getElementById('status');
  const statsEl = document.getElementById('stats');
  const titleEl = document.getElementById('title');

  try {
    const response = await fetch('./scene.json');
    if (!response.ok) throw new Error('无法读取 scene.json');
    const json = await response.json();

    const viewer = SceneSDK.createViewer({
      container: document.getElementById('scene'),
      json,
      quality: json.globalConfig?.renderer?.quality ?? 'high',
      assets: { resolve: resolveAsset },
    });

    viewer.on('render:stats', (stats) => {
      statsEl.textContent = `FPS ${stats.fps} · Draw ${stats.drawCalls} · Tri ${stats.triangles}`;
    });

    titleEl.textContent = json.meta?.name || '场景预览';
    statusEl.classList.add('is-hidden');
    window.sceneViewer = viewer;
  } catch (error) {
    statusEl.textContent = `加载失败：${error.message}`;
  }
}

boot();