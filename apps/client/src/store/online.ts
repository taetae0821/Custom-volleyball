import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import type { Ack, ClientToServer, MatchEndPayload, RoomView, ServerToClient } from '@cv/shared';
import { auth } from '../firebase/client';
import { OnlineMatch } from '../game/onlineMatch';
import { useMatch } from './match';
import { refreshDocs } from './session';
import { toast, useToast } from './toast';

type GameSocket = Socket<ServerToClient, ClientToServer>;
export type LinkStatus = 'offline' | 'connecting' | 'online' | 'replaced';
interface OnlineStore {
  link: LinkStatus;
  room: RoomView | null;
  rtts: Record<string, number>;
  result: MatchEndPayload | null;
  error: string | null;
}
export const useOnline = create<OnlineStore>(() => ({ link: 'offline', room: null, rtts: {}, result: null, error: null }));

const url: string = import.meta.env.VITE_GAME_SERVER_URL || (import.meta.env.DEV ? `http://${window.location.hostname}:8787` : '');
let socket: GameSocket | null = null;
let go: (path: string) => void = () => {};
export const setNavigator = (fn: (path: string) => void): void => { go = fn; };

export function connect(): void {
  if (socket) return;
  if (!url) { useOnline.setState({ error: '게임 서버 주소가 설정되지 않아 멀티플레이를 할 수 없습니다.' }); return; }
  useOnline.setState({ link: 'connecting', error: null });
  const s: GameSocket = io(url, {
    transports: ['websocket'], reconnectionDelay: 500, reconnectionDelayMax: 2000,
    // 회선이 막힌 동안 시작한 연결 시도는 응답 없이 멈춘다. 기본값 20초면 재접속 유예(45초)의 절반을 잃는다
    timeout: 7000,
    // 재접속할 때마다 새 토큰을 받는다 (ID 토큰은 1시간 뒤 만료)
    auth: (cb) => { void (auth.currentUser?.getIdToken() ?? Promise.resolve('')).then((token) => cb({ token }), () => cb({ token: '' })); },
  });
  socket = s;
  s.on('connect', () => useOnline.setState({ link: 'online', error: null }));
  s.on('disconnect', (reason) => {
    if (useOnline.getState().link === 'replaced') return;
    useOnline.setState({ link: 'connecting', rtts: {} });
    if (reason === 'io server disconnect') s.connect();
  });
  s.on('connect_error', (e) => {
    const refused = e.message === 'websocket error' || e.message === 'timeout';
    useOnline.setState({ link: 'connecting', error: refused ? '게임 서버에 연결할 수 없습니다. 자동으로 다시 시도합니다.' : e.message });
    // 미들웨어가 거부하면 자동 재시도를 하지 않으므로 직접 다시 연결한다
    if (!s.active) setTimeout(() => { if (socket === s) s.connect(); }, 3000);
  });
  s.on('session:replaced', () => {
    useOnline.setState({ link: 'replaced', room: null });
    useMatch.getState().source?.dispose(); useMatch.getState().clear();
    s.disconnect();
  });
  s.on('net:ping', (ack) => ack());
  s.on('net:rtt', (rtts) => useOnline.setState({ rtts }));
  s.on('room:update', (room, notice) => {
    const had = useOnline.getState().room;
    useOnline.setState({ room });
    if (notice) toast.info(notice);
    if (had && !room && window.location.pathname.startsWith('/rooms/')) go('/rooms');
    // 서버가 재시작되면 경기가 사라진다
    if (!room && useMatch.getState().source?.kind === 'online') { endLocal(); toast.error('경기가 종료되었습니다.'); go('/rooms'); }
  });
  s.on('game:start', (p) => {
    useMatch.getState().source?.dispose();
    const my = p.controllers[p.you]?.uid ?? '';
    useOnline.setState({ result: null });
    useMatch.getState().begin(new OnlineMatch(s, p, () => useOnline.getState().rtts[my] ?? 40));
    go('/match');
  });
  s.on('game:peer', ({ uid, connected, graceMs }) => useMatch.setState({ peerAway: connected ? null : { uid, until: Date.now() + graceMs } }));
  s.on('game:end', (result, ack) => {
    ack();
    useOnline.setState({ result });
    void refreshDocs();
    // 마지막 장면과 승리 연출을 잠시 보여준다
    setTimeout(() => { if (useMatch.getState().source?.start.matchId === result.match.id) endLocal(); go('/result'); }, result.match.reason === 'completed' ? 2600 : 600);
  });
  s.on('friend:invited', (i) => useToast.getState().push({
    text: `${i.fromName} 님이 '${i.roomName}' 방에 초대했습니다.`, tone: 'info',
    action: { label: '입장', run: () => { void joinRoom(i.code); } },
  }, 20_000));
}
function endLocal(): void { useMatch.getState().source?.dispose(); useMatch.getState().clear(); }

export function disconnect(): void {
  socket?.disconnect(); socket = null;
  useOnline.setState({ link: 'offline', room: null, rtts: {}, error: null });
}
export function reconnectHere(): void { socket?.disconnect(); socket = null; connect(); }

/** ack 를 Promise 로 바꾼다. 연결이 없거나 응답이 늦으면 오류 */
export function request<T>(fn: (s: GameSocket, ack: Ack<T>) => void): Promise<T> {
  return new Promise((res, rej) => {
    if (!socket?.connected) { rej(new Error('게임 서버에 연결되어 있지 않습니다.')); return; }
    const timer = setTimeout(() => rej(new Error('서버 응답이 없습니다.')), 8000);
    fn(socket, (r) => { clearTimeout(timer); if (r.ok) res(r.data); else rej(new Error(r.error)); });
  });
}
export async function joinRoom(code: string): Promise<void> {
  try { const room = await request<RoomView>((s, k) => s.emit('room:join', code, k)); go(`/rooms/${room.code}`); }
  catch (e) { toast.error(e instanceof Error ? e.message : '입장하지 못했습니다.'); }
}
