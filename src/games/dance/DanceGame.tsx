import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { sharedPoseTracker } from '../../core/poseTracker';
import { isGamePaused } from '../../core/pauseState';
import { createOptimizedRenderer, disposeScene } from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { PoseFrame } from '../../types';

interface DanceGameProps {
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

type DanceMoveId =
  | 'hands-up'
  | 't-pose'
  | 'left-wave'
  | 'right-wave'
  | 'clap'
  | 'squat';

interface DanceMoveDef {
  id: DanceMoveId;
  label: string;
  thai: string;
  color: number;
}

interface DanceCue {
  mesh: THREE.Mesh;
  move: DanceMoveDef;
  z: number;
  scored: boolean;
}

const DANCE_MOVES: DanceMoveDef[] = [
  { id: 'hands-up', label: 'HANDS UP', thai: 'ชูสองมือขึ้นฟ้า!', color: 0xe11d48 },
  { id: 't-pose', label: 'T-POSE', thai: 'กางแขนสองข้าง!', color: 0x2563eb },
  { id: 'left-wave', label: 'LEFT UP', thai: 'ยกมือซ้ายขึ้น!', color: 0xeab308 },
  { id: 'right-wave', label: 'RIGHT UP', thai: 'ยกมือขวาขึ้น!', color: 0x22c55e },
  { id: 'clap', label: 'CLAP!', thai: 'ปรบมือกลางอก!', color: 0xa855f7 },
  { id: 'squat', label: 'SQUAT DROP', thai: 'ย่อตัวลงตามจังหวะ!', color: 0xf97316 },
];

const POSE_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [24, 26],
];

const BPM = 118;
const BEAT_MS = (60 / BPM) * 1000;
const SONG_SECONDS = 60;

