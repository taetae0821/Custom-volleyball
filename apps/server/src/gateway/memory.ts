import {
  buildAiTeam, MATCH_REWARD, type Gender, type MatchDoc, type MatchReward,
} from '@cv/shared';
import { UserError, type DataGateway, type Identity, type LoadedTeam } from './types';

/** 테스트 전용. main.ts 에서는 절대 사용하지 않는다. 토큰은 "test:<uid>" 형식 */
export class MemoryGateway implements DataGateway {
  readonly matches = new Map<string, MatchDoc>();
  readonly friends = new Set<string>();
  readonly noLineup = new Set<string>();

  async verifyUid(token: string): Promise<string> {
    const m = /^test:([\w-]+)$/.exec(token);
    if (!m?.[1]) throw new UserError('인증 실패');
    return m[1];
  }
  async verifyToken(token: string): Promise<Identity> {
    const uid = await this.verifyUid(token);
    return { uid, name: `감독-${uid}` };
  }
  async loadTeam(uid: string, gender: Gender): Promise<LoadedTeam> {
    if (this.noLineup.has(uid)) throw new UserError('팀 편성을 먼저 저장하세요.');
    return { team: { ...buildAiTeam(gender, 0.5, uid.length), name: uid }, overall: 77 };
  }
  async areFriends(a: string, b: string): Promise<boolean> { return this.friends.has([a, b].sort().join('_')); }
  async saveMatch(match: MatchDoc, forfeitedBy: string | null): Promise<Record<string, MatchReward>> {
    this.matches.set(match.id, match);
    const out: Record<string, MatchReward> = {};
    match.uids.forEach((uid, side) => {
      if (uid === 'AI') return;
      const r = MATCH_REWARD[match.mode];
      out[uid] = uid === forfeitedBy ? { coins: 0, xp: 0 } : { coins: side === match.winner ? r.win : r.loss, xp: r.xp };
    });
    return out;
  }
}
