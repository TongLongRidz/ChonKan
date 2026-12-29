import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { sharedPoseTracker } from '../../core/poseTracker';
import { createOptimizedRenderer, disposeScene } from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { PoseFrame } from '../../types';

interface HoleInWallGameProps {
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

type WallPoseId = 't-pose' | 'hands-up' | 'left-up' | 'right-up' | 'crouch';

interface WallPoseDef {
  id: WallPoseId;
  label: string;
  hint: string;
}

const WALL_POSES: WallPoseDef[] = [
  { id: 't-pose', label: 'T-POSE', hint: 'กางแขนสองข้างออกด้านข้าง' },
  { id: 'hands-up', label: 'HANDS UP', hint: 'ชูสองมือขึ้นเหนือหัว' },
  { id: 'left-up', label: 'LEFT UP', hint: 'ยกมือซ้ายขึ้น มือขวาลง' },
  { id: 'right-up', label: 'RIGHT UP', hint: 'ยกมือขวาขึ้น มือซ้ายลง' },
  { id: 'crouch', label: 'CROUCH', hint: 'ย่อตัว/ก้มตัวลงต่ำ' },
];

const POSE_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [24, 26],
];

export const HoleInWallGame: React.FC<HoleInWallGameProps> = ({
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [wallNumber, setWallNumber] = useState(1);
  const [currentPose, setCurrentPose] = useState<WallPoseDef>(WALL_POSES[0]);
  const [detectedPose, setDetectedPose] = useState<WallPoseId | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const wallCountRef = useRef(1);
  const isFinishedRef = useRef(false);
  const currentPoseRef = useRef<WallPoseDef>(WALL_POSES[0]);
  const detectedPoseRef = useRef<WallPoseId | null>(null);
  const poseFrameRef = useRef<PoseFrame | null>(null);
  const resetWallRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const isMatched = detectedPose === currentPose.id;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1300);
  }, []);

  // Always use MediaPipe PoseLandmarker full-body webcam tracking
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const unsub = sharedPoseTracker.onFrame((frame) => {
      poseFrameRef.current = frame;
      drawPoseSkeleton(skeletonCanvasRef.current, frame);
      const classified = classifyBodyPose(frame);
      detectedPoseRef.current = classified;
      setDetectedPose(classified);
    });

    void sharedPoseTracker.start(videoEl).catch(() => {
      // Fallback gracefully if camera unavailable
    });

    return () => {
      unsub();
      sharedPoseTracker.stop();
    };
  }, []);

  // Three.js 3D Hole-in-the-Wall Stage
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101829);
    scene.fog = new THREE.Fog(0x101829, 10, 28);

    const camera = new THREE.PerspectiveCamera(
      48,
      container.clientWidth / container.clientHeight,
      0.1,
      45
    );
    camera.position.set(0, 1.75, 4.6);
    camera.lookAt(0, 1.15, -4);

    const renderer = createOptimizedRenderer(container);

    scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x0369a1, 0.9));
    const light = new THREE.DirectionalLight(0xffffff, 1.75);
    light.position.set(3, 8, 5);
    scene.add(light);

    // Pool water, studio pool edge & TV game-show runway
    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 30),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.22, metalness: 0.15 })
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, -0.3, -6);
    scene.add(pool);

    const runway = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.35, 18),
      new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.65 })
    );
    runway.position.set(0, -0.1, -6.5);
    scene.add(runway);

    // Glowing neon runway rails on left & right + TV studio truss pillars
    const railMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    [-1.92, 1.92].forEach((rx) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 18), railMat);
      rail.position.set(rx, 0.1, -6.5);
      scene.add(rail);
    });

    const trussMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.45 });
    const stageLampColors = [0xf43f5e, 0x38bdf8, 0xfacc15, 0xa855f7];
    [-5.2, 5.2].forEach((sx, si) => {
      [-3, -9, -15].forEach((sz, zi) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.5, 0.28), trussMat);
        pillar.position.set(sx, 2.45, sz);
        scene.add(pillar);
        const lamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.18, 0.22),
          new THREE.MeshBasicMaterial({ color: stageLampColors[(si + zi) % stageLampColors.length] })
        );
        lamp.position.set(sx * 0.92, 4.9, sz);
        scene.add(lamp);
      });
    });

    // Overhead studio arch behind spawn point
    const studioArch = new THREE.Mesh(
      new THREE.BoxGeometry(10.8, 0.36, 0.36),
      trussMat
    );
    studioArch.position.set(0, 5.1, -15);
    scene.add(studioArch);

    // Standing zone mat at z = 0
    const standMat = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.2),
      new THREE.MeshBasicMaterial({ color: 0xe11d48 })
    );
    standMat.rotation.x = -Math.PI / 2;
    standMat.position.set(0, 0.085, 0);
    scene.add(standMat);

    // Approaching 3D Cutout Wall
    let wallMesh: THREE.Mesh | null = null;
    let wallZ = -14.5;

    const spawnWall = (poseDef: WallPoseDef) => {
      if (wallMesh) scene.remove(wallMesh);
      const tex = createWallCutoutTexture(poseDef);
      wallMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.6, 2.5, 0.28),
        [
          new THREE.MeshStandardMaterial({ color: 0x94a3b8 }),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8 }),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8 }),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8 }),
          new THREE.MeshStandardMaterial({ map: tex, transparent: true }),
          new THREE.MeshStandardMaterial({ color: 0x64748b }),
        ]
      );
      wallZ = -14.5;
      wallMesh.position.set(0, 1.32, wallZ);
      scene.add(wallMesh);
    };

    const pickNextWall = () => {
      const next = WALL_POSES[Math.floor(Math.random() * WALL_POSES.length)];
      currentPoseRef.current = next;
      setCurrentPose(next);
      spawnWall(next);
    };

    spawnWall(currentPoseRef.current);
    resetWallRef.current = () => {
      pickNextWall();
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
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;

      if (!isFinishedRef.current && wallMesh) {
        const speed = Math.min(6.2, 2.45 + wallCountRef.current * 0.28);
        wallZ += speed * dt;
        wallMesh.position.z = wallZ;

        // Check pass/fail when wall crosses player standing plane z = 0
        if (wallZ >= 0.15) {
          const activePose = detectedPoseRef.current;

          if (activePose === currentPoseRef.current.id) {
            scoreRef.current += 100;
            setScore(scoreRef.current);
            onScoreUpdateRef.current?.(scoreRef.current, false);
            soundEngine.playBingo();
            showBanner(`ผ่านฉลุย! ${currentPoseRef.current.label} (+100)`);
          } else {
            livesRef.current -= 1;
            setLives(livesRef.current);
            soundEngine.playSplash();
            showBanner('ตกน้ำ!');
            if (livesRef.current <= 0) {
              isFinishedRef.current = true;
              setIsFinished(true);
              soundEngine.playGameOver();
              onScoreUpdateRef.current?.(scoreRef.current, true);
              return;
            }
          }

          wallCountRef.current += 1;
          setWallNumber(wallCountRef.current);
          pickNextWall();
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
  }, [showBanner]);

  const handleRestart = () => {
    scoreRef.current = 0;
    livesRef.current = 3;
    wallCountRef.current = 1;
    isFinishedRef.current = false;
    setScore(0);
    setLives(3);
    setWallNumber(1);
    setIsFinished(false);
    setBanner(null);
    resetWallRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-wall">
          <div className="sb-tag">กำแพง #{wallNumber}</div>
          <div className="sb-cell">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ชีวิต</span>
            <div className="sb-hearts">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={`sb-heart ${i < lives ? 'sb-heart--on' : ''}`}
                >
                  ♥
                </span>
              ))}
            </div>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ท่าทาง</span>
            <strong
              className="sb-val"
              style={{
                fontSize: 14,
                color: isMatched ? '#4ade80' : '#fb7185',
              }}
            >
              {currentPose.label}
            </strong>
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
            <span className="telemetry-label">ท่าที่ต้องทำ: {currentPose.hint}</span>
            <strong className={`phase-pill ${isMatched ? 'phase-swinging' : ''}`}>
              {isMatched ? 'ท่าตรงแล้ว!' : 'ขยับให้ตรงช่อง'}
            </strong>
          </div>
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
            <span>Pose: {detectedPose ?? 'ยืนเต็มตัวหน้ากล้อง'}</span>
          </div>
        </div>
      </div>

      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>จบเกม Hole in the Wall!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">ผ่านไปทั้งหมด {wallNumber - 1} กำแพง</p>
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

