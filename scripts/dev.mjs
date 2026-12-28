/** 에뮬레이터 → 시드 → 게임 서버 + 클라이언트를 순서대로 띄운다. Ctrl+C 로 모두 종료 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { networkInterfaces } from 'node:os';

const children = [];
let stopping = false;
const run = (name, cmd, args) => {
  const c = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], env: process.env });
  children.push(c);
  c.on('exit', (code) => { if (!stopping) { console.error(`[dev] ${name} 종료 (code ${code})`); stop(1); } });
  return c;
};
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGINT');
  setTimeout(() => process.exit(code), 4000);
  Promise.all(children.map((c) => (c.exitCode !== null ? null : new Promise((r) => c.once('exit', r))))).then(() => process.exit(code));
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

const isOpen = (port) => new Promise((res) => {
  const s = net.connect({ port, host: 'localhost', autoSelectFamily: true });
  s.once('connect', () => { s.destroy(); res(true); });
  s.once('error', () => res(false));
});
const waitFor = async (port, label) => {
  for (let i = 0; i < 240; i++) { if (await isOpen(port)) return; await new Promise((r) => setTimeout(r, 250)); }
  throw new Error(`${label}(포트 ${port})가 시작되지 않았습니다.`);
};
/** 함수 포트는 함수 정의보다 먼저 열리므로, 실제 함수가 CORS 사전 요청에 응답할 때까지 기다린다. */
const waitForFunctions = async () => {
  const url = 'http://127.0.0.1:5001/demo-volleyball/asia-northeast3/createProfile';
  for (let i = 0; i < 240; i++) {
    const ok = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST' } }).then((r) => r.status === 204, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Cloud Functions 가 로드되지 않았습니다.');
};
const bin = (n) => `node_modules/.bin/${n}`;

const busy = [];
for (const p of [5173, 8787, 8080, 9099, 5001, 9199]) if (await isOpen(p)) busy.push(p);
if (busy.length) { console.error(`[dev] 이미 사용 중인 포트가 있습니다: ${busy.join(', ')}. 해당 프로그램을 종료한 뒤 다시 실행하세요.`); process.exit(1); }

if (spawnSync('npm', ['run', 'build:functions'], { stdio: 'inherit' }).status !== 0) process.exit(1);
const data = '.emulator-data';
// --lan: 같은 공유기의 다른 컴퓨터가 접속할 수 있게 모든 주소에서 받는다. 에뮬레이터는 인증 없이 열리므로 믿을 수 있는 네트워크에서만 쓴다
const lan = process.argv.includes('--lan');
let config = 'firebase.json';
if (lan) {
  const c = JSON.parse(readFileSync(config, 'utf8'));
  for (const e of Object.values(c.emulators)) if (typeof e === 'object') e.host = '0.0.0.0';
  config = '.firebase-lan.json';
  writeFileSync(config, JSON.stringify(c));
  process.env.CLIENT_ORIGINS = '*';
}
run('emulators', bin('firebase'), ['emulators:start', '--config', config, '--project', 'demo-volleyball', '--only', 'auth,firestore,functions,storage', `--export-on-exit=${data}`, ...(existsSync(data) ? [`--import=${data}`] : [])]);
try {
  await Promise.all([waitFor(8080, 'Firestore'), waitFor(9099, 'Auth'), waitFor(5001, 'Functions')]);
  if (spawnSync(bin('tsx'), ['scripts/seed.ts'], { stdio: 'inherit' }).status !== 0) throw new Error('시드에 실패했습니다.');
  run('server', 'npm', ['run', 'dev:server']);
  run('client', 'npm', ['run', 'dev', '-w', '@cv/client', ...(lan ? ['--', '--host'] : [])]);
  await Promise.all([waitFor(5173, '클라이언트'), waitFor(8787, '게임 서버'), waitForFunctions()]);
  console.log('\n[dev] 준비 완료 → http://localhost:5173  (에뮬레이터 UI: http://localhost:4000)\n');
  if (lan) for (const i of Object.values(networkInterfaces()).flat()) if (i.family === 'IPv4' && !i.internal) console.log(`[dev] 다른 컴퓨터에서 접속 → http://${i.address}:5173`);
} catch (e) { console.error(`[dev] ${e.message}`); stop(1); }
