import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { RoomView } from '@cv/shared';
import { Button, Empty, PageHead } from '../components/ui';
import { api, errorText } from '../firebase/client';
import { request, useOnline } from '../store/online';
import { useSession } from '../store/session';
import { toast } from '../store/toast';

export type Presence = 'online' | 'playing' | 'offline';
const LABEL: Record<Presence, string> = { online: '접속 중', playing: '경기 중', offline: '오프라인' };

/** 화면이 보일 때만 15초마다 친구 접속 상태를 확인한다. */
export function usePresence(uids: string[]): Record<string, Presence> {
  const link = useOnline((s) => s.link);
  const [map, setMap] = useState<Record<string, Presence>>({});
  const key = uids.join();
  useEffect(() => {
    if (link !== 'online' || !key) return;
    const load = () => { if (!document.hidden) request<Record<string, Presence>>((s, k) => s.emit('friend:presence', key.split(','), k)).then(setMap, () => {}); };
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [link, key]);
  return map;
}
export async function copy(text: string, what: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast.success(`${what}를 복사했습니다.`); } catch { toast.info(`${what}: ${text}`); }
}
export async function inviteFriend(uid: string, name: string): Promise<void> {
  try { await request<null>((s, k) => s.emit('friend:invite', uid, k)); toast.success(`${name} 님에게 초대를 보냈습니다.`); } catch (e) { toast.error(errorText(e)); }
}
export function useFriends(): { uid: string; name: string; id: string }[] {
  const { friendships, user } = useSession();
  return useMemo(() => friendships.filter((f) => f.status === 'accepted').map((f) => { const uid = f.uids[0] === user?.uid ? f.uids[1] : f.uids[0]; return { uid, id: f.id, name: f.names[uid] ?? '친구' }; }), [friendships, user]);
}

export function FriendsPage() {
  const { profile, friendships, user } = useSession();
  const room = useOnline((s) => s.room);
  const friends = useFriends();
  const presence = usePresence(friends.map((f) => f.uid));
  const navigate = useNavigate();
  const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const pending = friendships.filter((f) => f.status === 'pending');
  const add = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api.sendFriendRequest({ friendCode: code.trim() }); toast.success(r.status === 'accepted' ? '친구가 되었습니다.' : '친구 요청을 보냈습니다.'); setCode(''); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  const respond = async (id: string, accept: boolean) => { try { await api.respondFriend({ friendshipId: id, accept }); } catch (e) { toast.error(errorText(e)); } };
  const challenge = async (uid: string, name: string) => {
    try {
      const r = room ?? await request<RoomView>((s, k) => s.emit('room:create', { name: `${profile?.displayName ?? ''}의 친선전`.slice(0, 24), gender: profile?.gender ?? 'M', format: 'quick', mode: 'pvp', isPrivate: true, aiLevel: 0.5 }, k));
      await inviteFriend(uid, name); void navigate(`/rooms/${r.code}`);
    } catch (e) { toast.error(errorText(e)); }
  };
  return (
    <>
      <PageHead title="친구" sub="친구 코드를 주고받아 등록하면 접속 상태를 보고 바로 초대할 수 있습니다." />
      <div className="two-col">
        <section className="panel"><h2>내 친구 코드</h2><button type="button" className="code" onClick={() => void copy(profile?.friendCode ?? '', '친구 코드')}>{profile?.friendCode}<small>눌러서 복사</small></button>
          <form className="inline-form" onSubmit={(e) => void add(e)}><label>친구 코드 입력<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} minLength={8} maxLength={8} required placeholder="8자리" /></label><Button variant="primary" type="submit" busy={busy}>친구 요청</Button></form></section>
        <section className="panel">
          {pending.length > 0 && <><h2>친구 요청</h2><ul className="rows">{pending.map((f) => {
            const o = f.uids[0] === user?.uid ? f.uids[1] : f.uids[0]; const sent = f.requestedBy === user?.uid;
            return <li key={f.id}><b>{f.names[o]}</b><span>{sent ? '수락 대기 중' : '친구 요청을 보냈습니다'}</span>{!sent && <Button variant="primary" onClick={() => void respond(f.id, true)}>수락</Button>}<Button variant="ghost" onClick={() => void respond(f.id, false)}>{sent ? '취소' : '거절'}</Button></li>;
          })}</ul></>}
          <h2>친구 {friends.length}명</h2>
          {friends.length === 0 ? <Empty title="아직 친구가 없습니다"><p>내 친구 코드를 보내거나, 받은 코드를 입력하세요.</p></Empty>
            : <ul className="rows">{friends.map((f) => { const p = presence[f.uid] ?? 'offline'; return <li key={f.uid}><i className={`dot dot-${p}`} aria-hidden /><b>{f.name}</b><span>{LABEL[p]}</span><Button variant="primary" disabled={p !== 'online'} onClick={() => void challenge(f.uid, f.name)}>대전 초대</Button><Button variant="ghost" onClick={() => { if (window.confirm(`${f.name} 님을 친구에서 삭제할까요?`)) void respond(f.id, false); }}>삭제</Button></li>; })}</ul>}
        </section>
      </div>
    </>
  );
}
