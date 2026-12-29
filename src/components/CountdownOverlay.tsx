import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Gamepad2, Hand, Play } from 'lucide-react';
import { sharedGamepadTracker } from '../core/gamepadTracker';
import { lockActionsForMs, setGamePaused } from '../core/pauseState';
import { sharedPoseTracker } from '../core/poseTracker';
import { motionRemote } from '../core/remoteClient';
import { soundEngine } from '../core/sound';
import { HandFrame, InputSourceType, PlayableGameView } from '../types';
import { CameraOverlay } from './CameraOverlay';
import { getGameGripGuide, GripIllustration } from './GripIllustration';

interface CountdownOverlayProps {
  game: PlayableGameView;
  gameTitle: string;
  inputSource: InputSourceType;
  onComplete: () => void;
  onBack?: () => void;
  onPhaseChange?: (phase: 'ready' | 'countdown') => void;
}

const HOLD_REQUIRED_MS = 1500;

/**
 * Two-stage pre-game overlay:
 * 1) Grip & How-to-Play guide with visual illustration:
 *    - Gamepad: press R1 (or R2 for Archery) to begin
 *    - Phone Gyro: press the action pad on phone to begin
 *    - Webcam / Phone Camera: hold an open hand (or raise both arms for Hole in the Wall)
 *      steady for 1.5s to automatically begin the countdown!
 * 2) Crisp 3-2-1-GO countdown before gameplay timers begin.
 */
