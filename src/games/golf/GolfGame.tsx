import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import { GRAVITY } from '../../core/physics';
import {
  createDynamicTrail,
  createInstancedTrees,
  createOptimizedRenderer,
  createSkyDome,
  disposeScene,
} from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { GyroSwingTracker } from '../../core/swing';
import {
  CalibrationConfig,
  GolfMode,
  HandFrame,
  InputSourceType,
} from '../../types';

interface GolfGameProps {
  mode: GolfMode;
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

const TOTAL_SHOTS = 5;

export const GolfGame: React.FC<GolfGameProps> = ({
  mode,
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [score, setScore] = useState(0);
  const [shotsLeft, setShotsLeft] = useState(TOTAL_SHOTS);
  const [lastCarry, setLastCarry] = useState<number | null>(null);
  const [lastToPin, setLastToPin] = useState<number | null>(null);
  const [swingSpeedDisplay, setSwingSpeedDisplay] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const targetDistM = mode === 'drive' ? 120 : 8;

  const scoreRef = useRef(0);
  const shotsLeftRef = useRef(TOTAL_SHOTS);
  const isFinishedRef = useRef(false);
  const ballInFlightRef = useRef(false);
  const aimAngleRadRef = useRef(0);
  const swingHistoryRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const gyroSwingRef = useRef(new GyroSwingTracker(2.0, 1400));
  const lastSwingAtRef = useRef(0);
  const launchGolfBallRef = useRef<((speedNorm: number, curveNorm: number) => void) | null>(null);
  const resetBallRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1600);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b172e);
    scene.fog = new THREE.Fog(0x132645, mode === 'drive' ? 42 : 10, mode === 'drive' ? 220 : 34);

