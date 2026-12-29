import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Gamepad2, Loader2, Smartphone } from 'lucide-react';
import { sharedGamepadTracker } from '../core/gamepadTracker';
import { sharedWebcamTracker, TrackerStatus } from '../core/handTracker';
import { isActionLocked } from '../core/pauseState';
import { motionRemote } from '../core/remoteClient';
import { HandFrame, InputSourceType } from '../types';

interface CameraOverlayProps {
  active: boolean;
  inputSource?: InputSourceType;
  onHandFrame: (frame: HandFrame) => void;
  compact?: boolean;
  ignorePause?: boolean;
  onCameraError?: (message: string) => void;
}

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export const CameraOverlay: React.FC<CameraOverlayProps> = ({
  active,
  inputSource = 'webcam',
  onHandFrame,
  compact = false,
  ignorePause = false,
  onCameraError,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onHandFrameRef = useRef(onHandFrame);
  onHandFrameRef.current = onHandFrame;
  const onCameraErrorRef = useRef(onCameraError);
  onCameraErrorRef.current = onCameraError;

  const [status, setStatus] = useState<TrackerStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [handDetected, setHandDetected] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [hasLandmarks, setHasLandmarks] = useState(false);
  const [padName, setPadName] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!active) {
      sharedWebcamTracker.stop();
      sharedGamepadTracker.stop();
      setStatus('idle');
      return;
    }

    // 1. Gamepad / Joystick input
    if (inputSource === 'gamepad') {
      sharedWebcamTracker.stop();
      setStatus('ready');
      sharedGamepadTracker.start();
      const unsub = sharedGamepadTracker.onFrame((frame) => {
        setHandDetected(frame.detected);
        setIsHolding(frame.isPinching || frame.isFist);
        setPadName(sharedGamepadTracker.getConnectedName());
        if (ignorePause || !isActionLocked()) onHandFrameRef.current(frame);
      });
      return () => {
        unsub();
        sharedGamepadTracker.stop();
      };
    }

    // 2. Phone Gyro / Phone Camera Companion input
    if (inputSource === 'phone-remote') {
      sharedWebcamTracker.stop();
      sharedGamepadTracker.stop();
      setStatus('ready');
      const unsub = motionRemote.onRemoteHandFrame((frame) => {
        setHandDetected(frame.detected);
        setIsHolding(frame.isPinching || frame.isFist);
        const lmPresent = Boolean(frame.landmarks && frame.landmarks.length >= 21);
        setHasLandmarks(lmPresent);
        if (lmPresent) drawSkeleton(canvasRef.current, frame);
        if (ignorePause || !isActionLocked()) onHandFrameRef.current(frame);
      });
      return () => {
        unsub();
      };
    }

    // 3. Local PC Webcam input
    let cancelled = false;
    setStatus('loading');
    setErrorMsg(null);
    setHasLandmarks(true);

    const unsubscribe = sharedWebcamTracker.onFrame((frame) => {
      if (cancelled) return;
      setHandDetected(frame.detected);
      setIsHolding(frame.isPinching || frame.isFist);
      drawSkeleton(canvasRef.current, frame);
      if (ignorePause || !isActionLocked()) onHandFrameRef.current(frame);
    });

    const startCam = async () => {
      const videoEl = videoRef.current;
      if (!videoEl) return;
      try {
        await sharedWebcamTracker.start(videoEl);
        if (!cancelled && sharedWebcamTracker.getStatus() === 'ready') {
          setStatus('ready');
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'ไม่สามารถเปิดกล้อง Webcam ได้ กรุณาอนุญาตสิทธิ์กล้อง';
        setStatus('error');
        setErrorMsg(msg);
        onCameraErrorRef.current?.(msg);
      }
    };

    void startCam();

    return () => {
      cancelled = true;
      unsubscribe();
      sharedWebcamTracker.stop();
    };
  }, [active, inputSource, retryCount]);

  if (!active) return null;

  // Compact status pill for Gamepad or Phone Gyro (no video box clutter)
  if (inputSource === 'gamepad') {
    const cleanPadName = padName
      ? padName.replace(/\s*\(.*?\)\s*/g, '').trim() || 'Gamepad'
      : '';
    return (
      <div className="controller-pill-overlay">
        <Gamepad2 size={15} />
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 160 }}>
          {cleanPadName || 'กดปุ่มบนจอยเพื่อเชื่อม'}
        </span>
        <span className={`status-dot ${padName ? (isHolding ? 'dot-pinch' : 'dot-ok') : 'dot-warn'}`} />
      </div>
    );
  }

  if (inputSource === 'phone-remote' && !hasLandmarks) {
    return (
      <div className="controller-pill-overlay">
        <Smartphone size={15} />
        <span>
          {handDetected
            ? isHolding
              ? 'Phone Gyro: กำลังจับ'
              : 'Phone Gyro: เชื่อมต่อแล้ว'
            : 'รอสัญญาณจากมือถือ...'}
        </span>
        <span className={`status-dot ${handDetected ? (isHolding ? 'dot-pinch' : 'dot-ok') : 'dot-warn'}`} />
      </div>
    );
  }

  return (
    <div className={`camera-overlay ${compact ? 'camera-overlay--compact' : ''}`}>
      <div className="camera-viewport">
        {inputSource === 'webcam' && (
          <video ref={videoRef} playsInline muted className="camera-video" />
        )}
        <canvas
          ref={canvasRef}
          width={320}
          height={240}
          className="camera-skeleton"
        />

        {status === 'loading' && (
          <div className="camera-status-layer">
            <Loader2 className="spin" size={22} />
            <span>กำลังโหลด Hand Tracking...</span>
          </div>
        )}

        {status === 'error' && (
          <div className="camera-status-layer camera-status-layer--error">
            <CameraOff size={20} />
            <span>{errorMsg || 'เปิดกล้องไม่สำเร็จ'}</span>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '4px 10px', fontSize: '11px' }}
              onClick={() => setRetryCount((c) => c + 1)}
            >
              ลองเปิดอีกครั้ง
            </button>
          </div>
        )}
      </div>

      <div className="camera-footer">
        <span className="camera-badge">
          {inputSource === 'phone-remote' ? <Smartphone size={12} /> : <Camera size={12} />}
          {status === 'ready'
            ? handDetected
              ? isHolding
                ? 'กำลังจับ'
                : 'พร้อมเล่น'
              : 'ยกมือในกรอบ'
            : status === 'loading'
              ? 'กำลังเตรียม...'
              : 'ไม่พร้อม'}
        </span>
        <span
          className={`status-dot ${
            status === 'ready'
              ? isHolding
                ? 'dot-pinch'
                : handDetected
                  ? 'dot-ok'
                  : 'dot-warn'
              : 'dot-off'
          }`}
        />
      </div>
    </div>
  );
};

function drawSkeleton(canvas: HTMLCanvasElement | null, frame: HandFrame): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  const handsList =
    frame.hands && frame.hands.length > 0
      ? frame.hands
      : frame.detected && frame.landmarks.length >= 21
        ? [{ landmarks: frame.landmarks, isPinching: frame.isPinching }]
        : [];

  if (handsList.length === 0) return;

  handsList.forEach((hand) => {
    if (!hand.landmarks || hand.landmarks.length < 21) return;
    const toCanvas = (idx: number) => {
      const lm = hand.landmarks[idx];
      return { x: (1 - lm.x) * width, y: lm.y * height };
    };

    ctx.strokeStyle = hand.isPinching ? '#facc15' : '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = toCanvas(a);
      const pb = toCanvas(b);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();

    for (let i = 0; i < hand.landmarks.length; i++) {
      const p = toCanvas(i);
      const isTip = i === 4 || i === 8;
      ctx.fillStyle = isTip ? (hand.isPinching ? '#facc15' : '#dc2626') : '#e4e4e7';
      ctx.beginPath();
      ctx.arc(p.x, p.y, isTip ? 3.8 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}
