import { CalibrationConfig, ScreenBoundsCalibration, Vec2 } from '../types';

const STORAGE_KEY = 'motion_carnival_calibration_v1';

/** Standard dartboard center height from floor: 173 cm (1.73 m) */
export const BOARD_CENTER_HEIGHT_M = 1.73;

/** Standard dartboard outer radius (including outer double wire): ~0.225 m; gameplay visual board radius = 0.52 m in arcade scale */
export const BOARD_VISUAL_RADIUS_M = 0.52;

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  tableHeightCm: 75,
  playerDistanceCm: 180,
  playerHeightCm: 170,
  zeroOffsetX: 0,
  zeroOffsetY: 0,
  sensitivity: 1.0,
  showAimAssist: true,
  gamepadActionButton: 7, // R2 / RT default
  isCalibrated: false,
};

export function loadCalibration(): CalibrationConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CALIBRATION };
    const parsed = JSON.parse(raw) as Partial<CalibrationConfig>;
    // Migrate old default R1 (5) -> R2 (7)
    const migratedBtn =
      parsed.gamepadActionButton === undefined || parsed.gamepadActionButton === 5
        ? 7
        : parsed.gamepadActionButton;
    return {
      ...DEFAULT_CALIBRATION,
      ...parsed,
      gamepadActionButton: migratedBtn,
    };
  } catch {
    return { ...DEFAULT_CALIBRATION };
  }
}

export function saveCalibration(config: CalibrationConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetCalibration(): CalibrationConfig {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return { ...DEFAULT_CALIBRATION };
}

/**
 * Computes derived physical parameters from table height, player distance, and player height.
 * Used to place the virtual throw origin relative to the dartboard at z = 0.
 */
export function getWorldGeometry(config: CalibrationConfig) {
  const tableHeightM = config.tableHeightCm / 100;
  // Approximate webcam height = table height + laptop screen height (~28 cm)
  const cameraHeightM = tableHeightM + 0.28;
  // Approximate player throw release height = ~82% of player height (shoulder/head level)
  const releaseHeightM = (config.playerHeightCm / 100) * 0.82;
  // Distance from player to board in meters (clamped for comfortable gameplay)
  const throwDistanceM = Math.max(1.0, Math.min(3.8, config.playerDistanceCm / 100));

  // Natural elevation angle between camera and player's release hand
  const cameraToHandDeltaY = releaseHeightM - cameraHeightM;
  const cameraElevationRad = Math.atan2(cameraToHandDeltaY, throwDistanceM);

  // Release height relative to board center (0 = board center)
  const releaseYRelativeToBoard = releaseHeightM - BOARD_CENTER_HEIGHT_M;

  return {
    tableHeightM,
    cameraHeightM,
    releaseHeightM,
    throwDistanceM,
    cameraElevationRad,
    releaseYRelativeToBoard,
  };
}

/**
 * Maps normalized mirrored hand coordinates [-1, 1] x [-1, 1] into target board plane meters,
 * incorporating table height / distance compensation and 3-dart zeroing offsets.
 */
export function mapHandToBoardPlane(
  normalizedPalm: Vec2,
  config: CalibrationConfig
): Vec2 {
  // If 5-point screen-bounds calibration was completed, map directly 1:1 from the player's
  // actual center & corner sweep range!
  if (config.fivePointBounds) {
    const { centerX, centerY, halfSpanX, halfSpanY } = config.fivePointBounds;
    const normX = (normalizedPalm.x - centerX) / Math.max(0.18, halfSpanX);
    const normY = (normalizedPalm.y - centerY) / Math.max(0.18, halfSpanY);
    return {
      x: normX * 0.78 * config.sensitivity + config.zeroOffsetX,
      y: normY * 0.74 * config.sensitivity + config.zeroOffsetY,
    };
  }

  const geo = getWorldGeometry(config);

  // Farther player = slightly wider angular sweep needed for same board span
  const distanceFactor = 1.8 / geo.throwDistanceM;
  const spanX = 0.82 * config.sensitivity * Math.max(0.75, Math.min(1.35, distanceFactor));
  const spanY = 0.78 * config.sensitivity * Math.max(0.75, Math.min(1.35, distanceFactor));

  // Subtle vertical bias from camera pitch (low table means camera looks upward at player)
  const pitchBiasY = -Math.sin(geo.cameraElevationRad) * 0.14;

  const x = normalizedPalm.x * spanX + config.zeroOffsetX;
  const y = normalizedPalm.y * spanY + pitchBiasY + config.zeroOffsetY;

  return { x, y };
}

export interface ZeroingResult {
  zeroOffsetX: number;
  zeroOffsetY: number;
  spreadCm: number;
  quality: 'good' | 'fair' | 'poor';
}

function trimmedMean(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length <= 2) {
    return sorted.reduce((a, b) => a + b, 0) / sorted.length;
  }
  if (sorted.length === 3) {
    // 3-dart sample: weight median heavier to reject a single stray throw
    return sorted[0] * 0.2 + sorted[1] * 0.6 + sorted[2] * 0.2;
  }
  // Multi-frame steady hold: trim outer 20% outliers on both ends
  const trim = Math.max(1, Math.floor(sorted.length * 0.2));
  const core = sorted.slice(trim, sorted.length - trim);
  return core.reduce((a, b) => a + b, 0) / core.length;
}