    const camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / container.clientHeight,
      0.1,
      260
    );
    const defaultCamPos =
      mode === 'drive'
        ? new THREE.Vector3(0, 2.6, 5.2)
        : new THREE.Vector3(0, 1.5, 2.6);
    camera.position.copy(defaultCamPos);
    camera.lookAt(0, 0.5, -targetDistM * 0.5);

    const renderer = createOptimizedRenderer(container);

    scene.add(createSkyDome(230, 0x0a1936, 0x254b73, 0x14532d));
    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x14532d, 0.95));
    const sun = new THREE.DirectionalLight(0xfff7ed, 2.1);
    sun.position.set(16, 26, 12);
    scene.add(sun);

    // Outer rough & mowed fairway/green surface
    const rough = new THREE.Mesh(
      new THREE.PlaneGeometry(mode === 'drive' ? 160 : 34, mode === 'drive' ? 260 : 40),
      new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.96 })
    );
    rough.rotation.x = -Math.PI / 2;
    rough.position.set(0, -0.01, mode === 'drive' ? -105 : -10);
    scene.add(rough);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(mode === 'drive' ? 44 : 7.5, mode === 'drive' ? 220 : 16),
      new THREE.MeshStandardMaterial({
        color: mode === 'drive' ? 0x15803d : 0x16a34a,
        roughness: 0.88,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, mode === 'drive' ? -96 : -5.5);
    scene.add(ground);

    // Mowed grass stripes for depth perception
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.9 });
    if (mode === 'drive') {
      for (let z = -10; z >= -190; z -= 20) {
        const band = new THREE.Mesh(new THREE.PlaneGeometry(44, 10), stripeMat);
        band.rotation.x = -Math.PI / 2;
        band.position.set(0, 0.004, z);
        scene.add(band);
      }
    } else {
      for (let z = -1; z >= -12; z -= 2) {
        const band = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 1), stripeMat);
        band.rotation.x = -Math.PI / 2;
        band.position.set(0, 0.004, z);
        scene.add(band);
      }
    }

    // Tee markers
    const teeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    [-1, 1].forEach((side) => {
      const tee = new THREE.Mesh(new THREE.SphereGeometry(mode === 'drive' ? 0.18 : 0.06, 10, 8), teeMat);
      tee.position.set(side * (mode === 'drive' ? 1.8 : 0.55), mode === 'drive' ? 0.14 : 0.05, 0.1);
      scene.add(tee);
    });

    // White sand bunkers flanking the target green
    const bunkerMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.95 });
    const bunkerSpecs =
      mode === 'drive'
        ? [
            { x: -13, z: -115, sx: 6.5, sz: 9 },
            { x: 14, z: -124, sx: 7, sz: 8.5 },
            { x: -11, z: -68, sx: 5, sz: 7 },
          ]
        : [
            { x: -5.2, z: -7.6, sx: 1.8, sz: 2.6 },
            { x: 5.4, z: -8.4, sx: 1.9, sz: 2.3 },
          ];
    bunkerSpecs.forEach((b) => {
      const bMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 20), bunkerMat);
      bMesh.rotation.x = -Math.PI / 2;
      bMesh.scale.set(b.sx, b.sz, 1);
      bMesh.position.set(b.x, 0.012, b.z);
      scene.add(bMesh);
    });

    // Instanced pine treeline framing the course (2 draw calls total)
    const courseTrees: { x: number; z: number; scale: number }[] = [];
    if (mode === 'drive') {
      for (let z = -15; z >= -185; z -= 14) {
        courseTrees.push({ x: -28 - (Math.abs(z) % 7), z, scale: 2.2 + (Math.abs(z) % 3) * 0.45 });
        courseTrees.push({ x: 28 + (Math.abs(z) % 7), z, scale: 2.2 + (Math.abs(z) % 3) * 0.45 });
      }
      for (let x = -40; x <= 40; x += 10) {
        courseTrees.push({ x, z: -195 - (Math.abs(x) % 8), scale: 2.6 });
      }
    } else {
      for (let z = -2; z >= -18; z -= 3.2) {
        courseTrees.push({ x: -7.2 - (Math.abs(z) % 2), z, scale: 0.95 + (Math.abs(z) % 2) * 0.25 });
        courseTrees.push({ x: 7.2 + (Math.abs(z) % 2), z, scale: 0.95 + (Math.abs(z) % 2) * 0.25 });
      }
      for (let x = -10; x <= 10; x += 3.2) {
        courseTrees.push({ x, z: -18.5 - (Math.abs(x) % 2), scale: 1.05 });
      }
    }
    scene.add(createInstancedTrees(courseTrees, 0x166534));

    // Pin & Flagstick
    const pinZ = -targetDistM;
    const holeMesh = new THREE.Mesh(
      new THREE.CircleGeometry(mode === 'drive' ? 1.8 : 0.22, 24),
      new THREE.MeshBasicMaterial({
        color: mode === 'drive' ? 0x22c55e : 0x090d16,
      })
    );
    holeMesh.rotation.x = -Math.PI / 2;
    holeMesh.position.set(0, 0.02, pinZ);
    scene.add(holeMesh);

    const poleHeight = mode === 'drive' ? 6.5 : 1.8;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, poleHeight, 8),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc })
    );
    pole.position.set(0, poleHeight / 2, pinZ);
    scene.add(pole);

    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(mode === 'drive' ? 2.4 : 0.55, mode === 'drive' ? 1.4 : 0.35),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide })
    );
    flag.position.set(mode === 'drive' ? 1.2 : 0.28, poleHeight - (mode === 'drive' ? 0.7 : 0.2), pinZ);
    scene.add(flag);

    // Distance rings on Driving Range
    if (mode === 'drive') {
      [50, 100, 120, 150].forEach((d) => {
        const line = new THREE.Mesh(
          new THREE.PlaneGeometry(28, 0.35),
          new THREE.MeshBasicMaterial({
            color: d === 120 ? 0xfacc15 : 0x94a3b8,
            transparent: true,
            opacity: d === 120 ? 0.65 : 0.3,
          })
        );
        line.rotation.x = -Math.PI / 2;
        line.position.set(0, 0.03, -d);
        scene.add(line);
      });
    }

    // Golf Ball + Zero-allocation Trail
    const ballRadius = mode === 'drive' ? 0.22 : 0.075;
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(ballRadius, 18, 16),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 })
    );
    const ballPos = new THREE.Vector3(0, ballRadius, 0);
    const ballVel = new THREE.Vector3();
    let ballSpinX = 0;
    const trail = createDynamicTrail(64, 0x38bdf8, 0.82);
    scene.add(ballMesh, trail.line);

    // 3D Aim direction guide arrow on the fairway/green
    const aimGuideGroup = new THREE.Group();
    const guideLen = mode === 'drive' ? 8.0 : 2.6;
    const guideShaft = new THREE.Mesh(
      new THREE.PlaneGeometry(mode === 'drive' ? 0.14 : 0.05, guideLen),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    guideShaft.rotation.x = -Math.PI / 2;
    guideShaft.position.set(0, 0.02, -guideLen / 2 - ballRadius);
    const guideHead = new THREE.Mesh(
      new THREE.ConeGeometry(mode === 'drive' ? 0.34 : 0.12, mode === 'drive' ? 0.7 : 0.26, 12),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    guideHead.rotation.x = -Math.PI / 2;
    guideHead.position.set(0, 0.03, -guideLen - ballRadius - 0.15);
    aimGuideGroup.add(guideShaft, guideHead);
    scene.add(aimGuideGroup);

    const resetBall = () => {
      ballInFlightRef.current = false;
      ballPos.set(0, ballRadius, 0);
      ballVel.set(0, 0, 0);
      ballMesh.position.copy(ballPos);
      trail.reset(ballPos);
      camera.position.copy(defaultCamPos);
      camera.lookAt(0, 0.5, -targetDistM * 0.5);
    };
    resetBall();
    resetBallRef.current = resetBall;

    const launchGolfBall = (speedNorm: number, curveNorm: number) => {
      if (ballInFlightRef.current || isFinishedRef.current || shotsLeftRef.current <= 0) return;

      const clampedSpeed = Math.max(0.2, Math.min(1, speedNorm));
      setSwingSpeedDisplay(Math.round(clampedSpeed * 100));
      shotsLeftRef.current -= 1;
      setShotsLeft(shotsLeftRef.current);
      ballInFlightRef.current = true;
      trail.reset(ballPos);
      soundEngine.playGolfHit(clampedSpeed);

      if (mode === 'drive') {
        const launchSpeed = 20 + clampedSpeed * 32; // 20..52 m/s
        const loftRad = (19 + (1 - clampedSpeed) * 6) * (Math.PI / 180);
        const yawRad = aimAngleRadRef.current + curveNorm * 0.1;
        ballVel.set(
          launchSpeed * Math.cos(loftRad) * Math.sin(yawRad),
          launchSpeed * Math.sin(loftRad),
          -launchSpeed * Math.cos(loftRad) * Math.cos(yawRad)
        );
        ballSpinX = curveNorm * 3.2; // Hook / Slice curve!
      } else {
        const puttSpeed = 2.4 + clampedSpeed * 5.2;
        const yawRad = aimAngleRadRef.current + curveNorm * 0.06;
        ballVel.set(
          puttSpeed * Math.sin(yawRad),
          0,
          -puttSpeed * Math.cos(yawRad)
        );
        ballSpinX = 0;
      }
    };
    launchGolfBallRef.current = launchGolfBall;

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let prevTime = performance.now();
    const tmpCamTarget = new THREE.Vector3();

    const finishShot = (holed = false) => {
      ballInFlightRef.current = false;
      const carry = Math.abs(ballPos.z);
      const toPin = Math.hypot(ballPos.x, ballPos.z - pinZ);
      setLastCarry(carry);
      setLastToPin(toPin);

      let pts = 0;
      if (holed) {
        pts = 300;
        soundEngine.playGolfCup();
        showBanner('ลงหลุม! +300');
      } else if (mode === 'drive') {
        pts = Math.max(10, Math.round(200 - toPin * 4.5));
        showBanner(`${carry.toFixed(1)} ม. · ห่างธง ${toPin.toFixed(1)} ม. (+${pts})`);
      } else {
        pts = Math.max(10, Math.round(180 - toPin * 32));
        showBanner(`ห่างหลุม ${toPin.toFixed(2)} ม. (+${pts})`);
      }

      scoreRef.current += pts;
      setScore(scoreRef.current);
      onScoreUpdateRef.current?.(scoreRef.current, false);

      window.setTimeout(() => {
        if (shotsLeftRef.current <= 0) {
          isFinishedRef.current = true;
          setIsFinished(true);
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(scoreRef.current, true);
        } else {
          resetBall();
        }
      }, 1500);
    };

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.04, (now - prevTime) / 1000);
      prevTime = now;

      // Update 3D aim guide arrow while waiting on the tee
      aimGuideGroup.visible = !ballInFlightRef.current && calibration.showAimAssist;
      if (!ballInFlightRef.current) {
        aimGuideGroup.rotation.y += (-aimAngleRadRef.current - aimGuideGroup.rotation.y) * 0.25;
      }

      if (ballInFlightRef.current) {
        if (ballPos.y > ballRadius + 0.02 || ballVel.y > 0) {
          // Airborne with gravity + air drag + spin curve
          ballVel.y -= GRAVITY * dt;
          ballVel.x += ballSpinX * dt;
          ballVel.multiplyScalar(1 - 0.14 * dt);
        } else {
          // Smooth rolling friction (fast silky putting green vs fairway grass)
          ballPos.y = ballRadius;
          ballVel.y = 0;
          const friction = mode === 'drive' ? 1.65 : 0.42;
          ballVel.multiplyScalar(Math.max(0, 1 - friction * dt));
        }

        ballPos.addScaledVector(ballVel, dt);

        // Bounce on fairway
        if (ballPos.y < ballRadius) {
          ballPos.y = ballRadius;
          if (Math.abs(ballVel.y) > 1.2) {
            ballVel.y = -ballVel.y * 0.42;
            ballVel.x *= 0.78;
            ballVel.z *= 0.78;
          } else {
            ballVel.y = 0;
          }
        }

        ballMesh.position.copy(ballPos);

        // Camera smoothly follows ball (zero-alloc target vector)
        const followZ = ballPos.z + (mode === 'drive' ? 9.5 : 3.0);
        const followY = Math.max(defaultCamPos.y, ballPos.y + (mode === 'drive' ? 3.2 : 1.4));
        tmpCamTarget.set(ballPos.x * 0.5, followY, followZ);
        camera.position.lerp(tmpCamTarget, 0.08);
        camera.lookAt(ballPos.x, Math.max(0.4, ballPos.y), ballPos.z - 6);

        // Zero-allocation trail push
        trail.push(ballPos);

        // Check cup sink in putting mode
        if (mode === 'putt') {
          const distToCup = Math.hypot(ballPos.x, ballPos.z - pinZ);
          if (distToCup < 0.24 && ballVel.length() < 3.6) {
            ballPos.set(0, -0.05, pinZ);
            ballMesh.position.copy(ballPos);
            finishShot(true);
          }
        }

        // Stopped rolling
        if (ballPos.y <= ballRadius + 0.01 && ballVel.length() < 0.18) {
          finishShot(false);
        }
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      disposeScene(scene, renderer);
    };
  }, [mode, targetDistM, showBanner]);

  // Detect golf swing across the webcam frame (works with 2 clasped hands or 1 hand)
  const handleHandFrame = useCallback((frame: HandFrame) => {
    if (!frame.detected || ballInFlightRef.current || isFinishedRef.current) return;

    const now = frame.timestamp;
    // Use midpoint of both hands if 2 hands visible, else primary hand
    const cx =
      frame.hands.length >= 2
        ? (frame.hands[0].palmCenter.x + frame.hands[1].palmCenter.x) * 0.5
        : frame.palmCenter.x;
    const cy =
      frame.hands.length >= 2
        ? (frame.hands[0].palmCenter.y + frame.hands[1].palmCenter.y) * 0.5
        : frame.palmCenter.y;

    if (frame.gyroRate) {
      const touchpadLockAim = Boolean(frame.touchpadPressed);
      const r2SwingCapture =
        frame.isFist || frame.isPinching || (frame.analogTrigger ?? 0) > 0.25;

      // Rotate aim direction left/right smoothly unless Touchpad is held to lock direction
      if (!touchpadLockAim) {
        aimAngleRadRef.current = Math.max(
          -0.38,
          Math.min(0.38, frame.palmCenter.x * 0.36)
        );
      }

      // Hold R2 to capture real Gyro swing speed and strike the ball
      if (r2SwingCapture) {
        const livePct = Math.round(gyroSwingRef.current.liveNorm(frame.gyroRate) * 100);
        if (livePct > 5) setSwingSpeedDisplay(livePct);
        const ev = gyroSwingRef.current.update(frame.gyroRate, now);
        if (ev) {
          lastSwingAtRef.current = now;
          const speedNorm = Math.max(
            0.18,
            Math.min(1, ev.norm * calibration.sensitivity)
          );
          const curveNorm = Math.max(-1, Math.min(1, ev.peak.z * 0.12));
          launchGolfBallRef.current?.(speedNorm, curveNorm);
        }
      } else {
        gyroSwingRef.current.reset();
      }
      return;
    }

    // Standard non-gyro gamepad / webcam aiming before swing
    if (!frame.isFist && !frame.isPinching) {
      aimAngleRadRef.current = Math.max(
        -0.38,
        Math.min(0.38, frame.palmCenter.x * 0.34)
      );
    }

    const hist = swingHistoryRef.current;
    hist.push({ x: cx, y: cy, t: now });
    while (hist.length > 2 && now - hist[0].t > 180) hist.shift();

    if (hist.length >= 2 && now - lastSwingAtRef.current > 1500) {
      const oldest = hist[0];
      const newest = hist[hist.length - 1];
      const dt = Math.max(0.04, (newest.t - oldest.t) / 1000);
      const vx = (newest.x - oldest.x) / dt;
      const vy = (newest.y - oldest.y) / dt;
      const swingSpeed = Math.hypot(vx, vy);

      // Trigger when swinging swiftly across the bottom arc (scaled by calibration sensitivity)
      const threshold = (mode === 'drive' ? 2.1 : 1.15) / Math.max(0.7, calibration.sensitivity);
      if (swingSpeed > threshold && (frame.isFist || frame.isPinching || frame.hands.length >= 2)) {
        lastSwingAtRef.current = now;
        const speedNorm = Math.min(
          1,
          ((swingSpeed - threshold * 0.4) * calibration.sensitivity) /
            (mode === 'drive' ? 4.5 : 2.6)
        );
        const curveNorm = Math.max(-1, Math.min(1, vy * 0.25));
        launchGolfBallRef.current?.(speedNorm, curveNorm);
      }
    }
  }, [mode, calibration.sensitivity]);

  const handleRestart = () => {
    scoreRef.current = 0;
    shotsLeftRef.current = TOTAL_SHOTS;
    isFinishedRef.current = false;
    setScore(0);
    setShotsLeft(TOTAL_SHOTS);
    setLastCarry(null);
    setLastToPin(null);
    setSwingSpeedDisplay(0);
    setIsFinished(false);
    setBanner(null);
    resetBallRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="btn-ghost" onClick={onExit}>
          <ArrowLeft size={17} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-golf">
          <div className="sb-tag">{mode === 'drive' ? 'ไดรฟ์' : 'พัตต์'}</div>
          <div className="sb-cell">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">
              ลูกที่เหลือ ({shotsLeft}/{TOTAL_SHOTS})
            </span>
            <div className="sb-pips">
              {Array.from({ length: TOTAL_SHOTS }).map((_, i) => (
                <span
                  key={i}
                  className={`sb-pip sb-pip--round ${i < shotsLeft ? 'sb-pip--gold' : ''}`}
                />
              ))}
            </div>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ระยะธง</span>
            <strong className="sb-val">{targetDistM} ม.</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">แรงตี</span>
            <strong className="sb-val" style={{ color: '#4ade80' }}>
              {swingSpeedDisplay}%
            </strong>
          </div>
        </div>

        <div className="hud-actions">
          <button
            className="btn-ghost"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
            }}
          >
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <button className="btn-ghost" onClick={onOpenCalibration} title="ตั้งค่า & Calibrate">
            <Settings size={17} />
          </button>
          <button className="btn-ghost" onClick={handleRestart}>
            <RotateCcw size={17} />
          </button>
        </div>
      </div>

      {banner && <div className="hit-banner">{banner}</div>}

      <div className="hud-bottom-left">
        <div className="telemetry-card">
          <div className="telemetry-grid">
            <div>
              <span>ระยะตีล่าสุด</span>
              <strong>{lastCarry !== null ? `${lastCarry.toFixed(1)}m` : '—'}</strong>
            </div>
            <div>
              <span>ห่างธง/หลุม</span>
              <strong>{lastToPin !== null ? `${lastToPin.toFixed(1)}m` : '—'}</strong>
            </div>
            <div>
              <span>โหมด</span>
              <strong>{mode === 'drive' ? 'Drive' : 'Putt'}</strong>
            </div>
            <div>
              <span>แรงโน้มถ่วง</span>
              <strong>{GRAVITY}</strong>
            </div>
          </div>
        </div>
        <div className="hud-hint">
          ประสานสองมือ (หรือกำมือ/จับจอย Gyro) แล้วเหวี่ยงวงสวิงเพื่อตีกอล์ฟ!
        </div>
      </div>

      <div className="hud-pip">
        <CameraOverlay
          active={true}
          inputSource={inputSource}
          onHandFrame={handleHandFrame}
          compact
        />
      </div>

      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>{mode === 'drive' ? 'จบ Driving Range!' : 'จบ Putting Challenge!'}</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              คะแนนรวมจาก {TOTAL_SHOTS} ช็อต
            </p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                เล่นอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
