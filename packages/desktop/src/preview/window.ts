import { BrowserWindow } from 'electron';

let previewWindow: BrowserWindow | null = null;

export function openPreviewWindow(url: string, title: string): void {
  if (previewWindow && !previewWindow.isDestroyed()) {
    previewWindow.setTitle(title);
    void previewWindow.loadURL(url);
    previewWindow.focus();
    return;
  }

  previewWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    title,
    backgroundColor: '#101014',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  previewWindow.on('closed', () => {
    previewWindow = null;
  });

  void previewWindow.loadURL(url);
}

export function closePreviewWindow(): void {
  if (!previewWindow || previewWindow.isDestroyed()) {
    previewWindow = null;
    return;
  }
  previewWindow.destroy();
  previewWindow = null;
}