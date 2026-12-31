import { memo, useState } from 'react';
import { getCatalog, GRADE_LABEL, grownStats, levelForXp, overallFor, POSITION_LABEL, STAT_KEYS, STAT_LABEL, TRAITS, type PlayerCardDoc, type Stats, type TraitId } from '@cv/shared';
import { useSession } from '../store/session';

const hash = (s: string): number => { let h = 11; for (const c of s) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h; };
const SKIN = ['#f0c4a0', '#e6b48c', '#dba67e', '#f3cdb0', '#cf9870'];
const HAIR = ['#17120f', '#241a14', '#33231a', '#46301f', '#101014'];

/** 경기에 나오는 3D 선수의 상반신 이미지 (npm run portraits). 아직 굽지 않은 선수는 그림으로 대신한다. 실제 사진은 사용권이 확인된 경우에만 photoUrl 로 들어온다. */
export const Portrait = memo(function Portrait({ card }: { card: PlayerCardDoc }) {
  const src = card.photoUrl ?? `/portraits/${card.playerId}-${card.teamId}.webp`;
  const [failed, setFailed] = useState('');
  return failed === src ? <DrawnPortrait card={card} /> : <img src={src} alt="" className="portrait" loading="lazy" decoding="async" onError={() => setFailed(src)} />;
});

