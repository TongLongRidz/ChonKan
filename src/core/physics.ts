import { DartHitResult, Vec2, Vec3 } from '../types';
import { BOARD_VISUAL_RADIUS_M } from './calibration';

/** Real Earth gravity (m/s^2) */
export const GRAVITY = 9.81;

/** Realistic aerodynamic drag coefficient for a steel-tip dart (1/s) */
export const AIR_DRAG = 0.038;

/**
 * Standard dartboard sector clockwise order starting from top (12 o'clock).
 */
const SECTOR_SCORES = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
];

/**
 * True ballistic launch velocity vector (m/s) from speed, pitch angle, and yaw angle.
 * - Target board sits at z = 0, player throws along -Z.
 * - Positive pitchRad aims upward (+Y) to arc against gravity.
 * - Positive yawRad aims right (+X).
 * No artificial gravity cheating!
 */
export function computeBallisticVelocity(
  speedMs: number,
  pitchRad: number,
  yawRad: number
): Vec3 {
  const cosPitch = Math.cos(pitchRad);
  return {
    x: speedMs * cosPitch * Math.sin(yawRad),
    y: speedMs * Math.sin(pitchRad),
    z: -speedMs * cosPitch * Math.cos(yawRad),
  };
}

/**
 * Steps a flying dart forward by `dt` seconds under real gravity and aerodynamic drag.
 * Uses semi-implicit Euler integration for crisp, stable parabolic arcs.
 */
export function stepProjectile(
  pos: Vec3,
  vel: Vec3,
  dt: number
): { pos: Vec3; vel: Vec3 } {
  const dragFactor = Math.max(0, 1 - AIR_DRAG * dt);
  const nextVel: Vec3 = {
    x: vel.x * dragFactor,
    y: (vel.y - GRAVITY * dt) * dragFactor,
    z: vel.z * dragFactor,
  };
  const nextPos: Vec3 = {
    x: pos.x + nextVel.x * dt,
    y: pos.y + nextVel.y * dt,
    z: pos.z + nextVel.z * dt,
  };
  return { pos: nextPos, vel: nextVel };
}

/**
 * Simulates the real ballistic trajectory (gravity + drag) until the dart crosses z = 0
 * and returns the exact landing point (x, y) on the board plane.
 */
export function predictImpactOnBoard(origin: Vec3, velocity: Vec3): Vec2 {
  let pos: Vec3 = { ...origin };
  let vel: Vec3 = { ...velocity };
  const dt = 0.004;

  for (let i = 0; i < 600; i++) {
    const prev = pos;
    const stepped = stepProjectile(pos, vel, dt);
    pos = stepped.pos;
    vel = stepped.vel;

    if (pos.z <= 0) {
      const span = prev.z - pos.z;
      const frac = span > 1e-6 ? prev.z / span : 0;
      return {
        x: prev.x + (pos.x - prev.x) * frac,
        y: prev.y + (pos.y - prev.y) * frac,
      };
    }
    // If dart drops to the floor before reaching the board
    if (pos.y < -1.8) {
      return { x: pos.x, y: pos.y };
    }
  }
  return { x: pos.x, y: pos.y };
}

/**
 * Generates sample 3D points along the initial portion of a ballistic arc
 * (used for subtle launch-angle preview without spoiling exact impact).
 */
export function sampleLaunchArc(
  origin: Vec3,
  velocity: Vec3,
  steps = 12,
  stepDt = 0.012
): Vec3[] {
  const pts: Vec3[] = [{ ...origin }];
  let pos: Vec3 = { ...origin };
  let vel: Vec3 = { ...velocity };
  for (let i = 0; i < steps; i++) {
    const stepped = stepProjectile(pos, vel, stepDt);
    pos = stepped.pos;
    vel = stepped.vel;
    pts.push({ ...pos });
    if (pos.z <= 0.05) break;
  }
  return pts;
}

/**
 * Computes classic dartboard score from a 2D hit point (x, y in meters from board center).
 */
export function evaluateDartboardHit(hitPoint: Vec2): DartHitResult {
  const r = Math.hypot(hitPoint.x, hitPoint.y);
  const normR = r / BOARD_VISUAL_RADIUS_M;

  if (normR <= 0.075) {
    return {
      points: 50,
      label: 'BULLSEYE!',
      ring: 'bullseye',
      hitPoint,
    };
  }
  if (normR <= 0.165) {
    return {
      points: 25,
      label: 'OUTER BULL',
      ring: 'outer-bull',
      hitPoint,
    };
  }
  if (normR > 0.96) {
    return {
      points: 0,
      label: 'MISS',
      ring: 'miss',
      hitPoint,
    };
  }

  // Angle clockwise from top (+Y axis): 0 at 12 o'clock, increasing clockwise
  const angleRad = Math.atan2(hitPoint.x, hitPoint.y);
  const angleDeg = ((angleRad * 180) / Math.PI + 360) % 360;
  const sectorIndex = Math.floor(((angleDeg + 9) % 360) / 18);
  const baseScore = SECTOR_SCORES[sectorIndex] ?? 20;

  if (normR >= 0.56 && normR <= 0.65) {
    return {
      points: baseScore * 3,
      label: `TRIPLE ${baseScore}`,
      ring: 'triple',
      hitPoint,
    };
  }

  if (normR >= 0.87 && normR <= 0.96) {
    return {
      points: baseScore * 2,
      label: `DOUBLE ${baseScore}`,
      ring: 'double',
      hitPoint,
    };
  }

  return {
    points: baseScore,
    label: `${baseScore}`,
    ring: 'single',
    hitPoint,
  };
}
