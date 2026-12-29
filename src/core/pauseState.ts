/**
 * Global in-game pause.
 *
 * While paused, every game's requestAnimationFrame loop is held in a queue (physics, AI,
 * moving targets and walls all freeze on the last rendered frame) and resumed with a
 * clamped delta time. Interval-based round timers check `isGamePaused()` themselves, and
 * CameraOverlay drops hand frames so no throw/shot can fire during the pause.
 *
 * UI loops that must keep running while paused (menu navigation, pause button polling)
 * use `nativeRaf` / `nativeCaf` directly.
 */

type Listener = (paused: boolean) => void;

export const nativeRaf: (cb: FrameRequestCallback) => number =
  window.requestAnimationFrame.bind(window);
export const nativeCaf: (id: number) => void = window.cancelAnimationFrame.bind(window);

let paused = false;
let actionLockoutUntil = 0;
let nextQueuedId = -1;
const queued = new Map<number, FrameRequestCallback>();
const listeners = new Set<Listener>();

export function isActionLocked(): boolean {
  return paused || performance.now() < actionLockoutUntil;
}

export function lockActionsForMs(ms: number): void {
  actionLockoutUntil = Math.max(actionLockoutUntil, performance.now() + ms);
}

window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
  if (!paused) return nativeRaf(cb);
  const id = nextQueuedId--;
  queued.set(id, cb);
  return id;
};

window.cancelAnimationFrame = (id: number): void => {
  if (id < 0) {
    queued.delete(id);
    return;
  }
  nativeCaf(id);
};

export function isGamePaused(): boolean {
  return paused;
}

export function setGamePaused(next: boolean): void {
  if (paused === next) return;
  paused = next;
  if (!paused && queued.size > 0) {
    const callbacks = Array.from(queued.values());
    queued.clear();
    nativeRaf((t) => callbacks.forEach((cb) => cb(t)));
  }
  listeners.forEach((l) => l(paused));
}

export function onPauseChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
