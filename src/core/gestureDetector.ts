import {
  CalibrationConfig,
  HandFrame,
  SwingPhase,
  ThrowEvent,
  ThrowTelemetry,
  Vec2,
  Vec3,
} from '../types';
import { getWorldGeometry, mapHandToBoardPlane } from './calibration';
import {
  computeBallisticVelocity,
  predictImpactOnBoard,
} from './physics';
import { GyroPeakWindow } from './swing';

interface SamplePoint {
  x: number;
  y: number;
  scale: number;
  pitchRad: number;
  yawRad: number;
  t: number;
}

export interface GestureState {
  aimOnBoard: Vec2;
  isHolding: boolean;
  swingPhase: SwingPhase;
  chargePower: number; // 0..1 live swing/pull-back readiness
  handDetected: boolean;
  liveTelemetry: ThrowTelemetry;
  previewOrigin: Vec3;
  previewVelocity: Vec3;
}

/**
 * Realistic Ballistic Air-Throw Gesture Detector.
 *
 * Detects the full physical dart-throwing motion:
 * 1. Aiming (hand open): Move hand to align target line.
 * 2. Cocked (Pinch + Pull-back): Pinch thumb & index finger and draw hand back.
 * 3. Swinging (Forward thrust + upward loft): Swing arm forward toward the camera/target.
 * 4. Release (Un-pinch): Launches with true 3D speed, pitch angle, and yaw angle
 *    governed by real gravity (9.81 m/s^2) and air drag — no gravity cheating!
 */
export class DartGestureDetector {
  private history: SamplePoint[] = [];
  private smoothedPalm: Vec2 = { x: 0, y: 0 };
  private smoothedPitchRad = 0;
  private smoothedScale = 0.14;
  private isHolding = false;
  private holdStartTime = 0;
  private minCockedScale = 0.14;
  private lastThrowTime = 0;
  private gyroPeak = new GyroPeakWindow(260);
  private hasGyroInput = false;
  private r2Holding = false;
  private r2LockedUntilZero = false;
  private prevR2 = 0;
  private r2History: { t: number; v: number }[] = [];
  private analogPower = 0;

  private readonly COOLDOWN_MS = 480;
  private readonly MIN_HOLD_MS = 100;
  private readonly HISTORY_WINDOW_MS = 180;

  reset(): void {
    this.history = [];
    this.isHolding = false;
    this.holdStartTime = 0;
    this.r2Holding = false;
    this.r2LockedUntilZero = false;
    this.prevR2 = 0;
    this.r2History = [];
    this.analogPower = 0;
  }