function classifyBodyPose(frame: PoseFrame): WallPoseId | null {
  if (!frame.detected || frame.landmarks.length < 25) return null;
  const lm = frame.landmarks;
  const nose = lm[0];
  const ls = lm[11];
  const rs = lm[12];
  const lw = lm[15];
  const rw = lm[16];

  const shoulderY = (ls.y + rs.y) * 0.5;
  const leftArmHigh = lw.y < shoulderY - 0.12;
  const rightArmHigh = rw.y < shoulderY - 0.12;

  // Crouch: head & shoulders lowered significantly
  if (nose.y > 0.54 && shoulderY > 0.64) return 'crouch';

  // Both hands raised high
  if (leftArmHigh && rightArmHigh) return 'hands-up';

  // Single arm up (mirrored: MediaPipe right wrist is viewer's left!)
  if (rightArmHigh && !leftArmHigh) return 'left-up';
  if (leftArmHigh && !rightArmHigh) return 'right-up';

  // T-Pose: both wrists spread wide near shoulder height
  const leftWide = Math.abs(lw.x - ls.x) > 0.14 && Math.abs(lw.y - ls.y) < 0.18;
  const rightWide = Math.abs(rw.x - rs.x) > 0.14 && Math.abs(rw.y - rs.y) < 0.18;
  if (leftWide && rightWide) return 't-pose';

  return null;
}

