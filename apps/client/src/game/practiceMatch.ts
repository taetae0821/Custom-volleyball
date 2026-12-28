import type { Gender, MatchStartPayload, MatchTeam } from '@cv/shared';
import { DT, initPhysics, MatchSim, type FormatId, type MatchState, type PlayerInput, type SimEvent, type Snapshot } from '@cv/shared/sim';
import { emptyFrame, type MatchSource, type RenderFrame } from './types';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 서버 없이 브라우저에서 같은 시뮬레이션을 돌리는 연습 경기. 결과는 저장되지 않고 보상도 없다. */
export class PracticeMatch implements MatchSource {
  readonly kind = 'practice';
  readonly start: MatchStartPayload;
  private readonly sim: MatchSim;
  private acc = 0;
  private prev: Snapshot;
  private cur: Snapshot;
  private version = -1;
  private readonly frame = emptyFrame();
  private readonly stateCbs = new Set<(s: MatchState) => void>();
  private readonly eventCbs = new Set<(e: SimEvent[]) => void>();
  paused = false;

  static async create(opts: { gender: Gender; format: FormatId; teams: [MatchTeam, MatchTeam]; aiLevel: number; name: string; assist: boolean }): Promise<PracticeMatch> {
    await initPhysics();
    return new PracticeMatch(opts);
  }
  private constructor(o: { gender: Gender; format: FormatId; teams: [MatchTeam, MatchTeam]; aiLevel: number; name: string; assist: boolean }) {
    this.sim = new MatchSim({
      seed: Math.floor(Math.random() * 2 ** 31), gender: o.gender, format: o.format, teams: o.teams, aiLevel: o.aiLevel,
      controllers: [{ id: 'me', side: 0, assist: o.assist }],
    });
    this.prev = this.cur = this.sim.getSnapshot();
    this.start = {
      matchId: 'practice', gender: o.gender, format: o.format, mode: 'ai', teams: o.teams, you: 0, assist: o.assist,
      controllers: [{ uid: 'me', name: o.name, side: 0 }], state: this.sim.getState(),
    };
  }

  update(_nowMs: number, dt: number): RenderFrame {
    if (!this.paused) this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= DT) {
      this.acc -= DT;
      this.prev = this.cur;
      this.sim.step();
      this.cur = this.sim.getSnapshot();
      const ev = this.sim.drainEvents();
      if (ev.length > 0) for (const c of this.eventCbs) c(ev);
      if (this.sim.stateVersion !== this.version) {
        this.version = this.sim.stateVersion;
        const s = this.sim.getState();
        for (const c of this.stateCbs) c(s);
      }
    }
    const u = this.acc / DT;
    const { frame: f, prev: a, cur: b } = this;
    f.snap = b;
    f.tick = b.tick - 1 + u;
    const jump = !a.ball.live && b.ball.live;
    f.ball.x = jump ? b.ball.x : lerp(a.ball.x, b.ball.x, u); f.ball.y = jump ? b.ball.y : lerp(a.ball.y, b.ball.y, u); f.ball.z = jump ? b.ball.z : lerp(a.ball.z, b.ball.z, u);
    f.ball.vx = b.ball.vx; f.ball.vy = b.ball.vy; f.ball.vz = b.ball.vz; f.ball.live = b.ball.live;
    for (const side of [0, 1] as const) for (let i = 0; i < 6; i++) {
      const p = a.players[side][i]; const q = b.players[side][i]; const o = f.actors[side][i];
      if (!p || !q || !o) continue;
      const tele = Math.hypot(q.x - p.x, q.z - p.z) > 1;
      o.x = tele ? q.x : lerp(p.x, q.x, u); o.y = lerp(p.y, q.y, u); o.z = tele ? q.z : lerp(p.z, q.z, u);
      o.vx = q.vx; o.vz = q.vz;
      o.facing = p.facing + Math.atan2(Math.sin(q.facing - p.facing), Math.cos(q.facing - p.facing)) * u;
      o.anim = q.anim; o.animAge = q.animAge;
    }
    return f;
  }
  sendInput(i: PlayerInput): void { this.sim.setInput('me', i); }
  switchTo(slot: number): void { this.sim.switchTo('me', slot); }
  setAssist(on: boolean): void { this.sim.setAssist('me', on); }
  async substitute(slot: number, id: string): Promise<void> {
    const err = this.sim.substitute(0, slot, id);
    if (err) throw new Error(err);
  }
  onState(cb: (s: MatchState) => void): () => void { this.stateCbs.add(cb); return () => this.stateCbs.delete(cb); }
  onEvents(cb: (e: SimEvent[]) => void): () => void { this.eventCbs.add(cb); return () => this.eventCbs.delete(cb); }
  dispose(): void { this.paused = true; this.sim.dispose(); }
}
