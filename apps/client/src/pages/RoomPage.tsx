import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Ack, RoomSettings } from '@cv/shared';
import { FORMATS } from '@cv/shared/sim';
import { RoomForm } from '../components/RoomForm';
import { Button, Empty, Modal, PageHead, Spinner } from '../components/ui';
import { errorText } from '../firebase/client';
import { joinRoom, request, useOnline } from '../store/online';
import { useSession } from '../store/session';
import { toast } from '../store/toast';
import { copy, inviteFriend, useFriends, usePresence } from './FriendsPage';

export function RoomPage() {
  const { code = '' } = useParams();
  const { room, link, rtts } = useOnline();
  const uid = useSession((s) => s.user?.uid ?? '');
  const friends = useFriends(); const presence = usePresence(friends.map((f) => f.uid));
  const [busy, setBusy] = useState(false); const [editing, setEditing] = useState(false);
  if (link !== 'online') return <Spinner text="게임 서버에 연결하는 중" />;
  if (!room || room.code !== code) return <Empty title="이 방에 참가하고 있지 않습니다"><p>방 코드 {code}</p><Button variant="primary" onClick={() => void joinRoom(code)}>이 방에 입장</Button> <Link className="btn btn-ghost" to="/rooms">방 목록</Link></Empty>;

  const me = room.members.find((m) => m.uid === uid); const host = room.hostUid === uid; const ai = room.settings.mode === 'ai';
  const full = room.members.length === (ai ? 1 : room.perSide * 2);
  const allReady = room.members.every((m) => m.connected && (m.ready || m.uid === room.hostUid));
  const act = async (fn: (s: Parameters<Parameters<typeof request>[0]>[0], k: Ack<null>) => void) => { setBusy(true); try { await request<null>(fn); } catch (e) { toast.error(errorText(e)); } setBusy(false); };
  const saveSettings = async (st: RoomSettings) => { try { await request<null>((s, k) => s.emit('room:settings', st, k)); setEditing(false); } catch (e) { toast.error(errorText(e)); } };
  const online = friends.filter((f) => presence[f.uid] === 'online' && !room.members.some((m) => m.uid === f.uid));
  const why = !full ? '상대가 들어오면 시작할 수 있습니다.' : !allReady ? '상대가 준비를 완료하면 시작할 수 있습니다.' : '';
  return (
    <>
      <PageHead title={room.settings.name} sub={`${room.settings.gender === 'M' ? '남자부' : '여자부'} · ${FORMATS[room.settings.format].label}`}>
        {host && <Button onClick={() => setEditing(true)}>방 설정</Button>}<Button variant="ghost" onClick={() => void act((s, k) => s.emit('room:leave', k))}>방 나가기</Button>
      </PageHead>
      <div className="versus">
        {([0, 1] as const).map((side) => {
          const m = room.members.find((x) => x.side === side);
          return (
            <article key={side} className={`team-panel side-${side} ${m ? '' : 'is-empty'}`}>
              {m ? <><p className="team-panel-tag">{side === 0 ? '홈' : '원정'}{m.uid === room.hostUid && ' · 방장'}</p><h2>{m.teamName}</h2><p>{m.name} 감독{m.uid === uid && ' (나)'}</p><p className="team-panel-ovr"><b>{m.teamOverall}</b>종합</p>
                <p className={`ready ${m.ready || m.uid === room.hostUid ? 'on' : ''}`}>{!m.connected ? '연결 끊김, 재접속 대기' : m.uid === room.hostUid ? '방장' : m.ready ? '준비 완료' : '준비 중'}{rtts[m.uid] !== undefined && <span> · {rtts[m.uid]}ms</span>}</p>
                {host && m.uid !== uid && <Button variant="ghost" onClick={() => void act((s, k) => s.emit('room:kick', m.uid, k))}>내보내기</Button>}</>
                : ai ? <><p className="team-panel-tag">원정</p><h2>AI 팀</h2><p>난이도에 맞춰 선수단이 구성됩니다.</p></> : <><h2>상대를 기다리는 중</h2><p>아래 코드를 친구에게 보내세요.</p></>}
            </article>
          );
        })}
        <span className="vs" aria-hidden>VS</span>
      </div>
      <div className="room-foot">
        {!ai && <button type="button" className="code" onClick={() => void copy(room.code, '방 코드')}>{room.code}<small>방 코드 복사</small></button>}
        <div className="room-start">{host ? <Button variant="primary" className="btn-xl" busy={busy} disabled={!full || !allReady} onClick={() => void act((s, k) => s.emit('room:start', k))}>경기 시작</Button>
          : <Button variant={me?.ready ? 'default' : 'primary'} className="btn-xl" busy={busy} onClick={() => void act((s, k) => s.emit('room:ready', !me?.ready, k))}>{me?.ready ? '준비 취소' : '준비 완료'}</Button>}{host && why && <small>{why}</small>}</div>
      </div>
      {!ai && !full && online.length > 0 && <section className="panel"><h2>접속 중인 친구</h2><ul className="rows">{online.map((f) => <li key={f.uid}><i className="dot dot-online" aria-hidden /><b>{f.name}</b><Button onClick={() => void inviteFriend(f.uid, f.name)}>초대</Button></li>)}</ul></section>}
      <Modal open={editing} onClose={() => setEditing(false)} title="방 설정"><RoomForm lockMode submitLabel="변경" initial={room.settings} onSubmit={saveSettings} /></Modal>
    </>
  );
}
