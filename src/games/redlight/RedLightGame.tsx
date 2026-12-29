import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { isGamePaused } from '../../core/pauseState';
import { sharedPoseTracker } from '../../core/poseTracker';
import {
  createInstancedTrees,
  createOptimizedRenderer,
  createSkyDome,
  disposeScene,
} from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { PoseFrame } from '../../types';

interface RedLightGameProps {
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

type LightPhase = 'green' | 'warning' | 'red';

const GOAL_METERS = 100;
const ROUND_SECONDS = 60;
const MAX_LIVES = 3;
const POSE_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
];

export const RedLightGame: React.FC<RedLightGameProps> = ({
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [distanceM, setDistanceM] = useState(0);
  const [lightPhase, setLightPhase] = useState<LightPhase>('green');
  const [lives, setLives] = useState(MAX_LIVES);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [score, setScore] = useState(0);
  const [motionMeter, setMotionMeter] = useState(0); // 0..100
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [won, setWon] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const distRef = useRef(0);
  const lightRef = useRef<LightPhase>('green');
  const redGraceUntilRef = useRef(0);
  const livesRef = useRef(MAX_LIVES);
  const timeLeftRef = useRef(ROUND_SECONDS);
  const scoreRef = useRef(0);
  const isFinishedRef = useRef(false);
  const motionEnergyRef = useRef(0);
  const prevLandmarksRef = useRef<{ x: number; y: number }[] | null>(null);
  const lastPenaltyAtRef = useRef(0);
  const resetSceneRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1200);
  }, []);

  useEffect(() => {
    if (isFinished) return;
    const id = window.setInterval(() => {
      if (isGamePaused()) return;
      setTimeLeft((prev) => {
        const next = prev - 1;
        timeLeftRef.current = next;
        if (next <= 0) {
          window.clearInterval(id);
          isFinishedRef.current = true;
          setIsFinished(true);
          setWon(false);
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(scoreRef.current, true);
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isFinished]);

  // Camera-only Full-Body Pose motion detector
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const unsub = sharedPoseTracker.onFrame((frame) => {
      drawPoseMini(skeletonCanvasRef.current, frame, lightRef.current === 'red');
      if (!frame.detected || frame.landmarks.length < 25) return;

      const keyIndices = [0, 11, 12, 13, 14, 15, 16, 23, 24];
      const cur = keyIndices.map((idx) => ({
        x: frame.landmarks[idx].x,
        y: frame.landmarks[idx].y,
      }));

      const prev = prevLandmarksRef.current;
      if (prev && prev.length === cur.length) {
        let totalDelta = 0;
        for (let i = 0; i < cur.length; i++) {
          totalDelta += Math.hypot(cur[i].x - prev[i].x, cur[i].y - prev[i].y);
        }
        const avgDelta = totalDelta / cur.length;
        // Smooth energy gauge (throttled state updates for 60fps performance)
        motionEnergyRef.current = motionEnergyRef.current * 0.55 + avgDelta * 45 * 0.45;
        const pct = Math.min(100, Math.round(motionEnergyRef.current * 45));
        setMotionMeter((prev) => (Math.abs(prev - pct) >= 3 ? pct : prev));
      }
      prevLandmarksRef.current = cur;
    });

    void sharedPoseTracker.start(videoEl).catch(() => {});
    return () => {
      unsub();
      sharedPoseTracker.stop();
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x16243d);
    scene.fog = new THREE.Fog(0x1b2f4d, 22, 125);

    const camera = new THREE.PerspectiveCamera(
      52,
      container.clientWidth / container.clientHeight,
      0.1,
      150
    );
    camera.position.set(0, 1.75, 4);
    camera.lookAt(0, 1.4, -100);

    const renderer = createOptimizedRenderer(container);

    scene.add(createSkyDome(135, 0x0c1b36, 0x38bdf8, 0xd97706));
    scene.add(new THREE.HemisphereLight(0xfef3c7, 0x78350f, 0.95));
    const sun = new THREE.DirectionalLight(0xfffbeb, 2.0);
    sun.position.set(12, 24, 16);
    scene.add(sun);

    // Sandy playground field + start/finish lines
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 140),
      new THREE.MeshStandardMaterial({ color: 0xd6b078, roughness: 0.94 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, -55);
    scene.add(ground);

    // Painted playground perimeter walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
    [-16, 16].forEach((wx) => {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.5, 130), wallMat);
      sideWall.position.set(wx, 2.25, -55);
      scene.add(sideWall);
    });

    // Finish line red/white strip at z = -GOAL_METERS
    const finishLine = new THREE.Mesh(
      new THREE.PlaneGeometry(32, 0.9),
      new THREE.MeshBasicMaterial({ color: 0xe11d48 })
    );
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.position.set(0, 0.02, -GOAL_METERS);
    scene.add(finishLine);

    // Distance markers every 20m
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 });
    [20, 40, 60, 80].forEach((d) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(32, 0.25), markerMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.015, -d);
      scene.add(m);
    });

    // Instanced trees behind the finish wall
    const bgTrees: { x: number; z: number; scale: number }[] = [];
    for (let x = -22; x <= 22; x += 4.5) {
      bgTrees.push({ x, z: -GOAL_METERS - 10 - (Math.abs(x) % 4), scale: 2.0 });
    }
    scene.add(createInstancedTrees(bgTrees, 0x15803d));

    // Giant Guardian Doll / Robot at the finish line
    const guardian = new THREE.Group();
    guardian.position.set(0, 0, -GOAL_METERS - 2.5);
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.6, 3.8, 16),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 })
    );
    body.position.y = 1.9;
    const headPivot = new THREE.Group();
    headPivot.position.y = 4.6;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 18, 16),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.45 })
    );
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    [-0.36, 0.36].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), eyeMat);
      eye.position.set(ex, 0.15, 1.02);
      headPivot.add(eye);
    });
    headPivot.add(head);
    guardian.add(body, headPivot);
    scene.add(guardian);

    // Overhead Traffic Signal Beacon
    const signalOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 16, 14),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    signalOrb.position.set(0, 8.2, -GOAL_METERS - 2.5);
    scene.add(signalOrb);

    let phaseTimer = 3.2;

    resetSceneRef.current = () => {
      phaseTimer = 3.0;
      lightRef.current = 'green';
      setLightPhase('green');
      headPivot.rotation.y = Math.PI;
    };

    headPivot.rotation.y = Math.PI; // Start facing away (GREEN LIGHT!)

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

      if (!isFinishedRef.current) {
        phaseTimer -= dt;
        if (phaseTimer <= 0) {
          if (lightRef.current === 'green') {
            lightRef.current = 'warning';
            setLightPhase('warning');
            phaseTimer = 0.7;
            soundEngine.playDanceBeat(true);
            showBanner('ระวัง... หยุด!');
          } else if (lightRef.current === 'warning') {
            lightRef.current = 'red';
            setLightPhase('red');
            redGraceUntilRef.current = now + 480;
            phaseTimer = 2.0 + Math.random() * 1.4;
            soundEngine.playSteelTargetPing();
            showBanner('ไฟแดง! ห้ามขยับเด็ดขาด!');
          } else {
            lightRef.current = 'green';
            setLightPhase('green');
            phaseTimer = 2.4 + Math.random() * 2.0;
            soundEngine.playBingo();
            showBanner('ไฟเขียว! วิ่งเลย!');
          }
        }

        // Animate guardian head & signal beacon color
        const targetYaw = lightRef.current === 'green' ? Math.PI : 0;
        headPivot.rotation.y += (targetYaw - headPivot.rotation.y) * Math.min(1, dt * 10);
        const colHex =
          lightRef.current === 'green'
            ? 0x22c55e
            : lightRef.current === 'warning'
              ? 0xfacc15
              : 0xef4444;
        (signalOrb.material as THREE.MeshBasicMaterial).color.setHex(colHex);
        eyeMat.color.setHex(colHex);

        // Apply movement / freeze rules
        const energy = motionEnergyRef.current;
        if (lightRef.current === 'green' || lightRef.current === 'warning') {
          if (energy > 0.28) {
            const stepM = Math.min(11.5, energy * 6.5) * dt;
            distRef.current = Math.min(GOAL_METERS, distRef.current + stepM);
            const roundedDist = Math.floor(distRef.current);
            setDistanceM(roundedDist);
            scoreRef.current = roundedDist * 5;
            setScore(scoreRef.current);
            onScoreUpdateRef.current?.(scoreRef.current, false);

            if (distRef.current >= GOAL_METERS) {
              const finalPts = 500 + timeLeftRef.current * 10;
              scoreRef.current = finalPts;
              setScore(finalPts);
              isFinishedRef.current = true;
              setIsFinished(true);
              setWon(true);
              soundEngine.playBingo();
              onScoreUpdateRef.current?.(finalPts, true);
            }
          }
        } else if (lightRef.current === 'red' && now > redGraceUntilRef.current) {
          if (energy > 0.48 && now - lastPenaltyAtRef.current > 1200) {
            lastPenaltyAtRef.current = now;
            livesRef.current -= 1;
            setLives(livesRef.current);
            distRef.current = Math.max(0, distRef.current - 6);
            setDistanceM(Math.floor(distRef.current));
            soundEngine.playExplosion();
            showBanner('จับได้ว่าขยับ! ถอยหลัง 6 ม.');

            if (livesRef.current <= 0) {
              isFinishedRef.current = true;
              setIsFinished(true);
              setWon(false);
              soundEngine.playGameOver();
              onScoreUpdateRef.current?.(scoreRef.current, true);
            }
          }
        }
      }

      // Move player camera forward along the 100m track
      const targetCamZ = 4 - distRef.current;
      camera.position.z += (targetCamZ - camera.position.z) * 0.14;
      camera.position.y = 1.75 + (lightRef.current === 'green' && motionEnergyRef.current > 0.3 ? Math.abs(Math.sin(now * 0.016)) * 0.09 : 0);
      camera.lookAt(0, 2.2, -GOAL_METERS - 2.5);

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      disposeScene(scene, renderer);
    };
  }, [showBanner]);

  const handleRestart = () => {
    distRef.current = 0;
    livesRef.current = MAX_LIVES;
    timeLeftRef.current = ROUND_SECONDS;
    scoreRef.current = 0;
    isFinishedRef.current = false;
    setDistanceM(0);
    setLives(MAX_LIVES);
    setTimeLeft(ROUND_SECONDS);
    setScore(0);
    setIsFinished(false);
    setWon(false);
    setBanner(null);
    resetSceneRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-redlight">
          <div
            className="sb-tag"
            style={{
              background:
                lightPhase === 'green'
                  ? '#16a34a'
                  : lightPhase === 'warning'
                    ? '#ca8a04'
                    : '#dc2626',
            }}
          >
            {lightPhase === 'green'
              ? 'ไฟเขียว · วิ่ง!'
              : lightPhase === 'warning'
                ? 'เตรียมหยุด!'
                : 'ไฟแดง · นิ่ง!'}
          </div>
          <div className="sb-cell">
            <span className="sb-label">ระยะทาง</span>
            <strong className="sb-val">
              {distanceM}/{GOAL_METERS} ม.
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">เวลา</span>
            <strong className={`sb-val ${timeLeft <= 10 ? 'balloon-time-urgent' : ''}`}>
              {timeLeft} วิ
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ชีวิต</span>
            <div className="sb-hearts">
              {[0, 1, 2].map((i) => (
                <span key={i} className={`sb-heart ${i < lives ? 'sb-heart--on' : ''}`}>
                  ♥
                </span>
              ))}
            </div>
          </div>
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
          <button className="hud-btn" onClick={handleRestart}>
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      {banner && <div className="hit-banner">{banner}</div>}

      <div className="hud-bottom-left">
        <div className="telemetry-card">
          <div className="telemetry-row">
            <span className="telemetry-label">ระดับการขยับร่างกาย</span>
            <strong
              className="phase-pill"
              style={{
                color:
                  lightPhase === 'red' && motionMeter > 22 ? '#fb7185' : '#4ade80',
              }}
            >
              {motionMeter}%
            </strong>
          </div>
          <div className="power-meter-track">
            <div
              className="power-meter-fill"
              style={{
                width: `${motionMeter}%`,
                background: lightPhase === 'red' ? '#ef4444' : '#22c55e',
              }}
            />
          </div>
        </div>
        <div className="hud-hint">
          ไฟเขียว: ซอยเท้า/แกว่งแขนวิ่งไปข้างหน้า · ไฟแดง: ยืนนิ่งสนิทห้ามกระดิก!
        </div>
      </div>

      <div className="hud-pip">
        <div className="camera-overlay camera-overlay--compact">
          <div className="camera-viewport">
            <video ref={videoRef} playsInline muted className="camera-video" />
            <canvas
              ref={skeletonCanvasRef}
              width={320}
              height={240}
              className="camera-skeleton"
            />
          </div>
          <div className="camera-footer">
            <span>{lightPhase === 'red' ? 'หยุดนิ่ง!' : 'วิ่งหน้ากล้องเลย!'}</span>
          </div>
        </div>
      </div>

      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>{won ? 'เข้าเส้นชัยสำเร็จ!' : lives <= 0 ? 'ถูกจับได้ว่าขยับครบ 3 ครั้ง!' : 'หมดเวลาแล้ว!'}</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              ระยะทางที่ทำได้ {distanceM} / {GOAL_METERS} ม.
            </p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                เล่นอีกครั้ง
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function drawPoseMini(
  canvas: HTMLCanvasElement | null,
  frame: PoseFrame,
  isRed: boolean
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!frame.detected) return;

  ctx.strokeStyle = isRed ? '#ef4444' : '#4ade80';
  ctx.lineWidth = 3;
  for (const [a, b] of POSE_CONNECTIONS) {
    const la = frame.landmarks[a];
    const lb = frame.landmarks[b];
    if (!la || !lb) continue;
    ctx.beginPath();
    ctx.moveTo((1 - la.x) * canvas.width, la.y * canvas.height);
    ctx.lineTo((1 - lb.x) * canvas.width, lb.y * canvas.height);
    ctx.stroke();
  }
}
