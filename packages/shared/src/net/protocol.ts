import type { Gender, MatchDoc, MatchTeam } from '../domain/types';
import type { FormatId } from '../sim/rules';
import type { MatchState, SimEvent } from '../sim/protocol';

export type RoomMode = 'pvp' | 'ai';
export type RoomStatus = 'waiting' | 'playing';
export const ROOM_CODE_LENGTH = 6;
/** 헷갈리기 쉬운 0/O, 1/I 를 뺀 문자 */
export const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 끊긴 유저를 기다리는 시간(ms). 경기 중에는 AI 가 대신 조작한다. */
export const RECONNECT_GRACE_MS = 45_000;
export const LOBBY_GRACE_MS = 20_000;
export const SNAPSHOT_EVERY_TICKS = 2;

export interface RoomSettings {
  name: string;
  gender: Gender;
  format: FormatId;
  mode: RoomMode;
  /** 목록에 노출하지 않고 코드로만 입장 */
  isPrivate: boolean;
  /** AI 대전 난이도 0~1 */
  aiLevel: number;
}

export interface RoomMember {
  uid: string;
  name: string;
  side: 0 | 1;
  ready: boolean;
  connected: boolean;
  teamName: string;
  teamOverall: number;
  /** 서버가 직접 측정한 왕복 지연(ms) */
  ping: number | null;
}
export interface RoomView {
  code: string;
  hostUid: string;
  status: RoomStatus;
  settings: RoomSettings;
  /** 팀당 인원. 지금은 1, 이후 2·3·6 으로 확장 */
  perSide: number;
  members: RoomMember[];
}
export interface RoomListItem {
  code: string;
  name: string;
  hostName: string;
  gender: Gender;
  format: FormatId;
  players: number;
  capacity: number;
  status: RoomStatus;
}

export interface MatchStartPayload {
  matchId: string;
  gender: Gender;
  format: FormatId;
  mode: RoomMode;
  teams: [MatchTeam, MatchTeam];
  /** 스냅샷 controlled 배열과 같은 순서 */
  controllers: { uid: string; name: string; side: 0 | 1 }[];
  you: number;
  assist: boolean;
  state: MatchState;
}

export interface MatchReward { coins: number; xp: number }
export interface MatchEndPayload {
  match: MatchDoc;
  /** 저장에 실패하면 null. 이때 보상은 지급되지 않은 것이다. */
  reward: MatchReward | null;
  saved: boolean;
}

export type Ack<T> = (res: { ok: true; data: T } | { ok: false; error: string }) => void;

export interface ClientToServer {
  'room:list': (ack: Ack<RoomListItem[]>) => void;
  'room:create': (settings: RoomSettings, ack: Ack<RoomView>) => void;
  'room:join': (code: string, ack: Ack<RoomView>) => void;
  'room:leave': (ack: Ack<null>) => void;
  'room:ready': (ready: boolean, ack: Ack<null>) => void;
  'room:settings': (settings: RoomSettings, ack: Ack<null>) => void;
  'room:kick': (uid: string, ack: Ack<null>) => void;
  'room:start': (ack: Ack<null>) => void;
  'friend:presence': (uids: string[], ack: Ack<Record<string, 'online' | 'playing' | 'offline'>>) => void;
  'friend:invite': (uid: string, ack: Ack<null>) => void;
  'game:input': (input: number[]) => void;
  'game:switch': (slot: number) => void;
  'game:assist': (on: boolean) => void;
  'game:sub': (slot: number, incomingId: string, ack: Ack<null>) => void;
}

export interface ServerToClient {
  'room:update': (room: RoomView | null, notice?: string) => void;
  'game:start': (payload: MatchStartPayload) => void;
  'game:snap': (data: ArrayBuffer) => void;
  'game:state': (state: MatchState) => void;
  'game:events': (events: SimEvent[]) => void;
  'game:peer': (info: { uid: string; connected: boolean; graceMs: number }) => void;
  /** 클라이언트는 받는 즉시 ack 한다. ack 가 없으면 재접속할 때 다시 보낸다. */
  'game:end': (payload: MatchEndPayload, ack: () => void) => void;
  'friend:invited': (info: { fromUid: string; fromName: string; code: string; roomName: string }) => void;
  /** 서버가 RTT 를 재기 위한 핑. 클라이언트는 받는 즉시 ack 한다. */
  'net:ping': (ack: () => void) => void;
  'net:rtt': (rtts: Record<string, number>) => void;
  'session:replaced': () => void;
}

const FORMAT_IDS: readonly FormatId[] = ['quick', 'standard', 'official'];
export function sanitizeRoomSettings(raw: unknown): RoomSettings | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, 24) : '';
  if (!name) return null;
  if (r.gender !== 'M' && r.gender !== 'F') return null;
  if (r.mode !== 'pvp' && r.mode !== 'ai') return null;
  const format = FORMAT_IDS.find((f) => f === r.format);
  if (!format) return null;
  const aiLevel = typeof r.aiLevel === 'number' && Number.isFinite(r.aiLevel) ? Math.min(1, Math.max(0, r.aiLevel)) : 0.5;
  return { name, gender: r.gender, format, mode: r.mode, isPrivate: r.isPrivate === true, aiLevel };
}
