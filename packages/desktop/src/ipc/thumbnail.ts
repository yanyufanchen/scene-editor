import { app } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { IPC_CHANNELS, type ThumbnailSaveRequest } from '@scene/shared';
import { handle, ok } from './util';

export function registerThumbnailHandlers(): void {
  handle<ThumbnailSaveRequest, string>(IPC_CHANNELS.thumbnailSave, async (req) => {
    const dir = join(app.getPath('userData'), 'projects', req.projectId);
    await fs.mkdir(dir, { recursive: true });
    const base64 = req.dataUrl.replace(/^data:image\/\w+;base64,/, '');
    const target = join(dir, 'thumbnail.png');
    await fs.writeFile(target, Buffer.from(base64, 'base64'));
    return ok(target);
  });
}