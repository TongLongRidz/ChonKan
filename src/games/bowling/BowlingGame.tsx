import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import { sharedGamepadTracker } from '../../core/gamepadTracker';
import { createOptimizedRenderer, disposeScene } from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import { GyroPeakWindow } from '../../core/swing';
import { CalibrationConfig, HandFrame, InputSourceType } from '../../types';

interface BowlingGameProps {
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

interface PinEntity {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  standing: boolean;
}

const TOTAL_FRAMES = 10;
const LANE_WIDTH = 1.15;
const LANE_LENGTH = 13.5;
const LANE_PITCH = LANE_WIDTH + 0.58;
const PIN_DECK_Z = -10.8;
const BALL_RADIUS = 0.115;

interface BowlingFrameDisplay {
  frame: number;
  boxes: string[];
  cumulative: number | null;
}

interface BowlingScoreState {
  frames: BowlingFrameDisplay[];
  total: number;
  currentFrame: number; // 1..10
  currentRollInFrame: number; // 1..3
  isComplete: boolean;
  needsFullResetAfterLast: boolean;
}

/**
 * Official 10-pin bowling scorer (Frames 1-10, Strike X, Spare /, Gutter -, 10th-frame bonus ball).
 */
function computeBowlingScoreboard(rolls: number[]): BowlingScoreState {
  const frames: BowlingFrameDisplay[] = [];
  let idx = 0;
  let running = 0;
  let currentFrame = 1;
  let currentRollInFrame = 1;
  let isComplete = false;
  let needsFullResetAfterLast = true;

  const fmt = (pins: number) => (pins === 0 ? '-' : String(pins));

  for (let f = 1; f <= TOTAL_FRAMES; f++) {
    if (f < 10) {
      const r1 = rolls[idx];
      if (r1 === undefined) {
        frames.push({ frame: f, boxes: ['', ''], cumulative: null });
        if (!isComplete && currentFrame === f) {
          currentRollInFrame = 1;
        }
        continue;
      }
      if (r1 === 10) {
        const b1 = rolls[idx + 1];
        const b2 = rolls[idx + 2];
        let cum: number | null = null;
        if (b1 !== undefined && b2 !== undefined) {
          running += 10 + b1 + b2;
          cum = running;
        }
        frames.push({ frame: f, boxes: ['', 'X'], cumulative: cum });
        idx += 1;
        currentFrame = f + 1;
        currentRollInFrame = 1;
        needsFullResetAfterLast = true;
      } else {
        const r2 = rolls[idx + 1];
        if (r2 === undefined) {
          frames.push({ frame: f, boxes: [fmt(r1), ''], cumulative: null });
          currentFrame = f;
          currentRollInFrame = 2;
          needsFullResetAfterLast = false;
          idx += 1;
        } else if (r1 + r2 === 10) {
          const b1 = rolls[idx + 2];
          let cum: number | null = null;
          if (b1 !== undefined) {
            running += 10 + b1;
            cum = running;
          }
          frames.push({ frame: f, boxes: [fmt(r1), '/'], cumulative: cum });
          idx += 2;
          currentFrame = f + 1;
          currentRollInFrame = 1;
          needsFullResetAfterLast = true;
        } else {
          running += r1 + r2;
          frames.push({
            frame: f,
            boxes: [fmt(r1), fmt(r2)],
            cumulative: running,
          });
          idx += 2;
          currentFrame = f + 1;
          currentRollInFrame = 1;
          needsFullResetAfterLast = true;
        }
      }
    } else {
      // 10th Frame (up to 3 rolls)
      const r1 = rolls[idx];
      const r2 = rolls[idx + 1];
      const r3 = rolls[idx + 2];
      const b1 = r1 === undefined ? '' : r1 === 10 ? 'X' : fmt(r1);
      let b2 = '';
      if (r2 !== undefined) {
        if (r1 === 10) b2 = r2 === 10 ? 'X' : fmt(r2);
        else b2 = r1 + r2 === 10 ? '/' : fmt(r2);
      }
      let b3 = '';
      if (r3 !== undefined) {
        if (r2 === 10 || (r1 !== 10 && r1 + r2 === 10)) {
          b3 = r3 === 10 ? 'X' : fmt(r3);
        } else {
          b3 = r2 + r3 === 10 ? '/' : fmt(r3);
        }
      }

      if (r1 === undefined) {
        frames.push({ frame: 10, boxes: ['', '', ''], cumulative: null });
      } else if (r2 === undefined) {
        frames.push({ frame: 10, boxes: [b1, '', ''], cumulative: null });
        currentFrame = 10;
        currentRollInFrame = 2;
        needsFullResetAfterLast = r1 === 10;
      } else if (r1 === 10 || r1 + r2 === 10) {
        if (r3 === undefined) {
          frames.push({ frame: 10, boxes: [b1, b2, ''], cumulative: null });
          currentFrame = 10;
          currentRollInFrame = 3;
          needsFullResetAfterLast = r2 === 10 || r1 + r2 === 10;
        } else {
          running += r1 + r2 + r3;
          frames.push({ frame: 10, boxes: [b1, b2, b3], cumulative: running });
          isComplete = true;
          currentFrame = 10;
          currentRollInFrame = 3;
          needsFullResetAfterLast = true;
        }
      } else {
        running += r1 + r2;
        frames.push({ frame: 10, boxes: [b1, b2, ''], cumulative: running });
        isComplete = true;
        currentFrame = 10;
        currentRollInFrame = 2;
        needsFullResetAfterLast = true;
      }
    }
  }

  return {
    frames,
    total: running,
    currentFrame,
    currentRollInFrame,
    isComplete,
    needsFullResetAfterLast,
  };
}

let rapierPromise: Promise<void> | null = null;
function initRapier(): Promise<void> {
  if (!rapierPromise) rapierPromise = RAPIER.init();
  return rapierPromise;
}

export const BowlingGame: React.FC<BowlingGameProps> = ({
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rolls, setRolls] = useState<number[]>([]);
  const [lastSpeedKmh, setLastSpeedKmh] = useState<number | null>(null);
  const [pinsStanding, setPinsStanding] = useState(10);
  const [banner, setBanner] = useState<{
    text: string;
    tone: 'strike' | 'spare' | 'gutter' | 'pins';
  } | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const board = computeBowlingScoreboard(rolls);

  const rollsRef = useRef<number[]>([]);
  const pinsBeforeRollRef = useRef(10);
  const isFinishedRef = useRef(false);
  const ballRollingRef = useRef(false);
  const resettingLaneRef = useRef(false);
  const aimXRef = useRef(0);
  const isHoldingRef = useRef(false);
  const lastGripTwistZRef = useRef(0);
  const gyroPeakRef = useRef(new GyroPeakWindow(260));
  const handHistoryRef = useRef<{ x: number; y: number; scale: number; yaw: number; t: number }[]>([]);
  const bowlBallRef = useRef<((laneX: number, speed: number, hook: number) => void) | null>(null);
  const resetAlleyRef = useRef<((fullReset: boolean) => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback(
    (text: string, tone: 'strike' | 'spare' | 'gutter' | 'pins' = 'pins') => {
      setBanner({ text, tone });
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1700);
    },
    []
  );

  // Use normal horizontal controller grip for Bowling, restore vertical-pistol on exit
  useEffect(() => {
    if (inputSource !== 'gamepad') return;
    sharedGamepadTracker.setGripOrientation('horizontal');
    return () => {
      sharedGamepadTracker.setGripOrientation('vertical-pistol');
    };
  }, [inputSource]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090b10);
    scene.fog = new THREE.Fog(0x090b10, 12, 28);

    const camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / container.clientHeight,
      0.1,
      45
    );
    const defaultCam = new THREE.Vector3(0, 1.42, 3.45);
    camera.position.copy(defaultCam);
    camera.lookAt(0, 0.22, -8);