function DrawnPortrait({ card }: { card: PlayerCardDoc }) {
  const team = useSession((s) => s.teams.get(card.teamId)) ?? getCatalog().teams.find((t) => t.id === card.teamId);
  const h = hash(card.playerId);
  const skin = SKIN[h % 5]; const hair = HAIR[(h >>> 3) % 5]; const main = team?.primaryColor ?? '#1f6feb'; const sub = team?.secondaryColor ?? '#fff';
  const f = card.gender === 'F'; const style = (h >>> 6) % 3; const w = f ? 25 : 27 + ((h >>> 9) % 3);
  return (
    <svg className="portrait" viewBox="0 0 120 120" aria-hidden>
      {f && <path d={style === 0 ? 'M38 42Q34 82 44 96H76Q86 82 82 42Z' : 'M76 28Q100 34 94 74Q90 84 86 70Q88 48 74 42Z'} fill={hair} />}
      <path d={`M14 122Q16 92 44 87L60 95L76 87Q104 92 106 122Z`} fill={main} />
      <path d="M44 87L60 101L76 87L71 84H49Z" fill={sub} opacity=".9" />
      <path d="M50 70H70V87Q60 97 50 87Z" fill={skin} /><path d="M50 76Q60 84 70 76V81Q60 90 50 81Z" fill="#000" opacity=".14" />
      <path d={`M${60 - w} 48Q${60 - w} 20 60 20T${60 + w} 48Q${59 + w} 68 ${66 + (h % 3)} 77Q60 82 ${54 - (h % 3)} 77Q${61 - w} 68 ${60 - w} 48Z`} fill={skin} />
      <ellipse cx={60 - w} cy="53" rx="3.500" ry="6" fill={skin} /><ellipse cx={60 + w} cy="53" rx="3.500" ry="6" fill={skin} />
      {style === 0 && <path d={`M${59 - w} 50Q${55 - w} 12 60 12T${61 + w} 50Q${58 + w} 36 74 32Q56 38 46 30Q${62 - w} 36 ${59 - w} 50Z`} fill={hair} />}
      {style === 1 && <path d={`M${59 - w} 50Q${54 - w} 10 62 11T${61 + w} 50L${58 + w} 38Q60 24 ${62 - w} 38Z`} fill={hair} />}
      {style === 2 && <path d={`M${59 - w} 52Q${53 - w} 9 60 10T${61 + w} 52L${57 + w} 40Q70 40 58 29Q52 40 ${62 - w} 41Z`} fill={hair} />}
      <path d="M44 47Q49 44 54 47M66 47Q71 44 76 47" stroke={hair} strokeWidth="2.400" fill="none" strokeLinecap="round" />
      <ellipse cx="49.500" cy="53" rx="2.700" ry="2.300" fill="#1a1512" /><ellipse cx="70.500" cy="53" rx="2.700" ry="2.300" fill="#1a1512" />
      <path d="M60 54L58 62H61.500" stroke="#000" strokeOpacity=".22" strokeWidth="1.800" fill="none" /><path d="M54 69Q60 72 66 69" stroke="#8a4238" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function currentStats(card: PlayerCardDoc, xp: number): { stats: Stats; overall: number; level: number } {
  const level = levelForXp(xp);
  const stats = grownStats(card.stats, level);
  return { stats, level, overall: overallFor(card.position, stats) };
}

export function PlayerCard({ card, xp, size = 'md', onClick, selected, footer, dim }: {
  card: PlayerCardDoc; xp?: number; size?: 'sm' | 'md' | 'lg'; onClick?: () => void; selected?: boolean; footer?: React.ReactNode; dim?: boolean;
}) {
  const { overall, level } = currentStats(card, xp ?? 0);
  const inner = (
    <>
      <span className="pc-top"><b className="pc-ovr">{overall}</b><span className="pc-pos">{card.position}</span><span className="pc-season">{card.season}</span></span>
      <Portrait card={card} />
      <span className="pc-name">{card.name}</span>
      <span className="pc-meta">{card.teamName} · {card.heightCm}cm</span>
      {size !== 'sm' && <span className="pc-grade">{GRADE_LABEL[card.grade]}{xp !== undefined && <em>Lv.{level}</em>}</span>}
      {size === 'md' && <span className="pc-traits">{card.traits.map((t) => <i key={t} data-group={TRAITS[t].group}>{TRAITS[t].label}</i>)}</span>}
      {footer && <span className="pc-foot">{footer}</span>}
    </>
  );
  const cls = `pcard pcard-${size} grade-${card.grade} ${selected ? 'is-selected' : ''} ${dim ? 'is-dim' : ''}`;
  return onClick
    ? <button type="button" className={cls} onClick={onClick} aria-label={`${card.name}, ${POSITION_LABEL[card.position]}, 종합 ${overall}`}>{inner}</button>
    : <div className={cls}>{inner}</div>;
}

export function TraitList({ traits }: { traits: readonly TraitId[] }) {
  return <ul className="traits" aria-label="선수 특성">{traits.map((t) => <li key={t} data-group={TRAITS[t].group}><b>{TRAITS[t].label}</b><span>{TRAITS[t].effect}</span></li>)}</ul>;
}

export function StatBars({ stats, base }: { stats: Stats; base?: Stats }) {
  return (
    <dl className="stat-bars">
      {STAT_KEYS.map((k) => (
        <div key={k}><dt>{STAT_LABEL[k]}</dt><dd><span style={{ width: `${stats[k]}%` }} data-tier={stats[k] >= 85 ? 'hi' : stats[k] >= 65 ? 'mid' : 'lo'} /></dd>
          <b>{stats[k]}{base && stats[k] > base[k] && <small>+{stats[k] - base[k]}</small>}</b></div>
      ))}
    </dl>
  );
}
export function Radar({ stats }: { stats: Stats }) {
  const c = 110, R = 78; const n = STAT_KEYS.length;
  const pt = (i: number, r: number) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return `${c + Math.cos(a) * r},${c + Math.sin(a) * r}`; };
  const poly = (f: (i: number) => number) => STAT_KEYS.map((_, i) => pt(i, f(i))).join(' ');
  return (
    <svg className="radar" viewBox="0 0 220 220" role="img" aria-label="능력치 분포">
      {[0.25, 0.5, 0.75, 1].map((k) => <polygon key={k} points={poly(() => R * k)} fill="none" stroke="var(--line)" />)}
      {STAT_KEYS.map((k, i) => <line key={k} x1={c} y1={c} x2={pt(i, R).split(',')[0]} y2={pt(i, R).split(',')[1]} stroke="var(--line)" />)}
      <polygon points={poly((i) => (stats[STAT_KEYS[i] as keyof Stats] / 100) * R)} fill="var(--accent)" fillOpacity=".25" stroke="var(--accent)" strokeWidth="2" />
      {STAT_KEYS.map((k, i) => { const [x, y] = pt(i, R + 17).split(','); return <text key={k} x={x} y={y} textAnchor="middle" dominantBaseline="middle">{STAT_LABEL[k].replace(' 속도', '')}</text>; })}
    </svg>
  );
}
