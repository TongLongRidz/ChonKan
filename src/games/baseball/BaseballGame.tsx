import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import { CountdownOverlay } from '../../components/CountdownOverlay';
import { GRAVITY } from '../../core/physics';
import {
  createDynamicTrail,
  createOptimizedRenderer,
  createSkyDome,
  disposeScene,
} from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { GyroSwingTracker } from '../../core/swing';
import {
  CalibrationConfig,
  HandFrame,
  InputSourceType,
} from '../../types';

interface BaseballGameProps {
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

const TOTAL_PITCHES = 10;
const HOME_RUN_DIST_M = 95;

export const BaseballGame: React.FC<BaseballGameProps> = ({
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [matchType, setMatchType] = useState<'ai' | 'pvp' | null>(null);
  const [handedness, setHandedness] = useState<'right' | 'left'>('right');
  const [countdownDone, setCountdownDone] = useState(false);
  const [pvpHalf, setPvpHalf] = useState<1 | 2>(1); // 1: P1 bats, 2: P2 bats
  const [p1Score, setP1Score] = useState(0);
  const [p2Score, setP2Score] = useState(0);
  const [score, setScore] = useState(0);
  const [homeRuns, setHomeRuns] = useState(0);
  const [pitchesLeft, setPitchesLeft] = useState(TOTAL_PITCHES);
  const [lastDistance, setLastDistance] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const matchTypeRef = useRef<'ai' | 'pvp'>('ai');
  if (matchType) matchTypeRef.current = matchType;
  const handednessRef = useRef<'right' | 'left'>('right');
  handednessRef.current = handedness;
  const batHeightRef = useRef(1.05);
  const batTiltRef = useRef(0);
  const pvpHalfRef = useRef<1 | 2>(1);
  const p1ScoreRef = useRef(0);
  const p2ScoreRef = useRef(0);
  const scoreRef = useRef(0);
  const homeRunsRef = useRef(0);
  const pitchesLeftRef = useRef(TOTAL_PITCHES);
  const isFinishedRef = useRef(false);
  const swingAnimRef = useRef(0);
  const lastSwingAtRef = useRef(0);
  const swingHistRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const gyroSwingRef = useRef(new GyroSwingTracker(2.2, 420));
  const triggerSwingRef = useRef<((power: number, loft: number) => void) | null>(null);
  const resetGameRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1500);
  }, []);

  useEffect(() => {
    if (!matchType) return;
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1a2c);
    scene.fog = new THREE.Fog(0x0f1a2c, 45, 200);

    const camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / container.clientHeight,
      0.1,
      250
    );
    const batterCam = new THREE.Vector3(0, 1.65, 3.6);
    camera.position.copy(batterCam);
    camera.lookAt(0, 1.1, -18);

    const renderer = createOptimizedRenderer(container);

    scene.add(createSkyDome(220, 0x070d1f, 0x1b2d4d, 0x14532d));
    scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x14532d, 0.9));
    const stadiumLight = new THREE.DirectionalLight(0xfffbeb, 2.0);
    stadiumLight.position.set(12, 26, 10);
    scene.add(stadiumLight);

    // Outfield grass & dirt infield diamond
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(190, 190),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.92 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0, -75);
    scene.add(grass);

    // Dirt infield diamond & warning track
    const dirtMat = new THREE.MeshStandardMaterial({ color: 0x9a5b32, roughness: 0.92 });
    const infieldDirt = new THREE.Mesh(new THREE.CircleGeometry(24, 32), dirtMat);
    infieldDirt.rotation.x = -Math.PI / 2;
    infieldDirt.position.set(0, 0.008, -18.4);
    scene.add(infieldDirt);

    const innerGrass = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.9 })
    );
    innerGrass.rotation.x = -Math.PI / 2;
    innerGrass.rotation.z = Math.PI / 4;
    innerGrass.position.set(0, 0.014, -18.4);
    scene.add(innerGrass);

    // Chalk foul lines (45 deg left & right from home plate)
    const chalkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    [-1, 1].forEach((side) => {
      const foulLine = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 128), chalkMat);
      foulLine.rotation.x = -Math.PI / 2;
      foulLine.rotation.z = side * (Math.PI / 4);
      foulLine.position.set(side * 45, 0.02, -45);
      scene.add(foulLine);

      // Tall yellow foul poles at fence corners
      const foulPole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.22, 16, 8),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      foulPole.position.set(side * 55, 8, -HOME_RUN_DIST_M);
      scene.add(foulPole);
    });

    // 1st, 2nd, 3rd bases
    const baseGeo = new THREE.BoxGeometry(0.45, 0.05, 0.45);
    const baseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    [
      [14.2, -14.2],
      [0, -28.4],
      [-14.2, -14.2],
    ].forEach(([bx, bz]) => {
      const b = new THREE.Mesh(baseGeo, baseMat);
      b.position.set(bx, 0.03, bz);
      b.rotation.y = Math.PI / 4;
      scene.add(b);
    });

    const mound = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 2.2, 0.22, 20),
      new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 })
    );
    mound.position.set(0, 0.11, -18.4);
    scene.add(mound);

    // Home plate & strike zone guide
    const homePlate = new THREE.Mesh(
      new THREE.CircleGeometry(0.32, 5),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    homePlate.rotation.x = -Math.PI / 2;
    homePlate.position.set(0, 0.022, 0);
    scene.add(homePlate);

    const strikeZone = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.65, 0.72)),
      new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.5 })
    );
    strikeZone.position.set(0, 1.05, 0);
    scene.add(strikeZone);

    // Outfield Home Run Fence + Tiered Stadium Bleachers + Floodlight Towers
    const fence = new THREE.Mesh(
      new THREE.BoxGeometry(112, 3.2, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.7 })
    );
    fence.position.set(0, 1.6, -HOME_RUN_DIST_M);
    scene.add(fence);

    const fenceTopLine = new THREE.Mesh(
      new THREE.BoxGeometry(112, 0.35, 0.7),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    fenceTopLine.position.set(0, 3.25, -HOME_RUN_DIST_M);
    scene.add(fenceTopLine);

    // Tiered outfield stands
    const standMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    for (let tier = 0; tier < 3; tier++) {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(108, 2.4, 4.5), standMat);
      stand.position.set(0, 3.8 + tier * 2.4, -HOME_RUN_DIST_M - 4.5 - tier * 4.2);
      scene.add(stand);
    }

    // Center-field stadium scoreboard tower
    const boardTower = new THREE.Mesh(
      new THREE.BoxGeometry(24, 10, 1.4),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 })
    );
    boardTower.position.set(0, 15, -HOME_RUN_DIST_M - 16);
    scene.add(boardTower);
    const boardGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(21, 7.2),
      new THREE.MeshBasicMaterial({ color: 0x14532d })
    );
    boardGlow.position.set(0, 15, -HOME_RUN_DIST_M - 15.2);
    scene.add(boardGlow);

    // 4 Stadium Floodlight Towers with glowing lamp arrays
    const towerPoleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.4, roughness: 0.5 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    [-46, -22, 22, 46].forEach((tx) => {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.65, 28, 8), towerPoleMat);
      tower.position.set(tx, 14, -HOME_RUN_DIST_M - 12);
      scene.add(tower);
      const bank = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.8, 0.8), lampMat);
      bank.position.set(tx, 28, -HOME_RUN_DIST_M - 11.5);
      scene.add(bank);
    });

    // 3D Wooden Baseball Bat
    const batPivot = new THREE.Group();
    batPivot.position.set(0.68, 1.08, 0.35);
    const batMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.02, 0.95, 14),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 })
    );
    batMesh.rotation.z = Math.PI / 2;
    batMesh.position.x = -0.45;
    batPivot.add(batMesh);
    scene.add(batPivot);

    // Baseball + Zero-allocation Flight Trail
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 14),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })
    );
    scene.add(ballMesh);

    const ballPos = new THREE.Vector3(0, 1.35, -18.4);
    const ballVel = new THREE.Vector3();
    const trail = createDynamicTrail(72, 0xf43f5e, 0.85);
    scene.add(trail.line);

    type PitchState = 'waiting' | 'pitching' | 'hit-flight';
    let pitchState: PitchState = 'waiting';
    let waitTimer = 1.0;
    let pitchBreakX = 0;
    let pitchGravityScale = 0.4;

    const startNextPitch = () => {
      if (isFinishedRef.current) return;
      if (pitchesLeftRef.current <= 0) {
        if (matchTypeRef.current === 'pvp' && pvpHalfRef.current === 1) {
          pvpHalfRef.current = 2;
          setPvpHalf(2);
          pitchesLeftRef.current = 5;
          setPitchesLeft(5);
          showBanner('สลับฝั่ง! ตา P2 ตี (P1 ขว้าง)');
          pitchState = 'waiting';
          waitTimer = 1.6;
          return;
        }
        isFinishedRef.current = true;
        setIsFinished(true);
        soundEngine.playGameOver();
        onScoreUpdateRef.current?.(scoreRef.current, true);
        return;
      }

      pitchesLeftRef.current -= 1;
      setPitchesLeft(pitchesLeftRef.current);

      // Varied pitch types & angles: Fastball, Curveball, Slider, High, Low
      const pitchRoll = Math.random();
      let speedZ = 18.5;
      let targetX = (Math.random() - 0.5) * 0.56;
      let targetY = 0.78 + Math.random() * 0.58;
      pitchBreakX = 0;
      pitchGravityScale = 0.4;

      if (pitchRoll < 0.34) {
        // Fastball (high or low corner)
        speedZ = 19.5 + Math.random() * 3.0;
        showBanner(targetY > 1.15 ? 'ลูกเร็วสูง!' : targetY < 0.92 ? 'ลูกเร็วต่ำ!' : 'ลูกตรงเร็ว!');
      } else if (pitchRoll < 0.68) {
        // Curveball (drops steeply & curves sideways)
        speedZ = 15.2 + Math.random() * 2.2;
        pitchBreakX = (Math.random() < 0.5 ? -1 : 1) * 1.45;
        pitchGravityScale = 0.72;
        showBanner('ลูกโค้ง!');
      } else {
        // Slider (sharp horizontal break across the plate)
        speedZ = 17.0 + Math.random() * 2.2;
        pitchBreakX = (Math.random() < 0.5 ? -1 : 1) * 2.1;
        pitchGravityScale = 0.52;
        showBanner('สไลเดอร์!');
      }

      ballPos.set((Math.random() - 0.5) * 0.28, 1.5, -18.4);
      const flightT = 18.4 / speedZ;
      ballVel.set(
        (targetX - ballPos.x - 0.5 * pitchBreakX * flightT * flightT) / flightT,
        (targetY - ballPos.y + 0.5 * GRAVITY * pitchGravityScale * flightT * flightT) / flightT,
        speedZ
      );

      trail.reset(ballPos);
      camera.position.copy(batterCam);
      camera.lookAt(0, 1.1, -18);
      pitchState = 'pitching';
      soundEngine.playThrow();
    };

    const swingBat = (power: number, loft: number) => {
      if (isFinishedRef.current) return;
      swingAnimRef.current = 1.0;

      if (pitchState !== 'pitching') return;

      // Timing window around home plate z = 0 (-2.4m .. +1.2m)
      const timingError = ballPos.z;
      if (timingError >= -2.4 && timingError <= 1.2) {
        const timingQuality = 1 - Math.min(1, Math.abs(timingError + 0.25) / 1.8);
        // Match bat height from Gyro against incoming pitch height!
        const heightDiff = Math.abs(batHeightRef.current - ballPos.y);
        const heightQuality = 1 - Math.min(0.45, heightDiff * 0.55);
        const sweetSpot = timingQuality * heightQuality;

        const clampedPower = Math.max(0.55, Math.min(1.22, power));
        const exitSpeed = (22 + sweetSpot * 19) * clampedPower;
        // Gyro swing tilt/loft directly shapes launch angle (grounder vs line drive vs towering HR)
        const launchAngleRad = (14 + loft * 26) * (Math.PI / 180);
        const handedDir = handednessRef.current === 'left' ? -1 : 1;
        const sprayAngleRad = Math.max(
          -0.58,
          Math.min(0.58, timingError * 0.24 * handedDir + batTiltRef.current * 0.25)
        );

        ballVel.set(
          exitSpeed * Math.cos(launchAngleRad) * Math.sin(sprayAngleRad),
          exitSpeed * Math.sin(launchAngleRad),
          -exitSpeed * Math.cos(launchAngleRad) * Math.cos(sprayAngleRad)
        );

        pitchState = 'hit-flight';
        trail.reset(ballPos);
        soundEngine.playGolfHit(sweetSpot);
        showBanner(sweetSpot > 0.72 ? 'หวดเต็มข้อ!' : 'โดนลูก!');
      } else {
        soundEngine.playThrow();
      }
    };

    triggerSwingRef.current = swingBat;
    resetGameRef.current = () => {
      scoreRef.current = 0;
      homeRunsRef.current = 0;
      pitchesLeftRef.current = TOTAL_PITCHES;
      isFinishedRef.current = false;
      setScore(0);
      setHomeRuns(0);
      setPitchesLeft(TOTAL_PITCHES);
      setLastDistance(null);
      setIsFinished(false);
      setBanner(null);
      pitchState = 'waiting';
      waitTimer = 0.8;
    };

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let prevTime = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.04, (now - prevTime) / 1000);
      prevTime = now;

      strikeZone.visible = calibration.showAimAssist && pitchState === 'pitching';

      // Mirror bat stance for Right vs Left-handed batter + live Gyro height & tilt
      const sideSign = handednessRef.current === 'left' ? -1 : 1;
      batPivot.position.x = sideSign * 0.55;
      batPivot.position.y += (batHeightRef.current - batPivot.position.y) * 0.3;
      batPivot.rotation.z = batTiltRef.current * 0.35 * sideSign;

      // Bat swing arc animation
      if (swingAnimRef.current > 0) {
        swingAnimRef.current = Math.max(0, swingAnimRef.current - dt * 5.2);
        batPivot.rotation.y = sideSign * ((1 - swingAnimRef.current) * 2.4 - 0.6);
      } else {
        batPivot.rotation.y = sideSign * -0.6;
      }

      if (isFinishedRef.current) {
        renderer.render(scene, camera);
        return;
      }

      if (pitchState === 'waiting') {
        waitTimer -= dt;
        if (waitTimer <= 0) startNextPitch();
      } else if (pitchState === 'pitching') {
        ballVel.x += pitchBreakX * dt;
        ballVel.y -= GRAVITY * pitchGravityScale * dt;
        ballPos.addScaledVector(ballVel, dt);
        ballMesh.position.copy(ballPos);

        if (ballPos.z > 2.4) {
          soundEngine.playDartHit('miss');
          showBanner('สไตรค์! (ไม่ทันลูก)');
          pitchState = 'waiting';
          waitTimer = 1.0;
        }
      } else if (pitchState === 'hit-flight') {
        ballVel.y -= GRAVITY * dt;
        ballVel.multiplyScalar(1 - 0.12 * dt);
        ballPos.addScaledVector(ballVel, dt);
        ballMesh.position.copy(ballPos);
        trail.push(ballPos);

        // Smoothly tilt camera up to watch the home run!
        camera.lookAt(ballPos.x * 0.6, Math.max(1.5, ballPos.y), Math.min(-18, ballPos.z));

        if (ballPos.y <= 0.1) {
          const distM = Math.hypot(ballPos.x, ballPos.z);
          setLastDistance(distM);

          let pts = 30;
          if (distM >= HOME_RUN_DIST_M && Math.abs(ballPos.x) < 55) {
            pts = 300;
            homeRunsRef.current += 1;
            setHomeRuns(homeRunsRef.current);
            soundEngine.playBingo();
            showBanner(`โฮมรัน! ${distM.toFixed(0)} ม. (+300)`);
          } else if (distM >= 60) {
            pts = 150;
            showBanner(`ตีไกล! ${distM.toFixed(0)} ม. (+150)`);
          } else {
            pts = 60;
            showBanner(`เบสฮิต ${distM.toFixed(0)} ม. (+60)`);
          }

          scoreRef.current += pts;
          setScore(scoreRef.current);
          if (matchTypeRef.current === 'pvp') {
            if (pvpHalfRef.current === 1) {
              p1ScoreRef.current += pts;
              setP1Score(p1ScoreRef.current);
            } else {
              p2ScoreRef.current += pts;
              setP2Score(p2ScoreRef.current);
            }
          }
          onScoreUpdateRef.current?.(scoreRef.current, false);

          pitchState = 'waiting';
          waitTimer = 1.4;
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
  }, [matchType, calibration.showAimAssist, showBanner]);

  // Detect horizontal baseball bat swing from Webcam / Phone Gyro / Gamepad
  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected || isFinishedRef.current) return;
      const now = frame.timestamp;
      const cx =
        frame.hands.length >= 2
          ? (frame.hands[0].palmCenter.x + frame.hands[1].palmCenter.x) * 0.5
          : frame.palmCenter.x;
      const cy =
        frame.hands.length >= 2
          ? (frame.hands[0].palmCenter.y + frame.hands[1].palmCenter.y) * 0.5
          : frame.palmCenter.y;

      // Live bat height & swing angle from Gyro / hand position
      batHeightRef.current = Math.max(0.68, Math.min(1.48, 1.05 + cy * 0.42));
      batTiltRef.current = Math.max(-0.8, Math.min(0.8, frame.handPitchRad * 1.4));

      if (frame.gyroRate) {
        const ev = gyroSwingRef.current.update(frame.gyroRate, now);
        if (ev) {
          lastSwingAtRef.current = now;
          const power = Math.max(0.58, Math.min(1.25, 0.58 + ev.norm * 0.67));
          const loft = Math.max(
            0.05,
            Math.min(1, 0.48 + ev.peak.y * 0.08 + frame.handPitchRad * 0.5)
          );
          triggerSwingRef.current?.(power, loft);
          return;
        }
        if (frame.isTriggerPulled && now - lastSwingAtRef.current > 450) {
          lastSwingAtRef.current = now;
          const loft = Math.max(0.1, Math.min(1, 0.5 + frame.handPitchRad * 0.6));
          triggerSwingRef.current?.(0.95, loft);
        }
        return;
      }

      const hist = swingHistRef.current;
      hist.push({ x: cx, y: cy, t: now });
      while (hist.length > 2 && now - hist[0].t > 150) hist.shift();

      if (hist.length >= 2 && now - lastSwingAtRef.current > 450) {
        const a = hist[0];
        const b = hist[hist.length - 1];
        const dt = Math.max(0.03, (b.t - a.t) / 1000);
        const vx = (b.x - a.x) / dt;
        const vy = (b.y - a.y) / dt;
        const speed = Math.hypot(vx, vy);

        if (speed > 1.75 / Math.max(0.7, calibration.sensitivity) || frame.isTriggerPulled) {
          lastSwingAtRef.current = now;
          const power = Math.max(0.65, Math.min(1.15, 0.72 + speed * 0.1));
          const loft = Math.max(0, Math.min(1, 0.4 + vy * 0.15));
          triggerSwingRef.current?.(power, loft);
        }
      }
    },
    [calibration.sensitivity]
  );

  if (!matchType) {
    return (
      <div className="calibrate-page">
        <div className="top-bar">
          <button className="btn-ghost" onClick={onExit}>
            <ArrowLeft size={18} />
            <span>กลับหน้าหลัก</span>
          </button>
          <div className="step-indicator">
            <span className="active">Baseball — เลือกโหมดการแข่ง</span>
          </div>
          <div />
        </div>

        <div className="phone-pair-card">
          <div className="panel-title">
            <h2>เบสบอล (Home Run Derby)</h2>
          </div>
          <p className="panel-desc">
            เลือกฝั่งที่ถนัด (ซ้าย/ขวา) แล้วเลือกตีเดี่ยว 10 ลูกแข่งกับพิตเชอร์ AI หรือดวล PvP 2 คน
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <span style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>มือที่ถนัด:</span>
            <button
              type="button"
              className={handedness === 'right' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '7px 14px', fontSize: 13 }}
              onClick={() => setHandedness('right')}
            >
              ถนัดขวา
            </button>
            <button
              type="button"
              className={handedness === 'left' ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '7px 14px', fontSize: 13 }}
              onClick={() => setHandedness('left')}
            >
              ถนัดซ้าย
            </button>
          </div>
          <div className="mp-entry-grid">
            <div className="mp-box">
              <h3>VS AI (1 คน · 10 ลูก)</h3>
              <p className="panel-desc" style={{ margin: '4px 0 10px' }}>
                พิตเชอร์ AI ขว้าง 10 ลูก เหวี่ยงไม้ทำ Home Run เก็บแต้มสูงสุด
              </p>
              <button
                className="btn-primary"
                onClick={() => {
                  pitchesLeftRef.current = TOTAL_PITCHES;
                  setPitchesLeft(TOTAL_PITCHES);
                  setCountdownDone(false);
                  setMatchType('ai');
                }}
              >
                เริ่มแข่ง VS AI
              </button>
            </div>
            <div className="mp-box">
              <h3>VS Player (PvP 2 คน · คนละ 5 ลูก)</h3>
              <p className="panel-desc" style={{ margin: '4px 0 10px' }}>
                P1 ตีก่อน 5 ลูก แล้วสลับตา P2 ตี 5 ลูก วัดแต้มโฮมรันใครสูงกว่าชนะ!
              </p>
              <button
                className="btn-secondary"
                onClick={() => {
                  pvpHalfRef.current = 1;
                  setPvpHalf(1);
                  p1ScoreRef.current = 0;
                  p2ScoreRef.current = 0;
                  setP1Score(0);
                  setP2Score(0);
                  pitchesLeftRef.current = 5;
                  setPitchesLeft(5);
                  setCountdownDone(false);
                  setMatchType('pvp');
                }}
              >
                เริ่มแข่ง PvP 2 คน
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />
      {!countdownDone && (
        <CountdownOverlay
          game="baseball"
          gameTitle={`เบสบอล · ${matchType === 'ai' ? 'VS AI' : 'PvP 2 คน'}`}
          inputSource={inputSource}
          onComplete={() => setCountdownDone(true)}
          onBack={() => {
            setMatchType(null);
            setCountdownDone(false);
          }}
        />
      )}

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-baseball">
          <div className="sb-tag">
            {matchType === 'pvp' ? `คนตี P${pvpHalf}` : 'โฮมรัน'}
          </div>
          {matchType === 'pvp' ? (
            <>
              <div className="sb-cell">
                <span className="sb-label">P1</span>
                <strong className="sb-val">{p1Score}</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">P2</span>
                <strong className="sb-val">{p2Score}</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">เหลือ</span>
                <strong className="sb-val">{pitchesLeft} ลูก</strong>
              </div>
            </>
          ) : (
            <>
              <div className="sb-cell">
                <span className="sb-label">คะแนน</span>
                <strong className="sb-val">{score}</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">โฮมรัน</span>
                <strong className="sb-val">{homeRuns}</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">เหลือ</span>
                <strong className="sb-val">{pitchesLeft} ลูก</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">ระยะตี</span>
                <strong className="sb-val">
                  {lastDistance !== null ? `${lastDistance.toFixed(0)} ม.` : '—'}
                </strong>
              </div>
            </>
          )}
        </div>

        <div className="hud-actions">
          <button
            className="hud-btn"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
            }}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button className="hud-btn" onClick={onOpenCalibration}>
            <Settings size={16} />
          </button>
          <button className="hud-btn" onClick={() => resetGameRef.current?.()}>
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      {banner && <div className="hit-banner">{banner}</div>}

      <div className="hud-bottom-left">
        <div className="hud-hint">
          เหวี่ยงแขนตีไม้เบสบอลตอนลูกพุ่งเข้ากรอบเหลืองให้ตรงจังหวะ! (เกิน 95m = Home Run)
        </div>
      </div>

      <div className="hud-pip">
        <CameraOverlay
          active={countdownDone}
          inputSource={inputSource}
          onHandFrame={handleHandFrame}
          compact
        />
      </div>

      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>จบ Home Run Derby!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              ทำ Home Run ได้ {homeRuns} ลูก จาก {TOTAL_PITCHES} ลูก
            </p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={() => resetGameRef.current?.()}>
                ตีอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
