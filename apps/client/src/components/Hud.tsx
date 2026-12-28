import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { isFrontRow, MAX_SUBS_PER_SET, REASON_LABEL, rotationPosition } from '@cv/shared/sim';
import { sound } from '../audio/sound';
import type { InputController } from '../game/input';
import type { PracticeMatch } from '../game/practiceMatch';
import { allPlayers, type MatchSource } from '../game/types';
import { CONTROLS } from '../pages/PracticePage';
import { useMatch, type Cue } from '../store/match';
import { request, useOnline } from '../store/online';
import { toast } from '../store/toast';
import { Button } from './ui';

const CUES: Partial<Record<Cue, [string, string]>> = {
  serveCharge: ['클릭 유지', '힘을 모으고 놓으세요. 절반을 넘기면 점프 서브'],
  serveHit: ['클릭', '링이 닫힐 때 한 번 더'],
  receive: ['클릭', '리시브: 링이 닫히기 직전에'],
  toss: ['클릭 유지', '토스: 조준한 쪽으로, 길게 누를수록 높게'],
  jump: ['Space', '지금 점프'],
  spike: ['클릭', '스파이크: 조준한 곳으로'],
  block: ['Space', '블로킹: 공격 직전에'],
  free: ['클릭', '넘기기'],
  wait: ['', '준비하세요'],
};

export function Hud({ source, inputRef }: { source: MatchSource; inputRef: RefObject<InputController | null> }) {
  const [panel, setPanel] = useState<'none' | 'menu' | 'subs'>('none');
  const toggle = useCallback((p: 'menu' | 'subs') => setPanel((c) => (c === 'none' ? p : 'none')), []);
  useEffect(() => {
    const menu = () => toggle('menu'); const subs = () => toggle('subs');
    window.addEventListener('cv:menu', menu); window.addEventListener('cv:subs', subs);
    return () => { window.removeEventListener('cv:menu', menu); window.removeEventListener('cv:subs', subs); };
  }, [toggle]);
  useEffect(() => {
    if (inputRef.current) inputRef.current.blocked = panel !== 'none';
    if (source.kind === 'practice') (source as PracticeMatch).paused = panel === 'menu';
  }, [panel, inputRef, source]);
  const side = source.start.controllers[source.start.you]?.side ?? 0;
  return (
    <div className="hud">
      <Scoreboard source={source} side={side} />
      <NetInfo source={source} onMenu={() => toggle('menu')} />
      <Banner side={side} source={source} />
      <CueBar />
      <Roster source={source} side={side} onSubs={() => toggle('subs')} />
      {panel === 'menu' && <Menu source={source} onClose={() => setPanel('none')} />}
      {panel === 'subs' && <Subs source={source} side={side} onClose={() => setPanel('none')} />}
    </div>
  );
}

