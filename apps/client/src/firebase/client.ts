import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { collection as liteCollection, connectFirestoreEmulator as connectLiteEmulator, doc as liteDoc, getDoc as getLiteDoc, getDocs as getLiteDocs, getFirestore as getLite } from 'firebase/firestore/lite';
import type { LineupInput } from '@cv/shared';

const env = import.meta.env;
const projectId: string = env.VITE_FIREBASE_PROJECT_ID || (env.DEV ? 'demo-volleyball' : '');
/** 운영 빌드에 Firebase 설정이 없으면 온라인 기능을 막고 연습 경기만 제공한다. */
export const firebaseReady = projectId !== '';
export const usingEmulator = projectId.startsWith('demo-');
/** 게임 서버 주소. 운영에서 비워 두면 게임 서버가 이 페이지도 제공하는 것이므로 같은 주소를 쓴다 */
export const serverUrl: string = (env.VITE_GAME_SERVER_URL || (env.DEV ? `http://${window.location.hostname}:8787` : window.location.origin)).replace(/\/$/, '');

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || 'demo', projectId: projectId || 'unconfigured',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || undefined, storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || undefined, appId: env.VITE_FIREBASE_APP_ID || undefined,
});
export const auth = getAuth(app);
// 에뮬레이터는 재시작하면 데이터가 초기화되므로 영구 캐시를 쓰지 않는다
export const db = initializeFirestore(app, usingEmulator ? {} : { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
// 실시간 스트림을 거치지 않는 REST 읽기 전용 인스턴스
export const lite = getLite(app);
if (usingEmulator) {
  // 같은 공유기의 다른 컴퓨터에서 접속하면 (npm run dev:lan) 페이지를 연 주소에 에뮬레이터도 있다
  const host = window.location.hostname === 'localhost' ? '127.0.0.1' : window.location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectLiteEmulator(lite, host, 8080);
}

/** 실시간 구독과 별개로 서버의 현재 문서를 읽는다. 없으면 undefined */
export const readFresh = async (path: string): Promise<unknown> => (await getLiteDoc(liteDoc(lite, path))).data();
/** 바뀌지 않는 목록(카탈로그)을 한 번에 읽는다 */
export const readAll = async (path: string): Promise<unknown[]> => (await getLiteDocs(liteCollection(lite, path))).docs.map((d) => d.data());

let afterWrite: () => Promise<void> = async () => {};
/** 서버 쓰기가 끝난 뒤 실행할 동작 (세션 스토어가 프로필/라인업을 다시 읽는다) */
export const setAfterWrite = (fn: () => Promise<void>): void => { afterWrite = fn; };
const call = <I, O>(name: string) => async (data: I): Promise<O> => {
  const token = await auth.currentUser?.getIdToken();
  let res: Response;
  let body: { data?: O; error?: { code: string; message: string } };
  try {
    res = await fetch(`${serverUrl}/api/${name}`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify(data),
      signal: AbortSignal.timeout(20_000),
    });
    body = await res.json() as typeof body;
  } catch { throw new Error('서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.'); }
  if (!res.ok || body.error) throw new Error(body.error?.message ?? '서버 오류가 발생했습니다.');
  await afterWrite();
  return body.data as O;
};
export const api = {
  createProfile: call<{ displayName: string; gender: 'M' | 'F' }, { ok: true }>('createProfile'),
  updateProfile: call<{ displayName: string }, { ok: true }>('updateProfile'),
  claimDaily: call<Record<string, never>, { coins: number; balance: number }>('claimDaily'),
  signPlayer: call<{ cardId: string; requestId: string }, { cardId: string; balance: number }>('signPlayer'),
  scoutPlayer: call<{ packId: string; gender: 'M' | 'F'; requestId: string }, { cardId: string; duplicate: boolean; refund: number; balance: number }>('scoutPlayer'),
  saveLineup: call<LineupInput, { ok: true; warnings: string[] }>('saveLineup'),
  sendFriendRequest: call<{ friendCode: string }, { status: 'pending' | 'accepted' }>('sendFriendRequest'),
  respondFriend: call<{ friendshipId: string; accept: boolean }, { ok: true }>('respondFriend'),
};

/** crypto.randomUUID 는 HTTPS 와 localhost 에서만 있어, 같은 공유기에서 http 로 접속한 경우를 위해 직접 만든다 */
export const newRequestId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const MESSAGES: Record<string, string> = {
  'auth/invalid-email': '이메일 형식이 올바르지 않습니다.',
  'auth/email-already-in-use': '이미 가입된 이메일입니다. 로그인해 주세요.',
  'auth/weak-password': '비밀번호는 6자 이상이어야 합니다.',
  'auth/missing-password': '비밀번호를 입력하세요.',
  'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다.',
  'auth/user-not-found': '이메일 또는 비밀번호가 맞지 않습니다.',
  'auth/wrong-password': '이메일 또는 비밀번호가 맞지 않습니다.',
  'auth/too-many-requests': '시도가 너무 많습니다. 잠시 후 다시 시도하세요.',
  'auth/network-request-failed': '인증 서버에 연결할 수 없습니다.',
};
export function errorText(e: unknown): string {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : '';
  return MESSAGES[code] ?? (e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.');
}
