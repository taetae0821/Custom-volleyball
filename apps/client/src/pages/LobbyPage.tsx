import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { kstDate, lineupOverall, type RoomView } from '@cv/shared';
import { currentStats, PlayerCard } from '../components/PlayerCard';
import { Button, Coin } from '../components/ui';
import { api, errorText } from '../firebase/client';
import { request } from '../store/online';
import { useSession } from '../store/session';
import { toast } from '../store/toast';

const LobbyStage = lazy(() => import('../components/LobbyStage'));

export function LobbyPage() {
  const { profile, cards, owned, lineups } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false); const [claiming, setClaiming] = useState(false);
  const gender = profile?.gender ?? 'M';
  const lineup = lineups[gender];
  const xpOf = (id: string) => owned.get(id)?.xp ?? 0;
  const ovr = (id: string) => { const c = cards.get(id); return c ? currentStats(c, xpOf(id)).overall : undefined; };
  const aces = useMemo(() => (lineup?.starters ?? []).flatMap((id) => { const c = cards.get(id); return c ? [c] : []; }).sort((a, b) => b.overall - a.overall).slice(0, 3), [lineup, cards]);
  if (!profile) return null;
  const canClaim = profile.lastDailyClaim !== kstDate(Date.now());
  const games = profile.wins + profile.losses;

  const quickAi = async () => {
    setBusy(true);
    try {
      const room = await request<RoomView>((s, k) => s.emit('room:create', { name: 'AI 대전', gender, format: 'quick', mode: 'ai', isPrivate: true, aiLevel: 0.4 }, k));
      void navigate(`/rooms/${room.code}`);
    } catch (e) { toast.error(errorText(e)); setBusy(false); }
  };
  const claim = async () => {
    setClaiming(true);
    try { const r = await api.claimDaily({}); toast.success(`출석 보상 ${r.coins.toLocaleString()}을 받았습니다.`); } catch (e) { toast.error(errorText(e)); }
    setClaiming(false);
  };
  return (
    <div className="lobby">
      <section className="lobby-hero">
        <Suspense fallback={null}><LobbyStage cards={aces} gender={gender} /></Suspense>
        <div className="lobby-title">
          <h1>{lineup?.name ?? '팀을 편성하세요'}</h1>
          <p><b>{lineup ? lineupOverall(lineup, ovr) : '-'}</b> 팀 종합 능력치</p>
          <div className="lobby-cta"><Link className="btn btn-primary btn-xl" to="/rooms">친구와 대전</Link><Button className="btn-xl" busy={busy} onClick={() => void quickAi()}>AI 대전</Button><Link className="btn btn-ghost btn-xl" to="/practice">연습 경기</Link></div>
        </div>
      </section>
      <section className="lobby-side">
        <div className="panel record"><h2>전적</h2>{games === 0 ? <p>아직 친구와 치른 경기가 없습니다.</p> : <p className="record-big"><b>{profile.wins}</b>승 <b>{profile.losses}</b>패 <span>승률 {Math.round((profile.wins / games) * 100)}%</span></p>}</div>
        <div className="panel daily"><h2>출석 보상</h2><p><Coin n={1500} /> 매일 자정(한국 시간)에 다시 받을 수 있습니다.</p><Button variant={canClaim ? 'primary' : 'default'} disabled={!canClaim} busy={claiming} onClick={() => void claim()}>{canClaim ? '받기' : '오늘 받음'}</Button></div>
        <div className="panel"><h2>주축 선수</h2><div className="mini-cards">{aces.map((c) => <PlayerCard key={c.id} card={c} xp={xpOf(c.id)} size="sm" onClick={() => void navigate(`/players/${c.id}`)} />)}</div></div>
      </section>
    </div>
  );
}
