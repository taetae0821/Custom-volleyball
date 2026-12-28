import type { MatchDoc, TeamMatchStats } from '@cv/shared';

const ROWS: [keyof TeamMatchStats, string][] = [['kills', '공격 득점'], ['blocks', '블로킹'], ['aces', '서브 에이스'], ['digs', '디그'], ['errors', '범실']];
export function MatchStats({ match }: { match: MatchDoc }) {
  return (
    <table className="match-stats"><thead><tr><th scope="col">{match.names[0]}</th><th /><th scope="col">{match.names[1]}</th></tr></thead>
      <tbody>{ROWS.map(([k, label]) => { const [a, b] = [match.stats[0][k], match.stats[1][k]]; const sum = a + b || 1; return <tr key={k}><td>{a}</td><th scope="row">{label}<span className="split"><i style={{ width: `${(a / sum) * 100}%` }} /><i style={{ width: `${(b / sum) * 100}%` }} /></span></th><td>{b}</td></tr>; })}</tbody></table>
  );
}
