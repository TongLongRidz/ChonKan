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
import { mapHandToBoardPlane } from '../../core/calibration';
import { isGamePaused } from '../../core/pauseState';
import {
  createMarqueeBulbs,
  createOptimizedRenderer,
  disposeScene,
} from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import {
  CalibrationConfig,
  HandFrame,
  InputSourceType,
  RifleMode,
  Vec2,
} from '../../types';

interface AirRifleGameProps {
  mode: RifleMode;
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

interface GalleryTarget {
  id: number;
  group: THREE.Group;
  row: number;
  x: number;
  y: number;
  z: number;
  speed: number;
  radius: number;
  isGolden: boolean;
  hit: boolean;
  fallVelY: number;
  fallVelZ: number;
  rotSpeedX: number;
}

interface TracerPellet {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

const TOTAL_AMMO = 25;
const ROUND_SECONDS = 60;

export const AirRifleGame: React.FC<AirRifleGameProps> = ({
  mode,
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [score, setScore] = useState(0);
  const [ammo, setAmmo] = useState(TOTAL_AMMO);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [combo, setCombo] = useState(0);
  const [hits, setHits] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const scoreRef = useRef(0);
  const ammoRef = useRef(TOTAL_AMMO);
  const isFinishedRef = useRef(false);
  const aimRef = useRef<Vec2>({ x: 0, y: 0 });
  const prevTriggerRef = useRef(false);
  const lastShotAtRef = useRef(0);
  const fireShotRef = useRef<((aim: Vec2) => void) | null>(null);
  const resetSceneRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1000);
  }, []);

  // Countdown timer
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

