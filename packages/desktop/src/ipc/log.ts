import { app } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { IPC_CHANNELS, type LogWriteRequest } from '@scene/shared';
import { handle, ok } from './util';

export function registerLogHandlers(): void {
  handle<LogWriteRequest, void>(IPC_CHANNELS.logWrite, async (req) => {
    const dir = join(app.getPath('userData'), 'logs');
    await fs.mkdir(dir, { recursive: true });
    const line = `[${new Date().toISOString()}] [${req.level}] ${req.message}${
      req.detail ? ` | ${req.detail}` : ''
    }\n`;
    await fs.appendFile(join(dir, 'app.log'), line, 'utf8');
    return ok(undefined);
  });
}