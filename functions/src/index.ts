import { randomBytes, randomInt } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Transaction } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import {
  autoLineup, DAILY_COINS, DUPLICATE_REFUND_RATE, kstDate, ROOM_CODE_CHARS, rollGrade, SCOUT_PACKS, starterCards, STARTING_COINS, validateLineup,
  type FriendshipDoc, type Gender, type LineupDoc, type LineupInput, type PlayerCardDoc, type TransactionDoc, type TransactionKind, type UserDoc,
  type UserPlayerDoc,
} from '@cv/shared';

if (getApps().length === 0) initializeApp();
const db = getFirestore();
// 함수마다 적용된다. 비용 폭주와 새 프로젝트의 CPU 할당량 초과를 막기 위해 낮게 둔다 (인스턴스 1개가 동시 요청 80개 처리)
setGlobalOptions({ region: 'asia-northeast3', maxInstances: 5 });

// ── 입력 검증 ──
const requireUid = (req: CallableRequest<unknown>): string => {
  if (!req.auth) throw new HttpsError('unauthenticated', '로그인이 필요합니다.');
  return req.auth.uid;
};
const field = (data: unknown, key: string): unknown =>
  typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[key] : undefined;
const str = (data: unknown, key: string, pattern: RegExp): string => {
  const v = field(data, key);
  if (typeof v !== 'string' || !pattern.test(v)) throw new HttpsError('invalid-argument', `${key} 값이 올바르지 않습니다.`);
  return v;
};
const genderOf = (data: unknown): Gender => {
  const g = field(data, 'gender');
  if (g !== 'M' && g !== 'F') throw new HttpsError('invalid-argument', 'gender 값이 올바르지 않습니다.');
  return g;
};
const nameOf = (data: unknown): string => {
  const raw = field(data, 'displayName');
  const v = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (v.length < 2 || v.length > 12 || !/^[\p{L}\p{N} _-]+$/u.test(v)) {
    throw new HttpsError('invalid-argument', '감독 이름은 2~12자의 한글, 영문, 숫자만 가능합니다.');
  }
  return v;
};
const DOC_ID = /^[\w-]{1,128}$/;
const REQUEST_ID = /^[\w-]{8,64}$/;
const uniform = (): number => randomInt(2 ** 40) / 2 ** 40;

// ── 문서 도우미 ──
const userRef = (uid: string) => db.doc(`users/${uid}`);
const ownedRef = (uid: string, cardId: string) => db.doc(`user_players/${uid}_${cardId}`);
const txRef = (uid: string, requestId: string) => db.doc(`transactions/${uid}_${requestId}`);

async function readUser(tx: Transaction, uid: string): Promise<UserDoc> {
  const u = (await tx.get(userRef(uid))).data() as UserDoc | undefined;
  if (!u) throw new HttpsError('failed-precondition', '프로필이 없습니다.');
  return u;
}
function writeLedger(
  tx: Transaction, uid: string, requestId: string, kind: TransactionKind, amount: number, balanceAfter: number, cardIds: string[], now: number,
): void {
  const entry: TransactionDoc = { id: `${uid}_${requestId}`, uid, kind, amount, balanceAfter, cardIds, createdAt: now };
  tx.create(txRef(uid, requestId), entry);
}
const owned = (uid: string, cardId: string, source: UserPlayerDoc['source'], now: number): UserPlayerDoc => ({
  id: `${uid}_${cardId}`, uid, cardId, xp: 0, level: 1, acquiredAt: now, source,
});

// ── 프로필 ──

/** 최초 1회: 프로필 + 시작 자금 + 남녀 기본 선수단 + 기본 라인업을 한 트랜잭션으로 만든다. */
export const createProfile = onCall(async (req) => {
  const uid = requireUid(req);
  const displayName = nameOf(req.data);
  const gender = genderOf(req.data);
  const cardsSnap = await db.collection('player_cards').where('grade', 'in', ['BRONZE', 'SILVER']).get();
  const catalog = cardsSnap.docs.map((d) => d.data() as PlayerCardDoc);
  if (catalog.length === 0) throw new HttpsError('failed-precondition', '선수 데이터가 없습니다. 시드를 먼저 실행하세요.');
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const friendCode = Array.from({ length: 8 }, () => ROOM_CODE_CHARS[randomInt(ROOM_CODE_CHARS.length)]).join('');
    const codeRef = db.doc(`friend_codes/${friendCode}`);
    const [existing, codeTaken] = await tx.getAll(userRef(uid), codeRef);
    if (existing?.exists) return; // 재시도 안전
    if (codeTaken?.exists) throw new HttpsError('aborted', '잠시 후 다시 시도하세요.');
    const user: UserDoc = {
      uid, displayName, friendCode, gender, coins: STARTING_COINS, wins: 0, losses: 0, lastDailyClaim: null, createdAt: now,
    };
    tx.create(userRef(uid), user);
    tx.create(codeRef, { uid });
    const all: string[] = [];
    for (const g of ['M', 'F'] as const) {
      const cards = starterCards(catalog, g, randomBytes(4).readUInt32LE());
      for (const c of cards) { all.push(c.id); tx.create(ownedRef(uid, c.id), owned(uid, c.id, 'starter', now)); }
      const lineup: LineupDoc = { ...autoLineup(cards, g, `${displayName} ${g === 'M' ? '남자팀' : '여자팀'}`.slice(0, 20)), uid, updatedAt: now };
      tx.create(db.doc(`lineups/${uid}_${g}`), lineup);
    }
    writeLedger(tx, uid, 'starter', 'starter', STARTING_COINS, STARTING_COINS, all, now);
  });
  return { ok: true };
});

