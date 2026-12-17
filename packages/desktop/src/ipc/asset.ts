import { dialog, shell } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import { basename, extname, join } from 'node:path';
import {
  ERROR_CODES,
  IPC_CHANNELS,
  type AssetFolder,
  type AssetFolderCreateRequest,
  type AssetFolderUpdateRequest,
  type AssetImportRequest,
  type AssetImportResult,
  type AssetPickRequest,
  type AssetPickResult,
  type AssetSummary,
  type AssetThumbnailRequest,
  type AssetUpdateRequest,
  type MaterialSaveRequest,
} from '@scene/shared';
import {
  assetDir,
  assetDirFor,
  assetDirectory,
  assetPath,
  readAssetFolders,
  readAssetIndex,
  safeFileName,
  writeAssetFolders,
  writeAssetIndex,
  writeMaterialDefinition,
} from '../assets/store';
import { fail, handle, ok } from './util';

const MODEL_EXTS = ['.glb', '.gltf', '.obj'];
const TEXTURE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.ktx2'];

function kindOf(ext: string): AssetSummary['kind'] {
  if (MODEL_EXTS.includes(ext)) return 'model';
  if (TEXTURE_EXTS.includes(ext)) return 'texture';
  return 'other';
}

function filtersFor(kind?: 'model' | 'texture'): Electron.FileFilter[] {
  if (kind === 'model') {
    return [{ name: '模型文件', extensions: MODEL_EXTS.map((ext) => ext.slice(1)) }];
  }
  if (kind === 'texture') {
    return [{ name: '贴图文件', extensions: TEXTURE_EXTS.map((ext) => ext.slice(1)) }];
  }
  return [
    {
      name: '模型与贴图',
      extensions: [...MODEL_EXTS, ...TEXTURE_EXTS].map((ext) => ext.slice(1)),
    },
  ];
}

