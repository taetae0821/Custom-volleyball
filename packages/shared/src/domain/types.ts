import type { TraitId } from './traits';

/** 도메인 타입. Firestore 문서, 소켓 페이로드, 시뮬레이션이 모두 이 타입을 공유한다. */

export type Gender = 'M' | 'F';

/** 세터 / 아웃사이드 히터 / 아포짓 / 미들 블로커 / 리베로 */
export type Position = 'S' | 'OH' | 'OP' | 'MB' | 'L';
export const POSITIONS: readonly Position[] = ['S', 'OH', 'OP', 'MB', 'L'];
export const POSITION_LABEL: Record<Position, string> = {
  S: '세터',
  OH: '아웃사이드 히터',
  OP: '아포짓 스파이커',
  MB: '미들 블로커',
  L: '리베로',
};

export type Grade = 'BRONZE' | 'SILVER' | 'GOLD' | 'ELITE' | 'LEGEND';
export const GRADES: readonly Grade[] = ['BRONZE', 'SILVER', 'GOLD', 'ELITE', 'LEGEND'];
export const GRADE_LABEL: Record<Grade, string> = {
  BRONZE: '브론즈',
  SILVER: '실버',
  GOLD: '골드',
  ELITE: '엘리트',
  LEGEND: '레전드',
};

export interface Stats {
  attack: number;
  serve: number;
  receive: number;
  toss: number;
  block: number;
  defense: number;
  jump: number;
  speed: number;
  reaction: number;
}
export type StatKey = keyof Stats;
export const STAT_KEYS: readonly StatKey[] = [
  'attack', 'serve', 'receive', 'toss', 'block', 'defense', 'jump', 'speed', 'reaction',
];
export const STAT_LABEL: Record<StatKey, string> = {
  attack: '공격', serve: '서브', receive: '리시브', toss: '토스', block: '블로킹',
  defense: '수비', jump: '점프', speed: '이동 속도', reaction: '반응 속도',
};

/** players/{playerId} : 시즌과 무관한 선수 기본 정보 */
export interface PlayerDoc {
  id: string;
  name: string;
  gender: Gender;
  nationality: string;
  position: Position;
  heightCm: number;
  /** 사용권이 확인된 사진만 넣는다. null 이면 클라이언트가 그림 초상을 그린다. */
  photoUrl: string | null;
  /** 실존하지 않는 선수 표시. 실제 V-리그 선수는 false */
  fictional: boolean;
}

/** teams/{teamId} : 구단 */
export interface TeamDoc {
  id: string;
  name: string;
  shortName: string;
  gender: Gender;
  primaryColor: string;
  secondaryColor: string;
  fictional: boolean;
}

/** player_cards/{cardId} : 시즌별 카드. 목록 화면의 읽기 횟수를 줄이려고 기본 정보를 비정규화해 둔다. */
export interface PlayerCardDoc {
  id: string;
  playerId: string;
  name: string;
  gender: Gender;
  nationality: string;
  position: Position;
  heightCm: number;
  photoUrl: string | null;
  teamId: string;
  teamName: string;
  season: string;
  grade: Grade;
  jerseyNumber: number;
  overall: number;
  stats: Stats;
  traits: TraitId[];
  /** 직접 영입 가격 */
  price: number;
}

/** users/{uid} */
export interface UserDoc {
  uid: string;
  displayName: string;
  friendCode: string;
  gender: Gender;
  coins: number;
  wins: number;
  losses: number;
  /** YYYY-MM-DD (KST) */
  lastDailyClaim: string | null;
  createdAt: number;
}

/** user_players/{uid}_{cardId} */
export interface UserPlayerDoc {
  id: string;
  uid: string;
  cardId: string;
  xp: number;
  level: number;
  acquiredAt: number;
  source: 'starter' | 'sign' | 'scout';
}

/** lineups/{uid}_{gender} */
export interface LineupDoc {
  uid: string;
  gender: Gender;
  name: string;
  /** 로테이션 1~6번 자리 순서의 cardId. [0]이 1번(후위 오른쪽, 첫 서버) */
  starters: string[];
  libero: string | null;
  bench: string[];
  updatedAt: number;
}
export type LineupInput = Pick<LineupDoc, 'gender' | 'name' | 'starters' | 'libero' | 'bench'>;

export type TransactionKind = 'starter' | 'sign' | 'scout' | 'daily' | 'match_reward';
/** transactions/{uid}_{requestId} : 문서 ID가 멱등성 키 역할을 한다. */
export interface TransactionDoc {
  id: string;
  uid: string;
  kind: TransactionKind;
  /** 코인 증감. 지출은 음수 */
  amount: number;
  balanceAfter: number;
  cardIds: string[];
  createdAt: number;
}

export type MatchEndReason = 'completed' | 'forfeit';
/** matches/{matchId} : 게임 서버만 기록한다. */
export interface MatchDoc {
  id: string;
  /** [홈, 원정]. AI 는 'AI' */
  uids: [string, string];
  names: [string, string];
  gender: Gender;
  mode: 'pvp' | 'ai';
  setScores: { home: number; away: number }[];
  setsWon: [number, number];
  winner: 0 | 1;
  reason: MatchEndReason;
  stats: [TeamMatchStats, TeamMatchStats];
  startedAt: number;
  endedAt: number;
}

export interface TeamMatchStats {
  kills: number;
  blocks: number;
  aces: number;
  digs: number;
  errors: number;
}

export type FriendshipStatus = 'pending' | 'accepted';
/** friendships/{작은uid}_{큰uid} */
export interface FriendshipDoc {
  id: string;
  uids: [string, string];
  names: Record<string, string>;
  requestedBy: string;
  status: FriendshipStatus;
  createdAt: number;
}

/** 경기에 투입되는 선수. 서버가 카드 + 성장 레벨로 조립한다. */
export interface MatchPlayer {
  id: string;
  name: string;
  number: number;
  position: Position;
  heightCm: number;
  nationality?: string;
  stats: Stats;
  traits: TraitId[];
}

export interface MatchTeam {
  name: string;
  color: string;
  accent: string;
  /** 로테이션 순서 6명 */
  starters: MatchPlayer[];
  libero: MatchPlayer | null;
  bench: MatchPlayer[];
}