export const updateProfile = onCall(async (req) => {
  const uid = requireUid(req);
  const displayName = nameOf(req.data);
  const friendships = await db.collection('friendships').where('uids', 'array-contains', uid).get();
  const batch = db.batch();
  batch.update(userRef(uid), { displayName });
  for (const d of friendships.docs) batch.update(d.ref, { [`names.${uid}`]: displayName });
  await batch.commit();
  return { ok: true };
});

export const claimDaily = onCall(async (req) => {
  const uid = requireUid(req);
  const now = Date.now();
  const today = kstDate(now);
  return db.runTransaction(async (tx) => {
    const user = await readUser(tx, uid);
    if (user.lastDailyClaim === today) throw new HttpsError('failed-precondition', '오늘의 보상을 이미 받았습니다.');
    const balance = user.coins + DAILY_COINS;
    tx.update(userRef(uid), { coins: balance, lastDailyClaim: today });
    writeLedger(tx, uid, `daily-${today}`, 'daily', DAILY_COINS, balance, [], now);
    return { coins: DAILY_COINS, balance };
  });
});

// ── 영입 ──

/** 직접 영입. requestId 가 같은 요청은 몇 번을 보내도 한 번만 처리된다. */
export const signPlayer = onCall(async (req) => {
  const uid = requireUid(req);
  const cardId = str(req.data, 'cardId', DOC_ID);
  const requestId = str(req.data, 'requestId', REQUEST_ID);
  return db.runTransaction(async (tx) => {
    const [prev, cardSnap, ownedSnap] = await tx.getAll(txRef(uid, requestId), db.doc(`player_cards/${cardId}`), ownedRef(uid, cardId));
    const user = await readUser(tx, uid);
    const done = prev?.data() as TransactionDoc | undefined;
    if (done) return { cardId: done.cardIds[0] ?? cardId, balance: done.balanceAfter };
    const card = cardSnap?.data() as PlayerCardDoc | undefined;
    if (!card) throw new HttpsError('not-found', '존재하지 않는 선수입니다.');
    if (ownedSnap?.exists) throw new HttpsError('already-exists', '이미 보유한 선수입니다.');
    if (user.coins < card.price) throw new HttpsError('failed-precondition', '게임 머니가 부족합니다.');
    const now = Date.now();
    const balance = user.coins - card.price;
    tx.update(userRef(uid), { coins: balance });
    tx.create(ownedRef(uid, cardId), owned(uid, cardId, 'sign', now));
    writeLedger(tx, uid, requestId, 'sign', -card.price, balance, [cardId], now);
    return { cardId, balance };
  });
});

/** 확률형 스카우트. 추첨은 서버의 암호학적 난수로만 이뤄진다. */
export const scoutPlayer = onCall(async (req) => {
  const uid = requireUid(req);
  const gender = genderOf(req.data);
  const requestId = str(req.data, 'requestId', REQUEST_ID);
  const packId = field(req.data, 'packId');
  if (packId !== 'basic' && packId !== 'premium') throw new HttpsError('invalid-argument', '존재하지 않는 상품입니다.');
  const pack = SCOUT_PACKS[packId];
  const grade = rollGrade(pack, uniform());
  const pool = (await db.collection('player_cards').where('gender', '==', gender).where('grade', '==', grade).get()).docs.map((d) => d.data() as PlayerCardDoc);
  const card = pool[pool.length > 0 ? randomInt(pool.length) : 0];
  if (!card) throw new HttpsError('unavailable', '영입 가능한 선수가 없습니다.');

  return db.runTransaction(async (tx) => {
    const [prev, ownedSnap] = await tx.getAll(txRef(uid, requestId), ownedRef(uid, card.id));
    const user = await readUser(tx, uid);
    const done = prev?.data() as (TransactionDoc & { refund?: number }) | undefined;
    if (done) return { cardId: done.cardIds[0] ?? '', duplicate: (done.refund ?? 0) > 0, refund: done.refund ?? 0, balance: done.balanceAfter };
    if (user.coins < pack.price) throw new HttpsError('failed-precondition', '게임 머니가 부족합니다.');
    const now = Date.now();
    const duplicate = ownedSnap?.exists === true;
    const refund = duplicate ? Math.min(pack.price, Math.round(card.price * DUPLICATE_REFUND_RATE)) : 0;
    const amount = refund - pack.price;
    const balance = user.coins + amount;
    tx.update(userRef(uid), { coins: balance });
    if (!duplicate) tx.create(ownedRef(uid, card.id), owned(uid, card.id, 'scout', now));
    tx.create(txRef(uid, requestId), {
      id: `${uid}_${requestId}`, uid, kind: 'scout', amount, balanceAfter: balance, cardIds: [card.id], refund, createdAt: now,
    } satisfies TransactionDoc & { refund: number });
    return { cardId: card.id, duplicate, refund, balance };
  });
});

