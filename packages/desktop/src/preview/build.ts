import { app } from 'electron';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import type { PreviewPackageResult, SceneJSON } from '@scene/shared';
import { assetPath, readAssetIndex } from '../assets/store';

const ASSET_URI_PREFIX = 'asset://';

function findExisting(candidates: string[]): string | null {
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function resolveSdkBundle(): string {
  const target = findExisting([
    join(process.cwd(), '../scene-sdk/dist/umd/view.umd.js'),
    join(__dirname, '../../../scene-sdk/dist/umd/view.umd.js'),
    join(app.getAppPath(), '../scene-sdk/dist/umd/view.umd.js'),
    join(process.resourcesPath, 'scene-sdk/view.umd.js'),
  ]);
  if (!target) throw new Error('未找到 SDK 构建产物，请先执行 pnpm build');
  return target;
}

function resolveTemplateDir(): string {
  const target = findExisting([
    join(process.cwd(), '../preview-template/dist'),
    join(__dirname, '../../../preview-template/dist'),
    join(app.getAppPath(), '../preview-template/dist'),
    join(process.resourcesPath, 'preview-template'),
  ]);
  if (!target) throw new Error('未找到 Web 预览模板目录');
  return target;
}

function collectAssetUris(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    if (value.startsWith(ASSET_URI_PREFIX)) out.add(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectAssetUris(item, out));
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((item) =>
      collectAssetUris(item, out),
    );
  }
}

function rewriteAssetUris<T>(value: T, map: Map<string, string>): T {
  if (typeof value === 'string') {
    return (map.get(value) ?? value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteAssetUris(item, map)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([key, item]) => {
      result[key] = rewriteAssetUris(item, map);
    });
    return result as unknown as T;
  }
  return value;
}

export async function buildPreviewPackage(
  outDir: string,
  json: SceneJSON,
): Promise<PreviewPackageResult> {
  await fs.mkdir(outDir, { recursive: true });

  let files = 0;
  let bytes = 0;

  const write = async (name: string, data: string | Uint8Array): Promise<void> => {
    const target = join(outDir, name);
    await fs.mkdir(dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    files += 1;
    bytes += typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
  };

  const index = await readAssetIndex();
  const used = new Set<string>();
  collectAssetUris(json, used);

  const uriMap = new Map<string, string>();
  for (const uri of used) {
    const asset = index.find((item) => item.uri === uri);
    if (!asset) continue;
    const source = assetPath(asset);
    if (!existsSync(source)) continue;
    const data = await fs.readFile(source);
    const relative = `./assets/${asset.id}${asset.ext}`;
    await write(`assets/${asset.id}${asset.ext}`, data);
    uriMap.set(uri, relative);
  }

  await write('scene.json', JSON.stringify(rewriteAssetUris(json, uriMap)));

  const sdk = resolveSdkBundle();
  await write('sdk/view.umd.js', await fs.readFile(sdk));

  const templateDir = resolveTemplateDir();
  await write('index.html', await fs.readFile(join(templateDir, 'index.html')));
  await write('main.js', await fs.readFile(join(templateDir, 'main.js')));

  return { path: outDir, bytes, files };
}