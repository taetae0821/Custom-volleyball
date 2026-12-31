import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, where } from 'firebase/firestore';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { STARTING_COINS, type Ack, type ClientToServer, type LineupDoc, type MatchDoc, type MatchEndPayload, type MatchStartPayload, type RoomView, type ServerToClient, type TransactionDoc, type UserDoc, type UserPlayerDoc } from '@cv/shared';
import { createApi } from '../../apps/server/src/api';
import { FirebaseGateway } from '../../apps/server/src/gateway/firebase';
import { startGameServer, type RunningServer } from '../../apps/server/src/server';
import { seed } from '../../scripts/seed';

const projectId = 'demo-volleyball';
const apps: FirebaseApp[] = [];
const sockets: Socket[] = [];
let server: RunningServer;
type Client = Socket<ServerToClient, ClientToServer>;
const call = <T>(fn: (ack: Ack<T>) => void): Promise<T> => new Promise((res, rej) => fn((r) => (r.ok ? res(r.data) : rej(new Error(r.error)))));
const once = <T>(c: Client, ev: keyof ServerToClient): Promise<T> => new Promise((r) => (c as unknown as Socket).once(ev, (v: T) => r(v)));
const connected = (c: Client): Promise<void> => new Promise((r, rej) => { c.once('connect', () => r()); c.once('connect_error', rej); });

async function player(name: string) {
  const app = initializeApp({ projectId, apiKey: 'demo' }, randomUUID());
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const { user } = await signInAnonymously(auth);
  const token = await user.getIdToken();
  const res = await fetch(`http://127.0.0.1:${(server.http.address() as AddressInfo).port}/api/createProfile`, {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ displayName: name, gender: 'M' }),
  });
  expect(res.status).toBe(200);
  const open = (): Client => {
    const c: Client = io(`http://127.0.0.1:${(server.http.address() as AddressInfo).port}`, { auth: { token }, transports: ['websocket'], forceNew: true });
    sockets.push(c);
    c.on('net:ping', (ack) => ack());
    return c;
  };
  return { uid: user.uid, db, open };
}

beforeAll(async () => {
  await seed();
  const gateway = new FirebaseGateway(projectId);
  server = await startGameServer(0, { gateway, api: createApi(gateway.db), origins: ['*'], quiet: true, speed: 60, graceMs: 20_000 });
});
afterAll(async () => { for (const s of sockets) s.disconnect(); await server.close(); await Promise.all(apps.map((a) => deleteApp(a))); });

it('코드 입장 → 경기 중 재접속 → 끝까지 진행 → 기록·보상·경험치가 Firestore 에 한 번씩 저장된다', async () => {
  const [a, b] = await Promise.all([player('홈감독'), player('원정감독')]);
  const [sa, sb] = [a.open(), b.open()];
  await Promise.all([connected(sa), connected(sb)]);
  const room = await call<RoomView>((k) => sa.emit('room:create', { name: '저장 검증', gender: 'M', format: 'quick', mode: 'pvp', isPrivate: true, aiLevel: 0.5 }, k));
  await call((k) => sb.emit('room:join', room.code, k));
  await call((k) => sb.emit('room:ready', true, k));
  const started = once<MatchStartPayload>(sb, 'game:start');
  const endA = once<MatchEndPayload>(sa, 'game:end');
  await call((k) => sa.emit('room:start', k));
  const { matchId } = await started;

  sb.disconnect();
  const sb2 = b.open();
  const endB = once<MatchEndPayload>(sb2, 'game:end');
  expect((await once<MatchStartPayload>(sb2, 'game:start')).matchId).toBe(matchId);

  const [ea, eb] = await Promise.all([endA, endB]);
  expect(ea).toMatchObject({ saved: true, match: { id: matchId, reason: 'completed', uids: [a.uid, b.uid] } });
  expect(eb.match).toEqual(ea.match);

  for (const [side, p] of [a, b].entries()) {
    const won = ea.match.winner === side;
    const coins = won ? 1200 : 500;
    expect((side === 0 ? ea : eb).reward).toEqual({ coins, xp: 60 });
    // 결과 화면이 아니라 각 사용자가 보안 규칙을 거쳐 읽은 저장값을 확인한다
    expect((await getDoc(doc(p.db, `matches/${matchId}`))).data() as MatchDoc).toEqual(ea.match);
    const user = (await getDoc(doc(p.db, `users/${p.uid}`))).data() as UserDoc;
    expect([user.coins, user.wins, user.losses]).toEqual([STARTING_COINS + coins, won ? 1 : 0, won ? 0 : 1]);
    const ledger = (await getDocs(query(collection(p.db, 'transactions'), where('uid', '==', p.uid)))).docs.map((d) => d.data() as TransactionDoc);
    expect(ledger.filter((t) => t.kind === 'match_reward').map((t) => [t.amount, t.balanceAfter])).toEqual([[coins, STARTING_COINS + coins]]);
    const lineup = (await getDoc(doc(p.db, `lineups/${p.uid}_M`))).data() as LineupDoc;
    const played = [...lineup.starters, ...(lineup.libero ? [lineup.libero] : [])].sort();
    const owned = (await getDocs(query(collection(p.db, 'user_players'), where('uid', '==', p.uid)))).docs.map((d) => d.data() as UserPlayerDoc);
    expect(owned.filter((c) => c.xp === 60).map((c) => c.cardId).sort()).toEqual(played);
  }
});
