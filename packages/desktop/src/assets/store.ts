import { app } from 'electron';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import type {
  AssetFolder,
  AssetKind,
  AssetSummary,
  MaterialDefinition,
} from '@scene/shared';

export type AssetDirectory = 'models' | 'textures' | 'materials';

export function assetsRoot(): string {
  return join(app.getPath('userData'), 'assets');
}

export function assetDirectory(kind: AssetKind): AssetDirectory {
  if (kind === 'model') return 'models';
  if (kind === 'texture') return 'textures';
  return 'materials';
}

export function assetDirFor(kind: AssetKind, id: string): string {
  return join(assetsRoot(), assetDirectory(kind), id);
}

export function assetDir(asset: AssetSummary): string {
  return assetDirFor(asset.kind, asset.id);
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned || 'asset';
}

export function assetPath(asset: AssetSummary): string {
  if (asset.file) return join(assetsRoot(), asset.file);
  const legacy = join(assetsRoot(), `${asset.id}${asset.ext}`);
  if (existsSync(legacy)) return legacy;
  return join(assetDir(asset), `${asset.id}${asset.ext}`);
}

export function indexPath(): string {
  return join(assetsRoot(), 'index.json');
}

export function foldersPath(): string {
  return join(assetsRoot(), 'folders.json');
}

export async function readAssetIndex(): Promise<AssetSummary[]> {
  try {
    const raw = await fs.readFile(indexPath(), 'utf8');
    return (JSON.parse(raw) as { assets: AssetSummary[] }).assets ?? [];
  } catch {
    return [];
  }
}

export async function writeAssetIndex(assets: AssetSummary[]): Promise<void> {
  await fs.mkdir(assetsRoot(), { recursive: true });
  await fs.writeFile(indexPath(), JSON.stringify({ assets }, null, 2), 'utf8');
}

export async function findAsset(id: string): Promise<AssetSummary | null> {
  return (await readAssetIndex()).find((item) => item.id === id) ?? null;
}

export async function readAssetFolders(): Promise<AssetFolder[]> {
  try {
    const raw = await fs.readFile(foldersPath(), 'utf8');
    return (JSON.parse(raw) as { folders: AssetFolder[] }).folders ?? [];
  } catch {
    return [];
  }
}

export async function writeAssetFolders(folders: AssetFolder[]): Promise<void> {
  await fs.mkdir(assetsRoot(), { recursive: true });
  await fs.writeFile(foldersPath(), JSON.stringify({ folders }, null, 2), 'utf8');
}

export async function writeMaterialDefinition(
  asset: AssetSummary,
  definition: MaterialDefinition,
): Promise<number> {
  const dir = assetDir(asset);
  await fs.mkdir(dir, { recursive: true });
  const content = JSON.stringify({ name: asset.name, ...definition }, null, 2);
  await fs.writeFile(join(dir, 'material.json'), content, 'utf8');
  return Buffer.byteLength(content);
}