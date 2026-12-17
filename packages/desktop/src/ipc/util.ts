import { ipcMain } from 'electron';
import { ERROR_CODES, type ErrorCode, type IpcResult } from '@scene/shared';

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

export function fail<T>(code: ErrorCode, message: string, detail?: string): IpcResult<T> {
  return { ok: false, error: { code, message, detail } };
}

export function handle<Req = void, Res = void>(
  channel: string,
  fn: (req: Req) => Promise<IpcResult<Res>> | IpcResult<Res>,
): void {
  ipcMain.handle(channel, async (_event, req: Req) => {
    try {
      return await fn(req);
    } catch (error) {
      return fail<Res>(ERROR_CODES.UNKNOWN, (error as Error).message);
    }
  });
}