import { net, protocol } from 'electron';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assetDir, assetPath, findAsset } from './store';

export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'asset',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ]);
}

export function registerAssetProtocol(): void {
  protocol.handle('asset', async (request) => {
    const url = new URL(request.url);
    const id = url.host;
    if (!id) {
      return new Response('资产不存在', { status: 404 });
    }
    const asset = await findAsset(id);
    if (!asset) {
      return new Response('资产不存在', { status: 404 });
    }
    const relative = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    const dir = resolve(assetDir(asset));
    let target = resolve(assetPath(asset));
    if (relative) {
      target = resolve(dir, relative);
      if (target !== dir && !target.startsWith(`${dir}\\`) && !target.startsWith(`${dir}/`)) {
        return new Response('非法路径', { status: 403 });
      }
    }
    return net.fetch(pathToFileURL(target).toString());
  });
}