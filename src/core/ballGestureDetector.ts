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
  t: number;
}

export interface BallGestureState {
  aimOnBoard: Vec2;
  isHolding: boolean;
  swingPhase: SwingPhase;
  handDetected: boolean;
  liveTelemetry: ThrowTelemetry;
  previewOrigin: Vec3;
  previewVelocity: Vec3;
}

/**
 * Full-Hand Ball Throw Gesture Detector (Phase 2).
 *
 * 1. Make a fist (กำมือ) -> Grab the ball!
 * 2. Pull back & swing forward -> Builds throw momentum.
 * 3. Open palm (แบมือ) -> Releases the ball with true 3D ballistic velocity
 *    into the Rapier 3D physics world!
 */
export class BallThrowGestureDetector {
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

  private readonly COOLDOWN_MS = 550;
  private readonly MIN_HOLD_MS = 110;
  private readonly HISTORY_WINDOW_MS = 190;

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
  ): { state: BallGestureState; throwEvent: ThrowEvent | null } {
    const now = frame.timestamp;
    const geo = getWorldGeometry(calibration);

    if (!frame.detected) {
      this.isHolding = false;
      this.history = [];
      const fallbackAim = mapHandToBoardPlane(this.smoothedPalm, calibration);
      const fallbackOrigin: Vec3 = { x: 0, y: -0.05, z: Math.max(2.2, geo.throwDistanceM) };
      const fallbackVel = computeBallisticVelocity(10.5, 0.16, 0);
      return {
        state: {
          aimOnBoard: fallbackAim,
          isHolding: false,
          swingPhase: 'idle',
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

    const alpha = this.isHolding ? 0.42 : 0.34;
    this.smoothedPalm = {
      x: this.smoothedPalm.x + (frame.palmCenter.x - this.smoothedPalm.x) * alpha,
      y: this.smoothedPalm.y + (frame.palmCenter.y - this.smoothedPalm.y) * alpha,
    };
    this.smoothedPitchRad =
      this.smoothedPitchRad + (frame.handPitchRad - this.smoothedPitchRad) * 0.3;
    this.smoothedScale =
      this.smoothedScale + (frame.handScale - this.smoothedScale) * 0.38;

    this.history.push({
      x: this.smoothedPalm.x,
      y: this.smoothedPalm.y,
      scale: this.smoothedScale,
      pitchRad: this.smoothedPitchRad,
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
            throwEvent = this.createBallThrow(now, calibration);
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
          throwEvent = this.createBallThrow(now, calibration);
          this.lastThrowTime = now;
        }
      }
      this.prevR2 = r2;
    } else {
      this.analogPower = 0;
      // Ball Throw uses full-hand fist grip (กำมือเต็มฝ่ามือ) -> open palm release (แบมือ)
      const isGripping = frame.isFist;

      if (isGripping) {
        if (!this.isHolding && canThrow) {
          this.isHolding = true;
          this.holdStartTime = now;
          this.minCockedScale = this.smoothedScale;
        } else if (this.isHolding) {
          this.minCockedScale = Math.min(this.minCockedScale, this.smoothedScale);
        }
      } else if (this.isHolding) {
        const holdDuration = now - this.holdStartTime;
        this.isHolding = false;
        if (holdDuration >= this.MIN_HOLD_MS && canThrow) {
          throwEvent = this.createBallThrow(now, calibration);
          this.lastThrowTime = now;
        }
      }
    }

    const metrics = this.measureSwing();
    const aimOnBoard = mapHandToBoardPlane(this.smoothedPalm, calibration);
    const origin = this.computeOrigin(aimOnBoard, calibration);

    const baseYawRad = Math.atan2(aimOnBoard.x - origin.x, origin.z);
    const basePitchRad = Math.atan2(aimOnBoard.y - origin.y, origin.z);
    const livePitchRad = clamp(
      basePitchRad + 0.08 + this.smoothedPitchRad * 0.3 + clamp(metrics.vy * 0.12, -0.08, 0.22),
      -0.18,
      0.55
    );
    const liveYawRad = clamp(
      baseYawRad + clamp(metrics.vx * 0.06, -0.14, 0.14),
      -0.55,
      0.55
    );
    const liveSpeedMs = clamp(6.5 + metrics.swingMetric * 1.5, 6.5, 16.5);
    const swingIntensity = clamp(metrics.swingMetric / 6.0, 0, 1);

    let swingPhase: SwingPhase = 'aiming';
    if (this.isHolding) {
      swingPhase =
        metrics.forwardRate > 0.13 || metrics.planarSpeed > 0.45
          ? 'swinging'
          : 'cocked';
    }

    const previewVelocity = computeBallisticVelocity(
      this.isHolding ? Math.max(9.5, liveSpeedMs) : 10.8,
      livePitchRad,
      liveYawRad
    );

    return {
      state: {
        aimOnBoard,
        isHolding: this.isHolding,
        swingPhase,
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
      x: clamp(aimOnBoard.x * 0.32, -0.45, 0.45),
      y: clamp(geo.releaseYRelativeToBoard * 0.32 + aimOnBoard.y * 0.22, -0.35, 0.45),
      z: Math.max(2.2, Math.min(3.4, geo.throwDistanceM * 1.15)),
    };
  }

  private measureSwing(): {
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

    const pullBackRatio = Math.max(
      0,
      (newest.scale - this.minCockedScale) / Math.max(0.05, this.minCockedScale)
    );

    const swingMetric =
      Math.max(0, peakForwardRate) * 9.5 +
      peakPlanar * 2.4 +
      Math.min(2.6, pullBackRatio * 5.0);

    // Gamepad analog R2 pressure (or gyro peak angular velocity): soft squeeze = gentle toss, full squeeze = fastball
    const gyro = this.hasGyroInput ? this.gyroPeak.peak() : null;
    const finalMetric =
      this.analogPower > 0
        ? Math.max(this.analogPower, gyro ? gyro.norm * 0.85 : 0) * 6.67
        : gyro
          ? gyro.norm * 6.67
          : swingMetric;

    return {
      vx: peakVx,
      vy: peakVy,
      forwardRate: gyro ? Math.max(peakForwardRate, gyro.norm * 0.3) : peakForwardRate,
      planarSpeed: peakPlanar,
      swingMetric: finalMetric,
    };
  }

  private createBallThrow(
    timestamp: number,
    calibration: CalibrationConfig
  ): ThrowEvent {
    const aimOnBoard = mapHandToBoardPlane(this.smoothedPalm, calibration);
    const origin = this.computeOrigin(aimOnBoard, calibration);
    const metrics = this.measureSwing();

    const baseYawRad = Math.atan2(aimOnBoard.x - origin.x, origin.z);
    const basePitchRad = Math.atan2(aimOnBoard.y - origin.y, origin.z);

    // Slight natural overhand loft + swing velocity + hand pitch
    const pitchRad = clamp(
      basePitchRad + 0.09 + clamp(metrics.vy * 0.14, -0.1, 0.25) + clamp(this.smoothedPitchRad * 0.3, -0.14, 0.2),
      -0.18,
      0.55
    );
    const yawRad = clamp(
      baseYawRad + clamp(metrics.vx * 0.07, -0.15, 0.15),
      -0.55,
      0.55
    );

    const speedMs = clamp(6.5 + metrics.swingMetric * 1.5, 6.5, 16.5);
    const power = clamp((speedMs - 6.5) / (16.5 - 6.5), 0, 1);

    const velocity = computeBallisticVelocity(speedMs, pitchRad, yawRad);
    const predictedHitOnBoard = predictImpactOnBoard(origin, velocity);

    return {
      id: `ball-${timestamp}-${Math.random().toString(36).slice(2, 6)}`,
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

export function createMouseBallThrow(
  aimOnBoard: Vec2,
  flickVx: number,
  flickVy: number,
  holdMs: number,
  calibration: CalibrationConfig
): ThrowEvent {
  const geo = getWorldGeometry(calibration);
  const origin: Vec3 = {
    x: clamp(aimOnBoard.x * 0.32, -0.45, 0.45),
    y: clamp(geo.releaseYRelativeToBoard * 0.32 + aimOnBoard.y * 0.22, -0.35, 0.45),
    z: Math.max(2.2, Math.min(3.4, geo.throwDistanceM * 1.15)),
  };

  const baseYawRad = Math.atan2(aimOnBoard.x - origin.x, origin.z);
  const basePitchRad = Math.atan2(aimOnBoard.y - origin.y, origin.z);

  const flickSpeed = Math.hypot(flickVx, flickVy);
  const chargeBoost = clamp(holdMs / 600, 0, 1) * 4.0;
  const speedMs = clamp(7.8 + flickSpeed * 3.0 + chargeBoost, 7.2, 16.5);

  const pitchRad = clamp(
    basePitchRad + 0.09 + clamp(flickVy * 0.08, -0.1, 0.28),
    -0.18,
    0.55
  );
  const yawRad = clamp(
    baseYawRad + clamp(flickVx * 0.04, -0.12, 0.12),
    -0.55,
    0.55
  );

  const velocity = computeBallisticVelocity(speedMs, pitchRad, yawRad);
  const predictedHitOnBoard = predictImpactOnBoard(origin, velocity);
  const power = clamp((speedMs - 6.5) / (16.5 - 6.5), 0, 1);

  return {
    id: `mouse-ball-${Date.now()}`,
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
