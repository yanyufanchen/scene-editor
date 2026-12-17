import { app, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  IPC_CHANNELS,
  type PreviewOpenRequest,
  type PreviewOpenResult,
  type PreviewPackageRequest,
  type PreviewPackageResult,
} from '@scene/shared';
import { buildPreviewPackage } from '../preview/build';
import { startPreviewServer, stopPreviewServer } from '../preview/server';
import { closePreviewWindow, openPreviewWindow } from '../preview/window';
import { handle, ok } from './util';

export function registerPreviewHandlers(): void {
  handle<PreviewOpenRequest, PreviewOpenResult>(IPC_CHANNELS.previewOpen, async (req) => {
    const outDir = join(app.getPath('temp'), 'scene-preview', randomUUID());
    await buildPreviewPackage(outDir, req.json);
    const token = randomUUID();
    const url = await startPreviewServer(outDir, token);
    openPreviewWindow(url, `${req.json.meta.name || '场景'} · 预览`);
    return ok({ url, token });
  });

  handle<PreviewPackageRequest, PreviewPackageResult>(IPC_CHANNELS.previewPackage, async (req) => {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const folder = `${req.json.meta.name || 'scene'}-${stamp}`;
    const outDir = join(app.getPath('userData'), 'exports', folder);
    const result = await buildPreviewPackage(outDir, req.json);
    shell.showItemInFolder(join(outDir, 'index.html'));
    return ok(result);
  });

  handle<void, void>(IPC_CHANNELS.previewStop, async () => {
    closePreviewWindow();
    await stopPreviewServer();
    return ok(undefined);
  });
}