export const CountdownOverlay: React.FC<CountdownOverlayProps> = ({
  game,
  gameTitle,
  inputSource,
  onComplete,
  onBack,
  onPhaseChange,
}) => {
  const [phase, setPhase] = useState<'ready' | 'countdown'>('ready');

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);
  const [count, setCount] = useState<3 | 2 | 1 | 0>(3);
  const [holdPct, setHoldPct] = useState(0);
  const [phoneIsCamera, setPhoneIsCamera] = useState(false);
  const [gyroReady, setGyroReady] = useState(
    sharedGamepadTracker.isGyroHIDConnected()
  );
  const [gyroConnecting, setGyroConnecting] = useState(false);
  const [gyroError, setGyroError] = useState<string | null>(null);

  const poseVideoRef = useRef<HTMLVideoElement | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const lastSeenHoldingRef = useRef<number>(0);

  const actionLabel = sharedGamepadTracker.getActionButtonShortLabel();
  const effectiveGuideInput: InputSourceType =
    inputSource === 'phone-remote' && phoneIsCamera ? 'webcam' : inputSource;
  const guide = getGameGripGuide(game, effectiveGuideInput, actionLabel);

  const isBodyGame =
    game === 'hole-in-wall' ||
    game === 'redlight-greenlight' ||
    game === 'hurdles';

  // Pause game timers & physics while the Ready Guide or 3-2-1-GO overlay is visible
  // so the 3D arena stays visible in the background without running down timers!
  useEffect(() => {
    setGamePaused(true);
    return () => {
      setGamePaused(false);
    };
  }, []);

  // Prevent accidental instant-trigger if button was held when entering screen
  const armedAtRef = useRef<number>(performance.now() + 350);
  const prevPressedRef = useRef<boolean>(true);

  const beginCountdown = useCallback(() => {
    setPhase((prev) => {
      if (prev === 'countdown') return prev;
      if (inputSource === 'gamepad') {
        sharedGamepadTracker.recenterGyro();
      }
      return 'countdown';
    });
  }, [inputSource]);

  // Shared hold-to-start accumulator for Webcam & Phone Camera (with 280ms flicker grace)
  const updateHoldGesture = useCallback(
    (holdingPose: boolean, now: number) => {
      if (holdingPose) {
        lastSeenHoldingRef.current = now;
        if (holdStartRef.current === null) {
          holdStartRef.current = now;
        }
        const elapsed = now - holdStartRef.current;
        const pct = Math.min(100, Math.round((elapsed / HOLD_REQUIRED_MS) * 100));
        setHoldPct((prev) => (prev !== pct ? pct : prev));
        if (elapsed >= HOLD_REQUIRED_MS) {
          holdStartRef.current = null;
          beginCountdown();
        }
      } else if (now - lastSeenHoldingRef.current > 280) {
        holdStartRef.current = null;
        setHoldPct((prev) => (prev === 0 ? 0 : 0));
      }
    },
    [beginCountdown]
  );

  // Hand-frame callback for Webcam hand-tracked games (any relaxed/open hand works reliably)
  const handleWebcamHandFrame = useCallback(
    (frame: HandFrame) => {
      if (phase !== 'ready') return;
      const openHand = frame.detected && (!frame.isFist || frame.handOpenness > 0.72);
      updateHoldGesture(openHand, frame.timestamp);
    },
    [phase, updateHoldGesture]
  );

  // Full-body pose hold-to-start for Hole in the Wall (raise both arms above shoulders)
  useEffect(() => {
    if (phase !== 'ready' || inputSource !== 'webcam' || !isBodyGame) return;
    let cancelled = false;
    holdStartRef.current = null;
    setHoldPct(0);

    const unsub = sharedPoseTracker.onFrame((pose) => {
      if (cancelled) return;
      if (!pose.detected || pose.landmarks.length < 17) {
        updateHoldGesture(false, pose.timestamp);
        return;
      }
      const lShoulder = pose.landmarks[11];
      const rShoulder = pose.landmarks[12];
      const lWrist = pose.landmarks[15];
      const rWrist = pose.landmarks[16];
      const bothHandsUp = lWrist.y < lShoulder.y && rWrist.y < rShoulder.y;
      updateHoldGesture(bothHandsUp, pose.timestamp);
    });

    const videoEl = poseVideoRef.current;
    if (videoEl) {
      void sharedPoseTracker.start(videoEl).catch(() => {});
    }

    return () => {
      cancelled = true;
      unsub();
      sharedPoseTracker.stop();
    };
  }, [phase, inputSource, isBodyGame, updateHoldGesture]);

  // Listen for Gamepad action button (default R1 / R2 for Archery) or Phone input during 'ready' phase
  useEffect(() => {
    if (phase !== 'ready') return;
    armedAtRef.current = performance.now() + 350;
    prevPressedRef.current = true;
    holdStartRef.current = null;
    setHoldPct(0);

    if (inputSource === 'gamepad') {
      sharedGamepadTracker.setGripOrientation(
        game === 'bowling' ? 'horizontal' : 'vertical-pistol'
      );
      sharedGamepadTracker.start();
      const unsub = sharedGamepadTracker.onFrame((frame) => {
        const pressed =
          game === 'bowling'
            ? Boolean(frame.touchpadPressed)
            : (frame.analogTrigger ?? 0) > 0.35 ||
              Boolean(frame.isTriggerPulled || frame.isPinching);
        if (performance.now() < armedAtRef.current) {
          prevPressedRef.current = pressed;
          return;
        }
        if (pressed && !prevPressedRef.current) {
          beginCountdown();
        }
        prevPressedRef.current = pressed;
      });
      const pollHid = window.setInterval(() => {
        setGyroReady(sharedGamepadTracker.isGyroHIDConnected());
      }, 400);
      return () => {
        unsub();
        window.clearInterval(pollHid);
      };
    }

    if (inputSource === 'phone-remote') {
      const unsub = motionRemote.onRemoteHandFrame((frame) => {
        const isCam = Boolean(frame.landmarks && frame.landmarks.length >= 21);
        if (isCam) {
          setPhoneIsCamera(true);
          const openHand = frame.detected && frame.handOpenness > 1.05;
          updateHoldGesture(openHand, frame.timestamp);
          return;
        }
        // Phone Gyro mode: press the action button on the phone screen to start!
        const pressed = Boolean(frame.isTriggerPulled || frame.isPinching);
        if (performance.now() < armedAtRef.current) {
          prevPressedRef.current = pressed;
          return;
        }
        if (pressed && !prevPressedRef.current) {
          beginCountdown();
        }
        prevPressedRef.current = pressed;
      });
      return unsub;
    }

    return undefined;
  }, [phase, inputSource, game, beginCountdown, updateHoldGesture]);

  // Run 3-2-1-GO countdown once triggered
  useEffect(() => {
    if (phase !== 'countdown') return;
    setCount(3);
    soundEngine.playCountdownBeep(false);

    const t1 = window.setTimeout(() => {
      setCount(2);
      soundEngine.playCountdownBeep(false);
    }, 850);

    const t2 = window.setTimeout(() => {
      setCount(1);
      soundEngine.playCountdownBeep(false);
    }, 1700);

    const t3 = window.setTimeout(() => {
      setCount(0);
      soundEngine.playCountdownBeep(true);
    }, 2550);

    const t4 = window.setTimeout(() => {
      if (inputSource === 'gamepad') {
        sharedGamepadTracker.recenterGyro();
      }
      // Prevent any button held during the 3-2-1 countdown from firing immediately on GO!
      lockActionsForMs(350);
      onComplete();
    }, 3050);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, [phase, inputSource, onComplete]);

  const handleConnectGyro = async () => {
    setGyroError(null);
    setGyroConnecting(true);
    try {
      await sharedGamepadTracker.connectGyroHID();
      setGyroReady(true);
    } catch (err) {
      setGyroError(
        err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อ Gyro จอยได้'
      );
    } finally {
      setGyroConnecting(false);
    }
  };

  if (phase === 'countdown') {
    return (
      <div className="countdown-screen countdown-screen--counting">
        <div className="countdown-game-label">{gameTitle}</div>
        <div className="countdown-center-wrap">
          {inputSource === 'gamepad' && (
            <div className="countdown-center-crosshair" aria-hidden="true" />
          )}
          <div key={count} className="countdown-number">
            {count === 0 ? 'GO!' : count}
          </div>
        </div>
        <div className="countdown-sub">
          {inputSource === 'gamepad'
            ? 'ถือจอยชี้ตรงเข้ากลางจอไว้ เพื่อตั้งศูนย์เป้าให้แม่นที่สุด'
            : 'เตรียมตัวให้พร้อม...'}
        </div>
      </div>
    );
  }

  const showHoldDetector = inputSource === 'webcam' || phoneIsCamera;

  return (
    <div className="countdown-screen">
      <div className="ready-guide-card">
        <div className="ready-guide-top">
          {onBack && (
            <button
              type="button"
              className="toolbar-icon-btn"
              onClick={onBack}
              aria-label="กลับ"
              title="กลับ"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="ready-guide-title-wrap">
            <span className="ready-guide-kicker">วิธีจับอุปกรณ์ก่อนเริ่ม</span>
            <h2>{gameTitle}</h2>
          </div>
        </div>

        <div className="ready-guide-visual">
          <GripIllustration
            game={game}
            inputSource={effectiveGuideInput}
            actionButtonLabel={actionLabel}
          />
        </div>

        <div className="ready-guide-body">
          <h3>{guide.headline}</h3>
          <ul className="ready-guide-steps">
            {guide.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ul>
        </div>

        {showHoldDetector && (
          <div className="ready-hold-box">
            {inputSource === 'webcam' && (
              <div className="ready-hold-cam">
                {isBodyGame ? (
                  <video
                    ref={poseVideoRef}
                    playsInline
                    muted
                    className="ready-pose-video"
                  />
                ) : (
                  <CameraOverlay
                    active={true}
                    inputSource="webcam"
                    onHandFrame={handleWebcamHandFrame}
                    compact
                    ignorePause
                  />
                )}
              </div>
            )}
            <div className="ready-hold-status">
              <div className="ready-hold-ring-wrap">
                <svg className="ready-hold-ring" viewBox="0 0 64 64" width="60" height="60">
                  <circle
                    cx="32"
                    cy="32"
                    r="27"
                    fill="none"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r="27"
                    fill="none"
                    stroke="#e11d48"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={169.65}
                    strokeDashoffset={169.65 * (1 - holdPct / 100)}
                    transform="rotate(-90 32 32)"
                  />
                </svg>
                <div className="ready-hold-ring-inner" style={{ flexDirection: 'column', gap: 1 }}>
                  <Hand size={16} style={{ opacity: holdPct > 0 ? 0.65 : 0.9 }} />
                  <strong
                    style={{
                      fontSize: 12.5,
                      fontWeight: 800,
                      lineHeight: 1,
                      color: holdPct > 0 ? '#fda4af' : '#e2e8f0',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {holdPct}%
                  </strong>
                </div>
              </div>
              <div className="ready-hold-text">
                <strong>
                  {isBodyGame
                    ? 'ชูสองแขนค้างไว้ 1.5\u00A0วิ'
                    : 'ยกมือแบค้างไว้ 1.5\u00A0วิ'}
                </strong>
                <span>{holdPct > 0 ? `กำลังยืนยัน... ${holdPct}%` : 'เพื่อเริ่มนับถอยหลังอัตโนมัติ'}</span>
              </div>
            </div>
          </div>
        )}

        {inputSource === 'gamepad' && (
          <div className="ready-gyro-row">
            {gyroReady ? (
              <span className="ready-gyro-ok">
                <CheckCircle2 size={15} />
                <span>
                  Gyro จอยพร้อมใช้งาน ({sharedGamepadTracker.getHIDProductName() || 'WebHID'})
                </span>
              </span>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                onClick={handleConnectGyro}
                disabled={gyroConnecting}
              >
                <Gamepad2 size={15} />
                <span>
                  {gyroConnecting
                    ? 'กำลังเชื่อมต่อ Gyro...'
                    : 'เปิดใช้งาน Gyro จอย (WebHID)'}
                </span>
              </button>
            )}
            {gyroError && <span className="ready-gyro-err">{gyroError}</span>}
          </div>
        )}

        <div className="ready-guide-footer">
          <button
            type="button"
            className={showHoldDetector ? 'btn-secondary ready-start-btn' : 'btn-primary ready-start-btn'}
            onClick={beginCountdown}
          >
            <Play size={16} />
            <span>
              {showHoldDetector
                ? 'หรือกดปุ่มนี้เพื่อเริ่มทันที'
                : guide.startPrompt}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