  // Three.js Carnival Shooting Gallery
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c1122);
    scene.fog = new THREE.Fog(0x0c1122, 4.5, 12);

    const camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / container.clientHeight,
      0.1,
      25
    );
    camera.position.set(0, 0.1, 2.5);
    camera.lookAt(0, 0.05, 0);

    const renderer = createOptimizedRenderer(container);

    scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.85));
    const spot = new THREE.SpotLight(0xfff7ed, 30, 14, Math.PI / 2.6, 0.4);
    spot.position.set(0, 2.2, 2.4);
    scene.add(spot);

    // Carnival booth backdrop & shelves (plushie mode) OR Precision Shooting Range (target mode)
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 3.8),
      new THREE.MeshStandardMaterial({
        color: mode === 'plushie' ? 0x1e1b4b : 0x111827,
        roughness: 0.9,
      })
    );
    wall.position.set(0, 0.2, -0.7);
    scene.add(wall);

    // Booth framing & atmospheric scenery
    if (mode === 'plushie') {
      // Carnival striped canopy valance at top + wooden side pillars + warm marquee bulbs
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.78 });
      [-1.48, 1.48].forEach((px) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.16), pillarMat);
        pillar.position.set(px, 0.05, 0.08);
        scene.add(pillar);
      });
      for (let i = 0; i < 10; i++) {
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.24, 0.14),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0xdc2626 : 0xfef3c7,
            roughness: 0.65,
          })
        );
        stripe.position.set(-1.44 + i * 0.32, 0.98, 0.12);
        scene.add(stripe);
      }
      const bulbPts: [number, number, number][] = [];
      for (let x = -1.35; x <= 1.36; x += 0.27) {
        bulbPts.push([x, 0.84, 0.2]);
      }
      scene.add(createMarqueeBulbs(bulbPts, 0.024, 0xfef08a));

      // Counter ledge at bottom
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.12, 0.45),
        new THREE.MeshStandardMaterial({ color: 0x5c2d12, roughness: 0.8 })
      );
      counter.position.set(0, -0.82, 0.18);
      scene.add(counter);
    } else {
      // Olympic indoor BB gun range lane dividers + overhead fluorescent strip
      const dividerMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.3 });
      [-1.45, 1.45].forEach((dx) => {
        const div = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 1.8), dividerMat);
        div.position.set(dx, 0.1, 0.15);
        scene.add(div);
      });
      const lightBar = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.06, 0.12),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      lightBar.position.set(0, 1.02, 0.1);
      scene.add(lightBar);
    }

    // Shared geometries & materials for pellets & bullet holes (zero per-shot allocation!)
    const pelletGeo = new THREE.SphereGeometry(0.015, 8, 8);
    const pelletMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const holeGeo = new THREE.CircleGeometry(0.016, 12);
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x090a0d });

    const shelfYs = [-0.28, 0.26];
    const targetBoardCenterY = 0.08;
    const targetBoardRadius = 0.58;
    const bulletHoles: THREE.Mesh[] = [];

    if (mode === 'plushie') {
      shelfYs.forEach((sy) => {
        const shelf = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 0.06, 0.36),
          new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 })
        );
        shelf.position.set(0, sy, 0);
        scene.add(shelf);
      });
    } else {
      // Precision stationary concentric target board (Archery / Olympic BB Gun range style)
      const boardGroup = new THREE.Group();
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 1.35, 0.1),
        new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.85 })
      );
      stand.position.set(0, -0.58, -0.08);
      boardGroup.add(stand);

      const backPlate = new THREE.Mesh(
        new THREE.BoxGeometry(1.32, 1.32, 0.06),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 })
      );
      backPlate.position.set(0, 0, -0.035);
      boardGroup.add(backPlate);

      const ringSpecs: [number, number][] = [
        [0.58, 0xffffff],
        [0.46, 0x0f172a],
        [0.34, 0x2563eb],
        [0.21, 0xdc2626],
        [0.095, 0xfacc15],
      ];
      ringSpecs.forEach(([r, col], idx) => {
        const ring = new THREE.Mesh(
          new THREE.CircleGeometry(r, 48),
          new THREE.MeshStandardMaterial({ color: col, roughness: 0.65 })
        );
        ring.position.z = 0.002 + idx * 0.002;
        boardGroup.add(ring);
      });

      boardGroup.position.set(0, targetBoardCenterY, 0);
      scene.add(boardGroup);
    }

    // Holographic red-dot crosshair
    const sightGroup = new THREE.Group();
    const sightRing = new THREE.Mesh(
      new THREE.RingGeometry(0.042, 0.054, 32),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e })
    );
    const sightDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.01, 16),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    sightGroup.add(sightRing, sightDot);
    sightGroup.position.z = 0.25;
    scene.add(sightGroup);

    // Muzzle flash light
    const muzzleLight = new THREE.PointLight(0xfacc15, 0, 5);
    muzzleLight.position.set(0.15, -0.25, 1.9);
    scene.add(muzzleLight);

    const targets: GalleryTarget[] = [];
    const pellets: TracerPellet[] = [];
    let nextId = 1;
    let recoilOffset = 0;

    const spawnTarget = (row: number, startX?: number) => {
      const isGolden = Math.random() < 0.2;
      const y = shelfYs[row] + (mode === 'plushie' ? 0.16 : 0.19);
      const dir = row === 0 ? 1 : -1;
      // Uniform conveyor speed per shelf so plushies never overtake & overlap each other
      const baseSpeed = mode === 'plushie' ? (row === 0 ? 0.46 : 0.54) : (row === 0 ? 0.62 : 0.72);
      const speed = dir * baseSpeed;

      // Pick a spawn X with at least 0.55m clearance from existing targets on the same shelf
      let x = startX ?? (row === 0 ? -1.25 : 1.25);
      if (startX === undefined) {
        const minGap = 0.55;
        const rowActive = targets.filter((t) => !t.hit && t.row === row);
        for (let attempt = 0; attempt < 6; attempt++) {
          const tooClose = rowActive.some((t) => Math.abs(t.x - x) < minGap);
          if (!tooClose) break;
          x -= dir * minGap;
          if (x < -1.32) x += 2.64;
          if (x > 1.32) x -= 2.64;
        }
      }

      const group =
        mode === 'plushie'
          ? createPlushieMesh(isGolden, nextId)
          : createSteelTargetMesh(isGolden);
      group.position.set(x, y, 0);
      scene.add(group);

      targets.push({
        id: nextId++,
        group,
        row,
        x,
        y,
        z: 0,
        speed,
        radius: mode === 'plushie' ? 0.145 : 0.15,
        isGolden,
        hit: false,
        fallVelY: 0,
        fallVelZ: 0,
        rotSpeedX: 0,
      });
    };

    const populateTargets = () => {
      targets.forEach((t) => scene.remove(t.group));
      targets.length = 0;
      bulletHoles.forEach((h) => scene.remove(h));
      bulletHoles.length = 0;
      if (mode === 'plushie') {
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 3; c++) {
            spawnTarget(r, -0.85 + c * 0.85);
          }
        }
      }
    };

    populateTargets();
    resetSceneRef.current = populateTargets;

    const fireShot = (aim: Vec2) => {
      if (isFinishedRef.current || ammoRef.current <= 0) return;
      const now = performance.now();
      if (now - lastShotAtRef.current < 240) return;
      lastShotAtRef.current = now;

      ammoRef.current -= 1;
      setAmmo(ammoRef.current);
      if (mode === 'plushie') {
        soundEngine.playCarnivalAirRifleShot();
      } else {
        soundEngine.playBBGunShot();
      }
      muzzleLight.intensity = 18;
      recoilOffset = 0.055;

      // Spawn fast visible tracer pellet (shared geo & mat)
      const pelletMesh = new THREE.Mesh(pelletGeo, pelletMat);
      pelletMesh.position.set(aim.x * 0.2, -0.22, 2.0);
      scene.add(pelletMesh);
      const dir = new THREE.Vector3(aim.x - pelletMesh.position.x, aim.y - pelletMesh.position.y, -2.0).normalize();
      pellets.push({ mesh: pelletMesh, vel: dir.multiplyScalar(28), life: 0.14 });

      if (mode === 'target') {
        // Precision BB Gun target scoring (like Archery bullseye rings!)
        const dist = Math.hypot(aim.x, aim.y - targetBoardCenterY);
        if (dist <= targetBoardRadius) {
          const hole = new THREE.Mesh(holeGeo, holeMat);
          hole.position.set(aim.x, aim.y, 0.02);
          scene.add(hole);
          bulletHoles.push(hole);

          setHits((h) => h + 1);
          soundEngine.playSteelTargetPing();

          const pts =
            dist < 0.095
              ? 100
              : dist < 0.21
                ? 80
                : dist < 0.34
                  ? 60
                  : dist < 0.46
                    ? 40
                    : 20;
          const label =
            pts === 100
              ? 'กลางเป้า! +100'
              : pts === 80
                ? 'วงใน! +80'
                : `+${pts}`;
          scoreRef.current += pts;
          setScore(scoreRef.current);
          setCombo((c) => c + 1);
          onScoreUpdateRef.current?.(scoreRef.current, false);
          showBanner(label);
        } else {
          setCombo(0);
          showBanner('พลาดเป้า');
        }

        if (ammoRef.current <= 0) {
          window.setTimeout(() => {
            if (!isFinishedRef.current) {
              isFinishedRef.current = true;
              setIsFinished(true);
              soundEngine.playGameOver();
              onScoreUpdateRef.current?.(scoreRef.current, true);
            }
          }, 700);
        }
        return;
      }

      // Ray/proximity check against moving plushies
      let hitTarget: GalleryTarget | null = null;
      let bestDist = Infinity;
      for (const t of targets) {
        if (t.hit) continue;
        const d = Math.hypot(aim.x - t.x, aim.y - t.y);
        if (d <= t.radius && d < bestDist) {
          bestDist = d;
          hitTarget = t;
        }
      }

      if (hitTarget) {
        hitTarget.hit = true;
        hitTarget.fallVelY = 1.6;
        hitTarget.fallVelZ = -2.6;
        hitTarget.rotSpeedX = -9.5;
        setHits((h) => h + 1);
        soundEngine.playPlushieThump();

        const basePts = hitTarget.isGolden ? 150 : 50;

        setCombo((prev) => {
          const next = prev + 1;
          const total = basePts + Math.min(50, (next - 1) * 10);
          scoreRef.current += total;
          setScore(scoreRef.current);
          onScoreUpdateRef.current?.(scoreRef.current, false);
          showBanner(
            hitTarget!.isGolden
              ? `GOLDEN HIT! +${total}`
              : next > 1
                ? `HIT! +${total} (x${next})`
                : `HIT! +${total}`
          );
          return next;
        });

        const row = hitTarget.row;
        window.setTimeout(() => {
          if (!isFinishedRef.current) spawnTarget(row);
        }, 700);
      } else {
        setCombo(0);
      }

      if (ammoRef.current <= 0) {
        window.setTimeout(() => {
          if (!isFinishedRef.current) {
            isFinishedRef.current = true;
            setIsFinished(true);
            soundEngine.playGameOver();
            onScoreUpdateRef.current?.(scoreRef.current, true);
          }
        }, 700);
      }
    };

    fireShotRef.current = fireShot;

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

      // Recoil & muzzle decay
      muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 140);
      recoilOffset = Math.max(0, recoilOffset - dt * 0.45);
      camera.position.y = 0.1 + recoilOffset;

      // Crosshair
      sightGroup.visible = calibration.showAimAssist;
      if (calibration.showAimAssist) {
        sightGroup.position.x += (aimRef.current.x - sightGroup.position.x) * 0.42;
        sightGroup.position.y += (aimRef.current.y - sightGroup.position.y) * 0.42;
      }

      // Update targets
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        if (!t.hit) {
          t.x += t.speed * dt;
          if (t.x > 1.32) t.x = -1.32;
          if (t.x < -1.32) t.x = 1.32;
          t.group.position.set(t.x, t.y, t.z);
        } else {
          t.fallVelY -= 9.81 * dt;
          t.y += t.fallVelY * dt;
          t.z += t.fallVelZ * dt;
          t.group.position.set(t.x, t.y, t.z);
          t.group.rotation.x += t.rotSpeedX * dt;
          if (t.y < -1.8) {
            scene.remove(t.group);
            targets.splice(i, 1);
          }
        }
      }

      // Update tracer pellets
      for (let i = pellets.length - 1; i >= 0; i--) {
        const p = pellets[i];
        p.life -= dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.life <= 0) {
          scene.remove(p.mesh);
          pellets.splice(i, 1);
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
  }, [mode, calibration, showBanner]);

  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected) {
        prevTriggerRef.current = false;
        return;
      }

      // Dual-hand: front/left hand aims, second hand pinches to fire; Single-hand: finger-gun thumb drop or pinch
      const aimHand = frame.hands[0] ?? frame;
      const triggerHand = frame.hands.length >= 2 ? frame.hands[1] : aimHand;

      const mapped = mapHandToBoardPlane(aimHand.palmCenter, calibration);
      aimRef.current = { x: mapped.x * 1.45, y: mapped.y * 1.15 };

      const triggerDown =
        frame.hands.length >= 2
          ? triggerHand.isPinching || triggerHand.isFist
          : aimHand.isTriggerPulled || aimHand.isPinching;

      if (triggerDown && !prevTriggerRef.current) {
        fireShotRef.current?.(aimRef.current);
      }
      prevTriggerRef.current = triggerDown;
    },
    [calibration]
  );

  const handleRestart = () => {
    scoreRef.current = 0;
    ammoRef.current = TOTAL_AMMO;
    isFinishedRef.current = false;
    setScore(0);
    setAmmo(TOTAL_AMMO);
    setTimeLeft(ROUND_SECONDS);
    setCombo(0);
    setHits(0);
    setIsFinished(false);
    setBanner(null);
    resetSceneRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="btn-ghost" onClick={onExit}>
          <ArrowLeft size={17} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-rifle">
          <div className="sb-tag">{mode === 'plushie' ? 'ปืนลมงานวัด' : 'บีบีกัน'}</div>
          <div className="sb-cell">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">
              กระสุน {ammo}/{TOTAL_AMMO}
            </span>
            <div className="sb-ammo-bar">
              <div
                className="sb-ammo-fill"
                style={{ width: `${Math.round((ammo / TOTAL_AMMO) * 100)}%` }}
              />
            </div>
          </div>
          <div className="sb-cell">
            <span className="sb-label">เวลา</span>
            <strong className="sb-val">{timeLeft} วิ</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">คอมโบ</span>
            <strong className="sb-val" style={{ color: '#facc15' }}>
              x{combo}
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
        <div className="hud-hint">
          {inputSource === 'gamepad'
            ? 'เล็งด้วย Gyro แล้วกดปุ่ม R2 เพื่อยิง'
            : 'ชูนิ้วชี้เล็ง แล้วกดนิ้วโป้งลงหรือเหนี่ยวไกเพื่อยิง'}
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
            <h2>
              {mode === 'plushie' ? 'จบเกมยิงตุ๊กตา!' : 'จบเกมยิงเป้างามวัด!'}
            </h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              ยิงโดนทั้งหมด {hits} เป้า · แม่นยำ{' '}
              {Math.round((hits / Math.max(1, TOTAL_AMMO - ammo)) * 100)}%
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

function createPlushieMesh(isGolden: boolean, seed: number): THREE.Group {
  const g = new THREE.Group();
  const colors = [0xfb7185, 0x38bdf8, 0xa855f7, 0x34d399, 0xf97316];
  const color = isGolden ? 0xfacc15 : colors[seed % colors.length];
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: isGolden ? 0.25 : 0.75,
    metalness: isGolden ? 0.6 : 0.05,
  });

  // Body
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 14), mat);
  body.scale.set(0.95, 1.15, 0.85);
  body.position.y = -0.02;
  g.add(body);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 14), mat);
  head.position.y = 0.1;
  g.add(head);

  // Ears
  const earGeo = new THREE.SphereGeometry(0.026, 10, 10);
  const leftEar = new THREE.Mesh(earGeo, mat);
  leftEar.position.set(-0.052, 0.16, 0);
  const rightEar = new THREE.Mesh(earGeo, mat);
  rightEar.position.set(0.052, 0.16, 0);
  g.add(leftEar, rightEar);

  // Eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const eyeGeo = new THREE.SphereGeometry(0.01, 8, 8);
  const le = new THREE.Mesh(eyeGeo, eyeMat);
  le.position.set(-0.025, 0.11, 0.065);
  const re = new THREE.Mesh(eyeGeo, eyeMat);
  re.position.set(0.025, 0.11, 0.065);
  g.add(le, re);

  return g;
}

function createSteelTargetMesh(isGolden: boolean): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.02, 24),
    new THREE.MeshStandardMaterial({
      color: isGolden ? 0xfacc15 : 0xf8fafc,
      metalness: 0.4,
      roughness: 0.35,
    })
  );
  outer.rotation.x = Math.PI / 2;
  g.add(outer);

  const mid = new THREE.Mesh(
    new THREE.CircleGeometry(0.095, 24),
    new THREE.MeshBasicMaterial({ color: 0x2563eb })
  );
  mid.position.z = 0.012;
  g.add(mid);

  const bull = new THREE.Mesh(
    new THREE.CircleGeometry(0.045, 24),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  bull.position.z = 0.014;
  g.add(bull);

  return g;
}
