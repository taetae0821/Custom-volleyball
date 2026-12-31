import { createApi } from './api';
import { FirebaseGateway } from './gateway/firebase';
import { startGameServer } from './server';

// 운영에서 설정이 빠지면 에뮬레이터 기본값으로 조용히 떠서 모든 로그인이 실패한다. 시작할 때 바로 알린다
if (process.env.NODE_ENV === 'production') {
  const missing = ['FIREBASE_PROJECT_ID', 'CLIENT_ORIGINS'].filter((k) => !process.env[k]);
  if (missing.length > 0) { console.error(`[game] 환경 변수가 필요합니다: ${missing.join(', ')}`); process.exit(1); }
}

const port = Number(process.env.PORT ?? 8787);
const projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-volleyball';
const origins = (process.env.CLIENT_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim());

// demo- 프로젝트는 에뮬레이터 전용이다. 실수로 운영 자격 증명을 찾지 않도록 기본 주소를 채운다.
if (projectId.startsWith('demo-')) {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
}

const gateway = new FirebaseGateway(projectId);
const server = await startGameServer(port, {
  gateway, origins, api: createApi(gateway.db), host: process.env.HOST || undefined, clientDir: process.env.CLIENT_DIR || undefined,
});
console.log(`[game] listening on :${port} (project ${projectId})`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void server.close().then(() => process.exit(0)); });
}
