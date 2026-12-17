import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type SceneApi } from '@scene/shared';

const invoke = <T>(channel: string, payload?: unknown): Promise<T> =>
  ipcRenderer.invoke(channel, payload) as Promise<T>;

const api: SceneApi = {
  project: {
    list: () => invoke(IPC_CHANNELS.projectList),
    create: (req) => invoke(IPC_CHANNELS.projectCreate, req),
    open: (id) => invoke(IPC_CHANNELS.projectOpen, id),
    save: (req) => invoke(IPC_CHANNELS.projectSave, req),
    remove: (id) => invoke(IPC_CHANNELS.projectRemove, id),
    reveal: (id) => invoke(IPC_CHANNELS.projectReveal, id),
    exportJson: (id) => invoke(IPC_CHANNELS.projectExportJson, id),
  },
  asset: {
    list: () => invoke(IPC_CHANNELS.assetList),
    pick: (req) => invoke(IPC_CHANNELS.assetPick, req),
    importFiles: (req) => invoke(IPC_CHANNELS.assetImport, req),
    update: (req) => invoke(IPC_CHANNELS.assetUpdate, req),
    thumbnail: (req) => invoke(IPC_CHANNELS.assetThumbnail, req),
    saveMaterial: (req) => invoke(IPC_CHANNELS.assetSaveMaterial, req),
    delete: (id) => invoke(IPC_CHANNELS.assetDelete, id),
    reveal: (id) => invoke(IPC_CHANNELS.assetReveal, id),
    folderList: () => invoke(IPC_CHANNELS.assetFolderList),
    folderCreate: (req) => invoke(IPC_CHANNELS.assetFolderCreate, req),
    folderUpdate: (req) => invoke(IPC_CHANNELS.assetFolderUpdate, req),
    folderDelete: (id) => invoke(IPC_CHANNELS.assetFolderDelete, id),
  },
  preview: {
    open: (req) => invoke(IPC_CHANNELS.previewOpen, req),
    package: (req) => invoke(IPC_CHANNELS.previewPackage, req),
    stop: () => invoke(IPC_CHANNELS.previewStop),
  },
  thumbnail: {
    save: (req) => invoke(IPC_CHANNELS.thumbnailSave, req),
  },
  dialog: {
    open: (req) => invoke(IPC_CHANNELS.dialogOpen, req),
    save: (req) => invoke(IPC_CHANNELS.dialogSave, req),
  },
  log: {
    write: (req) => invoke(IPC_CHANNELS.logWrite, req),
  },
};

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('sceneApi', api);
} else {
  (window as unknown as { sceneApi: SceneApi }).sceneApi = api;
}