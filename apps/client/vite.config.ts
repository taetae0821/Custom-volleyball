import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const envDir = fileURLToPath(new URL('../..', import.meta.url));

/** 실제 Firebase 프로젝트로 빌드할 때 빠졌거나 로컬을 가리키는 설정이 배포되지 않게 막는다. */
function checkProductionEnv(mode: string): void {
  const env = loadEnv(mode, envDir, 'VITE_');
  const projectId = env.VITE_FIREBASE_PROJECT_ID ?? '';
  if (projectId === '' || projectId.startsWith('demo-')) return;
  const missing = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_APP_ID'].filter((k) => !env[k]);
  if (missing.length > 0) throw new Error(`운영 빌드에 필요한 값이 없습니다: ${missing.join(', ')}`);
  // 비어 있으면 화면을 제공하는 게임 서버를 쓴다. 다른 주소라면 https 여야 한다 (https 페이지에서는 ws:// 연결을 브라우저가 차단한다)
  const server = env.VITE_GAME_SERVER_URL ?? '';
  if (server !== '' && !/^https:\/\/(?!localhost|127\.)/.test(server)) throw new Error('VITE_GAME_SERVER_URL 은 게임 서버의 https:// 주소여야 합니다.');
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') checkProductionEnv(mode);
  return {
    plugins: [react()],
    envDir,
    server: { port: 5173, strictPort: true },
    build: { target: 'es2022', chunkSizeWarningLimit: 2600 },
  };
});
