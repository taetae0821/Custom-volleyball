import { Link } from 'react-router';
import { MatchStats } from '../components/MatchStats';
import { Coin, Empty } from '../components/ui';
import { useOnline } from '../store/online';
import { useSession } from '../store/session';

export function ResultPage() {
  const { result, room } = useOnline(); const uid = useSession((s) => s.user?.uid ?? '');
  if (!result) return <Empty title="표시할 경기 결과가 없습니다"><Link className="btn btn-primary" to="/rooms">멀티플레이로</Link></Empty>;
  const { match, reward, saved } = result; const won = match.uids[match.winner] === uid;
  return (
    <div className={`result ${won ? 'won' : 'lost'}`}>
      <h1>{won ? '승리' : '패배'}</h1>{match.reason === 'forfeit' && <p>{won ? '상대가 경기를 떠나 몰수승으로 끝났습니다.' : '경기를 떠나 몰수패로 끝났습니다.'}</p>}
      <p className="result-score"><span>{match.names[0]}</span><b>{match.setsWon[0]} : {match.setsWon[1]}</b><span>{match.names[1]}</span></p>
      <ol className="set-scores">{match.setScores.map((s, i) => <li key={i}>{s.home}-{s.away}</li>)}</ol>
      <div className="panel"><MatchStats match={match} /></div>
      {saved ? reward && reward.coins > 0 && <p className="reward">보상 <Coin n={reward.coins} /> · 출전 선수 경험치 +{reward.xp}</p> : <p className="form-error">경기 기록을 저장하지 못해 보상이 지급되지 않았습니다.</p>}
      <div className="menu-row"><Link className="btn btn-primary" to={room ? `/rooms/${room.code}` : '/rooms'}>{room ? '대기실로' : '방 목록으로'}</Link><Link className="btn btn-ghost" to="/">로비로</Link></div>
    </div>
  );
}
