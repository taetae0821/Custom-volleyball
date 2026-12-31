import type { Gender, MatchDoc, MatchReward, MatchTeam } from '@cv/shared';

export interface Identity { uid: string; name: string }
export interface LoadedTeam { team: MatchTeam; overall: number }

/** 게임 서버가 필요로 하는 영속 계층. 운영은 Firebase, 테스트는 메모리 구현을 쓴다. */
export interface DataGateway {
  /** 로그인만 확인한다 (프로필을 만들기 전에도 통과) */
  verifyUid(token: string): Promise<string>;
  verifyToken(token: string): Promise<Identity>;
  /** 저장된 라인업을 서버에서 직접 읽고 검증한다. 클라이언트가 보낸 능력치는 쓰지 않는다. */
  loadTeam(uid: string, gender: Gender): Promise<LoadedTeam>;
  areFriends(a: string, b: string): Promise<boolean>;
  /** 경기 기록 + 보상. matchId 기준 멱등이어야 한다. 반환값은 uid 별 보상 */
  saveMatch(match: MatchDoc, forfeitedBy: string | null): Promise<Record<string, MatchReward>>;
}

/** 유저에게 그대로 보여줘도 되는 오류 */
export class UserError extends Error {}
