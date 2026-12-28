import type { MatchPlayer } from '@cv/shared';
import { DT, timeToPeak } from '@cv/shared/sim';
import type { Cue } from '../store/match';
import type { RenderFrame } from './types';

/** 지금 눌러야 할 조작을 상황에서 유추한다. 표시용일 뿐 판정에는 관여하지 않는다. */
export function cueFor(f: RenderFrame, side: 0 | 1, slot: number, serving: 0 | 1, who: MatchPlayer | undefined): Cue {
  const s = f.snap;
  if (!s) return 'none';
  if (s.phase === 'preServe') {
    if (serving !== side) return 'wait';
    if (s.serveStage === 'ready' || s.serveStage === 'charging') return 'serveCharge';
    return s.serveStage === 'toss' ? 'serveHit' : 'wait';
  }
  if (s.phase !== 'rally' || !s.mark) return 'none';
  const left = (s.mark.tick - f.tick) * DT;
  if (s.mark.side !== side) return s.touchSide !== side && s.touches === 2 && left < 0.9 ? 'block' : 'none';
  if (s.mark.slot !== slot) return 'none';
  const next = s.touchSide === side ? s.touches + 1 : 1;
  if (next === 1) return 'receive';
  if (next === 2) return 'toss';
  const me = f.actors[side][slot];
  if (me && me.y > 0.05) return 'spike';
  if (left < 0.05) return 'free';
  return who && left < timeToPeak(who) + 0.12 ? 'jump' : 'wait';
}
