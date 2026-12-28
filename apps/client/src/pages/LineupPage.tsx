import { useEffect, useMemo, useState } from 'react';
import { autoLineup, lineupOverall, MAX_BENCH, POSITION_LABEL, RECOMMENDED_ROTATION, validateLineup, type Gender, type LineupInput, type PlayerCardDoc } from '@cv/shared';
import { isFrontRow, liberoSlot, slotAtPosition } from '@cv/shared/sim';
import { currentStats, PlayerCard, Portrait } from '../components/PlayerCard';
import { Button, Empty, GENDER_OPTIONS, Modal, PageHead, Segmented } from '../components/ui';
import { api, errorText } from '../firebase/client';
import { useSession } from '../store/session';
import { toast } from '../store/toast';

type Target = { kind: 'starter'; index: number } | { kind: 'libero' } | { kind: 'bench'; index: number };
/** 화면 배치: 위쪽이 네트. 4-3-2 / 5-6-1 */
const COURT_ORDER = [4, 3, 2, 5, 6, 1] as const;
const blank = (gender: Gender): LineupInput => ({ gender, name: '나의 팀', starters: ['', '', '', '', '', ''], libero: null, bench: [] });

export function LineupPage() {
  const { cards, owned, lineups, profile } = useSession();
  const [gender, setGender] = useState<Gender>(profile?.gender ?? 'M');
  const saved = lineups[gender];
  const [draft, setDraft] = useState<LineupInput>(blank(gender));
  const [rot, setRot] = useState(0);
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDraft(saved ? { gender, name: saved.name, starters: [...saved.starters], libero: saved.libero, bench: [...saved.bench] } : blank(gender));
    setRot(0);
  }, [saved, gender]);

  const look = (id: string) => cards.get(id);
  const ovr = (id: string) => { const c = look(id); return c ? currentStats(c, owned.get(id)?.xp ?? 0).overall : undefined; };
  const check = useMemo(() => validateLineup(draft, (id) => cards.get(id), new Set(owned.keys())), [draft, cards, owned]);
  const mine = useMemo(() => [...owned.keys()].flatMap((id) => { const c = cards.get(id); return c && c.gender === gender ? [c] : []; }), [owned, cards, gender]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved ? { gender, name: saved.name, starters: saved.starters, libero: saved.libero, bench: saved.bench } : blank(gender));
  const libSlot = draft.libero && draft.starters.every((id) => look(id)) ? liberoSlot((s) => (look(draft.starters[s] ?? '') as PlayerCardDoc).position, rot, true) : null;

  const place = (id: string | null) => {
    if (!target) return;
    setDraft((d) => {
      const n: LineupInput = { ...d, starters: [...d.starters], bench: [...d.bench] };
      if (id) {
        // 이미 배치된 선수를 고르면 자리를 맞바꾼다
        const outgoing = target.kind === 'starter' ? n.starters[target.index] ?? '' : target.kind === 'libero' ? n.libero ?? '' : n.bench[target.index] ?? '';
        const si = n.starters.indexOf(id); if (si >= 0) n.starters[si] = outgoing;
        const bi = n.bench.indexOf(id); if (bi >= 0) { if (outgoing) n.bench[bi] = outgoing; else n.bench.splice(bi, 1); }
        if (n.libero === id) n.libero = null;
      }
      if (target.kind === 'starter') n.starters[target.index] = id ?? '';
      else if (target.kind === 'libero') n.libero = id;
      else if (id) { if (target.index < n.bench.length) n.bench[target.index] = id; else if (!n.bench.includes(id)) n.bench.push(id); } else n.bench.splice(target.index, 1);
      return n;
    });
    setTarget(null);
  };
  const save = async () => {
    setBusy(true);
    try { await api.saveLineup(draft); toast.success('팀 편성을 저장했습니다.'); } catch (e) { toast.error(errorText(e)); }
    setBusy(false);
  };
  const wanted = target?.kind === 'starter' ? RECOMMENDED_ROTATION[target.index] : target?.kind === 'libero' ? 'L' : undefined;
  const current = target?.kind === 'starter' ? draft.starters[target.index] : target?.kind === 'libero' ? draft.libero : target ? draft.bench[target.index] : null;
  const options = mine.filter((c) => (target?.kind === 'libero' ? c.position === 'L' : c.position !== 'L'))
    .sort((a, b) => Number(b.position === wanted) - Number(a.position === wanted) || (ovr(b.id) ?? 0) - (ovr(a.id) ?? 0));

  return (
    <>
      <PageHead title="팀 편성" sub="1번 자리 선수가 첫 서브를 넣고, 서브권을 되찾을 때마다 시계 방향으로 한 칸씩 돕니다.">
        <Segmented label="부문" value={gender} options={GENDER_OPTIONS} onChange={setGender} />
        <Button onClick={() => { setDraft(autoLineup(mine, gender, draft.name)); setRot(0); }}>자동 편성</Button>
        <Button variant="primary" busy={busy} disabled={!check.ok || !dirty} onClick={() => void save()}>{dirty ? '저장' : '저장됨'}</Button>
      </PageHead>
      <div className="lineup">
        <section className="court-wrap">
          <div className="lineup-bar"><label>팀 이름<input value={draft.name} maxLength={20} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label><p className="team-ovr"><b>{lineupOverall(draft, ovr)}</b>종합</p></div>
          <div className="court" aria-label="코트 배치"><span className="court-net">네트</span>
            {COURT_ORDER.map((pos) => {
              const slot = slotAtPosition(pos, rot); const id = draft.starters[slot] ?? ''; const c = look(id);
              const lib = libSlot === slot && rot > 0 ? look(draft.libero ?? '') : undefined; const show = lib ?? c;
              return (
                <button key={pos} type="button" className={`spot ${isFrontRow(pos) ? 'front' : 'back'} ${show ? `grade-${show.grade}` : 'is-empty'}`} onClick={() => setTarget({ kind: 'starter', index: slot })}>
                  <i>{pos}</i>{show ? <><Portrait card={show} /><b>{show.name}</b><span>{show.position} {ovr(show.id)}</span>{lib && <em>{c?.name} 교대</em>}</> : <span>{POSITION_LABEL[RECOMMENDED_ROTATION[slot] ?? 'OH']} 배치</span>}
                </button>
              );
            })}
          </div>
          <div className="rot"><Button onClick={() => setRot((rot + 5) % 6)} aria-label="이전 로테이션">◀</Button><span>{rot === 0 ? '시작 로테이션' : `${rot}번 회전 후`}</span><Button onClick={() => setRot((rot + 1) % 6)} aria-label="다음 로테이션">▶</Button></div>
        </section>
        <section className="lineup-side">
          <div className={`panel checks ${check.ok ? 'ok' : 'bad'}`} role="status"><h2>{check.ok ? '규칙에 맞는 라인업입니다' : '저장할 수 없습니다'}</h2>{(check.errors.length > 0 || check.warnings.length > 0) && <ul>{check.errors.map((e) => <li key={e} className="err">{e}</li>)}{check.warnings.map((e) => <li key={e}>{e}</li>)}</ul>}</div>
          <div className="panel"><h2>리베로</h2><SlotRow card={look(draft.libero ?? '')} ovr={ovr(draft.libero ?? '')} empty="리베로 배치" onClick={() => setTarget({ kind: 'libero' })} /><p className="footnote">후위 미들 블로커와 자동으로 교대합니다.</p></div>
          <div className="panel"><h2>교체 선수 {draft.bench.length}/{MAX_BENCH}</h2>{draft.bench.map((id, i) => <SlotRow key={id} card={look(id)} ovr={ovr(id)} empty="" onClick={() => setTarget({ kind: 'bench', index: i })} />)}{draft.bench.length < MAX_BENCH && <SlotRow empty="교체 선수 추가" onClick={() => setTarget({ kind: 'bench', index: draft.bench.length })} />}</div>
        </section>
      </div>
      <Modal open={target !== null} onClose={() => setTarget(null)} title={target?.kind === 'starter' ? `${target.index + 1}번 자리에 배치` : target?.kind === 'libero' ? '리베로 선택' : '교체 선수 선택'} wide>
        {current && <Button variant="danger" onClick={() => place(null)}>이 자리 비우기</Button>}
        {options.length === 0 ? <Empty title="배치할 수 있는 선수가 없습니다"><p>선수 영입에서 해당 포지션 선수를 데려오세요.</p></Empty>
          : <div className="card-grid card-grid-sm">{options.map((c) => <PlayerCard key={c.id} size="sm" card={c} xp={owned.get(c.id)?.xp ?? 0} selected={c.id === current} footer={draft.starters.includes(c.id) ? `${draft.starters.indexOf(c.id) + 1}번 자리` : draft.bench.includes(c.id) ? '교체' : POSITION_LABEL[c.position]} onClick={() => place(c.id)} />)}</div>}
      </Modal>
    </>
  );
}
function SlotRow({ card, ovr, empty, onClick }: { card?: PlayerCardDoc; ovr?: number; empty: string; onClick: () => void }) {
  return <button type="button" className={`slot-row ${card ? `grade-${card.grade}` : 'is-empty'}`} onClick={onClick}>{card ? <><Portrait card={card} /><b>{card.name}</b><span>{POSITION_LABEL[card.position]}</span><strong>{ovr}</strong></> : <span>{empty}</span>}</button>;
}
