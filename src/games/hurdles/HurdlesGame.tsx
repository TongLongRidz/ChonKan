import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { isGamePaused } from '../../core/pauseState';
import { sharedPoseTracker } from '../../core/poseTracker';
import {
  createOptimizedRenderer,
  createSkyDome,
  disposeScene,
} from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { PoseFrame } from '../../types';

interface HurdlesGameProps {
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

interface HurdleObj {
  z: number;
  group: THREE.Group;
  cleared: boolean;
  hit: boolean;
}

const TRACK_METERS = 100;
const HURDLE_POSITIONS = [14, 24, 34, 44, 54, 64, 74, 84, 92];
const POSE_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 25], [24, 26],
];

export const HurdlesGame: React.FC<HurdlesGameProps> = ({
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [distanceM, setDistanceM] = useState(0);
  const [clearedCount, setClearedCount] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [score, setScore] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const distRef = useRef(0);
  const speedRef = useRef(0);
  const jumpYRef = useRef(0);
  const jumpVelRef = useRef(0);
  const scoreRef = useRef(0);
  const clearedRef = useRef(0);
  const elapsedRef = useRef(0);
  const isFinishedRef = useRef(false);

  // Pose tracking state for run-in-place & real jump detection
  const baselineShoulderYRef = useRef<number | null>(null);
  const prevArmYRef = useRef<{ l: number; r: number } | null>(null);
  const lastJumpAtRef = useRef(0);
  const resetTrackRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1000);
  }, []);

  // Stopwatch
  useEffect(() => {
    if (isFinished) return;
    const id = window.setInterval(() => {
      if (isGamePaused()) return;
      elapsedRef.current = Number((elapsedRef.current + 0.1).toFixed(1));
      setElapsedSec(elapsedRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [isFinished]);

  // Full-body Pose tracking: arm/knee pump accelerates runner; upward shoulder leap triggers Jump!
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const unsub = sharedPoseTracker.onFrame((frame) => {
      drawHurdleSkeleton(skeletonCanvasRef.current, frame);
      if (!frame.detected || frame.landmarks.length < 25 || isFinishedRef.current) return;

      const lm = frame.landmarks;
      const now = frame.timestamp;
      const shoulderY = (lm[11].y + lm[12].y) * 0.5;
      const lWristY = lm[15].y;
      const rWristY = lm[16].y;

      // Adapt standing shoulder baseline slowly when on ground
      if (baselineShoulderYRef.current === null) {
        baselineShoulderYRef.current = shoulderY;
      } else if (jumpYRef.current <= 0.02) {
        baselineShoulderYRef.current = baselineShoulderYRef.current * 0.96 + shoulderY * 0.04;
      }

      // Detect real Jump (shoulders rise noticeably above standing baseline)
      const rise = baselineShoulderYRef.current - shoulderY;
      if (rise > 0.055 && jumpYRef.current <= 0.02 && now - lastJumpAtRef.current > 550) {
        lastJumpAtRef.current = now;
        jumpVelRef.current = 5.8;
        soundEngine.playThrow();
      }

      // Detect running pump (arm swing or knee lift)
      const prev = prevArmYRef.current;
      if (prev) {
        const pump = Math.abs(lWristY - prev.l) + Math.abs(rWristY - prev.r);
        if (pump > 0.018) {
          speedRef.current = Math.min(11.5, speedRef.current + pump * 26);
        }
      }
      prevArmYRef.current = { l: lWristY, r: rWristY };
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
    scene.background = new THREE.Color(0x0f1d36);
    scene.fog = new THREE.Fog(0x1b3358, 25, 115);

    const camera = new THREE.PerspectiveCamera(
      54,
      container.clientWidth / container.clientHeight,
      0.1,
      140
    );
    camera.position.set(0, 1.65, 3);
    camera.lookAt(0, 1.1, -30);

    const renderer = createOptimizedRenderer(container);

    scene.add(createSkyDome(125, 0x0a1936, 0x3b82f6, 0x15803d));
    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x15803d, 0.95));
    const sun = new THREE.DirectionalLight(0xfffbeb, 2.0);
    sun.position.set(16, 26, 12);
    scene.add(sun);

    // Stadium infield grass + red Olympic running track + white lane lines
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 150),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.92 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.02, -55);
    scene.add(grass);

    const track = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 130),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.85 })
    );
    track.rotation.x = -Math.PI / 2;
    track.position.set(0, 0, -52);
    scene.add(track);

    const laneMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    [-4.8, -3.2, -1.6, 1.6, 3.2, 4.8].forEach((lx) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 126), laneMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(lx, 0.01, -52);
      scene.add(line);
    });

    // Stadium tiered stands on both sides
    const standMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    [-16, 16].forEach((sx) => {
      for (let t = 0; t < 3; t++) {
        const tier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 120), standMat);
        tier.position.set(sx + Math.sign(sx) * t * 2.8, 0.9 + t * 1.7, -52);
        scene.add(tier);
      }
    });

    // Finish line arch at z = -TRACK_METERS
    const archMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
    [-2.4, 2.4].forEach((ax) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.2, 0.24), archMat);
      post.position.set(ax, 2.1, -TRACK_METERS);
      scene.add(post);
    });
    const bannerBar = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.65, 0.26),
      new THREE.MeshBasicMaterial({ color: 0xe11d48 })
    );
    bannerBar.position.set(0, 4.0, -TRACK_METERS);
    scene.add(bannerBar);

    // Build 9 Track Hurdles
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });
    const barMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe11d48 });

    const hurdles: HurdleObj[] = HURDLE_POSITIONS.map((d) => {
      const grp = new THREE.Group();
      [-0.78, 0.78].forEach((hx) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.95, 0.06), postMat);
        leg.position.set(hx, 0.475, 0);
        grp.add(leg);
      });
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.14, 0.05), barMat);
      topBar.position.set(0, 0.92, 0);
      const redStripe = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.145, 0.056), stripeMat);
      redStripe.position.set(0, 0.92, 0);
      grp.add(topBar, redStripe);
      grp.position.set(0, 0, -d);
      scene.add(grp);
      return { z: -d, group: grp, cleared: false, hit: false };
    });

    resetTrackRef.current = () => {
      hurdles.forEach((h) => {
        h.cleared = false;
        h.hit = false;
        h.group.rotation.x = 0;
      });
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

      if (!isFinishedRef.current) {
        // Gentle air drag on runner speed
        speedRef.current = Math.max(0, speedRef.current - 3.6 * dt);
        distRef.current = Math.min(TRACK_METERS, distRef.current + speedRef.current * dt);

        // Jump physics
        if (jumpYRef.current > 0 || jumpVelRef.current > 0) {
          jumpVelRef.current -= 14.5 * dt;
          jumpYRef.current = Math.max(0, jumpYRef.current + jumpVelRef.current * dt);
          if (jumpYRef.current === 0) jumpVelRef.current = 0;
        }

        const playerZ = -distRef.current;

        // Check hurdle clearance
        for (const h of hurdles) {
          if (h.cleared || h.hit) continue;
          if (playerZ <= h.z + 0.35 && playerZ >= h.z - 0.55) {
            if (jumpYRef.current >= 0.45) {
              h.cleared = true;
              clearedRef.current += 1;
              setClearedCount(clearedRef.current);
              speedRef.current = Math.min(12.2, speedRef.current + 1.4);
              scoreRef.current += 100;
              setScore(scoreRef.current);
              onScoreUpdateRef.current?.(scoreRef.current, false);
              soundEngine.playBingo();
              showBanner('ข้ามรั้วสวย! +100');
            } else if (playerZ <= h.z) {
              h.hit = true;
              h.group.rotation.x = -Math.PI / 2.2;
              speedRef.current *= 0.38;
              soundEngine.playDartHit('miss');
              showBanner('ชนรั้ว! กระโดดให้สูงกว่านี้');
            }
          }
        }

        const roundedDist = Math.floor(distRef.current);
        setDistanceM((prev) => (prev !== roundedDist ? roundedDist : prev));
        const kmh = Math.round(speedRef.current * 3.2);
        setSpeedKmh((prev) => (Math.abs(prev - kmh) >= 2 ? kmh : prev));

        if (distRef.current >= TRACK_METERS) {
          const timeBonus = Math.max(0, Math.round((35 - elapsedRef.current) * 20));
          scoreRef.current += 300 + timeBonus;
          setScore(scoreRef.current);
          isFinishedRef.current = true;
          setIsFinished(true);
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(scoreRef.current, true);
        }
      }

      const strideBob = speedRef.current > 0.8 && jumpYRef.current === 0 ? Math.abs(Math.sin(now * 0.018)) * 0.1 : 0;
      camera.position.set(0, 1.65 + jumpYRef.current + strideBob, 3 - distRef.current);
      camera.lookAt(0, 1.15 + jumpYRef.current * 0.4, -distRef.current - 20);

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
    speedRef.current = 0;
    jumpYRef.current = 0;
    jumpVelRef.current = 0;
    scoreRef.current = 0;
    clearedRef.current = 0;
    elapsedRef.current = 0;
    isFinishedRef.current = false;
    setDistanceM(0);
    setClearedCount(0);
    setElapsedSec(0);
    setSpeedKmh(0);
    setScore(0);
    setIsFinished(false);
    setBanner(null);
    resetTrackRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-hurdles">
          <div className="sb-tag">วิ่งข้ามรั้ว</div>
          <div className="sb-cell">
            <span className="sb-label">ระยะทาง</span>
            <strong className="sb-val">
              {distanceM}/{TRACK_METERS} ม.
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">เวลา</span>
            <strong className="sb-val">{elapsedSec.toFixed(1)} วิ</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ข้ามรั้ว</span>
            <strong className="sb-val" style={{ color: '#4ade80' }}>
              {clearedCount}/{HURDLE_POSITIONS.length}
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ความเร็ว</span>
            <strong className="sb-val">{speedKmh} กม./ชม.</strong>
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
        <div className="hud-hint">
          แกว่งแขน/ซอยเท้าหน้ากล้องเพื่อเร่งความเร็ว · กระโดดจริงเมื่อใกล้ถึงรั้ว!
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
            <span>ซอยเท้าวิ่ง · กระโดดข้ามรั้ว</span>
          </div>
        </div>
      </div>

      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>เข้าเส้นชัย 100 เมตร!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              เวลา {elapsedSec.toFixed(1)} วินาที · ข้ามรั้วสำเร็จ {clearedCount}/{HURDLE_POSITIONS.length} รั้ว
            </p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                วิ่งอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function drawHurdleSkeleton(canvas: HTMLCanvasElement | null, frame: PoseFrame): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!frame.detected) return;

  ctx.strokeStyle = '#facc15';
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