    const renderer = createOptimizedRenderer(container, { shadows: true });

    // Dim atmospheric ambient light so adjacent lanes stay dark/unlit
    scene.add(new THREE.AmbientLight(0x1e293b, 0.42));

    // Focused spotlights ONLY over our active center lane (x = 0)
    const approachSpot = new THREE.SpotLight(0xfff7ed, 28, 12, Math.PI / 4.8, 0.65, 1.4);
    approachSpot.position.set(0, 4.0, 1.6);
    approachSpot.target.position.set(0, 0, -1.2);
    scene.add(approachSpot, approachSpot.target);

    const laneSpot = new THREE.SpotLight(0xfffbeb, 42, 16, Math.PI / 5.4, 0.6, 1.3);
    laneSpot.position.set(0, 4.6, -4.6);
    laneSpot.target.position.set(0, 0, -5.8);
    laneSpot.castShadow = true;
    scene.add(laneSpot, laneSpot.target);

    const pinSpot = new THREE.SpotLight(0xffffff, 48, 14, Math.PI / 5.2, 0.45, 1.2);
    pinSpot.position.set(0, 4.0, PIN_DECK_Z + 1.4);
    pinSpot.target.position.set(0, 0.2, PIN_DECK_Z - 0.3);
    scene.add(pinSpot, pinSpot.target);

