import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Crosshair, Gamepad2, SkipForward } from 'lucide-react';
import { computeFivePointBounds } from '../core/calibration';
import { sharedGamepadTracker } from '../core/gamepadTracker';
import { soundEngine } from '../core/sound';
import {
  HandFrame,
  InputSourceType,
  ScreenBoundsCalibration,
  Vec2,
} from '../types';
import { CameraOverlay } from './CameraOverlay';

interface FivePointCalibratorProps {
  inputSource: InputSourceType;
  onComplete: (bounds: ScreenBoundsCalibration | null) => void;
  onSkip: () => void;
}

const TARGET_STEPS: { label: string; leftPct: number; topPct: number }[] = [
  { label: 'กลางจอ', leftPct: 50, topPct: 50 },
  { label: 'ซ้ายบน', leftPct: 14, topPct: 16 },
  { label: 'ขวาบน', leftPct: 86, topPct: 16 },
  { label: 'ซ้ายล่าง', leftPct: 14, topPct: 84 },
  { label: 'ขวาล่าง', leftPct: 86, topPct: 84 },
];

const HOLD_MS_CAMERA = 750;

/**
 * Fast first-time 5-point screen calibration (Center, TL, TR, BL, BR).
 * Works with Webcam, Phone Camera, Gamepad Gyro, and Phone Gyro so every player's
 * physical monitor size and distance maps 1:1 to the game screen.
 */
