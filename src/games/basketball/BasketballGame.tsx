import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import { createMouseBallThrow } from '../../core/ballGestureDetector';
import { mapHandToBoardPlane } from '../../core/calibration';
import { isGamePaused } from '../../core/pauseState';
import { createOptimizedRenderer, disposeScene } from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { GyroSwingTracker } from '../../core/swing';
import {
  CalibrationConfig,
  HandFrame,
  InputSourceType,
  SwingPhase,
  ThrowEvent,
  Vec2,
} from '../../types';

interface BasketballGameProps {
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

interface ActiveBasketball {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  isMoneyBall: boolean;
  scored: boolean;
  prevY: number;
  age: number;
}

const ROUND_SECONDS = 60;
const HOOP_Y = 2.65;
const HOOP_Z = -3.6;
const RIM_RADIUS = 0.27;
const BALL_RADIUS = 0.135;

let rapierPromise: Promise<void> | null = null;
function initRapier(): Promise<void> {
  if (!rapierPromise) rapierPromise = RAPIER.init();
  return rapierPromise;
}

export const BasketballGame: React.FC<BasketballGameProps> = ({
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shotHistRef = useRef<{ x: number; y: number; scale: number; t: number }[]>([]);
  const lastShotAtRef = useRef(0);
  const wasReadyRef = useRef(false);
  const [handsMode, setHandsMode] = useState<'none' | 'one' | 'two'>('none');

  const [score, setScore] = useState(0);
  const [madeCount, setMadeCount] = useState(0);
  const [shotsCount, setShotsCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [swingPhase, setSwingPhase] = useState<SwingPhase>('idle');
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const scoreRef = useRef(0);
  const shotsRef = useRef(0);
  const isFinishedRef = useRef(false);
  const aimRef = useRef<Vec2>({ x: 0, y: 0 });
  const gyroSwingRef = useRef(new GyroSwingTracker(2.4, 650));
  const shootBallRef = useRef<((ev: ThrowEvent) => void) | null>(null);
  const clearBallsRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const isNextMoneyBall = (shotsCount + 1) % 5 === 0;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1200);
  }, []);

