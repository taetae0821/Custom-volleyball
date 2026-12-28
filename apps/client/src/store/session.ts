import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { create } from 'zustand';
import { getCatalog, type FriendshipDoc, type Gender, type LineupDoc, type PlayerCardDoc, type TeamDoc, type UserDoc, type UserPlayerDoc } from '@cv/shared';
import { auth, db, errorText, firebaseReady, readAll, readFresh, setAfterWrite } from '../firebase/client';
import { toast } from './toast';

export type SessionStatus = 'unconfigured' | 'loading' | 'signedOut' | 'needsProfile' | 'ready';
interface SessionStore {
  status: SessionStatus;
  user: User | null;
  profile: UserDoc | null;
  cards: Map<string, PlayerCardDoc>;
  teams: Map<string, TeamDoc>;
  owned: Map<string, UserPlayerDoc>;
  lineups: Partial<Record<Gender, LineupDoc>>;
  friendships: FriendshipDoc[];
  /** 카탈로그를 불러오지 못한 이유. 카탈로그 없이는 영입 결과를 보여줄 수 없어 화면 진입을 막는다 */
  catalogError: string | null;
}
export const useSession = create<SessionStore>(() => ({
  status: firebaseReady ? 'loading' : 'unconfigured', user: null, profile: null, cards: new Map(), teams: new Map(), owned: new Map(), lineups: {}, friendships: [], catalogError: null,
}));

let subs: Unsubscribe[] = [];
const stop = () => { for (const s of subs) s(); subs = []; };
const onErr = (what: string) => (e: unknown) => { console.error(what, e); toast.error(`${what} 정보를 불러오지 못했습니다. ${errorText(e)}`); };

export async function loadCatalog(): Promise<void> {
  useSession.setState({ catalogError: null });
  try { await fetchCatalog(); } catch (e) { console.error('선수', e); useSession.setState({ catalogError: errorText(e) }); }
}
async function fetchCatalog(): Promise<void> {
  const [cards, teams] = (await Promise.all([readAll('player_cards'), readAll('teams')])) as [PlayerCardDoc[], TeamDoc[]];
  if (cards.length === 0) throw new Error('선수 데이터가 비어 있습니다.');
  useSession.setState({
    cards: new Map(cards.map((c) => [c.id, c])),
    teams: new Map(teams.map((t) => [t.id, t])),
  });
}

const setLineup = (g: Gender, lineup: LineupDoc | undefined) => useSession.setState((st) => ({ lineups: { ...st.lineups, [g]: lineup } }));

/**
 * 프로필/라인업을 서버에서 직접 다시 읽는다.
 * 한 트랜잭션이 문서 구독과 쿼리 구독을 함께 갱신하면 문서 쪽 실시간 알림이 다음 쓰기까지 오지 않는 경우가 있어
 * (Firestore 에뮬레이터에서 재현), 가입·영입·경기 보상 직후에 호출해 최신 값을 보장한다.
 * 쓰기는 이미 성공한 뒤이므로 여기서 실패해도 오류로 돌리지 않고 실시간 구독에 맡긴다.
 */
export async function refreshDocs(): Promise<void> {
  const uid = useSession.getState().user?.uid;
  if (!uid) return;
  try {
    const [profile, M, F] = await Promise.all([readFresh(`users/${uid}`), readFresh(`lineups/${uid}_M`), readFresh(`lineups/${uid}_F`)]);
    if (useSession.getState().user?.uid !== uid) return;
    if (profile) useSession.setState({ profile: profile as UserDoc, status: 'ready' });
    if (M) setLineup('M', M as LineupDoc);
    if (F) setLineup('F', F as LineupDoc);
  } catch (e) { console.warn('최신 정보 다시 읽기 실패', e); }
}

/** 앱 시작 시 한 번 호출한다. 로그인 상태에 맞춰 실시간 구독을 연결/해제한다. */
export function startSession(): void {
  if (!firebaseReady) return;
  setAfterWrite(refreshDocs);
  onAuthStateChanged(auth, (user) => {
    stop();
    if (!user) { useSession.setState({ status: 'signedOut', user: null, profile: null, owned: new Map(), lineups: {}, friendships: [] }); return; }
    useSession.setState({ status: 'loading', user });
    void loadCatalog();
    void refreshDocs();
    const { uid } = user;
    subs = [
      onSnapshot(doc(db, 'users', uid), (s) => {
        const profile = s.data() as UserDoc | undefined;
        useSession.setState({ profile: profile ?? null, status: profile ? 'ready' : 'needsProfile' });
      }, onErr('프로필')),
      ...(['M', 'F'] as const).map((g) => onSnapshot(doc(db, 'lineups', `${uid}_${g}`), (s) => setLineup(g, s.data() as LineupDoc | undefined), onErr('라인업'))),
      onSnapshot(query(collection(db, 'user_players'), where('uid', '==', uid)), (s) => {
        useSession.setState({ owned: new Map(s.docs.map((d) => { const p = d.data() as UserPlayerDoc; return [p.cardId, p]; })) });
      }, onErr('보유 선수')),
      onSnapshot(query(collection(db, 'friendships'), where('uids', 'array-contains', uid)), (s) => {
        useSession.setState({ friendships: s.docs.map((d) => d.data() as FriendshipDoc) });
      }, onErr('친구')),
    ];
  });
}

/** 로그인 전 연습 경기 등에서 쓰는 내장 카탈로그 */
export const cardById = (id: string): PlayerCardDoc | undefined => useSession.getState().cards.get(id) ?? getCatalog().cards.find((c) => c.id === id);