export const DanceGame: React.FC<DanceGameProps> = ({
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [gameStage, setGameStage] = useState<'ready-check' | 'playing' | 'finished'>('ready-check');
  const [fullBodyDetected, setFullBodyDetected] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0); // 0..3 seconds
  const [currentMove, setCurrentMove] = useState<DanceMoveDef>(DANCE_MOVES[0]);
  const [detectedMove, setDetectedMove] = useState<DanceMoveId | null>(null);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [timeLeft, setTimeLeft] = useState(SONG_SECONDS);
  const [banner, setBanner] = useState<string | null>(null);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const stageRef = useRef<'ready-check' | 'playing' | 'finished'>('ready-check');
  stageRef.current = gameStage;
  const scoreRef = useRef(0);
  const detectedMoveRef = useRef<DanceMoveId | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const resetNotesRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 850);
  }, []);

  // Countdown timer (only ticks during 'playing')
  useEffect(() => {
    if (gameStage !== 'playing') return;
    const id = window.setInterval(() => {
      if (isGamePaused()) return;
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setGameStage('finished');
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(scoreRef.current, true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [gameStage]);

  // Full-body 33-point PoseLandmarker tracking + 3-second Start Zone hold check
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const unsub = sharedPoseTracker.onFrame((frame) => {
      drawPoseSkeleton(skeletonCanvasRef.current, frame, stageRef.current === 'ready-check');

      const hasFullBody = isFullBodyVisible(frame);
      setFullBodyDetected(hasFullBody);

      const move = classifyDanceMove(frame);
      detectedMoveRef.current = move;
      setDetectedMove(move);

      // Ready-Check Phase: hold either hand inside the Start Zone circle (top-right of mirrored view: x ~ 0.78, y ~ 0.3) for 3 seconds!
      if (stageRef.current === 'ready-check') {
        if (hasFullBody && isHandInStartZone(frame)) {
          const now = performance.now();
          if (holdStartRef.current === null) {
            holdStartRef.current = now;
          }
          const elapsedSec = (now - holdStartRef.current) / 1000;
          setHoldProgress(Math.min(3, elapsedSec));
          if (elapsedSec >= 3.0) {
            holdStartRef.current = null;
            setHoldProgress(3);
            soundEngine.playBingo();
            showBanner('GO! เริ่มเต้นเลย!');
            setGameStage('playing');
          }
        } else {
          holdStartRef.current = null;
          setHoldProgress(0);
        }
      }
    });

    void sharedPoseTracker.start(videoEl).catch(() => {});

    return () => {
      unsub();
      sharedPoseTracker.stop();
    };
  }, [showBanner]);

  // Three.js 3D Dance Stage + 118 BPM Beat Cues
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1117);
    scene.fog = new THREE.Fog(0x0f1117, 6, 22);

    const camera = new THREE.PerspectiveCamera(
      48,
      container.clientWidth / container.clientHeight,
      0.1,
      35
    );
    camera.position.set(0, 0.35, 2.8);
    camera.lookAt(0, 0.25, -4);

    const renderer = createOptimizedRenderer(container);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x3b0764, 0.85));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.45);
    dirLight.position.set(0, 5, 4);
    scene.add(dirLight);

    // Neon club dance floor + grid helper + flanking beat-reactive equalizer pillars
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 24),
      new THREE.MeshStandardMaterial({ color: 0x13131d, roughness: 0.55, metalness: 0.25 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.7, -8);
    scene.add(floor);

    const floorGrid = new THREE.GridHelper(18, 18, 0xe11d48, 0x2e1065);
    floorGrid.position.set(0, -0.69, -7);
    scene.add(floorGrid);

    // Beat-reactive neon equalizer pillars along both sides of the runway
    const eqPillars: THREE.Mesh[] = [];
    const eqColors = [0xe11d48, 0x38bdf8, 0xa855f7, 0xfacc15];
    const eqGeo = new THREE.BoxGeometry(0.18, 2.2, 0.18);
    [-2.4, 2.4].forEach((px, sideIdx) => {
      for (let i = 0; i < 4; i++) {
        const pillar = new THREE.Mesh(
          eqGeo,
          new THREE.MeshBasicMaterial({
            color: eqColors[(i + sideIdx) % eqColors.length],
            transparent: true,
            opacity: 0.85,
          })
        );
        pillar.position.set(px, 0.4, -2.2 - i * 2.8);
        scene.add(pillar);
        eqPillars.push(pillar);
      }
    });

    // Overhead stage truss & neon back ring
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 });
    const stageBar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.18, 0.18), trussMat);
    stageBar.position.set(0, 2.55, -12.5);
    scene.add(stageBar);

    const backNeonRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.05, 10, 48),
      new THREE.MeshBasicMaterial({ color: 0xa855f7 })
    );
    backNeonRing.position.set(0, 0.45, -13.5);
    scene.add(backNeonRing);

    const hitGate = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.74, 48),
      new THREE.MeshBasicMaterial({ color: 0xe11d48, side: THREE.DoubleSide })
    );
    hitGate.position.set(0, 0.25, 0);
    scene.add(hitGate);

    const cues: DanceCue[] = [];
    let beatCount = 0;

    const spawnCue = () => {
      if (stageRef.current !== 'playing') return;
      beatCount += 1;
      soundEngine.playDanceBeat(beatCount % 4 === 1);

      // Spawn a new dance pose cue every 2 beats (~1.0s) so players can nail full-body choreography!
      if (beatCount % 2 !== 0) return;

      const move = DANCE_MOVES[Math.floor(Math.random() * DANCE_MOVES.length)];
      const tex = createDanceCueTexture(move);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.05, 0.88),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      );
      mesh.position.set(0, 0.25, -13);
      scene.add(mesh);
      cues.push({ mesh, move, z: -13, scored: false });
    };

    const beatInterval = window.setInterval(() => {
      if (!isGamePaused()) spawnCue();
    }, BEAT_MS);

    resetNotesRef.current = () => {
      cues.forEach((c) => scene.remove(c.mesh));
      cues.length = 0;
    };

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let prevTime = performance.now();
    const unitScale = new THREE.Vector3(1, 1, 1);

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;

      hitGate.scale.lerp(unitScale, 0.16);

      // Pulse equalizer pillars smoothly to 118 BPM
      const beatPhase = (now / BEAT_MS) * Math.PI * 2;
      for (let i = 0; i < eqPillars.length; i++) {
        const s = 0.45 + 0.55 * Math.abs(Math.sin(beatPhase * 0.5 + i * 0.7));
        eqPillars[i].scale.y = s;
      }
      backNeonRing.rotation.z += dt * 0.35;

      if (stageRef.current === 'playing') {
        // Show the closest upcoming move on HUD
        const nextUpcoming = cues.find((c) => !c.scored && c.z < 0.6);
        if (nextUpcoming) {
          setCurrentMove(nextUpcoming.move);
        }

        for (let i = cues.length - 1; i >= 0; i--) {
          const c = cues[i];
          c.z += 5.4 * dt;
          c.mesh.position.z = c.z;

          // Score when cue enters the beat gate (-0.75 .. +0.65) and player matches pose!
          if (!c.scored && c.z >= -0.75 && c.z <= 0.65) {
            if (detectedMoveRef.current === c.move.id) {
              c.scored = true;
              const perfect = Math.abs(c.z) < 0.35;
              const pts = perfect ? 100 : 50;
              hitGate.scale.setScalar(1.22);
              scene.remove(c.mesh);
              cues.splice(i, 1);

              soundEngine.playDanceNoteHit(perfect);
              setCombo((prev) => {
                const next = prev + 1;
                setBestCombo((b) => Math.max(b, next));
                scoreRef.current += pts + Math.min(50, next * 5);
                setScore(scoreRef.current);
                onScoreUpdateRef.current?.(scoreRef.current, false);
                showBanner(
                  perfect
                    ? `PERFECT! ${c.move.label} (x${next})`
                    : `GOOD! ${c.move.label} (x${next})`
                );
                return next;
              });
              continue;
            }
          }

          if (c.z > 0.9) {
            scene.remove(c.mesh);
            cues.splice(i, 1);
            setCombo(0);
          }
        }
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      window.clearInterval(beatInterval);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      disposeScene(scene, renderer);
    };
  }, [showBanner]);

  const handleRestart = () => {
    scoreRef.current = 0;
    holdStartRef.current = null;
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setTimeLeft(SONG_SECONDS);
    setHoldProgress(0);
    setGameStage('ready-check');
    setBanner(null);
    resetNotesRef.current?.();
  };

  const countdownDisplay =
    holdProgress > 0 ? Math.max(1, Math.ceil(3 - holdProgress)) : null;

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-dance">
          <div className="sb-tag">118 BPM</div>
          <div className="sb-cell">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">คอมโบ</span>
            <strong className="sb-val" style={{ color: '#f472b6' }}>
              x{combo}
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">เวลา</span>
            <strong className="sb-val">{timeLeft} วิ</strong>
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

      {/* Full-Body Ready Check & 3-Second Hand-Hold Start Overlay */}
      {gameStage === 'ready-check' && (
        <div className="dance-ready-banner">
          <div className="dance-ready-status">
            <strong>
              {fullBodyDetected
                ? 'ตรวจพบเต็มตัวครบแล้ว!'
                : 'ถอยหลังให้กล้องเห็นเต็มตัว (หัว ไหล่ แขน สะโพก)'}
            </strong>
            <span>
              {countdownDisplay !== null
                ? `ค้างมือไว้... เริ่มใน ${countdownDisplay} วิ`
                : 'เอามือไปอังในวงกลมสีแดงบนภาพกล้องค้างไว้ 3 วิ เพื่อเริ่มเพลง!'}
            </span>
          </div>
          <div className="power-meter-track" style={{ marginTop: 8 }}>
            <div
              className="power-meter-fill"
              style={{ width: `${Math.round((holdProgress / 3) * 100)}%` }}
            />
          </div>
        </div>
      )}

      <div className="hud-bottom-left">
        <div className="hud-hint">
          {gameStage === 'playing'
            ? `ท่าถัดไป: ${currentMove.thai} (ท่าของคุณตอนนี้: ${detectedMove ?? '—'})`
            : 'ยืนเต็มตัวหน้ากล้อง แล้วเอามืออังในวงกลม START ค้างไว้ 3 วินาที'}
        </div>
      </div>

      {/* Larger live body view during Ready Check, compact PiP while playing */}
      <div className={gameStage === 'ready-check' ? 'dance-cam-center' : 'hud-pip'}>
        <div
          className={`camera-overlay ${gameStage === 'playing' ? 'camera-overlay--compact' : ''}`}
          style={gameStage === 'ready-check' ? { width: 380 } : undefined}
        >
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
            <span>
              {fullBodyDetected
                ? `เต็มตัวพร้อม · ท่า: ${detectedMove ?? 'พร้อม'}`
                : 'กำลังหาโครงกระดูกเต็มตัว...'}
            </span>
            <span className={`status-dot ${fullBodyDetected ? 'dot-ok' : 'dot-warn'}`} />
          </div>
        </div>
      </div>

      {gameStage === 'finished' && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>จบเพลงแล้ว!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">คอมโบสูงสุด x{bestCombo}</p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                เต้นอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function isFullBodyVisible(frame: PoseFrame): boolean {
  if (!frame.detected || frame.landmarks.length < 25) return false;
  const required = [0, 11, 12, 15, 16, 23, 24];
  return required.every((idx) => {
    const lm = frame.landmarks[idx];
    return lm && (lm.visibility === undefined || lm.visibility > 0.45);
  });
}

