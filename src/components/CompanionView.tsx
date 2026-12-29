import React, { useEffect, useRef, useState } from 'react';
import { sharedWebcamTracker } from '../core/handTracker';
import { motionRemote } from '../core/remoteClient';
import { HandFrame, SingleHandData } from '../types';

interface CompanionViewProps {
  pairCode: string;
}

type CompanionMode = 'gyro' | 'camera';

interface DeviceEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/**
 * Mobile Companion screen opened via QR (`/?companion=XXXX`).
 * Supports two modes:
 * 1. Gyro Controller (Wii Remote style): uses phone gyroscope + accelerometer + hold/drag pad.
 * 2. Camera Hand Tracking: runs MediaPipe on phone and streams landmarks to PC.
 */
export const CompanionView: React.FC<CompanionViewProps> = ({ pairCode }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mode, setMode] = useState<CompanionMode>(() => {
    if (typeof window === 'undefined') return 'gyro';
    return new URLSearchParams(window.location.search).get('mode') === 'camera'
      ? 'camera'
      : 'gyro';
  });
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState('กำลังเชื่อมต่อกับคอมพิวเตอร์...');
  const [gyroReady, setGyroReady] = useState(false);
  const [gyroReceiving, setGyroReceiving] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [isTouchpad, setIsTouchpad] = useState(false);
  const [r2Value, setR2Value] = useState(0);
  const [packetsSent, setPacketsSent] = useState(0);
  const [telemetryText, setTelemetryText] = useState('Yaw 0° · Pitch 0° · Accel 0.0');

  const isSecure = typeof window !== 'undefined' && window.isSecureContext;

  const isHoldingRef = useRef(false);
  const isTouchpadRef = useRef(false);
  const r2ValueRef = useRef(0);
  const gyroRateRef = useRef({ x: 0, y: 0, z: 0 });
  const zeroAlphaRef = useRef<number | null>(null);
  const zeroBetaRef = useRef<number | null>(null);
  const orientationRef = useRef({ alpha: 0, beta: 0, gamma: 0 });
  const touchAimRef = useRef({ x: 0, y: 0, active: false });
  const accelPeakRef = useRef(0);
  const lastSentAtRef = useRef(0);
  const packetsRef = useRef(0);

  // Connect WebSocket once and verify pair_connected
  useEffect(() => {
    let active = true;
    motionRemote
      .joinPhonePair(pairCode)
      .then(() => {
        if (!active) return;
        setConnected(true);
        setStatus(`เชื่อมต่อกับคอมสำเร็จ (รหัส ${pairCode})`);
      })
      .catch((err) => {
        if (!active) return;
        setStatus(err instanceof Error ? err.message : 'เชื่อมต่อไม่สำเร็จ');
      });
    return () => {
      active = false;
    };
  }, [pairCode]);

  // Camera Mode loop
  useEffect(() => {
    if (!connected || mode !== 'camera') {
      sharedWebcamTracker.stop();
      return;
    }

    if (!isSecure || !navigator.mediaDevices?.getUserMedia) {
      setStatus(
        'เบราว์เซอร์บล็อกกล้องเพราะไม่ได้เปิดผ่าน HTTPS — กรุณาเปิดผ่าน https://chonkan.longridz.dev'
      );
      return;
    }

    let active = true;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const unsub = sharedWebcamTracker.onFrame((frame) => {
      const now = performance.now();
      if (now - lastSentAtRef.current >= 36) {
        lastSentAtRef.current = now;
        motionRemote.sendHandFrame(frame);
        packetsRef.current += 1;
        if (packetsRef.current % 10 === 0) setPacketsSent(packetsRef.current);
      }
    });

    sharedWebcamTracker
      .start(videoEl, facing)
      .then(() => {
        if (active) setStatus(`โหมดกล้องพร้อมใช้งาน — กำลังส่งพิกัดมือไปยังคอม`);
      })
      .catch((err) => {
        if (active) setStatus(err instanceof Error ? err.message : 'เปิดกล้องไม่สำเร็จ');
      });

    return () => {
      active = false;
      unsub();
      sharedWebcamTracker.stop();
    };
  }, [connected, mode, facing, pairCode, isSecure]);

  // Gyro Controller Mode loop (DeviceOrientation + DeviceMotion + Touch fallback -> HandFrame)
  useEffect(() => {
    if (!connected || mode !== 'gyro' || !gyroReady) return;

    const onOrientation = (ev: DeviceOrientationEvent) => {
      if (ev.alpha === null && ev.beta === null && ev.gamma === null) return;
      setGyroReceiving(true);
      const alpha = ev.alpha ?? 0;
      const beta = ev.beta ?? 0;
      const gamma = ev.gamma ?? 0;
      if (zeroAlphaRef.current === null) zeroAlphaRef.current = alpha;
      if (zeroBetaRef.current === null) zeroBetaRef.current = beta;
      orientationRef.current = { alpha, beta, gamma };
    };

    const onMotion = (ev: DeviceMotionEvent) => {
      const acc = ev.acceleration ?? ev.accelerationIncludingGravity;
      if (acc) {
        const mag = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0);
        const linearMag = ev.acceleration ? mag : Math.max(0, Math.abs(mag - 9.81));
        accelPeakRef.current = Math.max(accelPeakRef.current * 0.85, linearMag);
      }
      const rr = ev.rotationRate;
      if (rr) {
        const deg2rad = Math.PI / 180;
        gyroRateRef.current = {
          x: (rr.alpha ?? 0) * deg2rad,
          y: (rr.beta ?? 0) * deg2rad,
          z: (rr.gamma ?? 0) * deg2rad,
        };
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('deviceorientationabsolute', onOrientation as EventListener);
    window.addEventListener('devicemotion', onMotion);

    const intervalId = window.setInterval(() => {
      const { alpha, beta, gamma } = orientationRef.current;
      const zA = zeroAlphaRef.current ?? alpha;
      const zB = zeroBetaRef.current ?? beta;

      let dYaw = alpha - zA;
      if (dYaw > 180) dYaw -= 360;
      if (dYaw < -180) dYaw += 360;

      const dPitch = beta - zB;
      const accel = accelPeakRef.current;
      accelPeakRef.current *= 0.78;

      // Wide physical range (-3.5..3.5) just like Gamepad so overshooting the edge returns 1:1 to center
      const palmX = touchAimRef.current.active
        ? clamp(touchAimRef.current.x - dYaw / 35, -3.5, 3.5)
        : clamp(-dYaw / 32, -3.5, 3.5);
      const palmY = touchAimRef.current.active
        ? clamp(touchAimRef.current.y + dPitch / 32, -3.5, 3.5)
        : clamp(dPitch / 30, -3.5, 3.5);

      const handScale = clamp(0.12 + accel * 0.018, 0.1, 0.38);
      const handPitchRad = clamp((dPitch * Math.PI) / 180, -0.45, 0.6);
      const handYawRad = clamp(((gamma * Math.PI) / 180) * 0.5, -0.45, 0.45);
      const holding = isHoldingRef.current;

      const singleHand: SingleHandData = {
        landmarks: [],
        palmCenter: { x: palmX, y: palmY },
        pinchDistance: holding ? 0.03 : 0.32,
        isPinching: holding,
        handOpenness: holding ? 0.6 : 1.7,
        isFist: holding,
        isFingerGun: true,
        isTriggerPulled: holding,
        handScale,
        handPitchRad,
        handYawRad,
      };

      const frame: HandFrame = {
        timestamp: performance.now(),
        detected: true,
        ...singleHand,
        analogTrigger: r2ValueRef.current,
        touchpadPressed: isTouchpadRef.current,
        gyroRate: { ...gyroRateRef.current },
        hands: [singleHand],
      };

      motionRemote.sendHandFrame(frame);
      packetsRef.current += 1;
      if (packetsRef.current % 10 === 0) setPacketsSent(packetsRef.current);
      setTelemetryText(
        `Yaw ${(-dYaw).toFixed(0)}° · Pitch ${dPitch.toFixed(0)}° · Accel ${accel.toFixed(1)}`
      );
    }, 28);

    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('deviceorientationabsolute', onOrientation as EventListener);
      window.removeEventListener('devicemotion', onMotion);
      window.clearInterval(intervalId);
    };
  }, [connected, mode, gyroReady]);

  const enableGyroSensors = async () => {
    if (!isSecure) {
      setStatus(
        'มือถือต้องการ HTTPS เพื่อเปิด Gyroscope — กรุณาเปิดผ่าน https://chonkan.longridz.dev'
      );
      return;
    }
    try {
      const Orient = DeviceOrientationEvent as unknown as DeviceEventWithPermission;
      const Motion = DeviceMotionEvent as unknown as DeviceEventWithPermission;
      if (typeof Orient.requestPermission === 'function') {
        const res = await Orient.requestPermission();
        if (res !== 'granted') {
          setStatus('ไม่ได้รับอนุญาตใช้ Gyroscope (กรุณากด Allow ในป๊อปอัป)');
          return;
        }
      }
      if (typeof Motion.requestPermission === 'function') {
        await Motion.requestPermission();
      }
      zeroAlphaRef.current = null;
      zeroBetaRef.current = null;
      setGyroReady(true);
      setStatus(`โหมด Gyro Controller พร้อมใช้งาน (รหัส ${pairCode})`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'เปิดเซ็นเซอร์ Gyro ไม่สำเร็จ');
    }
  };

  const handleRecenter = () => {
    zeroAlphaRef.current = orientationRef.current.alpha;
    zeroBetaRef.current = orientationRef.current.beta;
    touchAimRef.current = { x: 0, y: 0, active: false };
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isHoldingRef.current = true;
    setIsHolding(true);
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isHoldingRef.current || gyroReceiving) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = (0.5 - (e.clientY - rect.top) / rect.height) * 2;
    touchAimRef.current = { x: nx, y: ny, active: true };
  };

  const handlePadPointerUp = () => {
    isHoldingRef.current = false;
    setIsHolding(false);
  };

  const updateR2FromPointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    // Bottom of pad = 25% soft pull, top of pad = 100% full pull
    const ratio = clamp(1 - (e.clientY - rect.top) / Math.max(1, rect.height), 0.2, 1);
    r2ValueRef.current = ratio;
    setR2Value(Math.round(ratio * 100));
  };

  const handleR2Down = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    updateR2FromPointer(e);
  };

  const handleR2Move = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (r2ValueRef.current <= 0) return;
    updateR2FromPointer(e);
  };

  const handleR2Up = () => {
    r2ValueRef.current = 0;
    setR2Value(0);
  };

  return (
    <div className="companion-page">
      <div className="companion-header">
        <strong>CHONKAN Companion #{pairCode}</strong>
        <div className="segmented-control">
          <button
            className={mode === 'gyro' ? 'active' : ''}
            onClick={() => setMode('gyro')}
          >
            Gyro Controller
          </button>
          <button
            className={mode === 'camera' ? 'active' : ''}
            onClick={() => setMode('camera')}
          >
            Camera
          </button>
        </div>
      </div>

      {!isSecure && (
        <div className="error-banner" style={{ margin: '12px 16px 0' }}>
          <span>
            ไม่ได้เปิดผ่าน HTTPS — กล้องและ Gyro บนมือถือจะถูกเบราว์เซอร์บล็อก กรุณาเปิดผ่าน <strong>https://chonkan.longridz.dev</strong>
          </span>
        </div>
      )}

      {mode === 'gyro' ? (
        <div className="companion-gyro-body">
          {!gyroReady ? (
            <div className="gyro-start-box">
              <h3>โหมดจอยมือถือ (Wii Remote Style)</h3>
              <p>
                เอียงมือถือเพื่อเล็ง กดปุ่มค้างเพื่อจับลูกดอก/ลูกบอล/โบว์ลิ่ง แล้วเหวี่ยงแขนพร้อมปล่อยนิ้ว
              </p>
              <button
                className="btn-primary"
                disabled={!connected}
                onClick={enableGyroSensors}
              >
                {connected
                  ? 'เปิดใช้งาน Gyroscope & Accelerometer'
                  : 'กำลังเชื่อมต่อกับคอม...'}
              </button>
            </div>
          ) : (
            <>
              <div className="gyro-top-controls">
                <span className="mono-text">
                  {gyroReceiving ? 'Gyro OK · ' : 'Touch/Tilt · '}
                  {telemetryText}
                </span>
                <button className="btn-secondary" onClick={handleRecenter}>
                  ตั้งศูนย์ใหม่
                </button>
              </div>

              <button
                type="button"
                className={`gyro-touchpad-btn ${isTouchpad ? 'pressed' : ''}`}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  isTouchpadRef.current = true;
                  setIsTouchpad(true);
                }}
                onPointerUp={() => {
                  isTouchpadRef.current = false;
                  setIsTouchpad(false);
                }}
                onPointerCancel={() => {
                  isTouchpadRef.current = false;
                  setIsTouchpad(false);
                }}
              >
                <strong>Touchpad</strong>
                <span>กดค้างจับโบว์ลิ่ง / ล็อกทิศกอล์ฟ</span>
              </button>

              <div className="gyro-gamepad-grid">
                <button
                  type="button"
                  className={`gyro-trigger-pad ${isHolding ? 'pressed' : ''}`}
                  onPointerDown={handlePadPointerDown}
                  onPointerMove={handlePadPointerMove}
                  onPointerUp={handlePadPointerUp}
                  onPointerCancel={handlePadPointerUp}
                >
                  <span className="gyro-pad-title">R2</span>
                  <span className="gyro-pad-sub">
                    {isHolding ? 'กำลังกดค้าง' : 'ยิง / สวิง / แอ็กชัน'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`gyro-trigger-pad ${r2Value > 0 ? 'pressed' : ''}`}
                  onPointerDown={handleR2Down}
                  onPointerMove={handleR2Move}
                  onPointerUp={handleR2Up}
                  onPointerCancel={handleR2Up}
                >
                  <span className="gyro-pad-title">
                    {r2Value > 0 ? `R2 · ${r2Value}%` : 'R2 (ปรับแรง)'}
                  </span>
                  <span className="gyro-pad-sub">
                    แตะค้างลากขึ้นลง 0–100%
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="companion-video-wrap">
          <video
            ref={videoRef}
            playsInline
            muted
            className="camera-video"
            style={{ transform: facing === 'user' ? 'scaleX(-1)' : 'none' }}
          />
          <button
            className="btn-secondary companion-flip-btn"
            onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
          >
            สลับกล้องหน้า/หลัง
          </button>
        </div>
      )}

      <div className="companion-footer">
        {status} {packetsSent > 0 ? `· ส่งแล้ว ${packetsSent} เฟรม` : ''}
      </div>
    </div>
  );
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
