import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { buildAiTeam, buildMatchTeam, HOME_COLORS, levelForXp, type Gender, type MatchTeam } from '@cv/shared';
import type { FormatId } from '@cv/shared/sim';
import { AiLevel, FormatSelect } from '../components/RoomForm';
import { Button, GENDER_OPTIONS, Segmented } from '../components/ui';
import { errorText } from '../firebase/client';
import { useMatch } from '../store/match';
import { cardById, useSession } from '../store/session';
import { toast } from '../store/toast';

export const CONTROLS: [string, string][] = [
  ['W A S D', '이동'], ['마우스', '코트 위 조준'], ['왼쪽 클릭 / J', '서브, 리시브, 토스, 스파이크'], ['Space', '점프, 블로킹'], ['오른쪽 클릭 / F', '다이빙 디그'], ['1~6 / 휠', '선수 전환'], ['Q', '자동 전환·이동 보조 켜기/끄기'], ['Tab', '선수 교체'], ['C', '카메라 전환'],
];
export function PracticePage() {
  const { profile, lineups, owned } = useSession();
  const navigate = useNavigate();
  const [gender, setGender] = useState<Gender>(profile?.gender ?? 'M'); const [format, setFormat] = useState<FormatId>('quick'); const [level, setLevel] = useState(0.1); const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const { PracticeMatch } = await import('../game/practiceMatch');
      const l = lineups[gender];
      const mine: MatchTeam = l ? buildMatchTeam(l, cardById, (id) => levelForXp(owned.get(id)?.xp ?? 0), HOME_COLORS) : { ...buildAiTeam(gender, 0.5, 7), ...HOME_COLORS, name: '연습 팀' };
      const foe = buildAiTeam(gender, level, Math.floor(Math.random() * 1e6));
      useMatch.getState().begin(await PracticeMatch.create({ gender, format, teams: [mine, foe], aiLevel: level, name: profile?.displayName ?? '감독', assist: true }));
      void navigate('/match');
    } catch (e) { toast.error(errorText(e)); setBusy(false); }
  };
  return (
    <div className="practice">
      <section className="form"><Link to="/" className="back">← 돌아가기</Link><h1>연습 경기</h1><p>이 브라우저에서 혼자 하는 경기입니다. 전적과 보상은 기록되지 않습니다.</p>
        <div className="field"><span>부문</span><Segmented label="부문" value={gender} options={GENDER_OPTIONS} onChange={setGender} /></div><FormatSelect value={format} onChange={setFormat} /><AiLevel value={level} onChange={setLevel} />
        <Button variant="primary" busy={busy} onClick={() => void start()}>경기 시작</Button></section>
      <section className="panel"><h2>조작법</h2><dl className="controls">{CONTROLS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p>노란 링이 흰 원까지 줄어드는 순간에 맞춰 누르면 정확도가 올라갑니다. 토스는 길게 누를수록 높이 올라갑니다. 서브는 눌러서 힘을 모으고, 놓은 뒤 링에 맞춰 한 번 더 누르세요.</p></section>
    </div>
  );
}
