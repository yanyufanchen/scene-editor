import { createServer, type Server } from 'node:http';
import { promises as fs } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'text/plain; charset=utf-8',
  '.fbx': 'application/octet-stream',
};

let server: Server | null = null;

function parseCookie(header: string): Record<string, string> {
  const result: Record<string, string> = {};
  header.split(';').forEach((part) => {
    const [key, value] = part.trim().split('=');
    if (key) result[key] = value ?? '';
  });
  return result;
}

export async function startPreviewServer(rootDir: string, token: string): Promise<string> {
  await stopPreviewServer();
  const root = resolve(rootDir);

  const instance = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const cookies = parseCookie(request.headers.cookie ?? '');
    const authorized =
      url.searchParams.get('token') === token || cookies.preview_token === token;

    if (!authorized) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('无效的预览令牌');
      return;
    }

    if (url.searchParams.get('token') === token) {
      response.setHeader('Set-Cookie', `preview_token=${token}; Path=/; SameSite=Strict`);
    }

    const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const target = normalize(join(root, relative));
    if (!target.startsWith(root + sep)) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('禁止访问');
      return;
    }

    try {
      const data = await fs.readFile(target);
      response.writeHead(200, {
        'Content-Type': MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(data);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('未找到资源');
    }
  });

  await new Promise<void>((done) => instance.listen(0, '127.0.0.1', done));
  server = instance;
  const address = instance.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}/index.html?token=${token}`;
}

export async function stopPreviewServer(): Promise<void> {
  const instance = server;
  server = null;
  if (!instance) return;
  await new Promise<void>((done) => instance.close(() => done()));
}