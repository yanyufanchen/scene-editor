import {
  ERROR_CODES,
  createDefaultScene,
  createDefaultViewState,
  type ErrorCode,
  type IpcResult,
  type ProjectSummary,
  type SceneApi,
  type SceneJSON,
  type EditorViewState,
} from '@scene/shared';

const native = (globalThis as unknown as { sceneApi?: SceneApi }).sceneApi;
const STORAGE_KEY = 'scene-editor:project';

export const isDesktop = Boolean(native);

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail<T>(code: ErrorCode, message: string): IpcResult<T> {
  return { ok: false, error: { code, message } };
}

function summarize(json: SceneJSON): ProjectSummary {
  return {
    id: json.meta.id,
    name: json.meta.name,
    desc: json.meta.desc,
    createdAt: json.meta.createdAt,
    updatedAt: json.meta.updatedAt,
    cover: json.meta.cover,
    stats: {
      models: json.models.length,
      materials: json.materials.length,
    },
  };
}

function readStorage(): { json: SceneJSON; view?: unknown } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function createBrowserApi(): SceneApi {
  return {
    project: {
      async list() {
        const stored = readStorage();
        return ok(stored ? [summarize(stored.json)] : []);
      },
      async create(req) {
        const json = createDefaultScene(req.name, { withDemoContent: false });
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ json, view: createDefaultViewState(json) }),
        );
        return ok(summarize(json));
      },
      async open() {
        const stored = readStorage();
        if (!stored) return fail(ERROR_CODES.NOT_FOUND, '浏览器环境暂无本地工程');
        return ok({
          summary: summarize(stored.json),
          json: stored.json,
          view: (stored.view ?? null) as EditorViewState | null,
        });
      },
      async save(req) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ json: req.json, view: req.view }));
        return ok(summarize(req.json));
      },
      async remove() {
        localStorage.removeItem(STORAGE_KEY);
        return ok(undefined);
      },
      async reveal() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持定位文件');
      },
      async exportJson() {
        const stored = readStorage();
        if (!stored) return ok(null);
        const blob = new Blob([JSON.stringify(stored.json, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'scene.json';
        link.click();
        URL.revokeObjectURL(url);
        return ok('scene.json');
      },
    },
    asset: {
      async list() {
        return ok([]);
      },
      async pick() {
        return ok([]);
      },
      async importFiles() {
        return ok({ assets: [], skipped: [] });
      },
      async update() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持资产编辑');
      },
      async thumbnail() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持缩略图生成');
      },
      async saveMaterial() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持材质球编辑');
      },
      async delete() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持资产管理');
      },
      async reveal() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持资产管理');
      },
      async folderList() {
        return ok([]);
      },
      async folderCreate() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持文件夹管理');
      },
      async folderUpdate() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持文件夹管理');
      },
      async folderDelete() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持文件夹管理');
      },
    },
    preview: {
      async open() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境请使用桌面端预览');
      },
      async package() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持导出预览包');
      },
      async stop() {
        return ok(undefined);
      },
    },
    thumbnail: {
      async save() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持缩略图保存');
      },
    },
    dialog: {
      async open() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持系统对话框');
      },
      async save() {
        return fail(ERROR_CODES.NOT_IMPLEMENTED, '浏览器环境不支持系统对话框');
      },
    },
    log: {
      async write(req) {
        console[req.level](`[scene] ${req.message}`, req.detail ?? '');
        return ok(undefined);
      },
    },
  };
}

/**
 * IPC 载荷必须是可结构化克隆的纯数据。Pinia 里的场景状态是 Vue 响应式代理，
 * 直接交给 ipcRenderer.invoke 会抛 "An object could not be cloned."，
 * 所以在发给主进程之前统一做一次 JSON 深拷贝，把代理还原成普通对象。
 */
function plain<T>(payload: T): T {
  return payload === undefined ? payload : (JSON.parse(JSON.stringify(payload)) as T);
}

/** 包装桌面端原生 API：所有出站载荷先转成纯数据，再走 IPC。 */
function wrapNative(nativeApi: SceneApi): SceneApi {
  return {
    project: {
      list: () => nativeApi.project.list(),
      create: (req) => nativeApi.project.create(plain(req)),
      open: (id) => nativeApi.project.open(id),
      save: (req) => nativeApi.project.save(plain(req)),
      remove: (id) => nativeApi.project.remove(id),
      reveal: (id) => nativeApi.project.reveal(id),
      exportJson: (id) => nativeApi.project.exportJson(id),
    },
    asset: {
      list: () => nativeApi.asset.list(),
      pick: (req) => nativeApi.asset.pick(plain(req)),
      importFiles: (req) => nativeApi.asset.importFiles(plain(req)),
      update: (req) => nativeApi.asset.update(plain(req)),
      thumbnail: (req) => nativeApi.asset.thumbnail(plain(req)),
      saveMaterial: (req) => nativeApi.asset.saveMaterial(plain(req)),
      delete: (id) => nativeApi.asset.delete(id),
      reveal: (id) => nativeApi.asset.reveal(id),
      folderList: () => nativeApi.asset.folderList(),
      folderCreate: (req) => nativeApi.asset.folderCreate(plain(req)),
      folderUpdate: (req) => nativeApi.asset.folderUpdate(plain(req)),
      folderDelete: (id) => nativeApi.asset.folderDelete(id),
    },
    preview: {
      open: (req) => nativeApi.preview.open(plain(req)),
      package: (req) => nativeApi.preview.package(plain(req)),
      stop: () => nativeApi.preview.stop(),
    },
    thumbnail: {
      save: (req) => nativeApi.thumbnail.save(plain(req)),
    },
    dialog: {
      open: (req) => nativeApi.dialog.open(plain(req)),
      save: (req) => nativeApi.dialog.save(plain(req)),
    },
    log: {
      write: (req) => nativeApi.log.write(plain(req)),
    },
  };
}

export const api: SceneApi = native ? wrapNative(native) : createBrowserApi();

export function unwrap<T>(result: IpcResult<T>): T {
  if (result.ok) return result.data;
  throw new Error(result.error.message);
}