  // 60s countdown timer
  useEffect(() => {
    if (isFinished) return;
    const id = window.setInterval(() => {
      if (isGamePaused()) return;
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          isFinishedRef.current = true;
          setIsFinished(true);
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(scoreRef.current, true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isFinished]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f121a);
    scene.fog = new THREE.Fog(0x0f121a, 10, 26);

    const camera = new THREE.PerspectiveCamera(
      52,
      container.clientWidth / container.clientHeight,
      0.1,
      45
    );
    camera.position.set(0, 1.75, 1.85);
    camera.lookAt(0, HOOP_Y - 0.15, HOOP_Z);

    const renderer = createOptimizedRenderer(container);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.85));
    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
    keyLight.position.set(3, 9, 4);
    scene.add(keyLight);

    // Hardwood court floor + painted key, free-throw arc, and 3-point line
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshStandardMaterial({ color: 0xb87b44, roughness: 0.44 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -2.5);
    scene.add(floor);

    const paintArea = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 4.4),
      new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.55 })
    );
    paintArea.rotation.x = -Math.PI / 2;
    paintArea.position.set(0, 0.005, HOOP_Z + 1.8);
    scene.add(paintArea);

    const courtLineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const paintOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(3.44, 4.44)),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    paintOutline.rotation.x = -Math.PI / 2;
    paintOutline.position.set(0, 0.009, HOOP_Z + 1.8);
    scene.add(paintOutline);

    const threePtArc = new THREE.Mesh(
      new THREE.RingGeometry(4.6, 4.68, 40, 1, 0, Math.PI),
      courtLineMat
    );
    threePtArc.rotation.x = -Math.PI / 2;
    threePtArc.position.set(0, 0.008, HOOP_Z - 0.1);
    scene.add(threePtArc);

    // Arena back wall + glowing LED court-side ribbon + tiered bleachers
    const arenaWall = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 9),
      new THREE.MeshStandardMaterial({ color: 0x161923, roughness: 0.88 })
    );
    arenaWall.position.set(0, 4.2, HOOP_Z - 4.8);
    scene.add(arenaWall);

    const ledRibbon = new THREE.Mesh(
      new THREE.BoxGeometry(16, 0.34, 0.1),
      new THREE.MeshBasicMaterial({ color: 0xe11d48 })
    );
    ledRibbon.position.set(0, 0.65, HOOP_Z - 2.6);
    scene.add(ledRibbon);

    const bleacherMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    for (let t = 0; t < 3; t++) {
      const row = new THREE.Mesh(new THREE.BoxGeometry(16, 0.65, 0.85), bleacherMat);
      row.position.set(0, 1.2 + t * 0.72, HOOP_Z - 3.1 - t * 0.75);
      scene.add(row);
    }

    // Overhead arena light bars
    const lightBarMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
    [-2.8, 0, 2.8].forEach((lx) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.25), lightBarMat);
      bar.position.set(lx, 5.4, HOOP_Z + 0.8);
      scene.add(bar);
    });

    // Shared geometries & materials for spawned basketballs (zero per-shot allocation!)
    const sharedBallGeo = new THREE.SphereGeometry(BALL_RADIUS, 20, 16);
    const stdBallMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.45,
      metalness: 0.05,
    });
    const moneyBallMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.32,
      metalness: 0.45,
    });

    // Backboard pole + glass backboard + shooter's square
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.1, 3.4, 12),
      new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5 })
    );
    pole.position.set(0, 1.7, HOOP_Z - 0.58);
    scene.add(pole);

    const backboard = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 1.15, 0.06),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.32,
        roughness: 0.15,
      })
    );
    backboard.position.set(0, HOOP_Y + 0.34, HOOP_Z - 0.35);
    scene.add(backboard);

    const boardFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.76, 1.16, 0.07)),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    boardFrame.position.copy(backboard.position);
    scene.add(boardFrame);

    const innerBox = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.62, 0.48)),
      new THREE.LineBasicMaterial({ color: 0xe11d48 })
    );
    innerBox.position.set(0, HOOP_Y + 0.24, HOOP_Z - 0.31);
    scene.add(innerBox);

    // Orange Rim + White Net
    const rimMesh = new THREE.Mesh(
      new THREE.TorusGeometry(RIM_RADIUS, 0.02, 12, 32),
      new THREE.MeshStandardMaterial({ color: 0xea580c, metalness: 0.45, roughness: 0.35 })
    );
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.set(0, HOOP_Y, HOOP_Z);
    scene.add(rimMesh);

    const netMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(RIM_RADIUS * 0.92, RIM_RADIUS * 0.58, 0.42, 14, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      })
    );
    netMesh.position.set(0, HOOP_Y - 0.21, HOOP_Z);
    scene.add(netMesh);

    // Aim reticle near hoop
    const aimRing = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.08, 24),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.8 })
    );
    aimRing.position.set(0, HOOP_Y + 0.1, HOOP_Z + 0.35);
    scene.add(aimRing);

    let world: RAPIER.World | null = null;
    const balls: ActiveBasketball[] = [];

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    void initRapier().then(() => {
      if (disposed) return;
      world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

      // Floor collider
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(10, 0.1, 10).setTranslation(0, -0.1, -2.5).setRestitution(0.72)
      );
      // Backboard collider
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.88, 0.58, 0.04)
          .setTranslation(0, HOOP_Y + 0.34, HOOP_Z - 0.35)
          .setRestitution(0.68)
      );
      // Ring of 10 small sphere colliders around the rim for authentic rim bounces!
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        world.createCollider(
          RAPIER.ColliderDesc.ball(0.022)
            .setTranslation(
              Math.cos(a) * RIM_RADIUS,
              HOOP_Y,
              HOOP_Z + Math.sin(a) * RIM_RADIUS
            )
            .setRestitution(0.62)
        );
      }

      clearBallsRef.current = () => {
        if (!world) return;
        for (const b of balls) {
          scene.remove(b.mesh);
          world.removeRigidBody(b.body);
        }
        balls.length = 0;
      };

      shootBallRef.current = (ev: ThrowEvent) => {
        if (!world || isFinishedRef.current) return;
        shotsRef.current += 1;
        setShotsCount(shotsRef.current);
        const isMoneyBall = shotsRef.current % 5 === 0;

        // Compute realistic high-arc basketball shot velocity toward hoop plane
        const startX = Math.max(-0.5, Math.min(0.5, ev.aimOnBoard.x * 0.3));
        const startY = 1.55;
        const startZ = 0.65;
        const distZ = startZ - HOOP_Z; // ~4.25m

        const speedScale = 0.82 + ev.power * 0.38;
        const vx = (ev.aimOnBoard.x * 1.15 - startX) * 1.25;
        const vz = -(distZ / 0.82) * speedScale;
        const vy = 6.2 + ev.power * 2.1 + Math.max(-0.5, ev.aimOnBoard.y * 1.4);

        const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(startX, startY, startZ)
          .setLinvel(vx, vy, vz)
          .setAngvel({ x: -7, y: 0, z: 0 }) // Backspin!
          .setCcdEnabled(true);
        const body = world.createRigidBody(bodyDesc);
        world.createCollider(
          RAPIER.ColliderDesc.ball(BALL_RADIUS)
            .setDensity(1.4)
            .setRestitution(0.72)
            .setFriction(0.45),
          body
        );

        const mesh = new THREE.Mesh(
          sharedBallGeo,
          isMoneyBall ? moneyBallMat : stdBallMat
        );
        mesh.position.set(startX, startY, startZ);
        scene.add(mesh);

        balls.push({
          mesh,
          body,
          isMoneyBall,
          scored: false,
          prevY: startY,
          age: 0,
        });
        soundEngine.playThrow();
      };

      let prevTime = performance.now();
      const unitScale = new THREE.Vector3(1, 1, 1);
      const animate = (now: number) => {
        if (disposed || !world) return;
        rafId = requestAnimationFrame(animate);
        const dt = Math.min(0.033, (now - prevTime) / 1000);
        prevTime = now;

        world.timestep = dt > 0 ? dt : 1 / 60;
        world.step();

        aimRing.visible = calibration.showAimAssist;
        if (calibration.showAimAssist) {
          aimRing.position.x += (aimRef.current.x * 1.1 - aimRing.position.x) * 0.35;
          aimRing.position.y += (HOOP_Y + aimRef.current.y * 0.8 - aimRing.position.y) * 0.35;
        }

        // Net swish spring return (zero-alloc)
        netMesh.scale.lerp(unitScale, 0.12);

        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.age += dt;
          const t = b.body.translation();
          const r = b.body.rotation();
          b.mesh.position.set(t.x, t.y, t.z);
          b.mesh.quaternion.set(r.x, r.y, r.z, r.w);

          // Check downward crossing through hoop cylinder!
          if (!b.scored && b.prevY >= HOOP_Y && t.y < HOOP_Y) {
            const distFromCenter = Math.hypot(t.x, t.z - HOOP_Z);
            if (distFromCenter < RIM_RADIUS - 0.04) {
              b.scored = true;
              netMesh.scale.set(1.22, 0.82, 1.22);
              const isSwish = distFromCenter < RIM_RADIUS * 0.45;
              const basePts = isSwish ? 3 : 2;
              const pts = b.isMoneyBall ? basePts * 2 : basePts;

              scoreRef.current += pts;
              setScore(scoreRef.current);
              setMadeCount((m) => m + 1);
              setStreak((s) => s + 1);
              onScoreUpdateRef.current?.(scoreRef.current, false);
              soundEngine.playBingo();
              showBanner(
                b.isMoneyBall
                  ? `MONEY BALL! +${pts}`
                  : isSwish
                    ? `SWISH! +${pts}`
                    : `SCORE! +${pts}`
              );
            }
          }
          b.prevY = t.y;

          if (b.age > 4.5) {
            if (!b.scored) setStreak(0);
            scene.remove(b.mesh);
            world.removeRigidBody(b.body);
            balls.splice(i, 1);
          }
        }

        renderer.render(scene, camera);
      };

      rafId = requestAnimationFrame(animate);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      disposeScene(scene, renderer);
      if (world) {
        world.free();
        world = null;
      }
    };
  }, [calibration, showBanner]);

  // Realistic Basketball Shot Detector: supports 1-hand OR 2-hand hold + upward wrist flick (no fist required!)
  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected || isFinishedRef.current) {
        setHandsMode('none');
        setSwingPhase('idle');
        wasReadyRef.current = false;
        return;
      }

      const now = frame.timestamp;
      const isTwoHands = frame.hands.length >= 2;
      setHandsMode(isTwoHands ? 'two' : 'one');

      // Use midpoint of both hands when holding with 2 hands, or primary hand for 1-hand shot
      const rawX = isTwoHands
        ? (frame.hands[0].palmCenter.x + frame.hands[1].palmCenter.x) * 0.5
        : frame.palmCenter.x;
      const rawY = isTwoHands
        ? (frame.hands[0].palmCenter.y + frame.hands[1].palmCenter.y) * 0.5
        : frame.palmCenter.y;
      const rawScale = isTwoHands
        ? (frame.hands[0].handScale + frame.hands[1].handScale) * 0.5
        : frame.handScale;

      const mapped = mapHandToBoardPlane({ x: rawX, y: rawY }, calibration);
      aimRef.current = mapped;

      if (frame.gyroRate) {
        const ev = gyroSwingRef.current.update(frame.gyroRate, now);
        if (ev && ev.peak.y > 0.6) {
          lastShotAtRef.current = now;
          setSwingPhase('swinging');
          const power = Math.max(0.32, Math.min(1.0, 0.32 + ev.norm * 0.68));
          const evThrow = createMouseBallThrow(
            { x: mapped.x - ev.peak.x * 0.04, y: mapped.y },
            -ev.peak.x * 0.25,
            Math.max(0.8, ev.peak.y * 0.35),
            power * 550,
            calibration
          );
          shootBallRef.current?.({ ...evThrow, power });
          return;
        }
        setSwingPhase(gyroSwingRef.current.liveNorm(frame.gyroRate) > 0.15 ? 'swinging' : 'cocked');
        return;
      }

      const hist = shotHistRef.current;
      hist.push({ x: rawX, y: rawY, scale: rawScale, t: now });
      while (hist.length > 2 && now - hist[0].t > 170) hist.shift();

      // Check if hands are in ready/shooting pocket (2 hands close together OR 1 hand steady/cupped)
      const twoHandSep = isTwoHands
        ? Math.hypot(
            frame.hands[0].palmCenter.x - frame.hands[1].palmCenter.x,
            frame.hands[0].palmCenter.y - frame.hands[1].palmCenter.y
          )
        : 0;
      const inReadyStance = isTwoHands ? twoHandSep < 0.85 : true;

      if (hist.length >= 2) {
        const oldest = hist[0];
        const newest = hist[hist.length - 1];
        const dt = Math.max(0.03, (newest.t - oldest.t) / 1000);
        const vx = (newest.x - oldest.x) / dt;
        const vy = (newest.y - oldest.y) / dt; // Upward flick is positive!
        const vScale = (newest.scale - oldest.scale) / dt; // Forward push toward hoop

        const upwardFlick = vy + Math.max(0, vScale) * 4.5;
        const threshold = (isTwoHands ? 1.15 : 1.38) / Math.max(0.7, calibration.sensitivity);

        if (now - lastShotAtRef.current > 650 && inReadyStance) {
          if (upwardFlick > threshold) {
            lastShotAtRef.current = now;
            wasReadyRef.current = false;
            setSwingPhase('swinging');

            const power = Math.max(
              0.35,
              Math.min(1.0, (upwardFlick - threshold * 0.45) / 2.6)
            );
            const ev = createMouseBallThrow(
              { x: mapped.x + vx * 0.08, y: mapped.y },
              vx,
              vy,
              power * 550,
              calibration
            );
            shootBallRef.current?.({ ...ev, power });
            return;
          }
        }

        if (inReadyStance) {
          wasReadyRef.current = true;
          setSwingPhase(upwardFlick > threshold * 0.45 ? 'swinging' : 'cocked');
        } else {
          setSwingPhase('aiming');
        }
      }
    },
    [calibration]
  );

  const handleRestart = () => {
    scoreRef.current = 0;
    shotsRef.current = 0;
    isFinishedRef.current = false;
    shotHistRef.current = [];
    wasReadyRef.current = false;
    setScore(0);
    setMadeCount(0);
    setShotsCount(0);
    setStreak(0);
    setTimeLeft(ROUND_SECONDS);
    setIsFinished(false);
    setBanner(null);
    clearBallsRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-basketball">
          <div className="sb-tag">ชู้ตบาส</div>
          <div className="sb-cell">
            <span className="sb-label">เวลา</span>
            <strong className="sb-clock-led">
              0:{String(timeLeft).padStart(2, '0')}
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
            {isNextMoneyBall && <span className="sb-money-pill">ลูกโบนัส ×2</span>}
          </div>
          <div className="sb-cell">
            <span className="sb-label">ลงห่วง</span>
            <strong className="sb-val">
              {madeCount}/{shotsCount}
            </strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ต่อเนื่อง</span>
            <strong className="sb-val" style={{ color: '#fb923c' }}>
              x{streak}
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
            <span className="telemetry-label">
              {isNextMoneyBall ? 'ลูกถัดไป: MONEY BALL (x2 แต้ม!)' : 'สถานะการชู้ต'}
            </span>
            <strong className={`phase-pill phase-${swingPhase}`}>
              {swingPhase === 'swinging'
                ? 'สะบัดมือชู้ตแล้ว!'
                : handsMode === 'two'
                  ? 'ถือลูก 2 มือ — สะบัดขึ้นเลย!'
                  : handsMode === 'one'
                    ? 'ถือลูก 1 มือ — สะบัดขึ้นเลย!'
                    : 'ยกมือขึ้นหน้ากล้อง'}
            </strong>
          </div>
        </div>
        <div className="hud-hint">
          ถือลูกบาส 1 หรือ 2 มือก็ได้ → ยกแขนแล้วสะบัดข้อมือขึ้นด้านหน้าเพื่อชู้ตลงห่วง!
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
            <h2>หมดเวลาชู้ตบาส!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              ชู้ตลง {madeCount} ลูก จาก {shotsCount} ครั้ง (
              {Math.round((madeCount / Math.max(1, shotsCount)) * 100)}%)
            </p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                ชู้ตอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
