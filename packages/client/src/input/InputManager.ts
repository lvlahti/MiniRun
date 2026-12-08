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
  headlights: string;
  leftSignal: string;
  rightSignal: string;
  hazardLights: string;
  rearView: string;
}

const BIND_KEY = 'rouzrun_keys_v3';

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
  headlights: 'KeyL',
  leftSignal: 'KeyZ',
  rightSignal: 'KeyX',
  hazardLights: 'KeyK',
  rearView: 'KeyV',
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
  onToggleHeadlights?: () => void;
  onToggleLeftSignal?: () => void;
  onToggleRightSignal?: () => void;
  onToggleHazardLights?: () => void;
  onRearViewToggleKey?: () => void;

  gameplayActive = false;
  buildingActive = false;
  manualLightFlags = 0;
  rearViewToggleMode = false;
  rearViewToggled = false;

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
      if (this.buildingActive) {
        // Strict control separation: Build Mode uses R (CCW) and E (CW), never resets or fires power-ups!
        if (e.code === 'KeyR' || e.code === 'KeyQ') {
          const mul = e.altKey ? 0.3 : e.shiftKey ? 2.5 : 1;
          this.onBuildRotate?.(-1 * mul);
        }
        if (e.code === 'KeyE') {
          const mul = e.altKey ? 0.3 : e.shiftKey ? 2.5 : 1;
          this.onBuildRotate?.(1 * mul);
        }
        if (e.code === 'Delete' || e.code === 'Backspace') this.onBuildDelete?.();
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') this.onBuildUndo?.();
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') this.onBuildRedo?.();
      } else if (this.gameplayActive) {
        if (e.code === this.bindings.jump) this.jumpPressed = true;
        if (e.code === this.bindings.camera) this.onCameraToggle?.();
        if (e.code === this.bindings.horn) this.onHorn?.();
        if (e.code === this.bindings.powerUp) this.powerUpPressed = true;
        if (e.code === this.bindings.reset) this.resetPressed = true;
        if (e.code === this.bindings.scoreboard) this.onScoreboardToggle?.(true);
        if (e.code === this.bindings.headlights) this.onToggleHeadlights?.();
        if (e.code === this.bindings.leftSignal) this.onToggleLeftSignal?.();
        if (e.code === this.bindings.rightSignal) this.onToggleRightSignal?.();
        if (e.code === this.bindings.hazardLights) this.onToggleHazardLights?.();
        if (e.code === this.bindings.rearView && this.rearViewToggleMode) {
          this.rearViewToggled = !this.rearViewToggled;
          this.onRearViewToggleKey?.();
        }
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
      lightFlags: this.manualLightFlags,
    };

    this.jumpPressed = false;
    this.touchJump = false;
    this.powerUpPressed = false;
    this.touchPowerUp = false;
    this.resetPressed = false;
    return frame;
  }

  sampleBuildRotateSpeed(): number {
    if (!this.buildingActive) return 0;
    const left = this.keysDown.has('KeyR') || this.keysDown.has('KeyQ') ? -1 : 0;
    const right = this.keysDown.has('KeyE') ? 1 : 0;
    const dir = left + right;
    if (dir === 0) return 0;
    const alt = this.keysDown.has('AltLeft') || this.keysDown.has('AltRight');
    const shift = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
    const mul = alt ? 0.25 : shift ? 2.2 : 1.0;
    return dir * mul;
  }

  isRearViewActive(): boolean {
    if (!this.gameplayActive || this.buildingActive) return false;
    return this.rearViewToggleMode ? this.rearViewToggled : this.keysDown.has(this.bindings.rearView);
  }

  isKeyHeld(code: string): boolean {
    return this.keysDown.has(code);
  }
}
