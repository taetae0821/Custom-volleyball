/**
 * 실제 Firebase 에 연결한 게임을 이 컴퓨터에서 켠다. Ctrl+C 로 종료
 *   npm run play             인터넷에 공개 (Cloudflare 임시 주소)
 *   npm run play -- --local  이 컴퓨터에서만
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { loadEnv } from 'vite';

const PORT = Number(process.env.PORT ?? 8787);
const local = process.argv.includes('--local');
const fail = (msg) => { console.error(`[play] ${msg}`); process.exit(1); };

const projectId = loadEnv('production', '.', 'VITE_').VITE_FIREBASE_PROJECT_ID;
if (!projectId) fail('.env.production.local 에 Firebase 설정값을 먼저 넣으세요.');

const cloudflared = existsSync('.tools/cloudflared') ? '.tools/cloudflared' : 'cloudflared';
if (!local && spawnSync(cloudflared, ['--version']).status !== 0) fail('cloudflared 가 없습니다. docs/DEPLOYMENT.md 의 설치 방법을 보거나 --local 로 실행하세요.');

const busy = await new Promise((res) => {
  const s = net.connect({ port: PORT, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); res(true); }).once('error', () => res(false));
});
if (busy) fail(`포트 ${PORT}를 이미 쓰고 있습니다. npm run dev 나 다른 npm run play 를 종료하세요.`);

console.log('[play] 게임을 준비하는 중...');
for (const w of ['@cv/server', '@cv/client']) {
  // 화면과 게임 서버가 같은 주소를 쓰므로 게임 서버 주소는 항상 비운다
  const b = spawnSync('npm', ['run', 'build', '-w', w], { encoding: 'utf8', env: { ...process.env, VITE_GAME_SERVER_URL: '' } });
  if (b.status !== 0) fail(`${w} 빌드 실패\n${b.stdout}${b.stderr}`);
}

const children = [];
let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  // 저장 중인 경기 결과를 서버가 마무리할 시간을 준다
  setTimeout(() => process.exit(code), 10_000).unref();
  Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode !== null ? null : new Promise((r) => c.once('exit', r))))).then(() => process.exit(code));
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
/** 터미널의 Ctrl+C 가 자식에게 직접 가지 않도록 분리하고 stop() 이 순서대로 끈다 */
const run = (name, cmd, args, opts) => {
  const c = spawn(cmd, args, { detached: true, ...opts });
  children.push(c);
  c.on('error', (e) => { console.error(`[play] ${name} 실행 실패: ${e.message}`); stop(1); });
  c.on('exit', (code) => { if (!stopping) { console.error(`[play] ${name} 종료 (code ${code})`); stop(1); } });
  return c;
};

const env = { ...process.env, NODE_ENV: 'production', FIREBASE_PROJECT_ID: projectId, PORT: String(PORT), HOST: '127.0.0.1', CLIENT_DIR: 'apps/client/dist', CLIENT_ORIGINS: `http://localhost:${PORT}` };
if (!projectId.startsWith('demo-')) { delete env.FIRESTORE_EMULATOR_HOST; delete env.FIREBASE_AUTH_EMULATOR_HOST; }
const server = run('게임 서버', process.execPath, ['apps/server/dist/main.js'], { stdio: ['ignore', 'inherit', 'inherit'], env });
for (let i = 0; ; i++) {
  if (stopping) break;
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break;
  if (i > 60) { console.error('[play] 게임 서버가 시작되지 않았습니다.'); stop(1); break; }
  await new Promise((r) => setTimeout(r, 250));
}
// 켜 두는 동안 맥이 잠들면 모두 끊기므로 막는다 (서버가 끝나면 함께 끝난다)
if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-w', String(server.pid)], { stdio: 'ignore' }).on('error', () => {});

if (!stopping) console.log(`\n[play] 이 컴퓨터에서 접속 → http://localhost:${PORT}`);
if (!stopping && !local) {
  const t = run('터널', cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  let shown = false;
  t.stderr.setEncoding('utf8').on('data', (d) => {
    if (shown) return;
    log += d;
    const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(log)?.[0];
    // 주소가 나온 뒤 실제로 연결되어야 접속할 수 있다
    if (url && log.includes('Registered tunnel connection')) { shown = true; console.log(`[play] 친구에게 보낼 주소 → ${url}\n[play] 이 창을 닫거나 Ctrl+C 를 누르면 게임이 종료됩니다.\n`); }
  });
  t.on('exit', () => { if (!shown) console.error(log.slice(-2000)); });
}