export function registerAssetHandlers(): void {
  handle<void, AssetSummary[]>(IPC_CHANNELS.assetList, async () => ok(await readAssetIndex()));

  handle<void, AssetFolder[]>(IPC_CHANNELS.assetFolderList, async () =>
    ok(await readAssetFolders()),
  );

  handle<AssetFolderCreateRequest, AssetFolder>(IPC_CHANNELS.assetFolderCreate, async (req) => {
    const name = req.name?.trim();
    if (!name) return fail(ERROR_CODES.VALIDATION, '请输入文件夹名称');
    const folders = await readAssetFolders();
    if (folders.some((item) => item.name === name && item.parentId === (req.parentId ?? null))) {
      return fail(ERROR_CODES.CONFLICT, '同级已存在同名文件夹');
    }
    const folder: AssetFolder = {
      id: createHash('sha1')
        .update(`${name}|${req.parentId ?? ''}|${Date.now()}|${Math.random()}`)
        .digest('hex')
        .slice(0, 16),
      name,
      parentId: req.parentId ?? null,
      createdAt: new Date().toISOString(),
    };
    folders.push(folder);
    await writeAssetFolders(folders);
    return ok(folder);
  });

  handle<AssetFolderUpdateRequest, AssetFolder>(IPC_CHANNELS.assetFolderUpdate, async (req) => {
    const name = req.name?.trim();
    if (!name) return fail(ERROR_CODES.VALIDATION, '请输入文件夹名称');
    const folders = await readAssetFolders();
    const folder = folders.find((item) => item.id === req.id);
    if (!folder) return fail(ERROR_CODES.NOT_FOUND, '文件夹不存在');
    if (
      folders.some(
        (item) => item.id !== req.id && item.name === name && item.parentId === folder.parentId,
      )
    ) {
      return fail(ERROR_CODES.CONFLICT, '同级已存在同名文件夹');
    }
    folder.name = name;
    await writeAssetFolders(folders);
    return ok(folder);
  });

  handle<string, void>(IPC_CHANNELS.assetFolderDelete, async (id) => {
    const folders = await readAssetFolders();
    const target = folders.find((item) => item.id === id);
    if (!target) return fail(ERROR_CODES.NOT_FOUND, '文件夹不存在');

    const remaining = folders.filter((item) => item.id !== id);
    // 子文件夹提升到根目录
    for (const child of remaining) {
      if (child.parentId === id) child.parentId = null;
    }
    await writeAssetFolders(remaining);

    // 该文件夹下的资产移动到根目录
    const assets = await readAssetIndex();
    let changed = false;
    for (const asset of assets) {
      if (asset.folderId === id) {
        asset.folderId = null;
        changed = true;
      }
    }
    if (changed) await writeAssetIndex(assets);
    return ok(undefined);
  });

  handle<AssetPickRequest | undefined, AssetPickResult[]>(IPC_CHANNELS.assetPick, async (req) => {
    const kind = req?.kind;
    const multiple = req?.multiple !== false;
    const picked = await dialog.showOpenDialog({
      title: kind === 'model' ? '选择模型文件' : '选择贴图文件',
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: filtersFor(kind),
    });
    if (picked.canceled || picked.filePaths.length === 0) return ok([]);

    const files: AssetPickResult[] = [];
    for (const filePath of picked.filePaths) {
      const stat = await fs.stat(filePath);
      files.push({
        path: filePath,
        name: basename(filePath),
        ext: extname(filePath).toLowerCase(),
        size: stat.size,
      });
    }
    return ok(files);
  });

  handle<AssetImportRequest | undefined, AssetImportResult>(
    IPC_CHANNELS.assetImport,
    async (req) => {
      const kind = req?.kind;
      let filePaths = req?.paths ?? [];
      if (filePaths.length === 0) {
        const picked = await dialog.showOpenDialog({
          title: kind === 'model' ? '上传模型' : kind === 'texture' ? '上传贴图' : '导入资产',
          properties: ['openFile', 'multiSelections'],
          filters: filtersFor(kind),
        });
        if (picked.canceled || picked.filePaths.length === 0) {
          return ok({ assets: [], skipped: [] });
        }
        filePaths = picked.filePaths;
      }

      const customName = req?.name?.trim();
      const assets = await readAssetIndex();
      const added: AssetSummary[] = [];
      const skipped: { name: string; reason: string }[] = [];

      for (const filePath of filePaths) {
        const name = basename(filePath);
        const ext = extname(filePath).toLowerCase();
        const detected = kindOf(ext);
        if (detected === 'other' || (kind && detected !== kind)) {
          skipped.push({ name, reason: '文件类型与当前分类不匹配' });
          continue;
        }
        try {
          const data = await fs.readFile(filePath);
          const hash = createHash('sha1').update(data).digest('hex');
          const exists = assets.find((item) => item.hash === hash);
          if (exists) {
            skipped.push({ name, reason: '资产已存在' });
            continue;
          }
          const id = hash.slice(0, 16);
          const dir = assetDirFor(detected, id);
          const displayName =
            customName && filePaths.length === 1 ? customName : name.replace(ext, '');
          const fileName = safeFileName(displayName) + ext;
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(join(dir, fileName), data);
          const now = new Date().toISOString();
          const asset: AssetSummary = {
            id,
            hash,
            name: displayName,
            kind: detected,
            ext,
            size: data.byteLength,
            createdAt: now,
            updatedAt: now,
            uri: `asset://${id}`,
            file: `${assetDirectory(detected)}/${id}/${fileName}`,
            folderId: req?.folderId ?? null,
          };
          assets.push(asset);
          added.push(asset);
        } catch (error) {
          skipped.push({ name, reason: (error as Error).message });
        }
      }

      await writeAssetIndex(assets);
      return ok({ assets: added, skipped });
    },
  );

  handle<AssetUpdateRequest, AssetSummary>(IPC_CHANNELS.assetUpdate, async (req) => {
    const name = req.name?.trim();
    if (!name) return fail(ERROR_CODES.VALIDATION, '请输入名称');

    const assets = await readAssetIndex();
    const asset = assets.find((item) => item.id === req.id);
    if (!asset) return fail(ERROR_CODES.NOT_FOUND, '资产不存在');

    const now = new Date().toISOString();

    if (asset.kind === 'material') {
      const definition = req.material ?? asset.material;
      if (!definition?.type) return fail(ERROR_CODES.VALIDATION, '请选择材质类型');
      asset.name = name;
      asset.material = definition;
      asset.updatedAt = now;
      asset.file = `${assetDirectory(asset.kind)}/${asset.id}/material.json`;
      asset.size = await writeMaterialDefinition(asset, definition);
      await writeAssetIndex(assets);
      return ok(asset);
    }

    const dir = assetDir(asset);
    const currentPath = assetPath(asset);
    const fileName = safeFileName(name) + asset.ext;
    const nextPath = join(dir, fileName);

    if (currentPath !== nextPath) {
      await fs.mkdir(dir, { recursive: true });
      if (existsSync(currentPath)) {
        await fs.rename(currentPath, nextPath);
      }
    }

    asset.name = name;
    if (req.folderId !== undefined) {
      asset.folderId = req.folderId;
    }
    asset.updatedAt = now;
    asset.file = `${assetDirectory(asset.kind)}/${asset.id}/${fileName}`;
    await writeAssetIndex(assets);
    return ok(asset);
  });

  handle<AssetThumbnailRequest, AssetSummary>(IPC_CHANNELS.assetThumbnail, async (req) => {
    if (!req.dataUrl?.startsWith('data:image/')) {
      return fail(ERROR_CODES.VALIDATION, '缩略图数据无效');
    }
    const assets = await readAssetIndex();
    const asset = assets.find((item) => item.id === req.id);
    if (!asset) return fail(ERROR_CODES.NOT_FOUND, '资产不存在');

    const base64 = req.dataUrl.replace(/^data:image\/\w+;base64,/, '');
    const dir = assetDir(asset);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(join(dir, 'thumbnail.png'), Buffer.from(base64, 'base64'));

    asset.thumbnail = 'thumbnail.png';
    await writeAssetIndex(assets);
    return ok(asset);
  });

  handle<MaterialSaveRequest, AssetSummary>(IPC_CHANNELS.assetSaveMaterial, async (req) => {
    const name = req.name.trim();
    if (!name) return fail(ERROR_CODES.VALIDATION, '请输入材质名称');
    if (!req.definition?.type) return fail(ERROR_CODES.VALIDATION, '请选择材质类型');

    const assets = await readAssetIndex();
    const now = new Date().toISOString();
    let asset: AssetSummary | undefined;

    if (req.id) {
      asset = assets.find((item) => item.id === req.id && item.kind === 'material');
      if (!asset) return fail(ERROR_CODES.NOT_FOUND, '材质不存在');
      asset.name = name;
      asset.material = req.definition;
      asset.updatedAt = now;
    } else {
      const seed = `${name}|${JSON.stringify(req.definition)}|${now}|${Math.random()}`;
      const id = createHash('sha1').update(seed).digest('hex').slice(0, 16);
      asset = {
        id,
        hash: id,
        name,
        kind: 'material',
        ext: '.json',
        size: 0,
        createdAt: now,
        updatedAt: now,
        uri: `asset://${id}`,
        file: `materials/${id}/material.json`,
        material: req.definition,
      };
      assets.push(asset);
    }

    asset.file = `materials/${asset.id}/material.json`;
    asset.size = await writeMaterialDefinition(asset, req.definition);
    await writeAssetIndex(assets);
    return ok(asset);
  });

  handle<string, void>(IPC_CHANNELS.assetDelete, async (id) => {
    const assets = await readAssetIndex();
    const target = assets.find((item) => item.id === id);
    if (!target) return fail(ERROR_CODES.NOT_FOUND, '资产不存在');
    await fs.rm(assetDir(target), { recursive: true, force: true });
    await fs.rm(assetPath(target), { force: true });
    await writeAssetIndex(assets.filter((item) => item.id !== id));
    return ok(undefined);
  });

  handle<string, void>(IPC_CHANNELS.assetReveal, async (id) => {
    const target = (await readAssetIndex()).find((item) => item.id === id);
    if (!target) return fail(ERROR_CODES.NOT_FOUND, '资产不存在');
    shell.showItemInFolder(assetPath(target));
    return ok(undefined);
  });
}