/** Checks if either wrist is inside the Start Zone circle at mirrored (0.78, 0.30) */
function isHandInStartZone(frame: PoseFrame): boolean {
  if (!frame.detected || frame.landmarks.length < 17) return false;
  const wrists = [frame.landmarks[15], frame.landmarks[16]];
  return wrists.some((w) => {
    const mx = 1 - w.x; // mirrored X
    const my = w.y;
    return Math.hypot(mx - 0.78, my - 0.3) < 0.16;
  });
}

function classifyDanceMove(frame: PoseFrame): DanceMoveId | null {
  if (!frame.detected || frame.landmarks.length < 25) return null;
  const lm = frame.landmarks;
  const nose = lm[0];
  const ls = lm[11];
  const rs = lm[12];
  const lw = lm[15];
  const rw = lm[16];

  const shoulderY = (ls.y + rs.y) * 0.5;
  const leftHigh = lw.y < shoulderY - 0.12;
  const rightHigh = rw.y < shoulderY - 0.12;

  // Squat Drop
  if (nose.y > 0.52 && shoulderY > 0.62) return 'squat';

  // Clap (both wrists close together near chest)
  const wristDist = Math.hypot(lw.x - rw.x, lw.y - rw.y);
  if (wristDist < 0.12 && lw.y > shoulderY - 0.08 && lw.y < shoulderY + 0.28) {
    return 'clap';
  }

  // Hands Up
  if (leftHigh && rightHigh) return 'hands-up';

  // Single arm waves (mirrored)
  if (rightHigh && !leftHigh) return 'left-wave';
  if (leftHigh && !rightHigh) return 'right-wave';

  // T-Pose
  const leftWide = Math.abs(lw.x - ls.x) > 0.14 && Math.abs(lw.y - ls.y) < 0.18;
  const rightWide = Math.abs(rw.x - rs.x) > 0.14 && Math.abs(rw.y - rs.y) < 0.18;
  if (leftWide && rightWide) return 't-pose';

  return null;
}

