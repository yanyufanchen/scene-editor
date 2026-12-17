import { app, BrowserWindow, Menu, shell } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { registerAssetProtocol, registerAssetScheme } from './assets/protocol';
import { registerProjectHandlers } from './ipc/project';
import { registerAssetHandlers } from './ipc/asset';
import { registerPreviewHandlers } from './ipc/preview';
import { registerThumbnailHandlers } from './ipc/thumbnail';
import { registerDialogHandlers } from './ipc/dialog';
import { registerLogHandlers } from './ipc/log';
import { stopPreviewServer } from './preview/server';
import { closePreviewWindow } from './preview/window';

registerAssetScheme();

let mainWindow: BrowserWindow | null = null;

function resolveEditorIndex(): string | null {
  const candidates: string[] = [];
  if (process.env.SCENE_EDITOR_INDEX) candidates.push(process.env.SCENE_EDITOR_INDEX);
  candidates.push(join(__dirname, '../../../editor/dist/index.html'));
  candidates.push(join(process.cwd(), '../editor/dist/index.html'));
  candidates.push(join(app.getAppPath(), '../editor/dist/index.html'));
  candidates.push(join(process.resourcesPath, 'editor/index.html'));
  return candidates.find((path) => existsSync(path)) ?? null;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    backgroundColor: '#101014',
    title: '场景搭建编辑器',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.SCENE_EDITOR_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
    return;
  }

  const index = resolveEditorIndex();
  if (!index) {
    const html = '<h1>未找到编辑器构建产物</h1><p>请先执行 pnpm build</p>';
    void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return;
  }
  void mainWindow.loadFile(index);
}

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  registerAssetProtocol();
  registerProjectHandlers();
  registerAssetHandlers();
  registerPreviewHandlers();
  registerThumbnailHandlers();
  registerDialogHandlers();
  registerLogHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  closePreviewWindow();
  void stopPreviewServer();
});