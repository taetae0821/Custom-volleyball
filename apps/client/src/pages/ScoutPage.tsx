import { useMemo, useRef, useState } from 'react';
import { GRADE_LABEL, GRADES, POSITION_LABEL, SCOUT_PACKS, type Gender, type PackId, type PlayerCardDoc } from '@cv/shared';
import { sound } from '../audio/sound';
import { CardFilters, useCardFilter } from '../components/CardFilters';
import { PlayerCard, StatBars, TraitList } from '../components/PlayerCard';
import { Button, Coin, Empty, GENDER_OPTIONS, Modal, PageHead, Segmented } from '../components/ui';
import { newRequestId, api, errorText } from '../firebase/client';
import { useSession } from '../store/session';
import { toast } from '../store/toast';

export function ScoutPage() {
  const [tab, setTab] = useState<'scout' | 'market'>('scout');
  return (
    <>
      <PageHead title="선수 영입" sub="확률로 뽑는 스카우트와, 원하는 선수를 바로 데려오는 직접 영입이 있습니다.">
        <Segmented label="영입 방식" value={tab} options={[{ value: 'scout', label: '스카우트' }, { value: 'market', label: '직접 영입' }]} onChange={setTab} />
      </PageHead>
      {tab === 'scout' ? <Packs /> : <Market />}
    </>
  );
}

function Packs() {
  const { profile, cards } = useSession();
  const [gender, setGender] = useState<Gender>(profile?.gender ?? 'M');
  const [busy, setBusy] = useState<PackId | null>(null);
  const [got, setGot] = useState<{ card: PlayerCardDoc; duplicate: boolean; refund: number } | null>(null);
  /** 응답을 못 받고 다시 누르면 같은 요청 번호를 보내 이중 결제를 막는다 */
  const pending = useRef<{ key: string; id: string } | null>(null);
  const draw = async (packId: PackId) => {
    setBusy(packId);
    const key = `${packId}-${gender}`;
    if (pending.current?.key !== key) pending.current = { key, id: newRequestId() };
    try {
      const r = await api.scoutPlayer({ packId, gender, requestId: pending.current.id });
      pending.current = null;
      const card = cards.get(r.cardId);
      if (card) { setGot({ card, duplicate: r.duplicate, refund: r.refund }); sound.reveal(card.grade === 'ELITE' || card.grade === 'LEGEND'); }
    } catch (e) {
      const text = errorText(e);
      if (!text.startsWith('서버에 연결')) pending.current = null;
      toast.error(text);
    }
    setBusy(null);
  };
  return (
    <>
      <Segmented label="부문" value={gender} options={GENDER_OPTIONS} onChange={setGender} />
      <div className="packs">
        {Object.values(SCOUT_PACKS).map((p) => (
          <article key={p.id} className={`pack pack-${p.id}`}>
            <h2>{p.name}</h2><p>{p.description}</p>
            <table><caption>등급별 확률</caption><tbody>{GRADES.filter((g) => p.odds[g] > 0).map((g) => <tr key={g} className={`grade-${g}`}><th scope="row">{GRADE_LABEL[g]}</th><td><span style={{ width: `${p.odds[g] * 100}%` }} /></td><td>{(p.odds[g] * 100).toFixed(1)}%</td></tr>)}</tbody></table>
            <Button variant="primary" busy={busy === p.id} disabled={busy !== null || (profile?.coins ?? 0) < p.price} onClick={() => void draw(p.id)}><Coin n={p.price} /> 스카우트</Button>
            {(profile?.coins ?? 0) < p.price && <small>게임 머니가 부족합니다.</small>}
          </article>
        ))}
      </div>
      <p className="footnote">이미 보유한 카드가 나오면 카드 가격의 40%(최대 스카우트 비용)를 돌려받습니다. 게임 머니는 경기와 출석으로만 얻으며 현금으로 살 수 없습니다.</p>
      <Modal open={got !== null} onClose={() => setGot(null)} title={got?.duplicate ? '이미 보유한 선수입니다' : '새 선수를 영입했습니다'}>
        {got && <div className="reveal"><div className="reveal-card"><PlayerCard card={got.card} size="lg" /></div>
          {got.duplicate ? <p>중복 보상으로 <Coin n={got.refund} />을 돌려받았습니다.</p> : <p>{POSITION_LABEL[got.card.position]} · {got.card.season} 시즌</p>}
          <Button variant="primary" onClick={() => setGot(null)}>확인</Button></div>}
      </Modal>
    </>
  );
}

function Market() {
  const { cards, owned, profile } = useSession();
  const all = useMemo(() => [...cards.values()], [cards]);
  const { f, set, list } = useCardFilter(all, profile?.gender ?? 'M');
  const [pick, setPick] = useState<PlayerCardDoc | null>(null);
  const [requestId, setRequestId] = useState(''); const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(40);
  const open = (c: PlayerCardDoc) => { setPick(c); setRequestId(newRequestId()); };
  const sign = async () => {
    if (!pick) return;
    setBusy(true);
    try { await api.signPlayer({ cardId: pick.id, requestId }); toast.success(`${pick.name} 선수를 영입했습니다.`); setPick(null); } catch (e) { toast.error(errorText(e)); }
    setBusy(false);
  };
  const short = pick ? pick.price - (profile?.coins ?? 0) : 0;
  return (
    <>
      <CardFilters f={f} set={set} count={list.length} />
      {list.length === 0 && <Empty title="조건에 맞는 선수가 없습니다"><p>필터를 줄여 보세요.</p></Empty>}
      <div className="card-grid">{list.slice(0, limit).map((c) => <PlayerCard key={c.id} card={c} onClick={() => open(c)} dim={owned.has(c.id)} footer={owned.has(c.id) ? '보유 중' : <Coin n={c.price} />} />)}</div>
      {list.length > limit && <Button className="more" onClick={() => setLimit(limit + 40)}>더 보기</Button>}
      <Modal open={pick !== null} onClose={() => setPick(null)} title="직접 영입" wide>
        {pick && <div className="sign"><PlayerCard card={pick} size="lg" /><div><h3>{pick.name}</h3><p>{pick.teamName} · {POSITION_LABEL[pick.position]} · {pick.heightCm}cm</p><StatBars stats={pick.stats} /><TraitList traits={pick.traits} />
          {owned.has(pick.id) ? <p>이미 보유한 선수입니다.</p> : <><Button variant="primary" busy={busy} disabled={short > 0} onClick={() => void sign()}><Coin n={pick.price} /> 영입하기</Button>{short > 0 && <p className="form-error">{short.toLocaleString()} 부족합니다.</p>}</>}
        </div></div>}
      </Modal>
    </>
  );
}
