import { create } from 'zustand';
import type { MatchState, RallyReason, ServeStage } from '@cv/shared/sim';
import type { MatchSource } from '../game/types';

export type Cue = 'none' | 'wait' | 'serveCharge' | 'serveHit' | 'receive' | 'toss' | 'jump' | 'spike' | 'block' | 'free';

interface MatchStore {
  source: MatchSource | null;
  state: MatchState | null;
  /** 저빈도 HUD 상태. 값이 바뀔 때만 갱신한다 */
  slot: number;
  cue: Cue;
  serveStage: ServeStage;
  servePower: number;
  assist: boolean;
  camera: 'follow' | 'broadcast';
  banner: { id: number; side: 0 | 1; reason: RallyReason; by: string | null } | null;
  feedback: { id: number; text: string; tone: 'good' | 'ok' | 'bad' } | null;
  peerAway: { uid: string; until: number } | null;
  begin: (s: MatchSource) => void;
  clear: () => void;
}
const initial = {
  source: null, state: null, slot: 0, cue: 'none' as Cue, serveStage: 'none' as ServeStage, servePower: 0, assist: true, camera: 'follow' as const,
  banner: null, feedback: null, peerAway: null,
};
export const useMatch = create<MatchStore>((set) => ({
  ...initial,
  begin: (source) => set({ ...initial, source, state: source.start.state, assist: source.start.assist }),
  clear: () => set(initial),
}));
