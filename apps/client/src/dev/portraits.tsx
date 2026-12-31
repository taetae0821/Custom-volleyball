/** npm run portraits 가 여는 개발용 페이지. 배포 빌드에는 들어가지 않는다. */
import '@fontsource/barlow-condensed/700.css';
import 'pretendard/dist/web/variable/pretendardvariable.css';
import { advance, Canvas, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getCatalog, toMatchPlayer, type MatchTeam, type PlayerCardDoc } from '@cv/shared';
import type { Kit } from '../game/scene/kit';
import { StageLights } from '../game/scene/lights';
import { Actor } from '../game/scene/Players';
import { emptyFrame } from '../game/types';

const { cards, teams } = getCatalog();
const keyOf = (c: PlayerCardDoc) => `${c.playerId}-${c.teamId}`;
const query = new URLSearchParams(location.search); const full = query.has('full'); const sex = query.get('sex'); const only = Number(query.get('n') ?? 0);
let jobs = [...new Map(cards.map((c) => [keyOf(c), c])).values()].filter((c) => !sex || c.gender === sex);
if (query.has('foreign')) jobs = jobs.filter((c) => c.nationality !== '한국');
if (only) { const step = Math.max(1, Math.floor(jobs.length / only)); jobs = jobs.filter((_, i) => i % step === 0).slice(0, only); }
const out = window as unknown as { portraitCount: number; savePortrait: (key: string, dataUrl: string) => Promise<void>; portraitsDone: boolean };
out.portraitCount = jobs.length;
let clock = 0;

function Shot({ card, onDone }: { card: PlayerCardDoc; onDone: () => void }) {
  const { camera, gl } = useThree();
  const frame = useRef(emptyFrame());
  const who = useMemo(() => toMatchPlayer(card, 1), [card]);
  const club = teams.find((t) => t.id === card.teamId);
  const team = useMemo<MatchTeam>(() => ({ name: '', color: club?.primaryColor ?? '#1f6feb', accent: club?.secondaryColor ?? '#ffffff', starters: [], libero: null, bench: [] }), [club]);
  const kit = useMemo<Kit>(() => ({ shirt: team.color, ink: team.accent, shorts: '#161c2c', number: card.jerseyNumber, name: card.name, team: card.teamName }), [team, card]);
  const actor = frame.current.actors[0][0];
  if (actor) { actor.anim = 'idle'; actor.facing = 0.2; }
  useEffect(() => {
    const k = card.heightCm / 190;
    camera.position.set(0, 1.73 * k, 1.85 * k); camera.lookAt(0, 1.685 * k, 0);
    if (full) { camera.position.set(0, 1.1, 7.2); camera.lookAt(0, 1.0, 0); }
    // 동작이 완전히 섞인 뒤의 한 장면을 찍는다
    for (let i = 0; i < 4; i++) advance((clock += 0.4));
    void out.savePortrait(keyOf(card), gl.domElement.toDataURL('image/webp', 0.86)).then(onDone);
  }, [camera, gl, card, onDone]);
  return <Actor side={0} slot={0} who={who} team={team} gender={card.gender} frame={frame} kit={kit} />;
}

function App() {
  const [i, setI] = useState(0);
  const next = useMemo(() => () => setI((n) => n + 1), []);
  const card = jobs[i];
  useEffect(() => { if (!card) out.portraitsDone = true; }, [card]);
  return (
    <Canvas shadows dpr={1} frameloop="never" camera={{ fov: 16.2, near: 0.05 }} gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}>
      <StageLights shadow={2} />
      <directionalLight position={[1.2, 2.4, 5]} intensity={1.7} color="#fff1e2" />
      <Suspense fallback={null}>{card && <Shot key={keyOf(card)} card={card} onDone={next} />}</Suspense>
    </Canvas>
  );
}
await Promise.all([document.fonts.load('700 40px "Barlow Condensed"'), document.fonts.load('800 40px "Pretendard Variable"', '가')]);
createRoot(document.getElementById('root') as HTMLElement).render(<App />);