    // Overhead glowing light strip strictly above our active lane
    const lightFixture = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.06, 9.5),
      new THREE.MeshBasicMaterial({ color: 0xfef3c7 })
    );
    lightFixture.position.set(0, 4.35, -4.8);
    scene.add(lightFixture);

    // Authentic 7 aiming arrow chevrons on the active lane + ball return unit on left
    const arrowGeo = new THREE.ConeGeometry(0.032, 0.14, 3);
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x3b2416 });
    for (let i = -3; i <= 3; i++) {
      const arrow = new THREE.Mesh(arrowGeo, arrowMat);
      arrow.rotation.x = -Math.PI / 2;
      arrow.position.set(i * 0.135, 0.004, -2.2 - (3 - Math.abs(i)) * 0.16);
      scene.add(arrow);
    }
    const ballReturn = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.42, 1.05),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.35 })
    );
    ballReturn.position.set(-LANE_WIDTH / 2 - 0.34, 0.21, 1.35);
    scene.add(ballReturn);

    // Dark bowling alley floor
    const alleyFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 22),
      new THREE.MeshStandardMaterial({ color: 0x0f1219, roughness: 0.9 })
    );
    alleyFloor.rotation.x = -Math.PI / 2;
    alleyFloor.position.set(0, -0.14, -5.2);
    scene.add(alleyFloor);

    // Build our center lane (0) + 4 adjacent unlit lanes (-2, -1, +1, +2)
    const gutterMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.78 });
    const dividerMat = new THREE.MeshStandardMaterial({ color: 0x1f2430, roughness: 0.6 });
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x111520, roughness: 0.55 });

    [-2, -1, 0, 1, 2].forEach((laneOffset) => {
      const lx = laneOffset * LANE_PITCH;
      const isActive = laneOffset === 0;

      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(LANE_WIDTH, 0.1, LANE_LENGTH),
        new THREE.MeshStandardMaterial({
          color: isActive ? 0xc9965c : 0x7a5b38,
          roughness: isActive ? 0.26 : 0.42,
          metalness: 0.08,
        })
      );
      deck.position.set(lx, -0.05, -LANE_LENGTH / 2 + 1.4);
      deck.receiveShadow = true;
      scene.add(deck);

      [-1, 1].forEach((side) => {
        const gutter = new THREE.Mesh(
          new THREE.BoxGeometry(0.24, 0.06, LANE_LENGTH),
          gutterMat
        );
        gutter.position.set(lx + side * (LANE_WIDTH / 2 + 0.12), -0.1, -LANE_LENGTH / 2 + 1.4);
        scene.add(gutter);
      });

      const fLine = new THREE.Mesh(
        new THREE.PlaneGeometry(LANE_WIDTH, 0.05),
        new THREE.MeshBasicMaterial({ color: isActive ? 0xdc2626 : 0x451a1a })
      );
      fLine.rotation.x = -Math.PI / 2;
      fLine.position.set(lx, 0.004, 0.4);
      scene.add(fLine);

      const hood = new THREE.Mesh(
        new THREE.BoxGeometry(LANE_WIDTH + 0.42, 1.35, 1.2),
        hoodMat
      );
      hood.position.set(lx, 1.02, PIN_DECK_Z - 0.85);
      scene.add(hood);

      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(LANE_WIDTH + 0.1, 0.07, 0.08),
        new THREE.MeshBasicMaterial({ color: isActive ? 0x38bdf8 : 0x1e2430 })
      );
      strip.position.set(lx, 1.56, PIN_DECK_Z - 0.23);
      scene.add(strip);

      // Decorative dim pins on adjacent lanes
      if (!isActive) {
        const spacingX = 0.23;
        const spacingZ = 0.21;
        for (let row = 0; row < 4; row++) {
          const count = row + 1;
          const startX = lx - ((count - 1) * spacingX) / 2;
          const z = PIN_DECK_Z - row * spacingZ;
          for (let col = 0; col < count; col++) {
            const decoPin = createBowlingPinMesh();
            decoPin.position.set(startX + col * spacingX, 0.19, z);
            scene.add(decoPin);
          }
        }
      }
    });

    [-1.5, -0.5, 0.5, 1.5].forEach((mid) => {
      const divider = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.12, LANE_LENGTH),
        dividerMat
      );
      divider.position.set(mid * LANE_PITCH, -0.05, -LANE_LENGTH / 2 + 1.4);
      scene.add(divider);
    });

    // Aim guide arrow on lane
    const aimArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.055, 0.22, 12),
      new THREE.MeshBasicMaterial({ color: 0xdc2626 })
    );
    aimArrow.rotation.x = -Math.PI / 2;
    aimArrow.position.set(0, 0.02, -0.4);
    scene.add(aimArrow);

    let world: RAPIER.World | null = null;
    const pins: PinEntity[] = [];
    let ballBody: RAPIER.RigidBody | null = null;
    let ballMesh: THREE.Mesh | null = null;
    let activeHook = 0;
    let rollElapsed = 0;
    let settleTimer = 0;
    let pinSoundPlayed = false;

    const removeBall = () => {
      if (ballMesh) {
        scene.remove(ballMesh);
        ballMesh = null;
      }
      if (ballBody && world) {
        world.removeRigidBody(ballBody);
        ballBody = null;
      }
      ballRollingRef.current = false;
    };

    const spawnPins = () => {
      if (!world) return;
      for (const p of pins) {
        scene.remove(p.mesh);
        world.removeRigidBody(p.body);
      }
      pins.length = 0;

      // Standard 10-pin triangle (4 rows: 1, 2, 3, 4)
      const spacingX = 0.23;
      const spacingZ = 0.21;
      for (let row = 0; row < 4; row++) {
        const count = row + 1;
        const startX = -((count - 1) * spacingX) / 2;
        const z = PIN_DECK_Z - row * spacingZ;
        for (let col = 0; col < count; col++) {
          const x = startX + col * spacingX;
          const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(x, 0.19, z)
            .setLinearDamping(0.25)
            .setAngularDamping(0.35);
          const body = world.createRigidBody(bodyDesc);
          world.createCollider(
            RAPIER.ColliderDesc.cylinder(0.18, 0.048)
              .setDensity(1.15)
              .setFriction(0.55)
              .setRestitution(0.35),
            body
          );
          const mesh = createBowlingPinMesh();
          mesh.position.set(x, 0.19, z);
          scene.add(mesh);
          pins.push({ mesh, body, standing: true });
        }
      }
      pinsBeforeRollRef.current = 10;
      setPinsStanding(10);
    };

    const clearFallenPinsOnly = () => {
      if (!world) return;
      for (let i = pins.length - 1; i >= 0; i--) {
        const p = pins[i];
        if (!p.standing) {
          scene.remove(p.mesh);
          world.removeRigidBody(p.body);
          pins.splice(i, 1);
        }
      }
    };

    const resetCamera = () => {
      camera.position.copy(defaultCam);
      camera.lookAt(0, 0.25, -8);
      if (inputSource === 'gamepad') {
        sharedGamepadTracker.recenterGyro();
      }
      aimXRef.current = 0;
    };

    const finalizeRoll = () => {
      removeBall();
      let standingNow = 0;
      for (const p of pins) {
        const t = p.body.translation();
        const r = p.body.rotation();
        const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
        // Pin is knocked down if tilted > 35 deg or fell off deck
        if (up.y < 0.8 || t.y < 0.05) {
          p.standing = false;
        } else {
          standingNow += 1;
        }
      }

      const knockedThisRoll = Math.max(0, pinsBeforeRollRef.current - standingNow);
      const wasFirstOnFullRack = pinsBeforeRollRef.current === 10;
      setPinsStanding(standingNow);

      const nextRolls = [...rollsRef.current, knockedThisRoll];
      rollsRef.current = nextRolls;
      setRolls(nextRolls);

      const nextState = computeBowlingScoreboard(nextRolls);
      onScoreUpdateRef.current?.(nextState.total, nextState.isComplete);

      if (wasFirstOnFullRack && standingNow === 0) {
        soundEngine.playBingo();
        showBanner('สไตรค์!', 'strike');
      } else if (!wasFirstOnFullRack && standingNow === 0) {
        soundEngine.playBingo();
        showBanner('สแปร์!', 'spare');
      } else if (knockedThisRoll === 0) {
        showBanner('ล้างท่อ!', 'gutter');
      } else {
        showBanner(`ล้ม ${knockedThisRoll} พิน`, 'pins');
      }

      if (nextState.isComplete) {
        resettingLaneRef.current = true;
        window.setTimeout(() => {
          isFinishedRef.current = true;
          setIsFinished(true);
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(nextState.total, true);
        }, 900);
      } else if (nextState.needsFullResetAfterLast) {
        resettingLaneRef.current = true;
        window.setTimeout(() => {
          spawnPins();
          resetCamera();
          resettingLaneRef.current = false;
        }, 850);
      } else {
        pinsBeforeRollRef.current = standingNow;
        clearFallenPinsOnly();
        resetCamera();
        resettingLaneRef.current = false;
      }
    };

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    void initRapier().then(() => {
      if (disposed) return;

      world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      // Lane floor collider
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(LANE_WIDTH / 2, 0.05, LANE_LENGTH / 2)
          .setTranslation(0, -0.05, -LANE_LENGTH / 2 + 1.4)
          .setFriction(0.18)
      );
      // Gutters floor slightly lower
      [-1, 1].forEach((side) => {
        world!.createCollider(
          RAPIER.ColliderDesc.cuboid(0.16, 0.04, LANE_LENGTH / 2)
            .setTranslation(side * (LANE_WIDTH / 2 + 0.14), -0.14, -LANE_LENGTH / 2 + 1.4)
            .setFriction(0.35)
        );
        // Outer gutter wall
        world!.createCollider(
          RAPIER.ColliderDesc.cuboid(0.04, 0.35, LANE_LENGTH / 2)
            .setTranslation(side * (LANE_WIDTH / 2 + 0.28), 0.1, -LANE_LENGTH / 2 + 1.4)
        );
      });
      // Backstop wall behind pins
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(1.2, 1.0, 0.1).setTranslation(0, 0.5, PIN_DECK_Z - 1.3)
      );

      spawnPins();

      bowlBallRef.current = (laneX: number, speed: number, hook: number) => {
        if (!world || ballRollingRef.current || isFinishedRef.current) return;
        removeBall();

        const startX = Math.max(-0.48, Math.min(0.48, laneX));
        const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(startX, BALL_RADIUS + 0.02, 0.6)
          .setLinvel(0, 0, -speed)
          .setAngvel({ x: -speed / BALL_RADIUS, y: 0, z: -hook * 5.5 })
          .setCcdEnabled(true);
        ballBody = world.createRigidBody(bodyDesc);
        world.createCollider(
          RAPIER.ColliderDesc.ball(BALL_RADIUS)
            .setDensity(7.5)
            .setFriction(0.22)
            .setRestitution(0.2),
          ballBody
        );

        ballMesh = new THREE.Mesh(
          new THREE.SphereGeometry(BALL_RADIUS, 22, 18),
          new THREE.MeshStandardMaterial({
            color: 0xdc2626,
            metalness: 0.35,
            roughness: 0.2,
          })
        );
        ballMesh.castShadow = true;
        ballMesh.position.set(startX, BALL_RADIUS + 0.02, 0.6);
        scene.add(ballMesh);

        activeHook = hook;
        rollElapsed = 0;
        settleTimer = 0;
        pinSoundPlayed = false;
        ballRollingRef.current = true;
        soundEngine.playThrow();
      };

      resetAlleyRef.current = (fullReset: boolean) => {
        removeBall();
        if (fullReset) spawnPins();
        resetCamera();
      };

      let prevTime = performance.now();
      const tmpCamTarget = new THREE.Vector3();
      const animate = (now: number) => {
        if (disposed || !world) return;
        rafId = requestAnimationFrame(animate);
        const dt = Math.min(0.033, (now - prevTime) / 1000);
        prevTime = now;

        world.timestep = dt > 0 ? dt : 1 / 60;
        world.step();

        aimArrow.visible =
          !ballRollingRef.current &&
          !resettingLaneRef.current &&
          calibration.showAimAssist;
        aimArrow.position.x += (aimXRef.current - aimArrow.position.x) * 0.35;

        if (ballRollingRef.current && ballBody && ballMesh) {
          rollElapsed += dt;
          const t = ballBody.translation();
          const r = ballBody.rotation();

          // Smooth curve driven strictly by the frozen release-moment spin (activeHook)
          if (t.z < -1.5 && t.z > PIN_DECK_Z + 0.2 && t.y > -0.02 && Math.abs(activeHook) > 0.05) {
            ballBody.applyImpulse({ x: activeHook * 0.016 * dt * 60, y: 0, z: 0 }, true);
          }

          ballMesh.position.set(t.x, t.y, t.z);
          ballMesh.quaternion.set(r.x, r.y, r.z, r.w);

          // Follow camera smoothly down the lane (zero-alloc)
          const camTargetZ = Math.max(PIN_DECK_Z + 3.8, t.z + 3.0);
          tmpCamTarget.set(t.x * 0.35, 1.25, camTargetZ);
          camera.position.lerp(tmpCamTarget, 0.08);
          camera.lookAt(t.x * 0.3, 0.25, PIN_DECK_Z);

          if (!pinSoundPlayed && t.z <= PIN_DECK_Z + 0.45 && Math.abs(t.x) < LANE_WIDTH / 2) {
            pinSoundPlayed = true;
            soundEngine.playBowlingPinScatter();
          }

          if (t.z <= PIN_DECK_Z - 0.6 || rollElapsed > 3.6) {
            settleTimer += dt;
            if (settleTimer > 1.35) {
              finalizeRoll();
            }
          }
        }

        // Sync pins
        for (const p of pins) {
          const t = p.body.translation();
          const r = p.body.rotation();
          p.mesh.position.set(t.x, t.y, t.z);
          p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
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
  }, [calibration.showAimAssist, showBanner]);

  // Works with Webcam Hand, Phone Gyro, AND Gamepad!
  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      // Once released (ball rolling) or while pins are resetting, lock out ALL controls
      if (
        !frame.detected ||
        ballRollingRef.current ||
        resettingLaneRef.current ||
        isFinishedRef.current
      ) {
        isHoldingRef.current = false;
        gyroPeakRef.current.clear();
        return;
      }

      const now = frame.timestamp;
      const gripping =
        inputSource === 'gamepad'
          ? Boolean(frame.touchpadPressed)
          : frame.isFist || frame.isPinching;

      // Update lane aim while positioning (and freeze aim drift during fast arm swing)
      if (!gripping) {
        aimXRef.current = Math.max(-0.46, Math.min(0.46, frame.palmCenter.x * 0.55));
      }

      const hist = handHistoryRef.current;
      hist.push({
        x: frame.palmCenter.x,
        y: frame.palmCenter.y,
        scale: frame.handScale,
        yaw: frame.handYawRad,
        t: now,
      });
      while (hist.length > 2 && now - hist[0].t > 180) hist.shift();

      if (gripping) {
        isHoldingRef.current = true;
        if (frame.gyroRate) {
          gyroPeakRef.current.push(frame.gyroRate, now);
          // Capture wrist twist strictly WHILE holding Touchpad (never after release)
          lastGripTwistZRef.current =
            lastGripTwistZRef.current * 0.4 + frame.gyroRate.z * 0.6;
        }
      } else if (isHoldingRef.current) {
        isHoldingRef.current = false;
        let swingSpeed = 8.5;
        let hook = 0;
        const gyroPeak = gyroPeakRef.current.peak();
        if (gyroPeak) {
          swingSpeed = Math.max(
            6.2,
            Math.min(15.2, 6.4 + gyroPeak.norm * 8.6 * calibration.sensitivity)
          );
          // Strictly use wrist twist captured BEFORE releasing Touchpad
          const preReleaseZ = lastGripTwistZRef.current;
          const twist = Math.abs(preReleaseZ) > 0.45 ? preReleaseZ : 0;
          hook = Math.max(-1.4, Math.min(1.4, -twist * 0.24));
          gyroPeakRef.current.clear();
          lastGripTwistZRef.current = 0;
        } else if (hist.length >= 2) {
          const oldest = hist[0];
          const newest = hist[hist.length - 1];
          const dt = Math.max(0.03, (newest.t - oldest.t) / 1000);
          const vy = Math.max(0, (newest.y - oldest.y) / dt);
          const vScale = Math.max(0, (newest.scale - oldest.scale) / dt);
          swingSpeed = Math.max(
            6.5,
            Math.min(14.5, 7.2 + (vy * 1.8 + vScale * 8.0) * calibration.sensitivity)
          );
          const vx = (newest.x - oldest.x) / dt;
          hook = Math.max(-1.6, Math.min(1.6, hook + vx * 0.45));
        }
        setLastSpeedKmh(Number((swingSpeed * 2.55).toFixed(1)));
        bowlBallRef.current?.(aimXRef.current, swingSpeed, hook);
      }
    },
    [calibration.sensitivity, inputSource]
  );

  const handleRestart = () => {
    rollsRef.current = [];
    pinsBeforeRollRef.current = 10;
    isFinishedRef.current = false;
    isHoldingRef.current = false;
    resettingLaneRef.current = false;
    setRolls([]);
    setLastSpeedKmh(null);
    setPinsStanding(10);
    setIsFinished(false);
    setBanner(null);
    if (inputSource === 'gamepad') {
      sharedGamepadTracker.recenterGyro();
    }
    resetAlleyRef.current?.(true);
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        {/* Authentic Bowling Alley 10-Frame Overhead Scoreboard */}
        <div className="bowling-scoreboard">
          <div className="bowling-frames-grid">
            {board.frames.map((f) => {
              const isCurrent = !board.isComplete && board.currentFrame === f.frame;
              return (
                <div
                  key={f.frame}
                  className={`bowling-frame-cell ${f.frame === 10 ? 'bowling-frame-cell--tenth' : ''} ${isCurrent ? 'bowling-frame-cell--active' : ''}`}
                >
                  <div className="bowling-frame-num">{f.frame}</div>
                  <div className="bowling-roll-row">
                    {f.boxes.map((sym, bi) => (
                      <span
                        key={bi}
                        className={`bowling-roll-box ${
                          sym === 'X'
                            ? 'is-strike'
                            : sym === '/'
                              ? 'is-spare'
                              : ''
                        }`}
                      >
                        {sym}
                      </span>
                    ))}
                  </div>
                  <div className="bowling-frame-cum">
                    {f.cumulative !== null ? f.cumulative : ''}
                  </div>
                </div>
              );
            })}
            <div className="bowling-frame-cell bowling-frame-cell--total">
              <div className="bowling-frame-num">รวม</div>
              <div className="bowling-total-val">{board.total}</div>
            </div>
          </div>
          <div className="bowling-board-footer">
            <span>เลน 3</span>
            <span>
              ความเร็ว: <strong>{lastSpeedKmh !== null ? `${lastSpeedKmh} กม./ชม.` : '—'}</strong>
            </span>
            <span>
              พินที่เหลือ: <strong>{pinsStanding}</strong>
            </span>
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
          <button className="hud-btn" onClick={onOpenCalibration} title="ตั้งค่า & Calibrate">
            <Settings size={16} />
          </button>
          <button className="hud-btn" onClick={handleRestart}>
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      {banner && (
        <div
          key={banner.text}
          className={`bowling-callout bowling-callout--${banner.tone}`}
        >
          {banner.text}
        </div>
      )}

      <div className="hud-bottom-left">
        <div className="hud-hint">
          {inputSource === 'gamepad'
            ? 'จับจอยแนวปกติ · กด Touchpad ตรงกลางค้างเพื่อจับลูก → แกว่งแขนแล้วปล่อย Touchpad เพื่อโยน'
            : inputSource === 'phone-remote'
              ? 'Phone Gyro: กดปุ่มค้างบนมือถือ แกว่งแขนแบบโยนโบว์ลิ่งแล้วปล่อยนิ้ว (บิดข้อมือเพื่อทำลูกโค้ง)'
              : 'Webcam: กำมือหรือจีบนิ้วจับลูก → แกว่งแขนขึ้นด้านหน้า → แบมือปล่อยลูกโบว์ลิ่ง'}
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
            <h2>จบเกมโบว์ลิ่ง {TOTAL_FRAMES} เฟรม</h2>
            <div className="summary-score">{board.total}</div>
            <p className="summary-sub">คะแนนเต็ม 300 (Perfect Game)</p>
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

function createBowlingPinMesh(): THREE.Group {
  const g = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xfafaf9,
    roughness: 0.18,
    metalness: 0.06,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.22,
    metalness: 0.05,
  });

  // Authentic USBC-proportioned curved bowling pin profile (total height ~0.38m, centered at y=0)
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.19),
    new THREE.Vector2(0.028, -0.19),
    new THREE.Vector2(0.044, -0.14),
    new THREE.Vector2(0.060, -0.075), // widest belly
    new THREE.Vector2(0.056, -0.02),
    new THREE.Vector2(0.040, 0.03),
    new THREE.Vector2(0.023, 0.078), // slim neck
    new THREE.Vector2(0.023, 0.11),
    new THREE.Vector2(0.032, 0.148), // rounded head
    new THREE.Vector2(0.028, 0.175),
    new THREE.Vector2(0.015, 0.188),
    new THREE.Vector2(0.0, 0.192),
  ];

  const pinBody = new THREE.Mesh(new THREE.LatheGeometry(profile, 22), whiteMat);
  pinBody.castShadow = true;
  pinBody.receiveShadow = true;
  g.add(pinBody);

  // Classic twin red stripes around the neck
  const stripeLower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0245, 0.0265, 0.013, 20),
    redMat
  );
  stripeLower.position.y = 0.078;
  g.add(stripeLower);

  const stripeUpper = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0242, 0.0242, 0.013, 20),
    redMat
  );
  stripeUpper.position.y = 0.101;
  g.add(stripeUpper);

  return g;
}
