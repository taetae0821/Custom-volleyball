import { createReadStream, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ApiError, type Api } from './api';
import type { DataGateway } from './gateway/types';

const MAX_BODY = 16 * 1024;
const PER_MINUTE = 120;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.wasm': 'application/wasm', '.json': 'application/json',
};
const COMPRESS = new Set(['.html', '.js', '.css', '.svg', '.glb', '.bin', '.wasm', '.json']);

export interface HttpOptions {
  gateway: DataGateway;
  origins: string[];
  api?: Api;
  /** 빌드한 클라이언트 폴더. 있으면 게임 서버가 웹 화면까지 제공한다 */
  clientDir?: string;
  health: () => object;
  log: (msg: string, err?: unknown) => void;
}

const json = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
};

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > MAX_BODY) throw new ApiError('invalid-argument', '요청이 너무 큽니다.');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); }
  catch { throw new ApiError('invalid-argument', '요청 형식이 올바르지 않습니다.'); }
}

function staticFiles(dir: string) {
  const root = normalize(dir);
  const zipped = new Map<string, Buffer>();
  const isFile = (p: string): boolean => statSync(p, { throwIfNoEntry: false })?.isFile() === true;
  return (req: IncomingMessage, res: ServerResponse, pathname: string): void => {
    let decoded: string;
    try { decoded = decodeURIComponent(pathname); } catch { res.writeHead(400).end(); return; }
    let file = join(root, decoded);
    if (decoded.includes('\0') || !file.startsWith(root + sep) || !isFile(file)) {
      // 확장자가 있는 주소는 없는 파일이고, 나머지는 화면 주소(/rooms/ABC)이므로 index.html 이 처리한다
      if (extname(decoded) !== '') { res.writeHead(404).end(); return; }
      file = join(root, 'index.html');
    }
    const ext = extname(file);
    res.setHeader('content-type', TYPES[ext] ?? 'application/octet-stream');
    res.setHeader('x-content-type-options', 'nosniff');
    // /assets 의 파일 이름에는 내용 해시가 있어 영원히 캐시해도 된다
    res.setHeader('cache-control', file.startsWith(join(root, 'assets') + sep) ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (COMPRESS.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      let body = zipped.get(file);
      if (!body) { body = gzipSync(readFileSync(file)); zipped.set(file, body); }
      res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': body.length, vary: 'accept-encoding' });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    res.writeHead(200);
    if (req.method === 'HEAD') res.end(); else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  };
}

/** 상태 확인, API(POST /api/<이름>), 웹 화면을 처리한다. */
export function createHttpHandler(o: HttpOptions): RequestListener {
  const files = o.clientDir ? staticFiles(o.clientDir) : null;
  let windowStart = 0;
  const counts = new Map<string, number>();
  const allow = (uid: string): boolean => {
    const now = Date.now();
    if (now - windowStart >= 60_000) { windowStart = now; counts.clear(); }
    const n = (counts.get(uid) ?? 0) + 1;
    counts.set(uid, n);
    return n <= PER_MINUTE;
  };

  const callApi = async (req: IncomingMessage, res: ServerResponse, name: string): Promise<void> => {
    const { origin } = req.headers;
    if (origin && (o.origins.includes('*') || o.origins.includes(origin))) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-max-age', '3600');
      res.setHeader('vary', 'origin');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    try {
      const handler = o.api && Object.hasOwn(o.api, name) ? o.api[name] : undefined;
      if (!handler || req.method !== 'POST') { json(res, 404, { error: { code: 'not-found', message: '존재하지 않는 기능입니다.' } }); return; }
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const uid = token ? await o.gateway.verifyUid(token).catch(() => null) : null;
      if (!uid) { json(res, 401, { error: { code: 'unauthenticated', message: '로그인이 필요합니다.' } }); return; }
      if (!allow(uid)) { json(res, 429, { error: { code: 'resource-exhausted', message: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' } }); return; }
      json(res, 200, { data: await handler(uid, await readJson(req)) });
    } catch (e) {
      if (e instanceof ApiError) { json(res, 400, { error: { code: e.code, message: e.message } }); return; }
      o.log(`api ${name} failed`, e);
      json(res, 500, { error: { code: 'internal', message: '서버 오류가 발생했습니다. 잠시 후 다시 시도하세요.' } });
    }
  };

  return (req, res) => {
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    // Cloud Run 은 z 로 끝나는 경로(/healthz)를 예약해 두어 컨테이너까지 전달하지 않는다
    if (pathname === '/health' || pathname === '/healthz') json(res, 200, o.health());
    else if (pathname.startsWith('/api/')) void callApi(req, res, pathname.slice(5));
    else if (files && (req.method === 'GET' || req.method === 'HEAD')) files(req, res, pathname);
    else res.writeHead(404).end();
  };
}
