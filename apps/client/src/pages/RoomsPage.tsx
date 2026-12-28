import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ROOM_CODE_LENGTH, type RoomListItem, type RoomSettings, type RoomView } from '@cv/shared';
import { FORMATS } from '@cv/shared/sim';
import { RoomForm } from '../components/RoomForm';
import { Button, Empty, Modal, PageHead } from '../components/ui';
import { errorText } from '../firebase/client';
import { joinRoom, request, useOnline } from '../store/online';
import { useSession } from '../store/session';
import { toast } from '../store/toast';

export function RoomsPage() {
  const { link, error, room } = useOnline();
  const profile = useSession((s) => s.profile);
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<RoomListItem[] | null>(null);
  const [code, setCode] = useState(''); const [creating, setCreating] = useState(false);
  const load = useCallback(() => { if (!document.hidden) request<RoomListItem[]>((s, k) => s.emit('room:list', k)).then(setRooms, () => setRooms(null)); }, []);
  useEffect(() => { if (link !== 'online') return; load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [link, load]);
  const create = async (settings: RoomSettings) => {
    try { const r = await request<RoomView>((s, k) => s.emit('room:create', settings, k)); setCreating(false); void navigate(`/rooms/${r.code}`); } catch (e) { toast.error(errorText(e)); }
  };
  const join = (e: FormEvent) => { e.preventDefault(); void joinRoom(code); };
  return (
    <>
      <PageHead title="멀티플레이" sub="방을 만들어 코드를 공유하거나, 열린 방에 들어가세요."><Button variant="primary" disabled={link !== 'online' || room !== null} onClick={() => setCreating(true)}>방 만들기</Button></PageHead>
      {link !== 'online' && <p className="notice" role="status">{error ?? '게임 서버에 연결하는 중입니다.'}</p>}
      <form className="join-code" onSubmit={join}><label>방 코드로 입장<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} maxLength={ROOM_CODE_LENGTH} minLength={ROOM_CODE_LENGTH} required placeholder="ABC234" autoComplete="off" /></label><Button type="submit" disabled={link !== 'online' || code.length !== ROOM_CODE_LENGTH}>입장</Button></form>
      <section className="room-list"><h2>열린 방</h2>
        {rooms?.length === 0 && <Empty title="지금 열린 방이 없습니다"><p>방을 만들고 친구에게 코드를 보내 보세요.</p></Empty>}
        <ul className="rows">{rooms?.map((r) => { const full = r.players >= r.capacity || r.status === 'playing'; return (
          <li key={r.code}><b>{r.name}</b><span>{r.hostName} · {r.gender === 'M' ? '남자부' : '여자부'} · {FORMATS[r.format].label}</span><strong>{r.status === 'playing' ? '경기 중' : `${r.players}/${r.capacity}`}</strong><Button disabled={full || room !== null} onClick={() => void joinRoom(r.code)}>입장</Button></li>); })}</ul>
      </section>
      <Modal open={creating} onClose={() => setCreating(false)} title="방 만들기"><RoomForm submitLabel="만들기" initial={{ name: `${profile?.displayName ?? ''}의 방`, gender: profile?.gender ?? 'M', format: 'quick', mode: 'pvp', isPrivate: false, aiLevel: 0.4 }} onSubmit={create} /></Modal>
    </>
  );
}
