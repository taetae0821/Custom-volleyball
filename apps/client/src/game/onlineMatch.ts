import type { ClientToServer, MatchStartPayload, ServerToClient } from '@cv/shared';
import { decodeSnapshot, maxSpeed, NEUTRAL_INPUT, packInput, type MatchState, type PlayerInput, type SimEvent } from '@cv/shared/sim';
import type { Socket } from 'socket.io-client';
import { SnapshotInterpolator } from './interpolation';
import { allPlayers, type MatchSource, type RenderFrame } from './types';

export class OnlineMatch implements MatchSource {
  readonly kind = 'online';
  private readonly interp: SnapshotInterpolator;
  private input: PlayerInput = NEUTRAL_INPUT;
  private sent: PlayerInput = NEUTRAL_INPUT;
  private lastSent = 0;
  private seq = 0;
  private onCourt: MatchState['onCourt'];
  private readonly stateCbs = new Set<(s: MatchState) => void>();
  private readonly eventCbs = new Set<(e: SimEvent[]) => void>();

  constructor(
    private readonly socket: Socket<ServerToClient, ClientToServer>, readonly start: MatchStartPayload, private readonly rtt: () => number,
  ) {
    const side = start.controllers[start.you]?.side ?? 0;
    const roster = new Map(allPlayers(start, side).map((p) => [p.id, p]));
    this.onCourt = start.state.onCourt;
    this.interp = new SnapshotInterpolator(side, start.you, (slot) => {
      const p = roster.get(this.onCourt[side][slot] ?? '');
      return p ? maxSpeed(p) : 5;
    });
    socket.on('game:snap', this.handleSnap);
    socket.on('game:state', this.handleState);
    socket.on('game:events', this.handleEvents);
  }

  private readonly handleSnap = (d: ArrayBuffer): void => { this.interp.push(decodeSnapshot(d), performance.now(), this.rtt()); };
  private readonly handleState = (s: MatchState): void => { this.onCourt = s.onCourt; for (const c of this.stateCbs) c(s); };
  private readonly handleEvents = (e: SimEvent[]): void => { for (const c of this.eventCbs) c(e); };

  update(nowMs: number, dt: number): RenderFrame { return this.interp.update(nowMs, dt, this.rtt(), this.input); }

  /** 버튼/이동 변화는 즉시, 조준 변화는 20Hz, 변화가 없으면 1초에 한 번만 보낸다. */
  sendInput(input: PlayerInput): void {
    this.input = input;
    const now = performance.now();
    const p = this.sent;
    const urgent = input.buttons !== p.buttons || Math.abs(input.mx - p.mx) > 0.05 || Math.abs(input.mz - p.mz) > 0.05;
    const aim = Math.hypot(input.aimX - p.aimX, input.aimZ - p.aimZ) > 0.08;
    const since = now - this.lastSent;
    if (!urgent && !(aim && since > 50) && since < 1000) return;
    this.sent = { ...input, seq: ++this.seq };
    this.lastSent = now;
    this.socket.emit('game:input', packInput(this.sent));
  }
  switchTo(slot: number): void { this.socket.emit('game:switch', slot); }
  setAssist(on: boolean): void { this.socket.emit('game:assist', on); }
  substitute(slot: number, incomingId: string): Promise<void> {
    return new Promise((res, rej) => this.socket.emit('game:sub', slot, incomingId, (r) => (r.ok ? res() : rej(new Error(r.error)))));
  }
  onState(cb: (s: MatchState) => void): () => void { this.stateCbs.add(cb); return () => this.stateCbs.delete(cb); }
  onEvents(cb: (e: SimEvent[]) => void): () => void { this.eventCbs.add(cb); return () => this.eventCbs.delete(cb); }
  dispose(): void {
    this.socket.off('game:snap', this.handleSnap);
    this.socket.off('game:state', this.handleState);
    this.socket.off('game:events', this.handleEvents);
  }
}