  update(
    frame: HandFrame,
    calibration: CalibrationConfig
  ): { state: GestureState; throwEvent: ThrowEvent | null } {
    const now = frame.timestamp;
    const geo = getWorldGeometry(calibration);

    if (!frame.detected) {
      this.isHolding = false;
      this.history = [];
      const fallbackAim = mapHandToBoardPlane(this.smoothedPalm, calibration);
      const fallbackOrigin: Vec3 = { x: 0, y: 0, z: geo.throwDistanceM };
      const fallbackVel = computeBallisticVelocity(11.0, 0.12, 0);
      return {
        state: {
          aimOnBoard: fallbackAim,
          isHolding: false,
          swingPhase: 'idle',
          chargePower: 0,
          handDetected: false,
          liveTelemetry: {
            speedMs: 0,
            pitchDeg: 0,
            yawDeg: 0,
            swingIntensity: 0,
          },
          previewOrigin: fallbackOrigin,
          previewVelocity: fallbackVel,
        },
        throwEvent: null,
      };
    }

    // Smooth palm position, hand pitch, and hand scale
    const alpha = this.isHolding ? 0.42 : 0.34;
    this.smoothedPalm = {
      x: this.smoothedPalm.x + (frame.palmCenter.x - this.smoothedPalm.x) * alpha,
      y: this.smoothedPalm.y + (frame.palmCenter.y - this.smoothedPalm.y) * alpha,
    };
    this.smoothedPitchRad =
      this.smoothedPitchRad + (frame.handPitchRad - this.smoothedPitchRad) * 0.32;
    this.smoothedScale =
      this.smoothedScale + (frame.handScale - this.smoothedScale) * 0.38;

    // Record rolling motion history for swing velocity & acceleration
    this.history.push({
      x: this.smoothedPalm.x,
      y: this.smoothedPalm.y,
      scale: this.smoothedScale,
      pitchRad: this.smoothedPitchRad,
      yawRad: frame.handYawRad,
      t: now,
    });
    while (
      this.history.length > 2 &&
      now - this.history[0].t > this.HISTORY_WINDOW_MS
    ) {
      this.history.shift();
    }

    this.hasGyroInput = Boolean(frame.gyroRate);
    if (frame.gyroRate) this.gyroPeak.push(frame.gyroRate, now);

    let throwEvent: ThrowEvent | null = null;
    const canThrow = now - this.lastThrowTime > this.COOLDOWN_MS;
    const r2 = frame.analogTrigger;

    if (r2 !== undefined && (r2 >= 0.08 || this.r2Holding || this.r2LockedUntilZero)) {
      if (this.r2LockedUntilZero) {
        if (r2 < 0.05) {
          this.r2LockedUntilZero = false;
          this.prevR2 = 0;
          this.r2History = [];
        }
      } else if (r2 >= 0.08) {
        if (!this.r2Holding && canThrow) {
          this.r2Holding = true;
          this.isHolding = true;
          this.holdStartTime = now;
          this.r2History = [{ t: now, v: r2 }];
        } else if (this.r2Holding) {
          this.r2History.push({ t: now, v: r2 });
          while (this.r2History.length > 1 && now - this.r2History[0].t > 90) {
            this.r2History.shift();
          }
          if (this.prevR2 - r2 > 0.14 && canThrow) {
            this.analogPower = Math.max(0.15, this.r2History[0]?.v ?? r2);
            this.r2Holding = false;
            this.isHolding = false;
            this.r2LockedUntilZero = true;
            throwEvent = this.createBallisticThrow(now, calibration);
            this.lastThrowTime = now;
          }
        }
        if (this.r2Holding) {
          this.analogPower = Math.max(0.15, r2);
        }
      } else if (this.r2Holding) {
        this.analogPower = Math.max(0.15, this.r2History[0]?.v ?? this.analogPower);
        this.r2Holding = false;
        this.isHolding = false;
        this.r2History = [];
        if (canThrow) {
          throwEvent = this.createBallisticThrow(now, calibration);
          this.lastThrowTime = now;
        }
      }
      this.prevR2 = r2;
    } else {
      this.analogPower = 0;
      if (frame.isPinching) {
        if (!this.isHolding && canThrow) {
          this.isHolding = true;
          this.holdStartTime = now;
          this.minCockedScale = this.smoothedScale;
        } else if (this.isHolding) {
          // Track deepest pull-back (smallest hand scale while holding)
          this.minCockedScale = Math.min(this.minCockedScale, this.smoothedScale);
        }
      } else if (this.isHolding) {
        const holdDuration = now - this.holdStartTime;
        this.isHolding = false;

        if (holdDuration >= this.MIN_HOLD_MS && canThrow) {
          throwEvent = this.createBallisticThrow(now, calibration);
          this.lastThrowTime = now;
        }
      }
    }

    // Compute live swing metrics for HUD & short launch-angle preview
    const metrics = this.measureSwingMetrics();
    const aimOnBoard = mapHandToBoardPlane(this.smoothedPalm, calibration);
    const origin = this.computeOrigin(aimOnBoard, calibration);

    const baseYawRad = Math.atan2(aimOnBoard.x - origin.x, origin.z);
    const basePitchRad = Math.atan2(aimOnBoard.y - origin.y, origin.z);
    const livePitchRad = clamp(
      basePitchRad + this.smoothedPitchRad * 0.35 + clamp(metrics.vy * 0.12, -0.1, 0.22),
      -0.25,
      0.55
    );
    const liveYawRad = clamp(
      baseYawRad + clamp(metrics.vx * 0.06, -0.14, 0.14),
      -0.55,
      0.55
    );
    const liveSpeedMs = clamp(5.8 + metrics.swingMetric * 1.45, 5.8, 16.5);
    const swingIntensity = clamp(metrics.swingMetric / 6.5, 0, 1);

    let swingPhase: SwingPhase = 'aiming';
    if (this.isHolding) {
      swingPhase =
        metrics.forwardRate > 0.14 || metrics.planarSpeed > 0.45
          ? 'swinging'
          : 'cocked';
    }

    const previewVelocity = computeBallisticVelocity(
      this.isHolding ? Math.max(9.5, liveSpeedMs) : 11.0,
      livePitchRad,
      liveYawRad
    );

    return {
      state: {
        aimOnBoard,
        isHolding: this.isHolding,
        swingPhase,
        chargePower: this.isHolding ? Math.max(0.2, swingIntensity) : 0,
        handDetected: true,
        liveTelemetry: {
          speedMs: liveSpeedMs,
          pitchDeg: (livePitchRad * 180) / Math.PI,
          yawDeg: (liveYawRad * 180) / Math.PI,
          swingIntensity,
        },
        previewOrigin: origin,
        previewVelocity,
      },
      throwEvent,
    };
  }

