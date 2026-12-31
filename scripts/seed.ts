/**
 * 선수/구단/카드 데이터를 Firestore 에 넣는다. (멱등: 같은 ID 를 덮어쓰고, 카탈로그에서 빠진 문서는 지운다)
 * 기본은 에뮬레이터. 실제 프로젝트에는 FIREBASE_PROJECT_ID 와 --production 을 함께 줘야만 쓴다.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import { getCatalog, type LineupDoc, type PlayerCardDoc, type UserPlayerDoc } from '@cv/shared';

/** 카탈로그에서 빠지는 카드를 가진 유저에게 부문·포지션이 같고 종합 능력치가 가장 가까운 카드를 준다. 경험치와 편성은 유지한다. */
async function replaceOwned(db: Firestore, stale: DocumentReference[], cards: PlayerCardDoc[]): Promise<number> {
  if (stale.length === 0) return 0;
  const old = new Map((await db.getAll(...stale)).filter((d) => d.exists).map((d) => [d.id, d.data() as PlayerCardDoc]));
  const owned = (await db.collection('user_players').get()).docs.map((d) => d.data() as UserPlayerDoc);
  const byId = new Map(cards.map((c) => [c.id, c]));
  let moved = 0;
  for (const uid of new Set(owned.map((o) => o.uid))) {
    const mine = owned.filter((o) => o.uid === uid);
    const taken = new Set(mine.map((o) => byId.get(o.cardId)?.playerId));
    const swap = new Map<string, string>();
    const batch = db.batch();
    for (const o of mine) {
      const was = old.get(o.cardId);
      if (!was) continue;
      const gap = (c: PlayerCardDoc) => Math.abs(c.overall - was.overall);
      const next = cards.filter((c) => c.gender === was.gender && c.position === was.position && !taken.has(c.playerId))
        .reduce<PlayerCardDoc | null>((best, c) => (best && gap(best) <= gap(c) ? best : c), null);
      if (!next) throw new Error(`${was.name} 카드를 대신할 선수가 없습니다.`);
      taken.add(next.playerId);
      swap.set(o.cardId, next.id);
      const id = `${uid}_${next.id}`;
      batch.set(db.doc(`user_players/${id}`), { ...o, id, cardId: next.id });
      batch.delete(db.doc(`user_players/${o.id}`));
    }
    if (swap.size === 0) continue;
    for (const g of ['M', 'F']) {
      const ref = db.doc(`lineups/${uid}_${g}`);
      const l = (await ref.get()).data() as LineupDoc | undefined;
      const to = (id: string) => swap.get(id) ?? id;
      if (l) batch.update(ref, { starters: l.starters.map(to), libero: l.libero && to(l.libero), bench: l.bench.map(to) });
    }
    await batch.commit();
    moved += swap.size;
  }
  return moved;
}

export async function seed(): Promise<number> {
  const projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-volleyball';
  const production = process.argv.includes('--production');
  if (!projectId.startsWith('demo-') && !production) throw new Error('실제 프로젝트에 쓰려면 --production 을 붙이세요.');
  if (!production) process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  const app = initializeApp(production ? { projectId, credential: applicationDefault() } : { projectId }, 'seed');
  const db = getFirestore(app);
  const { teams, players, cards } = getCatalog();
  const writer = db.bulkWriter();
  // 이전 카탈로그의 문서를 남기면 목록과 스카우트에 옛 선수가 섞인다
  const keep = { teams, players, player_cards: cards };
  const stale = (await Promise.all(Object.entries(keep).map(async ([name, docs]) => {
    const ids = new Set(docs.map((d) => d.id));
    return (await db.collection(name).listDocuments()).filter((ref) => !ids.has(ref.id));
  }))).flat();
  const moved = await replaceOwned(db, stale.filter((r) => r.parent.id === 'player_cards'), cards);
  if (moved) console.log(`[seed] 유저가 보유한 옛 카드 ${moved}장을 같은 포지션의 비슷한 선수로 교체`);
  for (const ref of stale) void writer.delete(ref);
  for (const t of teams) void writer.set(db.doc(`teams/${t.id}`), t);
  for (const p of players) void writer.set(db.doc(`players/${p.id}`), p);
  for (const c of cards) void writer.set(db.doc(`player_cards/${c.id}`), c);
  await writer.close();
  if (stale.length) console.log(`[seed] 카탈로그에서 빠진 문서 ${stale.length}개 삭제`);
  return teams.length + players.length + cards.length;
}

if (process.argv[1]?.endsWith('seed.ts')) {
  seed().then((n) => { console.log(`[seed] ${n}개 문서 저장 완료`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
}