// ── 라인업 ──

const idList = (data: unknown, key: string, max: number): string[] => {
  const v = field(data, key);
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== 'string' || !DOC_ID.test(x))) {
    throw new HttpsError('invalid-argument', '선발 6명을 모두 배치하세요.');
  }
  return v as string[];
};

export const saveLineup = onCall(async (req) => {
  const uid = requireUid(req);
  const liberoRaw = field(req.data, 'libero');
  const input: LineupInput = {
    gender: genderOf(req.data), name: str(req.data, 'name', /^.{1,20}$/u).trim() || '나의 팀',
    starters: idList(req.data, 'starters', 6), bench: idList(req.data, 'bench', 7),
    libero: liberoRaw === null || liberoRaw === undefined ? null : str(req.data, 'libero', DOC_ID),
  };
  const ids = [...new Set([...input.starters, ...input.bench, ...(input.libero ? [input.libero] : [])])];
  if (ids.length === 0) throw new HttpsError('invalid-argument', '선수를 배치하세요.');
  const snaps = await db.getAll(...ids.map((id) => db.doc(`player_cards/${id}`)), ...ids.map((id) => ownedRef(uid, id)));
  const cards = new Map(snaps.slice(0, ids.length).filter((s) => s.exists).map((s) => [s.id, s.data() as PlayerCardDoc]));
  const have = new Set(snaps.slice(ids.length).filter((s) => s.exists).map((s) => (s.data() as UserPlayerDoc).cardId));
  const check = validateLineup(input, (id) => cards.get(id), have);
  if (!check.ok) throw new HttpsError('failed-precondition', check.errors.join('\n'));
  const doc: LineupDoc = { ...input, uid, updatedAt: Date.now() };
  await db.doc(`lineups/${uid}_${input.gender}`).set(doc);
  return { ok: true, warnings: check.warnings };
});

// ── 친구 ──

export const sendFriendRequest = onCall(async (req) => {
  const uid = requireUid(req);
  const code = str(req.data, 'friendCode', /^[A-Za-z0-9]{8}$/).toUpperCase();
  const target = (await db.doc(`friend_codes/${code}`).get()).get('uid') as string | undefined;
  if (!target) throw new HttpsError('not-found', '해당 친구 코드를 찾을 수 없습니다.');
  if (target === uid) throw new HttpsError('invalid-argument', '자신은 친구로 추가할 수 없습니다.');
  const uids = [uid, target].sort() as [string, string];
  const ref = db.doc(`friendships/${uids.join('_')}`);
  return db.runTransaction(async (tx) => {
    const [cur, me, them] = await tx.getAll(ref, userRef(uid), userRef(target));
    const f = cur?.data() as FriendshipDoc | undefined;
    if (f?.status === 'accepted') throw new HttpsError('already-exists', '이미 친구입니다.');
    if (f && f.requestedBy === uid) throw new HttpsError('already-exists', '이미 요청을 보냈습니다.');
    if (f) { tx.update(ref, { status: 'accepted' }); return { status: 'accepted' }; }
    if (!me?.exists || !them?.exists) throw new HttpsError('failed-precondition', '프로필이 없습니다.');
    const doc: FriendshipDoc = {
      id: ref.id, uids, names: { [uid]: me.get('displayName') as string, [target]: them.get('displayName') as string },
      requestedBy: uid, status: 'pending', createdAt: Date.now(),
    };
    tx.create(ref, doc);
    return { status: 'pending' };
  });
});

/** accept=false 는 거절, 요청 취소, 친구 삭제를 모두 처리한다. */
export const respondFriend = onCall(async (req) => {
  const uid = requireUid(req);
  const id = str(req.data, 'friendshipId', /^[\w-]{3,260}$/);
  const accept = field(req.data, 'accept') === true;
  const ref = db.doc(`friendships/${id}`);
  await db.runTransaction(async (tx) => {
    const f = (await tx.get(ref)).data() as FriendshipDoc | undefined;
    if (!f || !f.uids.includes(uid)) throw new HttpsError('not-found', '친구 요청을 찾을 수 없습니다.');
    if (!accept) { tx.delete(ref); return; }
    if (f.requestedBy === uid) throw new HttpsError('permission-denied', '상대가 수락해야 합니다.');
    tx.update(ref, { status: 'accepted', acceptedAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});
