import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { sound } from '../audio/sound';
import { Hud } from '../components/Hud';
import type { InputController } from '../game/input';
import { MatchScene } from '../game/scene/MatchScene';
import { useMatch } from '../store/match';
import { useOnline } from '../store/online';

export default function MatchPage() {
  const source = useMatch((s) => s.source);
  const input = useRef<InputController | null>(null);
  const navigate = useNavigate();
  useEffect(() => { if (!source && !useOnline.getState().result) void navigate(useOnline.getState().link === 'offline' ? '/practice' : '/', { replace: true }); }, [source, navigate]);
  useEffect(() => {
    if (!source) return;
    let id = 0;
    const side = source.start.controllers[source.start.you]?.side ?? 0;
    const offState = source.onState((state) => useMatch.setState({ state }));
    const offEvents = source.onEvents((events) => {
      for (const e of events) {
        sound.play(e);
        if (e.t === 'point') useMatch.setState({ banner: { id: ++id, side: e.side, reason: e.reason, by: e.by } });
        if (e.t === 'hit' && e.side === side && e.slot === useMatch.getState().slot && e.kind !== 'free') {
          const tone = e.q > 0.72 ? 'good' : e.q > 0.42 ? 'ok' : 'bad';
          useMatch.setState({ feedback: { id: ++id, text: tone === 'good' ? '완벽한 타이밍' : tone === 'ok' ? '좋아요' : '흔들렸어요', tone } });
        }
      }
    });
    const unlock = () => { sound.startCrowd(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    if (navigator.userActivation?.hasBeenActive) unlock(); else { window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock); }
    return () => { offState(); offEvents(); sound.stopCrowd(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, [source]);
  if (!source) return null;
  return <div className="match"><MatchScene key={source.start.matchId} source={source} inputRef={input} /><Hud source={source} inputRef={input} /></div>;
}
