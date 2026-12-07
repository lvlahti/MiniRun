import { InputFrame } from '@rouzrun/shared';

export interface KeyBindings {
  forward: string;
  backward: string;
  left: string;
  right: string;
  jump: string;
  drift: string;
  nitro: string;
  powerUp: string;
  reset: string;
  camera: string;
  horn: string;
  scoreboard: string;
}

const BIND_KEY = 'rouzrun_keys_v2';

export const DEFAULT_BINDINGS: KeyBindings = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  drift: 'ControlLeft',
  nitro: 'ShiftLeft',
  powerUp: 'KeyE',
  reset: 'KeyR',
  camera: 'KeyC',
  horn: 'KeyH',
  scoreboard: 'Tab',
};

export class InputManager {
  bindings: KeyBindings = { ...DEFAULT_BINDINGS };
  private keysDown = new Set<string>();
  private seq = 0;

  // Touch state
  touchThrottle = 0;
  touchSteer = 0;
  touchNitro = false;
  touchDrift = false;
  touchJump = false;
  touchPowerUp = false;

  private jumpPressed = false;
  private powerUpPressed = false;
  private resetPressed = false;

  onCameraToggle?: () => void;
  onHorn?: () => void;
  onPause?: () => void;
  onScoreboardToggle?: (show: boolean) => void;
  onDebugToggle?: () => void;
  onBuildRotate?: (dir: number) => void;
  onBuildUndo?: () => void;
  onBuildRedo?: () => void;
  onBuildDelete?: () => void;

  gameplayActive = false;
  buildingActive = false;

  constructor() {
    try {
      const saved = localStorage.getItem(BIND_KEY);
      if (saved) this.bindings = { ...DEFAULT_BINDINGS, ...JSON.parse(saved) };
    } catch {
      // ignore
    }

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', () => this.keysDown.clear());
  }

  saveBindings(next: KeyBindings): void {
    this.bindings = { ...next };
    try {
      localStorage.setItem(BIND_KEY, JSON.stringify(this.bindings));
    } catch {
      // ignore
    }
  }

  private isTypingInInput(e: KeyboardEvent): boolean {
    const tag = (e.target as HTMLElement | null)?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.isTypingInInput(e)) return;

    if (this.gameplayActive || this.buildingActive) {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F3'].includes(e.code)) {
        e.preventDefault();
      }
    }

    if (!e.repeat) {
      if (e.code === 'F3') {
        e.preventDefault();
        this.onDebugToggle?.();
      }
      if (e.code === 'Escape') this.onPause?.();
      if (this.gameplayActive) {
        if (e.code === this.bindings.jump) this.jumpPressed = true;
        if (e.code === this.bindings.camera) this.onCameraToggle?.();
        if (e.code === this.bindings.horn) this.onHorn?.();
        if (e.code === this.bindings.powerUp) this.powerUpPressed = true;
        if (e.code === this.bindings.reset) this.resetPressed = true;
        if (e.code === this.bindings.scoreboard) this.onScoreboardToggle?.(true);
      }
      if (this.buildingActive) {
        if (e.code === 'KeyQ') this.onBuildRotate?.(-1);
        if (e.code === 'KeyE') this.onBuildRotate?.(1);
        if (e.code === 'Delete' || e.code === 'Backspace') this.onBuildDelete?.();
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') this.onBuildUndo?.();
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') this.onBuildRedo?.();
      }
    }

    this.keysDown.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
    if (this.gameplayActive && e.code === this.bindings.scoreboard) {
      this.onScoreboardToggle?.(false);
    }
  };

  sampleRaceInput(): InputFrame {
    const fwd =
      this.keysDown.has(this.bindings.forward) || this.keysDown.has('ArrowUp') ? 1 : 0;
    const back =
      this.keysDown.has(this.bindings.backward) || this.keysDown.has('ArrowDown') ? 1 : 0;
    const left =
      this.keysDown.has(this.bindings.left) || this.keysDown.has('ArrowLeft') ? 1 : 0;
    const right =
      this.keysDown.has(this.bindings.right) || this.keysDown.has('ArrowRight') ? 1 : 0;

    let throttle = fwd - back + this.touchThrottle;
    let steer = right - left + this.touchSteer;
    let handbrake =
      this.keysDown.has(this.bindings.drift) ||
      this.keysDown.has('ControlRight') ||
      this.touchDrift;
    let nitro =
      this.keysDown.has(this.bindings.nitro) ||
      this.keysDown.has('ShiftRight') ||
      this.touchNitro;
    let jump =
      this.jumpPressed ||
      this.keysDown.has(this.bindings.jump) ||
      this.touchJump;

    // Optional Gamepad API polling
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      if (Math.abs(pad.axes[0]) > 0.15) steer += pad.axes[0];
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.1 || lt > 0.1) throttle += rt - lt;
      if (pad.buttons[0]?.pressed) jump = true;
      if (pad.buttons[1]?.pressed) handbrake = true;
      if (pad.buttons[2]?.pressed) nitro = true;
      if (pad.buttons[3]?.pressed) this.powerUpPressed = true;
    }

    const frame: InputFrame = {
      seq: ++this.seq,
      throttle: Math.max(-1, Math.min(1, throttle)),
      steer: Math.max(-1, Math.min(1, steer)),
      handbrake,
      nitro,
      jump,
      usePowerUp: this.powerUpPressed || this.touchPowerUp,
      reset: this.resetPressed,
    };

    this.jumpPressed = false;
    this.touchJump = false;
    this.powerUpPressed = false;
    this.touchPowerUp = false;
    this.resetPressed = false;
    return frame;
  }

  isKeyHeld(code: string): boolean {
    return this.keysDown.has(code);
  }
}
