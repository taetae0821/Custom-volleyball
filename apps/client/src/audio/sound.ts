import type { SimEvent } from '@cv/shared/sim';

/** WebAudio 로 합성한 효과음. 음원 파일을 쓰지 않아 용량과 저작권 부담이 없다. */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowd: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = localStorage.getItem('cv.muted') === '1';

  /** 브라우저 정책상 사용자 동작 이후에 호출해야 한다. */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem('cv.muted', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
  }

  private burst(freq: number, q: number, gain: number, dur: number, type: BiquadFilterType = 'bandpass'): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur);
  }
  private tone(from: number, to: number, gain: number, dur: number, type: OscillatorType = 'sine', at = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur);
  }
  private whistle(): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = 2350;
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 32;
    const depth = this.ctx.createGain(); depth.gain.value = 130; lfo.connect(depth).connect(o.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 0.02); g.gain.setValueAtTime(0.07, t + 0.32); g.gain.linearRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g).connect(this.master); o.start(t); lfo.start(t); o.stop(t + 0.4); lfo.stop(t + 0.4);
  }

  startCrowd(): void {
    this.unlock();
    if (!this.ctx || !this.master || !this.noise || this.crowd) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 0.5;
    this.crowd = this.ctx.createGain(); this.crowd.gain.value = 0.035;
    src.connect(f).connect(this.crowd).connect(this.master); src.start();
    const g = this.crowd;
    this.stopCrowd = () => { src.stop(); g.disconnect(); this.crowd = null; this.stopCrowd = () => {}; };
  }
  stopCrowd: () => void = () => {};
  private swell(level: number, dur: number): void {
    if (!this.ctx || !this.crowd) return;
    const t = this.ctx.currentTime; const g = this.crowd.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(level, t + 0.15); g.exponentialRampToValueAtTime(0.035, t + dur);
  }

  play(e: SimEvent): void {
    switch (e.t) {
      case 'hit': {
        const power = Math.min(1, e.speed / 28);
        if (e.kind === 'spike' || e.kind === 'serve') { this.tone(210, 70, 0.5 + power * 0.4, 0.12); this.burst(1700, 0.7, 0.5 + power * 0.5, 0.07); if (e.kind === 'spike') this.swell(0.09, 1); }
        else if (e.kind === 'block') { this.tone(170, 80, 0.6, 0.1); this.burst(950, 0.9, 0.7, 0.09); this.swell(0.1, 1); }
        else if (e.kind === 'toss' || e.kind === 'tip') this.burst(1200, 1.4, 0.18, 0.05);
        else { this.tone(260, 120, 0.35, 0.09); this.burst(800, 1, 0.3, 0.06); }
        break;
      }
      case 'net': this.burst(2600, 0.6, 0.12, 0.16); break;
      case 'floor': this.tone(120, 55, 0.7, 0.16); this.burst(420, 0.8, 0.35, 0.08, 'lowpass'); break;
      case 'whistle': this.whistle(); break;
      case 'point': this.swell(0.2, 2.4); break;
      case 'set': case 'match': this.swell(0.3, 5); [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.1, 0.35, 'triangle', i * 0.13)); break;
      case 'sub': this.tone(660, 880, 0.08, 0.25, 'triangle'); break;
    }
  }
  /** UI: 카드 공개 등급음 */
  reveal(rare: boolean): void {
    this.unlock();
    (rare ? [392, 523, 659, 784, 1047] : [392, 523]).forEach((f, i) => this.tone(f, f * 1.01, 0.12, 0.4, 'triangle', i * 0.09));
  }
}
export const sound = new SoundEngine();