export const FivePointCalibrator: React.FC<FivePointCalibratorProps> = ({
  inputSource,
  onComplete,
  onSkip,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [holdPct, setHoldPct] = useState(0);
  const [phoneIsCam, setPhoneIsCam] = useState(false);
  const [gyroReady, setGyroReady] = useState(
    sharedGamepadTracker.isGyroHIDConnected()
  );
  const [gyroConnecting, setGyroConnecting] = useState(false);

  const stepIdxRef = useRef(0);
  stepIdxRef.current = stepIdx;
  const recordedRef = useRef<Vec2[]>([]);
  const holdStartRef = useRef<number | null>(null);
  const holdSamplesRef = useRef<Vec2[]>([]);
  const lastSampleRef = useRef<Vec2>({ x: 0, y: 0 });
  const prevTriggerRef = useRef(true);
  const armedAtRef = useRef(performance.now() + 350);

  useEffect(() => {
    if (inputSource === 'gamepad') {
      sharedGamepadTracker.recenterGyro();
    }
    armedAtRef.current = performance.now() + 350;
    prevTriggerRef.current = true;
  }, [inputSource]);

  const commitPoint = useCallback(
    (pt: Vec2) => {
      const nextList = [...recordedRef.current, pt];
      recordedRef.current = nextList;
      holdStartRef.current = null;
      holdSamplesRef.current = [];
      setHoldPct(0);

      if (nextList.length >= TARGET_STEPS.length) {
        soundEngine.playCountdownBeep(true);
        const bounds = computeFivePointBounds(nextList);
        onComplete(bounds);
      } else {
        soundEngine.playCountdownBeep(false);
        setStepIdx(nextList.length);
        armedAtRef.current = performance.now() + 260;
      }
    },
    [onComplete]
  );

  const handleFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected) {
        holdStartRef.current = null;
        holdSamplesRef.current = [];
        setHoldPct(0);
        return;
      }

      const now = frame.timestamp;
      const isCam =
        inputSource === 'webcam' ||
        (inputSource === 'phone-remote' &&
          Boolean(frame.landmarks && frame.landmarks.length >= 21));
      if (inputSource === 'phone-remote' && isCam) {
        setPhoneIsCam(true);
      }

      if (now < armedAtRef.current) {
        prevTriggerRef.current = Boolean(frame.isTriggerPulled || frame.isPinching);
        lastSampleRef.current = frame.palmCenter;
        return;
      }

      if (isCam) {
        // Hold hand steady pointing at the target dot for 0.75s
        const dist = Math.hypot(
          frame.palmCenter.x - lastSampleRef.current.x,
          frame.palmCenter.y - lastSampleRef.current.y
        );
        lastSampleRef.current = frame.palmCenter;

        if (dist < 0.08) {
          if (holdStartRef.current === null) {
            holdStartRef.current = now;
            holdSamplesRef.current = [frame.palmCenter];
          } else {
            holdSamplesRef.current.push(frame.palmCenter);
          }
          const elapsed = now - holdStartRef.current;
          setHoldPct(Math.min(100, Math.round((elapsed / HOLD_MS_CAMERA) * 100)));
          if (elapsed >= HOLD_MS_CAMERA) {
            const pts = holdSamplesRef.current;
            const avgX = pts.reduce((a, p) => a + p.x, 0) / pts.length;
            const avgY = pts.reduce((a, p) => a + p.y, 0) / pts.length;
            commitPoint({ x: avgX, y: avgY });
          }
        } else {
          holdStartRef.current = now;
          holdSamplesRef.current = [frame.palmCenter];
          setHoldPct(0);
        }
      } else {
        // Gamepad / Phone Gyro: point at target dot & press R1 (or X) to lock immediately
        const pressed = Boolean(
          frame.isTriggerPulled || frame.isPinching || (frame.analogTrigger ?? 0) > 0.35
        );
        if (pressed && !prevTriggerRef.current) {
          commitPoint({ x: frame.palmCenter.x, y: frame.palmCenter.y });
        }
        prevTriggerRef.current = pressed;
      }
    },
    [inputSource, commitPoint]
  );

  const currentStep = TARGET_STEPS[Math.min(stepIdx, TARGET_STEPS.length - 1)];
  const isCameraMode = inputSource === 'webcam' || phoneIsCam;

  return (
    <div className="five-point-screen">
      {/* Top instruction bar */}
      <div className="five-point-header">
        <div className="five-point-title">
          <Crosshair size={18} />
          <div>
            <strong>ตั้งศูนย์หน้าจอ 5 จุด ({stepIdx + 1}/5 — {currentStep.label})</strong>
            <span>
              {isCameraMode
                ? 'ชี้มือไปที่จุดสีแดงแล้วค้างนิ่งไว้สักครู่'
                : 'ชี้จอย/มือถือไปที่จุดสีแดง แล้วกด R2 เพื่อบันทึกจุด'}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {inputSource === 'gamepad' && !gyroReady && (
            <button
              type="button"
              className="btn-primary"
              disabled={gyroConnecting}
              onClick={async () => {
                setGyroConnecting(true);
                try {
                  await sharedGamepadTracker.connectGyroHID();
                  setGyroReady(true);
                  sharedGamepadTracker.recenterGyro();
                } catch {
                  // Ignore cancel
                } finally {
                  setGyroConnecting(false);
                }
              }}
            >
              <Gamepad2 size={15} />
              <span>{gyroConnecting ? 'กำลังเชื่อม...' : 'เปิด Gyro จอย'}</span>
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={onSkip}>
            <SkipForward size={15} />
            <span>ข้ามขั้นตอนนี้</span>
          </button>
        </div>
      </div>

      {/* All 5 dots (completed = green check, active = pulsing ring, upcoming = dim) */}
      {TARGET_STEPS.map((pt, idx) => {
        const done = idx < stepIdx;
        const active = idx === stepIdx;
        return (
          <div
            key={pt.label}
            className={`five-point-dot ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}
            style={{ left: `${pt.leftPct}%`, top: `${pt.topPct}%` }}
          >
            {active && (
              <svg className="five-point-ring" viewBox="0 0 64 64" width="72" height="72">
                <circle
                  cx="32"
                  cy="32"
                  r="28"
                  fill="none"
                  stroke="rgba(225, 29, 72, 0.25)"
                  strokeWidth="4"
                />
                {isCameraMode && (
                  <circle
                    cx="32"
                    cy="32"
                    r="28"
                    fill="none"
                    stroke="#e11d48"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={175.9}
                    strokeDashoffset={175.9 * (1 - holdPct / 100)}
                    transform="rotate(-90 32 32)"
                  />
                )}
              </svg>
            )}
            <div className="five-point-core">
              {done ? <CheckCircle2 size={18} /> : <span>{idx + 1}</span>}
            </div>
            <span className="five-point-label">{pt.label}</span>
          </div>
        );
      })}

      {/* Compact live input tracker in bottom-right */}
      <div className="hud-pip">
        <CameraOverlay
          active={true}
          inputSource={inputSource}
          onHandFrame={handleFrame}
          compact
          ignorePause
        />
      </div>
    </div>
  );
};
