import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  buildMatchTeam, HOME_COLORS, levelForXp, lineupOverall, MATCH_REWARD, validateLineup,
  type Gender, type LineupDoc, type MatchDoc, type MatchReward, type PlayerCardDoc, type TransactionDoc, type UserDoc, type UserPlayerDoc,
} from '@cv/shared';
import { UserError, type DataGateway, type Identity, type LoadedTeam } from './types';

export class FirebaseGateway implements DataGateway {
  readonly db: Firestore;
  private readonly auth: Auth;
  private readonly friendCache = new Map<string, number>();
  private readonly cardCache = new Map<string, PlayerCardDoc>();

  constructor(projectId: string) {
    const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
    const app = getApps().find((a) => a.name === 'game-server')
      ?? initializeApp(emulated ? { projectId } : { projectId, credential: applicationDefault() }, 'game-server');
    this.db = getFirestore(app);
    this.auth = getAuth(app);
  }

  async verifyUid(token: string): Promise<string> { return (await this.auth.verifyIdToken(token)).uid; }

  async verifyToken(token: string): Promise<Identity> {
    const uid = await this.verifyUid(token);
    const user = (await this.db.doc(`users/${uid}`).get()).data() as UserDoc | undefined;
    if (!user) throw new UserError('프로필이 없습니다. 먼저 감독 등록을 완료하세요.');
    return { uid, name: user.displayName };
  }

  private async cards(ids: string[]): Promise<void> {
    const missing = ids.filter((id) => !this.cardCache.has(id));
    if (missing.length === 0) return;
    const docs = await this.db.getAll(...missing.map((id) => this.db.doc(`player_cards/${id}`)));
    for (const d of docs) if (d.exists) this.cardCache.set(d.id, d.data() as PlayerCardDoc);
  }

  async loadTeam(uid: string, gender: Gender): Promise<LoadedTeam> {
    const [lineupSnap, ownedSnap] = await Promise.all([
      this.db.doc(`lineups/${uid}_${gender}`).get(),
      this.db.collection('user_players').where('uid', '==', uid).get(),
    ]);
    const lineup = lineupSnap.data() as LineupDoc | undefined;
    if (!lineup) throw new UserError(`${gender === 'M' ? '남자부' : '여자부'} 팀 편성을 먼저 저장하세요.`);
    const xp = new Map(ownedSnap.docs.map((d) => d.data() as UserPlayerDoc).map((p) => [p.cardId, p.xp]));
    await this.cards([...lineup.starters, ...(lineup.libero ? [lineup.libero] : []), ...lineup.bench]);
    const card = (id: string) => this.cardCache.get(id);
    const check = validateLineup(lineup, card, new Set(xp.keys()));
    if (!check.ok) throw new UserError(check.errors[0] ?? '유효하지 않은 라인업입니다.');
    return {
      team: buildMatchTeam(lineup, card, (id) => levelForXp(xp.get(id) ?? 0), HOME_COLORS),
      overall: lineupOverall(lineup, (id) => card(id)?.overall),
    };
  }

  async areFriends(a: string, b: string): Promise<boolean> {
    const id = [a, b].sort().join('_');
    // 접속 상태 조회가 잦으므로 확인된 친구 관계만 5분간 캐시한다
    if ((this.friendCache.get(id) ?? 0) > Date.now()) return true;
    const ok = (await this.db.doc(`friendships/${id}`).get()).get('status') === 'accepted';
    if (ok) this.friendCache.set(id, Date.now() + 300_000);
    return ok;
  }

  async saveMatch(match: MatchDoc, forfeitedBy: string | null): Promise<Record<string, MatchReward>> {
    const rewards: Record<string, MatchReward> = {};
    const humans = match.uids.map((uid, side) => ({ uid, side })).filter((h) => h.uid !== 'AI');
    for (const { uid, side } of humans) {
      const r = MATCH_REWARD[match.mode];
      rewards[uid] = uid === forfeitedBy ? { coins: 0, xp: 0 } : { coins: side === match.winner ? r.win : r.loss, xp: r.xp };
    }
    await this.db.runTransaction(async (tx) => {
      const matchRef = this.db.doc(`matches/${match.id}`);
      const [existing, ...rest] = await tx.getAll(
        matchRef,
        ...humans.flatMap(({ uid }) => [this.db.doc(`users/${uid}`), this.db.doc(`lineups/${uid}_${match.gender}`)]),
      );
      if (existing?.exists) return; // 재시도 시 이중 지급 방지
      tx.create(matchRef, match);
      humans.forEach(({ uid, side }, i) => {
        const user = rest[i * 2]?.data() as UserDoc | undefined;
        const lineup = rest[i * 2 + 1]?.data() as LineupDoc | undefined;
        const reward = rewards[uid];
        if (!user || !reward) return;
        const won = side === match.winner;
        tx.update(this.db.doc(`users/${uid}`), {
          coins: user.coins + reward.coins,
          ...(match.mode === 'pvp' ? { [won ? 'wins' : 'losses']: FieldValue.increment(1) } : {}),
        });
        if (reward.coins > 0) {
          const id = `${uid}_match-${match.id}`;
          const entry: TransactionDoc = {
            id, uid, kind: 'match_reward', amount: reward.coins, balanceAfter: user.coins + reward.coins, cardIds: [], createdAt: match.endedAt,
          };
          tx.create(this.db.doc(`transactions/${id}`), entry);
        }
        if (reward.xp > 0 && lineup) {
          for (const cardId of [...lineup.starters, ...(lineup.libero ? [lineup.libero] : [])]) {
            tx.set(this.db.doc(`user_players/${uid}_${cardId}`), { xp: FieldValue.increment(reward.xp) }, { merge: true });
          }
        }
      });
    });
    return rewards;
  }
}
