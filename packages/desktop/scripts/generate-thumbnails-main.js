/**
 * Electron 主进程：离线生成资源库内置资源缩略图。
 *
 * 依赖 `@scene/editor` 的 `build:thumbnails` 产物（dist-thumbnails/index.html），
 * 在隐藏窗口中加载该页面并调用 window.__generateThumbnails()，把返回的
 * PNG dataURL 写入编辑器源码的 `src/assets/thumbnails/` 目录。
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const EDITOR_ROOT = path.resolve(__dirname, '../../editor');
const GENERATOR_HTML = path.join(EDITOR_ROOT, 'dist-thumbnails', 'thumbnails.html');
const OUT_DIR = path.join(EDITOR_ROOT, 'src', 'assets', 'thumbnails');

/** 与编辑器运行时 `builtinThumbnails.ts` 保持一致的 key 文件名归一化。 */
function sanitizeKey(key) {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function writeThumbnails(entries) {
  let count = 0;
  for (const [key, dataUrl] of Object.entries(entries)) {
    if (!dataUrl) continue;
    const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
    if (!match) {
      console.warn(`[thumbnails] 跳过非 PNG dataURL: ${key}`);
      continue;
    }
    const buffer = Buffer.from(match[1], 'base64');
    const file = path.join(OUT_DIR, `${sanitizeKey(key)}.png`);
    fs.writeFileSync(file, buffer);
    count += 1;
  }
  return count;
}

async function main() {
  app.commandLine.appendSwitch('enable-unsafe-webgpu');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');

  await app.whenReady();

  const win = new BrowserWindow({
    width: 256,
    height: 256,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.warn(`[thumbnails:page] ${message}`);
  });

  try {
    await win.loadFile(GENERATOR_HTML);
    // 留出首帧缓冲，等待 WebGPU / WebGL 初始化完成。
    await new Promise((resolve) => setTimeout(resolve, 600));

    const result = await win.webContents.executeJavaScript(
      'window.__generateThumbnails()',
      true,
    );
    if (!result || typeof result !== 'object') {
      throw new Error('缩略图生成未返回有效结果');
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const modelCount = writeThumbnails(result.models ?? {});
    const labelCount = writeThumbnails(result.labels ?? {});
    console.log(
      `[thumbnails] 生成完成：模型 ${modelCount} 个，标签 ${labelCount} 个 -> ${OUT_DIR}`,
    );
  } catch (error) {
    console.error('[thumbnails] 生成失败:', error);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
}

main();