function drawPoseSkeleton(
  canvas: HTMLCanvasElement | null,
  frame: PoseFrame,
  showStartZone: boolean
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);

  // Draw glowing START ZONE circle during ready-check
  if (showStartZone) {
    const zx = 0.78 * width;
    const zy = 0.3 * height;
    ctx.strokeStyle = '#e11d48';
    ctx.fillStyle = 'rgba(225, 29, 72, 0.22)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(zx, zy, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('START', zx, zy - 2);
    ctx.fillText('3s', zx, zy + 12);
  }

  if (!frame.detected) return;
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const [a, b] of POSE_CONNECTIONS) {
    const pa = frame.landmarks[a];
    const pb = frame.landmarks[b];
    if (!pa || !pb) continue;
    ctx.moveTo((1 - pa.x) * width, pa.y * height);
    ctx.lineTo((1 - pb.x) * width, pb.y * height);
  }
  ctx.stroke();
}

function createDanceCueTexture(move: DanceMoveDef): THREE.CanvasTexture {
  const w = 360;
  const h = 300;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const hex = `#${move.color.toString(16).padStart(6, '0')}`;
  ctx.fillStyle = 'rgba(17, 19, 24, 0.9)';
  ctx.beginPath();
  ctx.roundRect(6, 6, w - 12, h - 12, 24);
  ctx.fill();
  ctx.strokeStyle = hex;
  ctx.lineWidth = 8;
  ctx.stroke();

  // Draw bold Just-Dance-style dancer figure pictogram!
  const cx = w / 2;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawLimb = (x1: number, y1: number, x2: number, y2: number, color = '#ffffff', lw = 16) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  if (move.id === 'squat') {
    // Low crouched dancer with downward arrows
    ctx.beginPath();
    ctx.arc(cx, 118, 24, 0, Math.PI * 2);
    ctx.fill();
    // Torso
    drawLimb(cx, 146, cx, 200, '#ffffff', 24);
    // Arms out for balance
    drawLimb(cx - 10, 160, cx - 72, 178, hex, 15);
    drawLimb(cx + 10, 160, cx + 72, 178, hex, 15);
    // Bent squat legs
    drawLimb(cx - 12, 202, cx - 54, 224, '#ffffff', 16);
    drawLimb(cx - 54, 224, cx - 44, 266, '#ffffff', 16);
    drawLimb(cx + 12, 202, cx + 54, 224, '#ffffff', 16);
    drawLimb(cx + 54, 224, cx + 44, 266, '#ffffff', 16);
    // Downward motion chevron above head
    drawLimb(cx - 22, 54, cx, 74, hex, 7);
    drawLimb(cx + 22, 54, cx, 74, hex, 7);
  } else {
    // Standing dancer base
    ctx.beginPath();
    ctx.arc(cx, 72, 24, 0, Math.PI * 2);
    ctx.fill();
    // Torso
    drawLimb(cx, 102, cx, 182, '#ffffff', 24);
    // Legs
    drawLimb(cx - 10, 184, cx - 34, 262, '#ffffff', 16);
    drawLimb(cx + 10, 184, cx + 34, 262, '#ffffff', 16);

    if (move.id === 'hands-up') {
      // Both arms raised high in Y-shape
      drawLimb(cx - 12, 114, cx - 78, 44, hex, 16);
      drawLimb(cx + 12, 114, cx + 78, 44, hex, 16);
    } else if (move.id === 't-pose') {
      // Both arms stretched straight out horizontally
      drawLimb(cx - 12, 116, cx - 112, 116, hex, 16);
      drawLimb(cx + 12, 116, cx + 112, 116, hex, 16);
    } else if (move.id === 'left-wave') {
      // Left arm up (highlighted), right arm down
      drawLimb(cx - 12, 114, cx - 84, 42, hex, 16);
      drawLimb(cx + 12, 118, cx + 48, 174, '#94a3b8', 15);
    } else if (move.id === 'right-wave') {
      // Right arm up (highlighted), left arm down
      drawLimb(cx + 12, 114, cx + 84, 42, hex, 16);
      drawLimb(cx - 12, 118, cx - 48, 174, '#94a3b8', 15);
    } else if (move.id === 'clap') {
      // Both elbows out, hands clapping together in front of chest + burst lines!
      drawLimb(cx - 12, 116, cx - 64, 140, hex, 15);
      drawLimb(cx - 64, 140, cx - 8, 134, hex, 15);
      drawLimb(cx + 12, 116, cx + 64, 140, hex, 15);
      drawLimb(cx + 64, 140, cx + 8, 134, hex, 15);
      // Clap impact rays
      drawLimb(cx - 18, 108, cx - 30, 96, '#facc15', 5);
      drawLimb(cx + 18, 108, cx + 30, 96, '#facc15', 5);
      drawLimb(cx, 102, cx, 88, '#facc15', 5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
