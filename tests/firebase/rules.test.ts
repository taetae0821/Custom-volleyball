import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { ref, uploadString } from 'firebase/storage';
import { afterAll, beforeAll, describe, it } from 'vitest';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules',
    firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') },
    storage: { host: '127.0.0.1', port: 9199, rules: readFileSync('storage.rules', 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/alice'), { uid: 'alice', coins: 100 });
    await setDoc(doc(db, 'user_players/alice_c1'), { uid: 'alice', cardId: 'c1' });
    await setDoc(doc(db, 'lineups/alice_M'), { uid: 'alice', gender: 'M' });
    await setDoc(doc(db, 'transactions/alice_t1'), { uid: 'alice', amount: 1 });
    await setDoc(doc(db, 'matches/m1'), { uids: ['alice', 'bob'] });
    await setDoc(doc(db, 'friendships/alice_bob'), { uids: ['alice', 'bob'], status: 'pending' });
    await setDoc(doc(db, 'friend_codes/ABCDEFGH'), { uid: 'alice' });
    await setDoc(doc(db, 'player_cards/c1'), { id: 'c1' });
  });
});
afterAll(() => env.cleanup());
const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe('Firestore 보안 규칙', () => {
  it('본인 데이터는 읽을 수 있다', async () => {
    const db = as('alice');
    for (const p of ['users/alice', 'user_players/alice_c1', 'lineups/alice_M', 'lineups/alice_F', 'transactions/alice_t1', 'matches/m1', 'friendships/alice_bob', 'player_cards/c1']) {
      await assertSucceeds(getDoc(doc(db, p)));
    }
    await assertSucceeds(getDocs(query(collection(db, 'user_players'), where('uid', '==', 'alice'))));
  });
  it('다른 유저의 데이터는 읽을 수 없다', async () => {
    const db = as('mallory');
    for (const p of ['users/alice', 'user_players/alice_c1', 'lineups/alice_M', 'transactions/alice_t1', 'matches/m1', 'friendships/alice_bob', 'friend_codes/ABCDEFGH']) {
      await assertFails(getDoc(doc(db, p)));
    }
    await assertFails(getDocs(collection(db, 'users')));
    await assertFails(getDocs(collection(db, 'user_players')));
  });
  it('본인이라도 게임 머니, 보유 선수, 라인업, 경기 기록을 직접 쓸 수 없다', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'users/alice'), { coins: 999999 }));
    await assertFails(setDoc(doc(db, 'user_players/alice_legend'), { uid: 'alice', cardId: 'legend' }));
    await assertFails(setDoc(doc(db, 'lineups/alice_M'), { uid: 'alice' }));
    await assertFails(setDoc(doc(db, 'transactions/alice_x'), { uid: 'alice', amount: 1e6 }));
    await assertFails(setDoc(doc(db, 'matches/fake'), { uids: ['alice', 'bob'], winner: 0 }));
    await assertFails(updateDoc(doc(db, 'friendships/alice_bob'), { status: 'accepted' }));
    await assertFails(deleteDoc(doc(db, 'player_cards/c1')));
  });
  it('비로그인은 아무것도 읽을 수 없다', async () => {
    const db = env.unauthenticatedContext().firestore();
    for (const p of ['player_cards/c1', 'users/alice']) await assertFails(getDoc(doc(db, p)));
  });
  it('Storage 업로드는 금지', async () => {
    await assertFails(uploadString(ref(env.authenticatedContext('alice').storage(), 'player-photos/x.png'), 'x'));
  });
});
