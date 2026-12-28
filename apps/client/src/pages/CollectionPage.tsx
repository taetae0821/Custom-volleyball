import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { CardFilters, useCardFilter } from '../components/CardFilters';
import { PlayerCard } from '../components/PlayerCard';
import { Empty, PageHead } from '../components/ui';
import { useSession } from '../store/session';

export function CollectionPage() {
  const { cards, owned, profile } = useSession();
  const navigate = useNavigate();
  const mine = useMemo(() => [...owned.keys()].flatMap((id) => { const c = cards.get(id); return c ? [c] : []; }), [owned, cards]);
  const { f, set, list } = useCardFilter(mine, profile?.gender ?? 'M');
  return (
    <>
      <PageHead title="보유 선수" sub={`전체 ${cards.size}장 중 ${mine.length}장을 모았습니다.`}><Link className="btn btn-primary" to="/scout">선수 영입</Link></PageHead>
      <CardFilters f={f} set={set} count={list.length} />
      {list.length === 0 && <Empty title="해당하는 보유 선수가 없습니다"><p>필터를 바꾸거나 새 선수를 영입하세요.</p></Empty>}
      <div className="card-grid">{list.map((c) => <PlayerCard key={c.id} card={c} xp={owned.get(c.id)?.xp ?? 0} onClick={() => void navigate(`/players/${c.id}`)} />)}</div>
    </>
  );
}
