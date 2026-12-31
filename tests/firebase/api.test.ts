import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, collection, getDocs, getFirestore, query, where, type Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { getCatalog, SCOUT_PACKS, STARTING_COINS, type LineupDoc, type MatchDoc, type UserDoc, type UserPlayerDoc } from '@cv/shared';
import { createApi } from '../../apps/server/src/api';
import { FirebaseGateway } from '../../apps/server/src/gateway/firebase';
import { startGameServer, type RunningServer } from '../../apps/server/src/server';
import { seed } from '../../scripts/seed';

const projectId = 'demo-volleyball';
const apps: FirebaseApp[] = [];
let server: RunningServer;
const api = async <T>(token: string, name: string, data: unknown = {}): Promise<T> => {
  const res = await fetch(`http://127.0.0.1:${(server.http.address() as AddressInfo).port}/api/${name}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const body = await res.json() as { data: T; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return body.data;
};
interface User { uid: string; db: Firestore; token: string; call: <T>(name: string, data?: unknown) => Promise<T> }
async function newUser(profile = true): Promise<User> {
  const app = initializeApp({ projectId, apiKey: 'demo' }, randomUUID());
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const { user } = await signInAnonymously(auth);
  const token = await user.getIdToken();
  const call = <T>(name: string, data: unknown = {}) => api<T>(token, name, data);
  if (profile) await call('createProfile', { displayName: '테스트감독', gender: 'M' });
  return { uid: user.uid, db, token, call };
}
const me = async (u: User) => (await getDoc(doc(u.db, `users/${u.uid}`))).data() as UserDoc;
const cardsOf = async (u: User) => (await getDocs(query(collection(u.db, 'user_players'), where('uid', '==', u.uid)))).docs.map((d) => d.data() as UserPlayerDoc);
const lineup = async (u: User) => (await getDoc(doc(u.db, `lineups/${u.uid}_M`))).data() as LineupDoc;

beforeAll(async () => {
  await seed();
  const gateway = new FirebaseGateway(projectId);
  server = await startGameServer(0, { gateway, api: createApi(gateway.db), origins: ['*'], quiet: true });
});
afterAll(async () => { await server.close(); await Promise.all(apps.map((a) => deleteApp(a))); });

// 테스트마다 새 익명 유저를 만들므로 서로 독립적이다
describe.concurrent('게임 서버 API', () => {
  it('로그인하지 않았거나 토큰이 위조되면 거부한다', async ({ expect }) => {
    await expect(api('forged', 'createProfile', { displayName: '침입자', gender: 'M' })).rejects.toThrow('로그인이 필요');
  });

  it('프로필 생성은 한 번만 지급된다', async ({ expect }) => {
    const u = await newUser();
    await u.call('createProfile', { displayName: '다시시도', gender: 'M' });
    expect((await me(u)).coins).toBe(STARTING_COINS);
    expect(await cardsOf(u)).toHaveLength(18);
    expect((await lineup(u)).starters).toHaveLength(6);
    await expect((await newUser(false)).call('createProfile', { displayName: '<script>', gender: 'M' })).rejects.toThrow('감독 이름');
  });

  it('직접 영입: 차감과 지급이 원자적이고 같은 요청은 한 번만 처리된다', async ({ expect }) => {
    const u = await newUser();
    const have = new Set((await cardsOf(u)).map((c) => c.cardId));
    const card = getCatalog().cards.find((c) => !have.has(c.id) && c.price < 3000);
    if (!card) throw new Error('fixture');
    const requestId = randomUUID();
    await Promise.all([1, 2, 3].map(() => u.call('signPlayer', { cardId: card.id, requestId })));
    expect((await me(u)).coins).toBe(STARTING_COINS - card.price);
    expect((await cardsOf(u)).filter((c) => c.cardId === card.id)).toHaveLength(1);
    await expect(u.call('signPlayer', { cardId: card.id, requestId: randomUUID() })).rejects.toThrow('이미 보유');
  });

  it('잔액 부족과 동시 요청에서도 잔액이 음수가 되지 않는다', async ({ expect }) => {
    const u = await newUser();
    const rich = getCatalog().cards.reduce((a, b) => (b.price > a.price ? b : a));
    await expect(u.call('signPlayer', { cardId: rich.id, requestId: randomUUID() })).rejects.toThrow('부족');
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => u.call('scoutPlayer', { packId: 'premium', gender: 'M', requestId: randomUUID() })));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    expect(ok).toBeGreaterThanOrEqual(1);
    const { coins } = await me(u);
    expect(coins).toBeGreaterThanOrEqual(0);
    expect(coins).toBeGreaterThanOrEqual(STARTING_COINS - ok * SCOUT_PACKS.premium.price);
  });

  it('일일 보상은 하루 한 번', async ({ expect }) => {
    const u = await newUser();
    await u.call('claimDaily');
    await expect(u.call('claimDaily')).rejects.toThrow('이미');
  });

  it('규칙에 맞지 않거나 보유하지 않은 라인업은 저장되지 않는다', async ({ expect }) => {
    const u = await newUser();
    const l = await lineup(u);
    const input = { gender: 'M', name: '우리팀', starters: l.starters, libero: l.libero, bench: l.bench };
    await u.call('saveLineup', input);
    expect((await lineup(u)).name).toBe('우리팀');
    await expect(u.call('saveLineup', { ...input, starters: l.starters.slice(0, 5) })).rejects.toThrow('6명');
    await expect(u.call('saveLineup', { ...input, starters: [l.libero, ...l.starters.slice(1)], libero: null })).rejects.toThrow('리베로');
    const have = new Set((await cardsOf(u)).map((c) => c.cardId));
    const foreign = getCatalog().cards.find((c) => c.gender === 'M' && c.position === 'S' && !have.has(c.id));
    await expect(u.call('saveLineup', { ...input, starters: [foreign?.id, ...l.starters.slice(1)] })).rejects.toThrow('보유');
  });

  it('친구 요청/수락, 게임 서버 게이트웨이의 팀 로드와 멱등 보상', async ({ expect }) => {
    const [a, b] = await Promise.all([newUser(), newUser()]);
    const gw = new FirebaseGateway(projectId);
    const res = await a.call<{ status: string }>('sendFriendRequest', { friendCode: (await me(b)).friendCode });
    expect(res.status).toBe('pending');
    const friendshipId = [a.uid, b.uid].sort().join('_');
    await expect(a.call('respondFriend', { friendshipId, accept: true })).rejects.toThrow('상대가');
    expect(await gw.areFriends(a.uid, b.uid)).toBe(false);
    await b.call('respondFriend', { friendshipId, accept: true });
    expect(await gw.areFriends(a.uid, b.uid)).toBe(true);

    expect(await gw.verifyToken(a.token)).toEqual({ uid: a.uid, name: '테스트감독' });
    await expect(gw.verifyToken('garbage')).rejects.toThrow();
    const { team } = await gw.loadTeam(a.uid, 'M');
    expect(team.starters.map((p) => p.id)).toEqual((await lineup(a)).starters);

    const zero = { kills: 0, blocks: 0, aces: 0, digs: 0, errors: 0 };
    const match: MatchDoc = {
      id: randomUUID(), uids: [a.uid, b.uid], names: ['A', 'B'], gender: 'M', mode: 'pvp', setScores: [{ home: 15, away: 9 }], setsWon: [1, 0],
      winner: 0, reason: 'completed', stats: [zero, zero], startedAt: 1, endedAt: 2,
    };
    await gw.saveMatch(match, null);
    await gw.saveMatch(match, null);
    const [ua, ub] = [await me(a), await me(b)];
    expect([ua.coins, ua.wins, ub.coins, ub.losses]).toEqual([STARTING_COINS + 1200, 1, STARTING_COINS + 500, 1]);
    expect((await cardsOf(a)).filter((c) => c.xp === 60)).toHaveLength(7);
    expect((await getDoc(doc(a.db, `matches/${match.id}`))).exists()).toBe(true);
  });
});
