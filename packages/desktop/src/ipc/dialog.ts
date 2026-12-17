import { dialog } from 'electron';
import {
  IPC_CHANNELS,
  type DialogOpenRequest,
  type DialogSaveRequest,
} from '@scene/shared';
import { handle, ok } from './util';

export function registerDialogHandlers(): void {
  handle<DialogOpenRequest, string[] | null>(IPC_CHANNELS.dialogOpen, async (req) => {
    const result = await dialog.showOpenDialog({
      title: req?.title,
      filters: req?.filters,
      properties: req?.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    });
    return ok(result.canceled ? null : result.filePaths);
  });

  handle<DialogSaveRequest, string | null>(IPC_CHANNELS.dialogSave, async (req) => {
    const result = await dialog.showSaveDialog({
      title: req?.title,
      defaultPath: req?.defaultPath,
      filters: req?.filters,
    });
    return ok(result.canceled ? null : result.filePath ?? null);
  });
}