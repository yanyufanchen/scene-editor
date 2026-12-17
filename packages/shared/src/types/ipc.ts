import type { EditorViewState, MaterialDefinition, SceneJSON } from './scene';

export {
  MATERIAL_MAP_SLOTS,
  MATERIAL_TYPES,
} from './scene';
export type {
  MaterialDefinition,
  MaterialMapSlot,
  MaterialType,
} from './scene';

export const IPC_CHANNELS = {
  projectList: 'project:list',
  projectCreate: 'project:create',
  projectOpen: 'project:open',
  projectSave: 'project:save',
  projectRemove: 'project:remove',
  projectReveal: 'project:reveal',
  projectExportJson: 'project:exportJson',
  assetList: 'asset:list',
  assetPick: 'asset:pick',
  assetImport: 'asset:import',
  assetUpdate: 'asset:update',
  assetThumbnail: 'asset:thumbnail',
  assetSaveMaterial: 'asset:saveMaterial',
  assetDelete: 'asset:delete',
  assetReveal: 'asset:reveal',
  assetFolderList: 'asset:folderList',
  assetFolderCreate: 'asset:folderCreate',
  assetFolderUpdate: 'asset:folderUpdate',
  assetFolderDelete: 'asset:folderDelete',
  previewOpen: 'preview:open',
  previewPackage: 'preview:package',
  previewStop: 'preview:stop',
  thumbnailSave: 'thumbnail:save',
  dialogOpen: 'dialog:open',
  dialogSave: 'dialog:save',
  logWrite: 'log:write',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export const ERROR_CODES = {
  UNKNOWN: 'E_UNKNOWN',
  NOT_IMPLEMENTED: 'E_NOT_IMPLEMENTED',
  VALIDATION: 'E_VALIDATION',
  NOT_FOUND: 'E_NOT_FOUND',
  IO: 'E_IO',
  PACKAGE: 'E_PACKAGE',
  CONFLICT: 'E_CONFLICT',
  LIMIT: 'E_LIMIT',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ErrorInfo {
  code: ErrorCode;
  message: string;
  detail?: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: ErrorInfo };

export interface ProjectStats {
  models: number;
  materials: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  desc: string;
  createdAt: string;
  updatedAt: string;
  cover?: string;
  stats: ProjectStats;
}

export interface ProjectCreateRequest {
  name: string;
}

export interface ProjectSaveRequest {
  id: string;
  json: SceneJSON;
  view: EditorViewState;
}

export interface ProjectOpenResult {
  summary: ProjectSummary;
  json: SceneJSON;
  view: EditorViewState | null;
}

export type AssetKind = 'model' | 'texture' | 'material' | 'other';

export interface AssetSummary {
  id: string;
  hash: string;
  name: string;
  kind: AssetKind;
  ext: string;
  size: number;
  createdAt: string;
  updatedAt?: string;
  uri: string;
  file?: string;
  thumbnail?: string;
  folderId?: string | null;
  material?: MaterialDefinition;
}

export interface AssetImportRequest {
  kind: 'model' | 'texture';
  name?: string;
  paths?: string[];
  folderId?: string | null;
}

export interface AssetUpdateRequest {
  id: string;
  name: string;
  folderId?: string | null;
  material?: MaterialDefinition;
}

export interface AssetThumbnailRequest {
  id: string;
  dataUrl: string;
}

export interface AssetPickRequest {
  kind: 'model' | 'texture';
  multiple?: boolean;
}

export interface AssetPickResult {
  path: string;
  name: string;
  ext: string;
  size: number;
}

export interface AssetImportResult {
  assets: AssetSummary[];
  skipped: { name: string; reason: string }[];
}

export interface MaterialSaveRequest {
  id?: string;
  name: string;
  definition: MaterialDefinition;
}

export interface AssetFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface AssetFolderCreateRequest {
  name: string;
  parentId?: string | null;
}

export interface AssetFolderUpdateRequest {
  id: string;
  name: string;
}

export interface PreviewOpenRequest {
  json: SceneJSON;
  view: EditorViewState | null;
}

export interface PreviewOpenResult {
  url: string;
  token: string;
}

export interface PreviewPackageRequest {
  json: SceneJSON;
  view: EditorViewState | null;
}

export interface PreviewPackageResult {
  path: string;
  bytes: number;
  files: number;
}

export interface ThumbnailSaveRequest {
  projectId: string;
  dataUrl: string;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface DialogOpenRequest {
  filters?: FileFilter[];
  multiple?: boolean;
  title?: string;
}

export interface DialogSaveRequest {
  defaultPath?: string;
  filters?: FileFilter[];
  title?: string;
}

export interface LogWriteRequest {
  level: 'info' | 'warn' | 'error';
  message: string;
  detail?: string;
}

export interface SceneApi {
  project: {
    list(): Promise<IpcResult<ProjectSummary[]>>;
    create(req: ProjectCreateRequest): Promise<IpcResult<ProjectSummary>>;
    open(id: string): Promise<IpcResult<ProjectOpenResult>>;
    save(req: ProjectSaveRequest): Promise<IpcResult<ProjectSummary>>;
    remove(id: string): Promise<IpcResult<void>>;
    reveal(id: string): Promise<IpcResult<void>>;
    exportJson(id: string): Promise<IpcResult<string | null>>;
  };
  asset: {
    list(): Promise<IpcResult<AssetSummary[]>>;
    pick(req: AssetPickRequest): Promise<IpcResult<AssetPickResult[]>>;
    importFiles(req?: AssetImportRequest): Promise<IpcResult<AssetImportResult>>;
    update(req: AssetUpdateRequest): Promise<IpcResult<AssetSummary>>;
    thumbnail(req: AssetThumbnailRequest): Promise<IpcResult<AssetSummary>>;
    saveMaterial(req: MaterialSaveRequest): Promise<IpcResult<AssetSummary>>;
    delete(id: string): Promise<IpcResult<void>>;
    reveal(id: string): Promise<IpcResult<void>>;
    folderList(): Promise<IpcResult<AssetFolder[]>>;
    folderCreate(req: AssetFolderCreateRequest): Promise<IpcResult<AssetFolder>>;
    folderUpdate(req: AssetFolderUpdateRequest): Promise<IpcResult<AssetFolder>>;
    folderDelete(id: string): Promise<IpcResult<void>>;
  };
  preview: {
    open(req: PreviewOpenRequest): Promise<IpcResult<PreviewOpenResult>>;
    package(req: PreviewPackageRequest): Promise<IpcResult<PreviewPackageResult>>;
    stop(): Promise<IpcResult<void>>;
  };
  thumbnail: {
    save(req: ThumbnailSaveRequest): Promise<IpcResult<string>>;
  };
  dialog: {
    open(req: DialogOpenRequest): Promise<IpcResult<string[] | null>>;
    save(req: DialogSaveRequest): Promise<IpcResult<string | null>>;
  };
  log: {
    write(req: LogWriteRequest): Promise<IpcResult<void>>;
  };
}

declare global {
  interface Window {
    sceneApi: SceneApi;
  }
}