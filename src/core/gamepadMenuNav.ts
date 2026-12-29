import { nativeCaf, nativeRaf } from './pauseState';
import { soundEngine } from './sound';

type NavDirection = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'a[href]',
  'input:not(:disabled)',
  'select:not(:disabled)',
  '[role="button"]:not([aria-disabled="true"])',
].join(', ');

const BACK_KEYWORDS = ['กลับ', 'ปิด', 'ยกเลิก', 'ออก', 'หน้าหลัก'];

/**
 * Global spatial Gamepad navigation for all menus, modals, settings, lobbies, and summaries.
 * - D-Pad / Left Stick: move focus spatially across buttons/cards/inputs
 * - A / Cross (button 0): select / click focused item
 * - B / Circle (button 1): go back / close active modal or screen
 *
 * Automatically pauses during active 3D gameplay (when `.game-shell` is open with no modal).
 */
class GamepadMenuNavigator {
  private rafId: number | null = null;
  private activeEl: HTMLElement | null = null;
  private prevA = false;
  private prevB = false;
  private heldDir: NavDirection | null = null;
  private dirHeldSince = 0;
  private lastDirRepeat = 0;
  private connectedListeners = new Set<(connected: boolean) => void>();
  private isConnected = false;

  start(): void {
    if (this.rafId !== null) return;
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    this.loop();
  }