function Scoreboard({ source, side }: { source: MatchSource; side: 0 | 1 }) {
  const state = useMatch((s) => s.state);
  if (!state) return null;
  const t = source.start.teams;
  return (
    <div className="score" aria-label="점수판">
      {([0, 1] as const).map((i) => (
        <div key={i} className={`score-team ${i ? 'away' : 'home'}`} style={{ '--team': t[i].color } as React.CSSProperties}>
          <span className="score-name">{state.serving === i && <i title="서브권" />}{t[i].name}{i === side && <em>나</em>}</span><b>{state.score[i]}</b>
        </div>
      ))}
      <div className="score-sets"><strong>{state.setsWon[0]} : {state.setsWon[1]}</strong><span>{state.setScores.length + (state.phase === 'matchEnd' ? 0 : 1)}세트 · {state.target}점</span></div>
    </div>
  );
}
function NetInfo({ source, onMenu }: { source: MatchSource; onMenu: () => void }) {
  const { rtts, link } = useOnline(); const away = useMatch((s) => s.peerAway); const { controllers, you } = source.start;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!away) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [away]);
  const mine = rtts[controllers[you]?.uid ?? ''];
  return (
    <div className="netinfo">
      {source.kind === 'online' ? <span className={`ping ${link !== 'online' || (mine ?? 0) > 120 ? 'bad' : (mine ?? 0) > 60 ? 'mid' : 'ok'}`}>{link !== 'online' ? '재접속 중…' : `${mine ?? '-'}ms`}</span> : <span className="ping ok">연습</span>}
      <button type="button" onClick={onMenu}>메뉴 <kbd>Esc</kbd></button>
      {away && <p className="peer-away" role="status">상대의 연결이 끊겨 AI가 대신합니다. {Math.max(0, Math.ceil((away.until - now) / 1000))}초 안에 돌아오지 않으면 몰수승입니다.</p>}
      {source.kind === 'online' && link !== 'online' && <p className="peer-away" role="status">연결이 끊겼습니다. 돌아오는 동안 AI가 팀을 맡습니다.</p>}
    </div>
  );
}
function Banner({ side, source }: { side: 0 | 1; source: MatchSource }) {
  const { banner, state } = useMatch();
  if (state?.phase === 'matchEnd') return <div className="banner big" key="end"><strong>{state.winner === side ? '승리' : '패배'}</strong><span>{state.setsWon[0]} : {state.setsWon[1]}</span>{source.kind === 'practice' && <PracticeEnd />}</div>;
  if (state?.phase === 'setEnd') return <div className="banner big" key="set"><strong>세트 종료</strong><span>{state.setsWon[0]} : {state.setsWon[1]}</span></div>;
  if (!banner || state?.phase !== 'rallyEnd') return null;
  return <div key={banner.id} className={`banner ${banner.side === side ? 'ours' : 'theirs'}`}><strong>{REASON_LABEL[banner.reason]}</strong><span>{source.start.teams[banner.side].name} 득점{banner.by && ` · ${banner.by}`}</span></div>;
}
function PracticeEnd() {
  const navigate = useNavigate();
  return <Button variant="primary" onClick={() => { useMatch.getState().source?.dispose(); useMatch.getState().clear(); void navigate('/practice'); }}>연습 화면으로</Button>;
}
function CueBar() {
  const { cue, servePower, serveStage, feedback, assist } = useMatch();
  const c = CUES[cue];
  return (
    <div className="cuebar">
      {feedback && <span key={feedback.id} className={`feedback ${feedback.tone}`}>{feedback.text}</span>}
      {serveStage === 'charging' && <div className="power"><span style={{ width: `${servePower * 100}%` }} /><i /></div>}
      {c && <p className={`cue cue-${cue}`}>{c[0] && <kbd>{c[0]}</kbd>}{c[1]}</p>}
      {!assist && <small>보조 꺼짐 (Q)</small>}
    </div>
  );
}
function Roster({ source, side, onSubs }: { source: MatchSource; side: 0 | 1; onSubs: () => void }) {
  const { state, slot } = useMatch();
  const roster = useMemo(() => new Map(allPlayers(source.start, side).map((p) => [p.id, p])), [source, side]);
  if (!state) return null;
  return (
    <div className="roster">
      {state.onCourt[side].map((id, i) => { const p = roster.get(id); const pos = rotationPosition(i, state.rotations[side]); return (
        <button key={i} type="button" className={`${i === slot ? 'on' : ''} ${isFrontRow(pos) ? 'front' : ''}`} onClick={() => source.switchTo(i)}><kbd>{i + 1}</kbd><b>{p?.name}</b><span>{p?.position} · {isFrontRow(pos) ? '전위' : '후위'}</span></button>); })}
      <button type="button" className="subs-btn" onClick={onSubs}>교체 <kbd>Tab</kbd></button>
    </div>
  );
}
function Subs({ source, side, onClose }: { source: MatchSource; side: 0 | 1; onClose: () => void }) {
  const state = useMatch((s) => s.state); const [out, setOut] = useState<number | null>(null);
  const t = source.start.teams[side];
  if (!state) return null;
  const on = state.onCourt[side]; const off = [...t.starters, ...t.bench].filter((p) => !on.includes(p.id));
  const go = async (id: string) => { if (out === null) return; try { await source.substitute(out, id); onClose(); } catch (e) { toast.error(e instanceof Error ? e.message : '교체하지 못했습니다.'); } };
  return (
    <div className="overlay" role="dialog" aria-label="선수 교체"><div className="overlay-box"><header><h2>선수 교체 {state.subsUsed[side]}/{MAX_SUBS_PER_SET}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">✕</button></header>
      <p>랠리 사이에만 교체할 수 있습니다. 나갈 선수를 고른 뒤 들어올 선수를 고르세요.</p>
      <div className="subs-cols"><ul>{on.map((id, i) => { const p = allPlayers(source.start, side).find((x) => x.id === id); return <li key={i}><button type="button" className={out === i ? 'on' : ''} disabled={p?.position === 'L'} onClick={() => setOut(i)}><b>{p?.name}</b> {p?.position}</button></li>; })}</ul>
        <ul>{off.length === 0 && <li>교체 선수가 없습니다.</li>}{off.map((p) => <li key={p.id}><button type="button" disabled={out === null} onClick={() => void go(p.id)}><b>{p.name}</b> {p.position}</button></li>)}</ul></div></div></div>
  );
}
function Menu({ source, onClose }: { source: MatchSource; onClose: () => void }) {
  const navigate = useNavigate(); const { assist, camera } = useMatch(); const [muted, setMuted] = useState(sound.muted);
  const leave = async () => {
    if (source.kind === 'online') { if (!window.confirm('지금 나가면 몰수패로 기록됩니다. 나갈까요?')) return; try { await request<null>((s, k) => s.emit('room:leave', k)); } catch (e) { toast.error(e instanceof Error ? e.message : '나가지 못했습니다.'); } return; }
    source.dispose(); useMatch.getState().clear(); void navigate('/practice');
  };
  return (
    <div className="overlay" role="dialog" aria-label="경기 메뉴"><div className="overlay-box"><header><h2>경기 메뉴</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">✕</button></header>
      {source.kind === 'online' && <p>온라인 경기는 메뉴를 열어도 멈추지 않습니다.</p>}
      <div className="menu-row"><Button onClick={() => { source.setAssist(!assist); useMatch.setState({ assist: !assist }); }}>보조 {assist ? '켜짐' : '꺼짐'}</Button><Button onClick={() => useMatch.setState({ camera: camera === 'follow' ? 'broadcast' : 'follow' })}>카메라: {camera === 'follow' ? '3인칭' : '중계'}</Button><Button onClick={() => { sound.setMuted(!muted); setMuted(!muted); }}>소리 {muted ? '꺼짐' : '켜짐'}</Button></div>
      <dl className="controls">{CONTROLS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="menu-row"><Button variant="primary" onClick={onClose}>계속하기</Button><Button variant="danger" onClick={() => void leave()}>{source.kind === 'online' ? '기권하고 나가기' : '연습 끝내기'}</Button></div></div></div>
  );
}
