import { HandFrame, Vec3 } from '../types';

/**
 * Gamepad gyro swing helpers.
 *
 * `frame.gyroRate` is the controller angular velocity (about 1 unit ~ 1 rad/s ~ 60 deg/s).
 * A gentle wrist motion is around 2-4, a full-speed swing reaches 12-18.
 */
export const GYRO_SWING_MIN = 2.4;
export const GYRO_SWING_MAX = 14;

export function gyroSpeed(rate: Vec3 | undefined): number {
  if (!rate) return 0;
  return Math.hypot(rate.x, rate.y, rate.z * 0.7);
}

export function hasGyro(frame: HandFrame): boolean {
  return Boolean(frame.gyroRate);
}

export function normalizeGyroSpeed(speed: number): number {
  return Math.max(0, Math.min(1, (speed - GYRO_SWING_MIN) / (GYRO_SWING_MAX - GYRO_SWING_MIN)));
}

export interface GyroSwingEvent {
  /** 0 = barely over the swing threshold, 1 = full-speed swing */
  norm: number;
  peakSpeed: number;
  /** Angular velocity vector at the peak of the swing (x = yaw, y = pitch, z = roll) */
  peak: Vec3;
  durationMs: number;
}

/**
 * Detects one complete swing and reports its PEAK speed, so a slow swing gives a soft shot
 * and a fast swing gives a hard shot (instead of firing the moment a threshold is crossed).
 */
export class GyroSwingTracker {
  private active = false;
  private startT = 0;
  private peakSpeed = 0;
  private peak: Vec3 = { x: 0, y: 0, z: 0 };
  private lastFireT = 0;

  constructor(
    private readonly minSpeed = GYRO_SWING_MIN,
    private readonly cooldownMs = 280
  ) {}

  reset(): void {
    this.active = false;
    this.peakSpeed = 0;
  }

  /** Live 0..1 swing intensity, useful for HUD meters. */
  liveNorm(rate: Vec3 | undefined): number {
    return normalizeGyroSpeed(gyroSpeed(rate));
  }

  update(rate: Vec3 | undefined, now: number): GyroSwingEvent | null {
    if (!rate) return null;
    const speed = gyroSpeed(rate);

    if (!this.active) {
      if (speed >= this.minSpeed && now - this.lastFireT > this.cooldownMs) {
        this.active = true;
        this.startT = now;
        this.peakSpeed = speed;
        this.peak = { ...rate };
      }
      return null;
    }

    if (speed > this.peakSpeed) {
      this.peakSpeed = speed;
      this.peak = { ...rate };
    }

    const elapsed = now - this.startT;
    const decayed = speed < this.peakSpeed * 0.55 || speed < this.minSpeed * 0.7;
    if (decayed || elapsed > 260) {
      this.active = false;
      this.lastFireT = now;
      return {
        norm: normalizeGyroSpeed(this.peakSpeed),
        peakSpeed: this.peakSpeed,
        peak: this.peak,
        durationMs: elapsed,
      };
    }
    return null;
  }
}

/** Rolling peak of gyro speed over a short window (for grip-and-release throws). */
export class GyroPeakWindow {
  private samples: { t: number; speed: number; rate: Vec3 }[] = [];

  constructor(private readonly windowMs = 260) {}

  push(rate: Vec3 | undefined, now: number): void {
    if (!rate) return;
    this.samples.push({ t: now, speed: gyroSpeed(rate), rate: { ...rate } });
    while (this.samples.length > 1 && now - this.samples[0].t > this.windowMs) {
      this.samples.shift();
    }
  }

  clear(): void {
    this.samples = [];
  }

  peak(): { speed: number; norm: number; rate: Vec3 } | null {
    if (this.samples.length === 0) return null;
    let best = this.samples[0];
    for (const s of this.samples) if (s.speed > best.speed) best = s;
    return { speed: best.speed, norm: normalizeGyroSpeed(best.speed), rate: best.rate };
  }
}