  stop(): void {
    if (this.rafId !== null) {
      nativeCaf(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('pointermove', this.handlePointerMove);
    this.clearFocusClass();
  }

  onConnectionChange(cb: (connected: boolean) => void): () => void {
    this.connectedListeners.add(cb);
    cb(this.isConnected);
    return () => this.connectedListeners.delete(cb);
  }

  private handlePointerMove = (): void => {
    this.clearFocusClass();
  };

  private clearFocusClass(): void {
    if (this.activeEl) {
      this.activeEl.classList.remove('gamepad-focus');
    }
  }

  private setFocus(el: HTMLElement): void {
    this.clearFocusClass();
    this.activeEl = el;
    el.classList.add('gamepad-focus');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  /**
   * Returns the active navigation container, or null if we are in live gameplay with no modal.
   */
  private getActiveScope(): HTMLElement | null {
    // 1. Topmost modal backdrop (Controller picker, Local handoff, Game Over summary, etc.)
    const modals = Array.from(
      document.querySelectorAll<HTMLElement>('.summary-modal-backdrop')
    ).filter(isVisible);
    if (modals.length > 0) {
      return modals[modals.length - 1];
    }

    // 2. Pre-game Grip Guide card (ready phase of CountdownOverlay)
    const readyCard = document.querySelector<HTMLElement>('.ready-guide-card');
    if (readyCard && isVisible(readyCard)) {
      return readyCard;
    }

    // 3. During active 3-2-1 countdown or live 3D game, do NOT hijack gamepad controls
    const countdown = document.querySelector<HTMLElement>('.countdown-screen');
    if (countdown && isVisible(countdown)) {
      return null;
    }
    const gameShell = document.querySelector<HTMLElement>('.game-shell');
    if (gameShell && isVisible(gameShell)) {
      return null;
    }

    // 4. Otherwise we are on Main Menu, Settings/Calibrate, Multiplayer Lobby, or Phone Pair
    return document.body;
  }

  private getFocusables(scope: HTMLElement): HTMLElement[] {
    return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => isVisible(el) && !el.closest('[aria-hidden="true"]')
    );
  }

  private ensureValidFocus(scope: HTMLElement): HTMLElement | null {
    const items = this.getFocusables(scope);
    if (items.length === 0) return null;

    if (this.activeEl && scope.contains(this.activeEl) && isVisible(this.activeEl)) {
      this.activeEl.classList.add('gamepad-focus');
      return this.activeEl;
    }

    // Prefer first sport-card, input-picker-card, or primary button
    const preferred =
      items.find((el) => el.classList.contains('input-picker-card')) ??
      items.find((el) => el.classList.contains('sport-card')) ??
      items.find((el) => el.classList.contains('btn-primary')) ??
      items[0];
    this.setFocus(preferred);
    return preferred;
  }

  private moveFocus(scope: HTMLElement, dir: NavDirection): void {
    const current = this.ensureValidFocus(scope);
    if (!current) return;

    // Allow Left/Right to adjust range sliders when focused
    if (
      current instanceof HTMLInputElement &&
      current.type === 'range' &&
      (dir === 'left' || dir === 'right')
    ) {
      const min = Number(current.min || 0);
      const max = Number(current.max || 100);
      const step = Number(current.step || (max - min) / 20 || 1);
      const curVal = Number(current.value || 0);
      const nextVal = Math.max(
        min,
        Math.min(max, curVal + (dir === 'right' ? step : -step))
      );
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      nativeSetter?.call(current, String(nextVal));
      current.dispatchEvent(new Event('input', { bubbles: true }));
      current.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    const items = this.getFocusables(scope);
    if (items.length <= 1) return;

    const curRect = current.getBoundingClientRect();
    const cx = curRect.left + curRect.width / 2;
    const cy = curRect.top + curRect.height / 2;

    let best: HTMLElement | null = null;
    let bestScore = Infinity;

    for (const el of items) {
      if (el === current) continue;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width / 2;
      const ey = r.top + r.height / 2;
      const dx = ex - cx;
      const dy = ey - cy;

      let primary = 0;
      let secondary = 0;

      if (dir === 'right') {
        if (dx <= 6) continue;
        primary = dx;
        secondary = Math.abs(dy);
      } else if (dir === 'left') {
        if (dx >= -6) continue;
        primary = -dx;
        secondary = Math.abs(dy);
      } else if (dir === 'down') {
        if (dy <= 6) continue;
        primary = dy;
        secondary = Math.abs(dx);
      } else {
        if (dy >= -6) continue;
        primary = -dy;
        secondary = Math.abs(dx);
      }

      const score = primary + secondary * 2.25;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) {
      this.setFocus(best);
    }
  }

  private triggerSelect(scope: HTMLElement): void {
    const target = this.ensureValidFocus(scope);
    if (!target) return;

    if (
      target instanceof HTMLInputElement &&
      target.type !== 'checkbox' &&
      target.type !== 'radio' &&
      target.type !== 'range'
    ) {
      target.focus();
      return;
    }

    soundEngine.playCountdownBeep(false);
    target.click();
  }

  private triggerBack(scope: HTMLElement): void {
    // 1. Explicit data-gamepad-back attribute
    const explicit = scope.querySelector<HTMLElement>('[data-gamepad-back="true"]');
    if (explicit && isVisible(explicit)) {
      explicit.click();
      return;
    }

    // 2. Aria-label close/back buttons
    const ariaBtn = scope.querySelector<HTMLElement>(
      'button[aria-label="ปิด"], button[aria-label="กลับ"]'
    );
    if (ariaBtn && isVisible(ariaBtn)) {
      ariaBtn.click();
      return;
    }

    // 3. Button whose visible text matches Thai back/close keywords
    const buttons = Array.from(scope.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      .filter(isVisible);
    const backBtn = buttons.find((btn) => {
      const txt = (btn.textContent || '').trim();
      return BACK_KEYWORDS.some((kw) => txt.includes(kw));
    });
    if (backBtn) {
      backBtn.click();
      return;
    }

    // 4. If inside a modal backdrop with no explicit close button, clicking backdrop closes it
    if (scope.classList.contains('summary-modal-backdrop')) {
      scope.click();
    }
  }

  private loop = (): void => {
    this.rafId = nativeRaf(this.loop);
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;

    const pads = navigator.getGamepads();
    const pad = pads.find((p): p is Gamepad => Boolean(p && p.connected));
    const connected = Boolean(pad);
    if (connected !== this.isConnected) {
      this.isConnected = connected;
      this.connectedListeners.forEach((cb) => cb(connected));
    }

    if (!pad) {
      this.prevA = false;
      this.prevB = false;
      this.heldDir = null;
      return;
    }

    const scope = this.getActiveScope();
    if (!scope) {
      // Keep prevA/prevB synced so returning from gameplay doesn't misfire
      this.prevA = Boolean(pad.buttons[0]?.pressed);
      this.prevB = Boolean(pad.buttons[1]?.pressed);
      this.heldDir = null;
      return;
    }

    const now = performance.now();

    // Determine directional input from D-Pad or Left Stick
    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    let dir: NavDirection | null = null;
    if (pad.buttons[12]?.pressed || ly < -0.55) dir = 'up';
    else if (pad.buttons[13]?.pressed || ly > 0.55) dir = 'down';
    else if (pad.buttons[14]?.pressed || lx < -0.55) dir = 'left';
    else if (pad.buttons[15]?.pressed || lx > 0.55) dir = 'right';

    if (dir) {
      if (dir !== this.heldDir) {
        this.heldDir = dir;
        this.dirHeldSince = now;
        this.lastDirRepeat = now;
        this.moveFocus(scope, dir);
      } else if (now - this.dirHeldSince > 320 && now - this.lastDirRepeat > 175) {
        this.lastDirRepeat = now;
        this.moveFocus(scope, dir);
      }
    } else {
      this.heldDir = null;
    }

    // Button 0: A / Cross (X) -> Select
    const aPressed = Boolean(pad.buttons[0]?.pressed);
    if (aPressed && !this.prevA) {
      this.triggerSelect(scope);
    }
    this.prevA = aPressed;

    // Button 1: B / Circle (O) -> Back
    const bPressed = Boolean(pad.buttons[1]?.pressed);
    if (bPressed && !this.prevB) {
      this.triggerBack(scope);
    }
    this.prevB = bPressed;
  };
}

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
}

export const gamepadMenuNav = new GamepadMenuNavigator();