/**
 * Computes robust zeroing offsets from 3-dart hits or multi-frame steady-hand samples
 * aimed at the bullseye (0, 0), rejecting outliers and reporting stability quality.
 */
export function computeZeroOffsetFromSamples(
  samples: Vec2[],
  currentConfig: CalibrationConfig
): ZeroingResult {
  if (samples.length === 0) {
    return {
      zeroOffsetX: currentConfig.zeroOffsetX,
      zeroOffsetY: currentConfig.zeroOffsetY,
      spreadCm: 0,
      quality: 'fair',
    };
  }
  const avgX = trimmedMean(samples.map((s) => s.x));
  const avgY = trimmedMean(samples.map((s) => s.y));

  // Measure RMS spread around the trimmed center (in cm)
  const rms = Math.sqrt(
    samples.reduce(
      (acc, s) => acc + (s.x - avgX) ** 2 + (s.y - avgY) ** 2,
      0
    ) / samples.length
  );
  const spreadCm = rms * 100;
  const quality: 'good' | 'fair' | 'poor' =
    spreadCm <= 4.5 ? 'good' : spreadCm <= 10.0 ? 'fair' : 'poor';

  // Subtract robust average miss error so future aims land centered on (0, 0)
  return {
    zeroOffsetX: clamp(currentConfig.zeroOffsetX - avgX, -0.5, 0.5),
    zeroOffsetY: clamp(currentConfig.zeroOffsetY - avgY, -0.5, 0.5),
    spreadCm,
    quality,
  };
}

/**
 * Computes 1:1 screen-bounds calibration from 5 recorded raw aim points:
 * [0]=Center, [1]=Top-Left, [2]=Top-Right, [3]=Bottom-Left, [4]=Bottom-Right.
 * Returns null if the recorded points have almost zero spread (e.g. Gyro not connected yet).
 */
export function computeFivePointBounds(
  points: Vec2[]
): ScreenBoundsCalibration | null {
  if (points.length < 5) return null;
  const center = points[0];
  const tl = points[1];
  const tr = points[2];
  const bl = points[3];
  const br = points[4];

  const leftAvg = (tl.x + bl.x) * 0.5;
  const rightAvg = (tr.x + br.x) * 0.5;
  const topAvg = (tl.y + tr.y) * 0.5;
  const bottomAvg = (bl.y + br.y) * 0.5;

  const rawSpanX = Math.abs(rightAvg - leftAvg);
  const rawSpanY = Math.abs(topAvg - bottomAvg);
  if (rawSpanX < 0.12 || rawSpanY < 0.12) {
    return null;
  }

  // Target dots sit at 72% of screen width/height from center -> scale up slightly to full edge
  const halfSpanX = clamp((rawSpanX * 0.5) / 0.72, 0.28, 2.5);
  const halfSpanY = clamp((rawSpanY * 0.5) / 0.68, 0.28, 2.5);

  return {
    centerX: center.x,
    centerY: center.y,
    halfSpanX,
    halfSpanY,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