  private computeOrigin(aimOnBoard: Vec2, calibration: CalibrationConfig): Vec3 {
    const geo = getWorldGeometry(calibration);
    return {
      x: clamp(aimOnBoard.x * 0.3, -0.4, 0.4),
      y: clamp(
        geo.releaseYRelativeToBoard * 0.38 + aimOnBoard.y * 0.22,
        -0.45,
        0.45
      ),
      z: geo.throwDistanceM,
    };
  }

  /**
   * Measures peak forward thrust (scale growth rate), planar swing speed (X/Y),
   * and pull-back momentum across the rolling history window.
   */
  private measureSwingMetrics(): {
    vx: number;
    vy: number;
    forwardRate: number;
    planarSpeed: number;
    swingMetric: number;
  } {
    if (this.history.length < 2) {
      return { vx: 0, vy: 0, forwardRate: 0, planarSpeed: 0, swingMetric: 0 };
    }

    const newest = this.history[this.history.length - 1];
    let peakVx = 0;
    let peakVy = 0;
    let peakPlanar = 0;
    let peakForwardRate = 0;

    // Inspect segments ending at newest to catch crisp flicks even at 30fps
    for (let i = 0; i < this.history.length - 1; i++) {
      const prev = this.history[i];
      const dt = (newest.t - prev.t) / 1000;
      if (dt < 0.025) continue;

      const vx = (newest.x - prev.x) / dt;
      const vy = (newest.y - prev.y) / dt;
      const planar = Math.hypot(vx, vy);
      const scaleRate = (newest.scale - prev.scale) / dt;

      if (planar > peakPlanar) {
        peakPlanar = planar;
        peakVx = vx;
        peakVy = vy;
      }
      if (scaleRate > peakForwardRate) {
        peakForwardRate = scaleRate;
      }
    }

    // Pull-back & follow-through depth expansion bonus
    const pullBackRatio = Math.max(
      0,
      (newest.scale - this.minCockedScale) / Math.max(0.05, this.minCockedScale)
    );

    const forwardContribution = Math.max(0, peakForwardRate) * 9.5;
    const planarContribution = peakPlanar * 2.35;
    const pullBackContribution = Math.min(2.6, pullBackRatio * 5.2);

    const swingMetric =
      forwardContribution + planarContribution + pullBackContribution;

    // Gamepad analog R2 pressure (or gyro peak angular velocity): slow/soft = light throw, full squeeze/fast = hard throw
    const gyro = this.hasGyroInput ? this.gyroPeak.peak() : null;
    const finalMetric =
      this.analogPower > 0
        ? Math.max(this.analogPower, gyro ? gyro.norm * 0.85 : 0) * 7.4
        : gyro
          ? gyro.norm * 7.4
          : swingMetric;

    return {
      vx: peakVx,
      vy: peakVy,
      forwardRate: gyro ? Math.max(peakForwardRate, gyro.norm * 0.3) : peakForwardRate,
      planarSpeed: peakPlanar,
      swingMetric: finalMetric,
    };
  }

