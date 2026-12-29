export type ScreenView =
  | 'menu'
  | 'calibrate'
  | 'darts-classic'
  | 'darts-balloon'
  | 'ball-cans'
  | 'ball-grid'
  | 'bowling'
  | 'rifle-plushie'
  | 'rifle-target'
  | 'archery'
  | 'golf-drive'
  | 'golf-putt'
  | 'hole-in-wall'
  | 'dance'
  | 'racket-tennis'
  | 'racket-pingpong'
  | 'racket-badminton'
  | 'baseball'
  | 'basketball'
  | 'redlight-greenlight'
  | 'whack-a-mole'
  | 'hurdles'
  | 'multiplayer'
  | 'phone-pair'
  | 'companion';

export type DartsMode = 'classic10' | 'balloon';
export type BallMode = 'cans' | 'grid3x3';
export type RifleMode = 'plushie' | 'target';
export type GolfMode = 'drive' | 'putt';
export type RacketMode = 'tennis' | 'pingpong' | 'badminton';

export type PlayableGameView =
  | 'darts-classic'
  | 'darts-balloon'
  | 'ball-cans'
  | 'ball-grid'
  | 'bowling'
  | 'rifle-plushie'
  | 'rifle-target'
  | 'archery'
  | 'golf-drive'
  | 'golf-putt'
  | 'hole-in-wall'
  | 'dance'
  | 'racket-tennis'
  | 'racket-pingpong'
  | 'racket-badminton'
  | 'baseball'
  | 'basketball'
  | 'redlight-greenlight'
  | 'whack-a-mole'
  | 'hurdles';

export type InputSourceType = 'webcam' | 'phone-remote' | 'gamepad';

export type SwingPhase = 'idle' | 'aiming' | 'cocked' | 'swinging';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ScreenBoundsCalibration {
  centerX: number;
  centerY: number;
  halfSpanX: number;
  halfSpanY: number;
}

export interface CalibrationConfig {
  tableHeightCm: number;
  playerDistanceCm: number;
  playerHeightCm: number;
  zeroOffsetX: number;
  zeroOffsetY: number;
  sensitivity: number;
  showAimAssist: boolean;
  gamepadActionButton: number;
  isCalibrated: boolean;
  fivePointBounds?: ScreenBoundsCalibration;
}

export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

export interface SingleHandData {
  landmarks: HandLandmark[];
  palmCenter: Vec2;
  pinchDistance: number;
  isPinching: boolean;
  handOpenness: number;
  isFist: boolean;
  isFingerGun: boolean;
  /** True when thumb is dropped/tucked toward index MCP in finger-gun pose (trigger pull) */
  isTriggerPulled: boolean;
  handScale: number;
  handPitchRad: number;
  handYawRad: number;
}

/**
 * Standardized hand tracking snapshot produced by any InputSource
 * (Webcam MediaPipe in browser or Phone Companion via WebSocket).
 */
export interface HandFrame {
  timestamp: number;
  detected: boolean;
  /** Primary hand fields (kept at top-level for backwards compatibility) */
  landmarks: HandLandmark[];
  palmCenter: Vec2;
  pinchDistance: number;
  isPinching: boolean;
  handOpenness: number;
  isFist: boolean;
  isFingerGun: boolean;
  isTriggerPulled: boolean;
  handScale: number;
  handPitchRad: number;
  handYawRad: number;
  /** Analog trigger value 0..1 (e.g. Gamepad R2 / RT) for variable-strength actions like Archery bow draw */
  analogTrigger?: number;
  /** True when DualShock 4 / DualSense center Touchpad is pressed (used for Bowling) */
  touchpadPressed?: boolean;
  /** True when Gamepad Circle / B (button 1) is pressed (used for Fishing gyro cast) */
  circlePressed?: boolean;
  /** Right analog stick (R3) axes -1..1 (used for Fishing rod reel rotation) */
  rightStick?: Vec2;
  /** Live gyro angular velocity (rad/s-like scaled) for proportional swing speed & forehand/backhand */
  gyroRate?: Vec3;
  /** All detected hands (up to 2) for Dual-Hand games (Archery, Rifle, Golf) */
  hands: SingleHandData[];
}

export interface ThrowTelemetry {
  speedMs: number;
  pitchDeg: number;
  yawDeg: number;
  swingIntensity: number;
}

export interface ThrowEvent {
  id: string;
  timestamp: number;
  origin: Vec3;
  velocity: Vec3;
  aimOnBoard: Vec2;
  predictedHitOnBoard: Vec2;
  power: number;
  telemetry: ThrowTelemetry;
}

export interface DartHitResult {
  points: number;
  label: string;
  ring: 'bullseye' | 'outer-bull' | 'triple' | 'double' | 'single' | 'miss';
  hitPoint: Vec2;
}

export interface DartLogEntry {
  dartNumber: number;
  points: number;
  label: string;
  ring: DartHitResult['ring'];
}

export interface PoseLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface PoseFrame {
  timestamp: number;
  detected: boolean;
  landmarks: PoseLandmark[];
}

export interface RoomPlayer {
  id: string;
  name: string;
  score: number;
  finished: boolean;
  isHost: boolean;
}

export interface RoomState {
  code: string;
  game: PlayableGameView;
  status: 'lobby' | 'playing' | 'finished';
  players: RoomPlayer[];
}
