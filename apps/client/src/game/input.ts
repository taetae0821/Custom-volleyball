import { Btn, type PlayerInput } from '@cv/shared/sim';

export interface InputHandlers {
  onSwitch: (slot: number) => void;
  onCycle: (dir: 1 | -1) => void;
  onAssist: () => void;
  onCamera: () => void;
  onSubs: () => void;
  onMenu: () => void;
}

/** 키보드/마우스 → PlayerInput. 화면 기준 WASD 를 진영에 맞는 월드 방향으로 바꾼다. */
export class InputController {
  private readonly keys = new Set<string>();
  private action = false;
  private diveMouse = false;
  /** 정규화 화면 좌표(-1..1). Scene 이 코트 평면으로 투영해 aim 에 기록한다 */
  readonly pointer = { x: 0, y: 0.2 };
  readonly aim = { x: 0, z: 0 };
  /** 메뉴가 열려 있을 때 조작을 막는다 */
  blocked = false;
  private wheelAt = 0;

  constructor(private readonly el: HTMLElement, private readonly side: 0 | 1, private readonly h: InputHandlers) {
    this.aim.z = side === 0 ? -6 : 6;
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.reset);
    window.addEventListener('pointerup', this.pointerUp);
    el.addEventListener('pointerdown', this.pointerDown);
    el.addEventListener('pointermove', this.pointerMove);
    el.addEventListener('wheel', this.wheel, { passive: false });
    el.addEventListener('contextmenu', this.prevent);
  }
  dispose(): void {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.reset);
    window.removeEventListener('pointerup', this.pointerUp);
    this.el.removeEventListener('pointerdown', this.pointerDown);
    this.el.removeEventListener('pointermove', this.pointerMove);
    this.el.removeEventListener('wheel', this.wheel);
    this.el.removeEventListener('contextmenu', this.prevent);
  }

  read(): PlayerInput {
    const s = this.side === 0 ? 1 : -1;
    const k = (c: string) => (!this.blocked && this.keys.has(c) ? 1 : 0);
    let mx = (k('KeyD') || k('ArrowRight')) - (k('KeyA') || k('ArrowLeft'));
    let mz = (k('KeyS') || k('ArrowDown')) - (k('KeyW') || k('ArrowUp'));
    const len = Math.hypot(mx, mz) || 1;
    mx = (mx / len) * s; mz = (mz / len) * s;
    const buttons = this.blocked ? 0
      : (this.action || k('KeyJ') ? Btn.ACTION : 0) | (k('Space') ? Btn.JUMP : 0) | (this.diveMouse || k('KeyF') ? Btn.DIVE : 0);
    return { seq: 0, mx: mx || 0, mz: mz || 0, aimX: this.aim.x, aimZ: this.aim.z, buttons };
  }

  private readonly prevent = (e: Event): void => e.preventDefault();
  private readonly reset = (): void => { this.keys.clear(); this.action = false; this.diveMouse = false; };
  private readonly down = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'Escape') { this.h.onMenu(); return; }
    if (e.code === 'Tab') { this.h.onSubs(); return; }
    if (this.blocked) return;
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code);
    if (digit?.[1]) this.h.onSwitch(Number(digit[1]) - 1);
    if (e.code === 'KeyQ') this.h.onAssist();
    if (e.code === 'KeyC') this.h.onCamera();
  };
  private readonly up = (e: KeyboardEvent): void => { this.keys.delete(e.code); };
  private readonly pointerDown = (e: PointerEvent): void => {
    this.pointerMove(e);
    if (e.button === 0) this.action = true;
    if (e.button === 2) this.diveMouse = true;
  };
  private readonly pointerUp = (e: PointerEvent): void => {
    if (e.button === 0) this.action = false;
    if (e.button === 2) this.diveMouse = false;
  };
  private readonly pointerMove = (e: PointerEvent): void => {
    const r = this.el.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  };
  private readonly wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const now = performance.now();
    if (this.blocked || now - this.wheelAt < 140 || Math.abs(e.deltaY) < 4) return;
    this.wheelAt = now;
    this.h.onCycle(e.deltaY > 0 ? 1 : -1);
  };
}