function drawPoseSkeleton(canvas: HTMLCanvasElement | null, frame: PoseFrame): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!frame.detected) return;

  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const [a, b] of POSE_CONNECTIONS) {
    const pa = frame.landmarks[a];
    const pb = frame.landmarks[b];
    if (!pa || !pb) continue;
    ctx.moveTo((1 - pa.x) * canvas.width, pa.y * canvas.height);
    ctx.lineTo((1 - pb.x) * canvas.width, pb.y * canvas.height);
  }
  ctx.stroke();
}

function createWallCutoutTexture(pose: WallPoseDef): THREE.CanvasTexture {
  const w = 512;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Solid styrofoam-silver wall
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#e11d48';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  // Punch out transparent silhouette shape
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  const cx = w / 2;

  if (pose.id === 'crouch') {
    // Low arch cutout at bottom
    ctx.beginPath();
    ctx.roundRect(cx - 88, h - 160, 176, 160, 48);
    ctx.fill();
  } else {
    // Head & torso + neck bridge so silhouette is 100% connected
    ctx.beginPath();
    ctx.arc(cx, 88, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 18, 114, 36, 18); // Neck
    ctx.beginPath();
    ctx.roundRect(cx - 46, 126, 92, 234, [24, 24, 0, 0]);
    ctx.fill();

    if (pose.id === 't-pose') {
      ctx.beginPath();
      ctx.roundRect(cx - 196, 130, 392, 54, 24);
      ctx.fill();
    } else if (pose.id === 'hands-up') {
      // Shoulder bar + both arms connected seamlessly to torso
      ctx.beginPath();
      ctx.roundRect(cx - 98, 126, 196, 52, 20);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(cx - 98, 22, 52, 152, 24);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(cx + 46, 22, 52, 152, 24);
      ctx.fill();
    } else if (pose.id === 'left-up') {
      // Left arm raised & seamlessly joined to left shoulder
      ctx.beginPath();
      ctx.roundRect(cx - 98, 126, 110, 52, 20);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(cx - 98, 22, 52, 152, 24);
      ctx.fill();
    } else if (pose.id === 'right-up') {
      // Right arm raised & seamlessly joined to right shoulder
      ctx.beginPath();
      ctx.roundRect(cx - 12, 126, 110, 52, 20);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(cx + 46, 22, 52, 152, 24);
      ctx.fill();
    }
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(pose.label, cx, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
