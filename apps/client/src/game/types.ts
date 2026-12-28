import type { MatchPlayer, MatchStartPayload } from '@cv/shared';
import type { MatchState, PlayerInput, SimEvent, Snapshot } from '@cv/shared/sim';

export interface ActorFrame { x: number; y: number; z: number; vx: number; vz: number; facing: number; anim: Snapshot['players'][0][number]['anim']; animAge: number }
/** 매 렌더 프레임마다 재사용되는 화면 상태 */
export interface RenderFrame {
  /** 화면에 보이는 시점의 서버 틱(소수 포함) */
  tick: number;
  ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number; live: boolean };
  actors: [ActorFrame[], ActorFrame[]];
  /** 가장 최근 서버 상태 */
  snap: Snapshot | null;
}

/** 온라인 경기와 오프라인 연습이 구현하는 공통 인터페이스 */
export interface MatchSource {
  readonly kind: 'online' | 'practice';
  readonly start: MatchStartPayload;
  /** nowMs 시점의 화면 상태를 계산한다. dt 는 프레임 간격(초) */
  update(nowMs: number, dt: number): RenderFrame;
  sendInput(input: PlayerInput): void;
  switchTo(slot: number): void;
  setAssist(on: boolean): void;
  substitute(slot: number, incomingId: string): Promise<void>;
  onState(cb: (s: MatchState) => void): () => void;
  onEvents(cb: (e: SimEvent[]) => void): () => void;
  dispose(): void;
}

export const allPlayers = (start: MatchStartPayload, side: 0 | 1): MatchPlayer[] => {
  const t = start.teams[side];
  return [...t.starters, ...(t.libero ? [t.libero] : []), ...t.bench];
};
export const emptyFrame = (): RenderFrame => {
  const actor = (): ActorFrame => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, facing: 0, anim: 'ready', animAge: 0 });
  return {
    tick: 0, ball: { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, live: false }, snap: null,
    actors: [Array.from({ length: 6 }, actor), Array.from({ length: 6 }, actor)],
  };
};
