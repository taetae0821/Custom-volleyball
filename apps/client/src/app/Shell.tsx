import { Link, NavLink, Outlet } from 'react-router';
import { Button, Coin, Empty, Spinner } from '../components/ui';
import { reconnectHere, useOnline } from '../store/online';
import { loadCatalog, useSession } from '../store/session';

const NAV = [['/', '로비'], ['/scout', '선수 영입'], ['/collection', '보유 선수'], ['/lineup', '팀 편성'], ['/rooms', '멀티플레이'], ['/friends', '친구']] as const;

export function LinkBadge() {
  const { link, rtts, error } = useOnline();
  const uid = useSession((s) => s.user?.uid ?? '');
  const ms = rtts[uid];
  const text = link === 'online' ? (ms !== undefined ? `온라인 ${ms}ms` : '온라인') : link === 'replaced' ? '다른 기기에서 접속 중' : '서버 연결 중';
  return <span className={`link link-${link}`} title={error ?? undefined}><i aria-hidden />{text}</span>;
}
export function Shell() {
  const profile = useSession((s) => s.profile);
  const pending = useSession((s) => s.friendships.filter((f) => f.status === 'pending' && f.requestedBy !== s.user?.uid).length);
  const { room, link } = useOnline();
  const ready = useSession((s) => s.cards.size > 0); const catalogError = useSession((s) => s.catalogError);
  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand"><img src="/favicon.svg" alt="" />커스텀 발리볼</Link>
        <nav aria-label="주 메뉴">{NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}{to === '/friends' && pending > 0 && <sup>{pending}</sup>}</NavLink>)}</nav>
        <div className="topbar-right"><LinkBadge />{profile && <Coin n={profile.coins} />}{profile && <NavLink to="/profile" className="me">{profile.displayName}</NavLink>}</div>
      </header>
      {link === 'replaced' && <div className="notice">다른 창이나 기기에서 접속해 이 창의 게임 연결이 끊겼습니다. <Button onClick={reconnectHere}>여기서 계속하기</Button></div>}
      {room && !window.location.pathname.startsWith('/rooms/') && <div className="notice">참가 중인 방: {room.settings.name} <Link className="btn btn-default" to={`/rooms/${room.code}`}>대기실로 돌아가기</Link></div>}
      <main>{ready ? <Outlet /> : catalogError ? <Empty title="선수 정보를 불러오지 못했습니다"><p>{catalogError}</p><Button variant="primary" onClick={() => void loadCatalog()}>다시 시도</Button></Empty> : <Spinner text="선수 정보를 불러오는 중" />}</main>
    </div>
  );
}
