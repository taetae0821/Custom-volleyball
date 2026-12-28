import { signOut } from 'firebase/auth';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore/lite';
import { useEffect, useState, type FormEvent } from 'react';
import type { MatchDoc, TransactionDoc, TransactionKind } from '@cv/shared';
import { sound } from '../audio/sound';
import { Button, coins, Empty, PageHead } from '../components/ui';
import { api, auth, lite, errorText } from '../firebase/client';
import { useSession } from '../store/session';
import { toast } from '../store/toast';

const KIND: Record<TransactionKind, string> = { starter: '시작 지원금', sign: '직접 영입', scout: '스카우트', daily: '출석 보상', match_reward: '경기 보상' };
const when = (t: number) => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function ProfilePage() {
  const { profile, user, owned, cards } = useSession();
  const [name, setName] = useState(profile?.displayName ?? ''); const [busy, setBusy] = useState(false); const [muted, setMuted] = useState(sound.muted);
  const [matches, setMatches] = useState<MatchDoc[] | null>(null); const [ledger, setLedger] = useState<TransactionDoc[] | null>(null);
  const uid = user?.uid ?? '';
  useEffect(() => {
    if (!uid) return;
    const fail = (e: unknown) => toast.error(errorText(e));
    getDocs(query(collection(lite, 'matches'), where('uids', 'array-contains', uid), orderBy('endedAt', 'desc'), limit(10))).then((s) => setMatches(s.docs.map((d) => d.data() as MatchDoc)), fail);
    getDocs(query(collection(lite, 'transactions'), where('uid', '==', uid), orderBy('createdAt', 'desc'), limit(15))).then((s) => setLedger(s.docs.map((d) => d.data() as TransactionDoc)), fail);
  }, [uid]);
  if (!profile) return null;
  const rename = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { await api.updateProfile({ displayName: name }); toast.success('감독 이름을 바꿨습니다.'); } catch (err) { toast.error(errorText(err)); } setBusy(false); };
  const logout = () => { if (!user?.isAnonymous || window.confirm('게스트 계정은 로그아웃하면 다시 들어올 수 없습니다. 로그아웃할까요?')) void signOut(auth); };
  return (
    <>
      <PageHead title={profile.displayName} sub={`${user?.email ?? '게스트'} · ${new Date(profile.createdAt).toLocaleDateString('ko-KR')} 등록`}><Button onClick={() => { sound.setMuted(!muted); setMuted(!muted); }}>소리 {muted ? '꺼짐' : '켜짐'}</Button><Button variant="ghost" onClick={logout}>로그아웃</Button></PageHead>
      <dl className="facts facts-wide"><div><dt>승</dt><dd>{profile.wins}</dd></div><div><dt>패</dt><dd>{profile.losses}</dd></div><div><dt>보유 선수</dt><dd>{owned.size}</dd></div><div><dt>수집률</dt><dd>{cards.size ? Math.round((owned.size / cards.size) * 100) : 0}%</dd></div><div><dt>게임 머니</dt><dd>{coins(profile.coins)}</dd></div></dl>
      <form className="inline-form" onSubmit={(e) => void rename(e)}><label>감독 이름<input required minLength={2} maxLength={12} value={name} onChange={(e) => setName(e.target.value)} /></label><Button type="submit" busy={busy} disabled={name === profile.displayName}>변경</Button></form>
      <div className="two-col">
        <section className="panel"><h2>최근 경기</h2>{matches?.length === 0 && <Empty title="아직 치른 경기가 없습니다" />}<ul className="rows">{matches?.map((m) => { const won = m.uids[m.winner] === uid; return <li key={m.id}><strong className={won ? 'win' : 'loss'}>{won ? '승' : '패'}</strong><b>{m.names[0]} {m.setsWon[0]}:{m.setsWon[1]} {m.names[1]}</b><span>{m.setScores.map((s) => `${s.home}-${s.away}`).join(', ')}{m.reason === 'forfeit' && ' 몰수'} · {when(m.endedAt)}</span></li>; })}</ul></section>
        <section className="panel"><h2>게임 머니 내역</h2><ul className="rows">{ledger?.map((t) => <li key={t.id}><b>{KIND[t.kind]}</b><span>{t.kind === 'sign' || t.kind === 'scout' ? cards.get(t.cardIds[0] ?? '')?.name : ''} {when(t.createdAt)}</span><strong className={t.amount >= 0 ? 'win' : 'loss'}>{t.amount >= 0 ? '+' : ''}{coins(t.amount)}</strong></li>)}</ul></section>
      </div>
    </>
  );
}
