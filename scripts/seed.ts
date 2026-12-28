/**
 * 가상 선수/구단/카드 데이터를 Firestore 에 넣는다. (멱등: 같은 ID 를 덮어쓴다)
 * 기본은 에뮬레이터. 실제 프로젝트에는 FIREBASE_PROJECT_ID 와 --production 을 함께 줘야만 쓴다.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getCatalog } from '@cv/shared';

export async function seed(): Promise<number> {
  const projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-volleyball';
  const production = process.argv.includes('--production');
  if (!projectId.startsWith('demo-') && !production) throw new Error('실제 프로젝트에 쓰려면 --production 을 붙이세요.');
  if (!production) process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
  const app = initializeApp(production ? { projectId, credential: applicationDefault() } : { projectId }, 'seed');
  const db = getFirestore(app);
  const { teams, players, cards } = getCatalog();
  const writer = db.bulkWriter();
  for (const t of teams) void writer.set(db.doc(`teams/${t.id}`), t);
  for (const p of players) void writer.set(db.doc(`players/${p.id}`), p);
  for (const c of cards) void writer.set(db.doc(`player_cards/${c.id}`), c);
  await writer.close();
  return teams.length + players.length + cards.length;
}

if (process.argv[1]?.endsWith('seed.ts')) {
  seed().then((n) => { console.log(`[seed] ${n}개 문서 저장 완료`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
}
