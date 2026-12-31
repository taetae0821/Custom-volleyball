import { Link, useNavigate, useParams } from 'react-router';
import { GRADE_LABEL, MAX_LEVEL, POSITION_LABEL, xpForLevel } from '@cv/shared';
import { currentStats, PlayerCard, Radar, StatBars, TraitList } from '../components/PlayerCard';
import { Coin, Empty, PageHead, Spinner } from '../components/ui';
import { useSession } from '../store/session';

export function PlayerPage() {
  const { cardId = '' } = useParams();
  const { cards, owned } = useSession();
  const navigate = useNavigate();
  if (cards.size === 0) return <Spinner />;
  const card = cards.get(cardId);
  if (!card) return <Empty title="선수를 찾을 수 없습니다"><Link to="/collection">보유 선수로 돌아가기</Link></Empty>;
  const mine = owned.get(card.id);
  const { stats, level } = currentStats(card, mine?.xp ?? 0);
  const from = xpForLevel(level), to = xpForLevel(level + 1);
  const seasons = [...cards.values()].filter((c) => c.playerId === card.playerId);
  return (
    <>
      <PageHead title={card.name} sub={`${card.teamName} · ${POSITION_LABEL[card.position]}`} />
      <div className="player-detail">
        <PlayerCard card={card} xp={mine?.xp} size="lg" />
        <section className="panel">
          <h2>능력치</h2><StatBars stats={stats} base={card.stats} />
          <h2>특성</h2><TraitList traits={card.traits} />
          {mine ? <div className="growth"><h3>성장 레벨 {level}</h3><div className="xp"><span style={{ width: level >= MAX_LEVEL ? '100%' : `${((mine.xp - from) / (to - from)) * 100}%` }} /></div><p>{level >= MAX_LEVEL ? '최대 레벨입니다.' : `다음 레벨까지 경험치 ${to - mine.xp}. 선발이나 리베로로 경기를 끝까지 치르면 오릅니다.`}</p></div>
            : <p>보유하지 않은 선수입니다. 직접 영입 가격은 <Coin n={card.price} />입니다. <Link to="/scout">영입하러 가기</Link></p>}
        </section>
        <section className="panel"><Radar stats={stats} />
          <dl className="facts"><div><dt>국적</dt><dd>{card.nationality}</dd></div><div><dt>키</dt><dd>{card.heightCm}cm</dd></div><div><dt>등번호</dt><dd>{card.jerseyNumber}</dd></div><div><dt>시즌</dt><dd>{card.season}</dd></div><div><dt>등급</dt><dd>{GRADE_LABEL[card.grade]}</dd></div></dl>
          <p className="footnote">능력치와 특성은 공개된 정규리그 기록으로 이 게임이 추정한 값이며, 한국배구연맹이나 구단의 공식 평가가 아닙니다.</p></section>
      </div>
      {seasons.length > 1 && <section className="seasons"><h2>시즌 카드</h2><div className="card-grid">{seasons.map((c) => <PlayerCard key={c.id} card={c} selected={c.id === card.id} dim={!owned.has(c.id)} footer={owned.has(c.id) ? '보유 중' : '미보유'} onClick={() => void navigate(`/players/${c.id}`)} />)}</div></section>}
    </>
  );
}