  private createBallisticThrow(
    timestamp: number,
    calibration: CalibrationConfig
  ): ThrowEvent {
    const aimOnBoard = mapHandToBoardPlane(this.smoothedPalm, calibration);
    const origin = this.computeOrigin(aimOnBoard, calibration);
    const metrics = this.measureSwingMetrics();

    // Base geometric direction toward where the player's hand is pointing
    const baseYawRad = Math.atan2(aimOnBoard.x - origin.x, origin.z);
    const basePitchRad = Math.atan2(aimOnBoard.y - origin.y, origin.z);

    // Real physical throw angle = aiming elevation + hand pointing tilt + upward swing loft
    const swingLoftRad = clamp(metrics.vy * 0.14, -0.14, 0.28);
    const handTiltRad = clamp(this.smoothedPitchRad * 0.38, -0.16, 0.24);
    const pitchRad = clamp(basePitchRad + swingLoftRad + handTiltRad, -0.25, 0.55);

    // Real horizontal yaw = aiming yaw + lateral swing drift
    const swingDriftRad = clamp(metrics.vx * 0.08, -0.16, 0.16);
    const yawRad = clamp(baseYawRad + swingDriftRad, -0.55, 0.55);

    // True launch speed (m/s): weak drop (~5.8 m/s) if no swing, strong fastball (12..16.5 m/s) on real swing
    const speedMs = clamp(5.8 + metrics.swingMetric * 1.45, 5.8, 16.5);
    const power = clamp((speedMs - 5.8) / (16.5 - 5.8), 0, 1);

    const velocity = computeBallisticVelocity(speedMs, pitchRad, yawRad);
    const predictedHitOnBoard = predictImpactOnBoard(origin, velocity);

    return {
      id: `dart-${timestamp}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      origin,
      velocity,
      aimOnBoard,
      predictedHitOnBoard,
      power,
      telemetry: {
        speedMs,
        pitchDeg: (pitchRad * 180) / Math.PI,
        yawDeg: (yawRad * 180) / Math.PI,
        swingIntensity: power,
      },
    };
  }
}

/**
 * Helper for Mouse Test Mode: converts a mouse drag/flick gesture into a true ballistic ThrowEvent
 * using the exact same gravity + air drag physics as webcam hand throwing.
 */
export function createMouseBallisticThrow(
  aimOnBoard: Vec2,
  flickVx: number,
  flickVy: number,
  holdMs: number,
  calibration: CalibrationConfig
): ThrowEvent {
  const geo = getWorldGeometry(calibration);
  const origin: Vec3 = {
    x: clamp(aimOnBoard.x * 0.3, -0.4, 0.4),
    y: clamp(geo.releaseYRelativeToBoard * 0.38 + aimOnBoard.y * 0.22, -0.45, 0.45),
    z: geo.throwDistanceM,
  };

  const baseYawRad = Math.atan2(aimOnBoard.x - origin.x, origin.z);
  const basePitchRad = Math.atan2(aimOnBoard.y - origin.y, origin.z);

  // Flick speed + brief hold charge determine launch speed & upward loft
  const flickSpeed = Math.hypot(flickVx, flickVy);
  const chargeBoost = clamp(holdMs / 650, 0, 1) * 3.8;
  const speedMs = clamp(7.2 + flickSpeed * 3.2 + chargeBoost, 6.8, 16.2);

  // Upward mouse flick adds realistic pitch loft angle (players must aim slightly above target or flick up!)
  const pitchLoftRad = clamp(0.06 + flickVy * 0.08, -0.1, 0.32);
  const pitchRad = clamp(basePitchRad + pitchLoftRad, -0.25, 0.55);
  const yawRad = clamp(baseYawRad + clamp(flickVx * 0.04, -0.12, 0.12), -0.55, 0.55);

  const velocity = computeBallisticVelocity(speedMs, pitchRad, yawRad);
  const predictedHitOnBoard = predictImpactOnBoard(origin, velocity);
  const power = clamp((speedMs - 5.8) / (16.5 - 5.8), 0, 1);

  return {
    id: `mouse-dart-${Date.now()}`,
    timestamp: performance.now(),
    origin,
    velocity,
    aimOnBoard,
    predictedHitOnBoard,
    power,
    telemetry: {
      speedMs,
      pitchDeg: (pitchRad * 180) / Math.PI,
      yawDeg: (yawRad * 180) / Math.PI,
      swingIntensity: power,
    },
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
