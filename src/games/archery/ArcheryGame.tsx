import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import { mapHandToBoardPlane } from '../../core/calibration';
import { GRAVITY } from '../../core/physics';
import {
  createInstancedTrees,
  createOptimizedRenderer,
  createSkyDome,
  disposeScene,
} from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import {
  CalibrationConfig,
  HandFrame,
  InputSourceType,
  Vec2,
} from '../../types';

interface ArcheryGameProps {
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

interface FlyingArrow {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  stuck: boolean;
}

const TOTAL_ARROWS = 10;
const STAGE_DISTANCES = [10, 10, 10, 20, 20, 20, 30, 30, 30, 30];

export const ArcheryGame: React.FC<ArcheryGameProps> = ({
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [score, setScore] = useState(0);
  const [arrowIndex, setArrowIndex] = useState(0);
  const [drawStrength, setDrawStrength] = useState(0); // 0..1
  const [dualHandActive, setDualHandActive] = useState(false);
  const [windMs, setWindMs] = useState(() => randomWind());
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const distanceM = STAGE_DISTANCES[Math.min(arrowIndex, TOTAL_ARROWS - 1)];

  const scoreRef = useRef(0);
  const arrowIndexRef = useRef(0);
  const windRef = useRef(windMs);
  windRef.current = windMs;
  const distanceRef = useRef(distanceM);
  distanceRef.current = distanceM;
  const isFinishedRef = useRef(false);
  const aimRef = useRef<Vec2>({ x: 0, y: 0 });
  const isDrawingRef = useRef(false);
  const drawStartAtRef = useRef(0);
  const drawPowerRef = useRef(0);
  const prevR2Ref = useRef(0);
  const r2HistoryRef = useRef<{ t: number; v: number }[]>([]);
  const r2LockedUntilZeroRef = useRef(false);
  const shootArrowRef = useRef<((aim: Vec2, power: number) => void) | null>(null);
  const resetSceneRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1300);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c1930);
    scene.fog = new THREE.Fog(0x172542, 18, 56);

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / container.clientHeight,
      0.1,
      90
    );
    camera.position.set(0, 1.45, 3.2);
    camera.lookAt(0, 1.35, -10);

    const renderer = createOptimizedRenderer(container);

    scene.add(createSkyDome(70, 0x0b1630, 0x1e3a5f, 0x14532d));
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x14532d, 0.95));
    const sun = new THREE.DirectionalLight(0xfff7ed, 2.1);
    sun.position.set(8, 14, 8);
    scene.add(sun);

    // Striped archery field grass
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(54, 72),
      new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.94 })
    );
    field.rotation.x = -Math.PI / 2;
    field.position.set(0, 0, -20);
    scene.add(field);

    // Distance yardage chalk lines & range lane borders (10m, 20m, 30m)
    const stripeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
    });
    const laneMat = new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.96 });
    for (let z = -6; z >= -36; z -= 6) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(36, 3), laneMat);
      band.rotation.x = -Math.PI / 2;
      band.position.set(0, 0.005, z);
      scene.add(band);
    }
    [10, 20, 30].forEach((d) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(16, 0.08), stripeMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.012, -d);
      scene.add(line);
    });

    // Wooden range side rail posts + fluttering wind pennant flags
    const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 2.2, 8);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
    const flagGeo = new THREE.PlaneGeometry(0.68, 0.28);
    const flagMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, side: THREE.DoubleSide });
    const windFlags: THREE.Mesh[] = [];
    [-1, 1].forEach((side) => {
      [-9.5, -19.5, -29.5].forEach((zPos, idx) => {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(side * 4.4, 1.1, zPos);
        scene.add(post);
        if (idx === 0 || idx === 1) {
          const pennant = new THREE.Mesh(flagGeo, flagMat);
          pennant.position.set(side * 4.4 + 0.34, 2.02, zPos);
          scene.add(pennant);
          windFlags.push(pennant);
        }
      });
    });

    // Distant safety berm + instanced pine treeline (2 draw calls total)
    const berm = new THREE.Mesh(
      new THREE.BoxGeometry(56, 3.2, 4),
      new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.95 })
    );
    berm.position.set(0, 1.4, -40);
    scene.add(berm);

    const trees: { x: number; z: number; scale: number }[] = [];
    for (let i = -24; i <= 24; i += 3.6) {
      trees.push({ x: i + ((i * 7) % 1.4), z: -42 - (Math.abs(i) % 4), scale: 1.0 + (Math.abs(i) % 3) * 0.22 });
    }
    for (let z = -12; z >= -38; z -= 5.5) {
      trees.push({ x: -11 - (Math.abs(z) % 3), z, scale: 0.95 + (Math.abs(z) % 2) * 0.2 });
      trees.push({ x: 11 + (Math.abs(z) % 3), z, scale: 0.95 + (Math.abs(z) % 2) * 0.2 });
    }
    scene.add(createInstancedTrees(trees, 0x14532d));

    // Archery target stand (moves in -Z for 10m / 20m / 30m)
    const targetGroup = createArcheryTargetMesh();
    const targetCenterY = 1.4;
    targetGroup.position.set(0, targetCenterY, -10);
    scene.add(targetGroup);

    // Decorative flanking range targets for Olympic stadium feel
    [-3.4, 3.4].forEach((tx) => {
      const sideTarget = createArcheryTargetMesh();
      sideTarget.position.set(tx, targetCenterY, -24);
      sideTarget.scale.setScalar(0.92);
      scene.add(sideTarget);
    });

    // 3D Bow sight crosshair
    const sight = new THREE.Group();
    const sightRing = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.08, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    const sightDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.016, 12),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    sight.add(sightRing, sightDot);
    scene.add(sight);

    const arrows: FlyingArrow[] = [];

    const clearArrows = () => {
      arrows.forEach((a) => scene.remove(a.mesh));
      arrows.length = 0;
    };
    resetSceneRef.current = clearArrows;

    const shootArrow = (aim: Vec2, power: number) => {
      if (isFinishedRef.current || arrowIndexRef.current >= TOTAL_ARROWS) return;
      const clampedPower = Math.max(0.15, Math.min(1, power));
      const targetZ = -distanceRef.current;

      const arrowMesh = createArrowMesh();
      const origin = new THREE.Vector3(0.05, 1.38, 2.1);
      arrowMesh.position.copy(origin);
      scene.add(arrowMesh);

      // Launch speed 14..46 m/s based on bow draw strength (supports soft & full analog R2 pulls)
      const speed = 14 + clampedPower * 32;
      const distZ = origin.z - targetZ;
      const yawRad = Math.atan2(aim.x * 1.4, distZ * 0.45);
      const pitchRad = Math.atan2(
        (targetCenterY + aim.y * 1.4) - origin.y + 0.35,
        distZ * 0.45
      );

      const vel = new THREE.Vector3(
        speed * Math.cos(pitchRad) * Math.sin(yawRad),
        speed * Math.sin(pitchRad),
        -speed * Math.cos(pitchRad) * Math.cos(yawRad)
      );

      arrows.push({ mesh: arrowMesh, pos: origin.clone(), vel, stuck: false });
      soundEngine.playBowRelease();

      arrowIndexRef.current += 1;
      setArrowIndex(arrowIndexRef.current);
    };

    shootArrowRef.current = shootArrow;

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let prevTime = performance.now();
    const tmpLookTarget = new THREE.Vector3();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.04, (now - prevTime) / 1000);
      prevTime = now;

      // Animate range wind pennant flags to reflect real wind direction & strength
      const wVal = windRef.current;
      const windDir = wVal >= 0 ? 1 : -1;
      const flutter = Math.sin(now * 0.008 * (1 + Math.abs(wVal) * 0.45)) * 0.14;
      for (const pf of windFlags) {
        pf.scale.x = windDir * (0.45 + Math.min(0.85, Math.abs(wVal) * 0.22));
        pf.rotation.y = flutter;
      }

      // Smoothly move target stand to stage distance (-10, -20, -30)
      const desiredZ = -distanceRef.current;
      targetGroup.position.z += (desiredZ - targetGroup.position.z) * 0.1;

      // Update sight in front of target
      sight.visible = calibration.showAimAssist;
      if (calibration.showAimAssist) {
        const sightZ = targetGroup.position.z + 0.4;
        const scale = Math.max(1, distanceRef.current / 10);
        sight.scale.setScalar(scale * (isDrawingRef.current ? 0.72 : 1));
        sight.position.set(
          aimRef.current.x * 1.4,
          targetCenterY + aimRef.current.y * 1.4,
          sightZ
        );
      }

      // Step flying arrows with gravity + wind acceleration
      for (const a of arrows) {
        if (a.stuck) continue;
        a.vel.y -= GRAVITY * dt;
        a.vel.x += windRef.current * 0.48 * dt; // Wind drift!
        a.pos.addScaledVector(a.vel, dt);
        a.mesh.position.copy(a.pos);
        tmpLookTarget.copy(a.pos).add(a.vel);
        a.mesh.lookAt(tmpLookTarget);

        if (a.pos.z <= targetGroup.position.z + 0.05) {
          a.stuck = true;
          a.pos.z = targetGroup.position.z + 0.05;
          a.mesh.position.copy(a.pos);

          const distFromBull = Math.hypot(
            a.pos.x,
            a.pos.y - targetCenterY
          );
          const { pts, label } = scoreArcheryHit(distFromBull);
          scoreRef.current += pts;
          setScore(scoreRef.current);
          onScoreUpdateRef.current?.(scoreRef.current, false);
          soundEngine.playDartHit(pts >= 10 ? 'bullseye' : pts > 0 ? 'single' : 'miss');
          showBanner(pts > 0 ? `${label} (+${pts})` : 'พลาดเป้า!');

          // Change wind slightly for next shot
          setWindMs(randomWind());

          if (arrowIndexRef.current >= TOTAL_ARROWS) {
            window.setTimeout(() => {
              isFinishedRef.current = true;
              setIsFinished(true);
              soundEngine.playGameOver();
              onScoreUpdateRef.current?.(scoreRef.current, true);
            }, 900);
          }
        } else if (a.pos.y <= 0.05) {
          a.stuck = true;
          soundEngine.playDartHit('miss');
          showBanner('สั้นไป! (ดึงสายแรงกว่านี้)');
          setWindMs(randomWind());
          if (arrowIndexRef.current >= TOTAL_ARROWS) {
            window.setTimeout(() => {
              isFinishedRef.current = true;
              setIsFinished(true);
              soundEngine.playGameOver();
              onScoreUpdateRef.current?.(scoreRef.current, true);
            }, 900);
          }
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
  }, [calibration, showBanner]);

  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected) {
        isDrawingRef.current = false;
        setDrawStrength(0);
        return;
      }

      if (inputSource === 'gamepad') {
        setDualHandActive(false);
        const mapped = mapHandToBoardPlane(frame.palmCenter, calibration);
        aimRef.current = { x: mapped.x * 1.4, y: mapped.y * 1.4 };

        const r2 = Math.max(0, Math.min(1, frame.analogTrigger ?? 0));
        const now = frame.timestamp;

        // Once released and fired, ignore remaining spring-back until R2 returns near 0
        if (r2LockedUntilZeroRef.current) {
          if (r2 < 0.05) {
            r2LockedUntilZeroRef.current = false;
            prevR2Ref.current = 0;
            r2HistoryRef.current = [];
          }
          return;
        }

        if (r2 >= 0.08) {
          if (!isDrawingRef.current) {
            isDrawingRef.current = true;
            r2HistoryRef.current = [{ t: now, v: r2 }];
          } else {
            r2HistoryRef.current.push({ t: now, v: r2 });
            while (
              r2HistoryRef.current.length > 1 &&
              now - r2HistoryRef.current[0].t > 90
            ) {
              r2HistoryRef.current.shift();
            }
          }

          // Fast release drop: fire immediately at the pre-release held tension ("ปล่อยแล้วก็คือปล่อย")
          const suddenDrop = prevR2Ref.current - r2 > 0.14;
          if (suddenDrop && drawPowerRef.current >= 0.12) {
            const heldPower = r2HistoryRef.current[0]?.v ?? drawPowerRef.current;
            isDrawingRef.current = false;
            r2LockedUntilZeroRef.current = true;
            drawPowerRef.current = 0;
            setDrawStrength(0);
            shootArrowRef.current?.(aimRef.current, Math.max(0.15, heldPower));
            prevR2Ref.current = r2;
            return;
          }

          drawPowerRef.current = r2;
          setDrawStrength(r2);
        } else if (isDrawingRef.current) {
          // Released below threshold: fire immediately
          const heldPower = r2HistoryRef.current[0]?.v ?? drawPowerRef.current;
          isDrawingRef.current = false;
          r2LockedUntilZeroRef.current = false;
          drawPowerRef.current = 0;
          setDrawStrength(0);
          r2HistoryRef.current = [];
          shootArrowRef.current?.(aimRef.current, Math.max(0.15, heldPower));
        }

        prevR2Ref.current = r2;
        return;
      }

      if (frame.hands.length >= 2) {
        setDualHandActive(true);
        // Dual-Hand Archery: Hand 0 aims bow, Hand 1 pinches & pulls away for draw strength
        const aimHand = frame.hands[0];
        const drawHand = frame.hands[1];
        const mapped = mapHandToBoardPlane(aimHand.palmCenter, calibration);
        aimRef.current = { x: mapped.x * 1.4, y: mapped.y * 1.4 };

        const separation = Math.hypot(
          aimHand.palmCenter.x - drawHand.palmCenter.x,
          aimHand.palmCenter.y - drawHand.palmCenter.y
        );

        if (drawHand.isPinching || drawHand.isFist) {
          isDrawingRef.current = true;
          const p = Math.max(0.2, Math.min(1, (separation - 0.2) / 0.85));
          drawPowerRef.current = p;
          setDrawStrength(p);
        } else if (isDrawingRef.current) {
          isDrawingRef.current = false;
          const power = drawPowerRef.current;
          setDrawStrength(0);
          shootArrowRef.current?.(aimRef.current, power);
        }
      } else {
        setDualHandActive(false);
        // Single-hand fallback: pinch & hold to draw, release to fire
        const mapped = mapHandToBoardPlane(frame.palmCenter, calibration);
        aimRef.current = { x: mapped.x * 1.4, y: mapped.y * 1.4 };
        if (frame.isPinching) {
          if (!isDrawingRef.current) {
            isDrawingRef.current = true;
            drawStartAtRef.current = frame.timestamp;
          }
          const p = Math.min(1, (frame.timestamp - drawStartAtRef.current) / 900);
          drawPowerRef.current = p;
          setDrawStrength(p);
        } else if (isDrawingRef.current) {
          isDrawingRef.current = false;
          const power = drawPowerRef.current;
          setDrawStrength(0);
          shootArrowRef.current?.(aimRef.current, power);
        }
      }
    },
    [calibration, inputSource]
  );

  const absWind = Math.abs(windMs);
  const windLevel: 'calm' | 'light' | 'medium' | 'strong' =
    absWind < 0.35
      ? 'calm'
      : absWind < 1.6
        ? 'light'
        : absWind < 3.0
          ? 'medium'
          : 'strong';

  const handleRestart = () => {
    scoreRef.current = 0;
    arrowIndexRef.current = 0;
    isFinishedRef.current = false;
    setScore(0);
    setArrowIndex(0);
    setDrawStrength(0);
    setWindMs(randomWind());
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

        <div className="sb-board sb-archery">
          <div className="sb-cell sb-cell--score">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val sb-val--lg">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">
              ลูกธนู ({TOTAL_ARROWS - arrowIndex}/{TOTAL_ARROWS})
            </span>
            <div className="sb-pips">
              {Array.from({ length: TOTAL_ARROWS }).map((_, i) => (
                <span
                  key={i}
                  className={`sb-pip ${i < TOTAL_ARROWS - arrowIndex ? 'sb-pip--gold' : ''}`}
                />
              ))}
            </div>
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

      {/* Large white distance readout at top-left */}
      <div className="archery-distance-badge">
        {distanceM} <span>m</span>
      </div>

      {/* Minimal centered Wind HUD: arrow + speed only, spaced below scoreboard */}
      <div className={`archery-wind-card archery-wind-card--${windLevel}`}>
        <div className="archery-wind-arrow">
          {windLevel === 'calm' ? (
            <span className="archery-wind-calm-dot" />
          ) : windMs > 0 ? (
            <ArrowRight size={22} strokeWidth={2.6} />
          ) : (
            <ArrowLeft size={22} strokeWidth={2.6} />
          )}
        </div>
        <strong className="archery-wind-speed">{absWind.toFixed(1)} m/s</strong>
      </div>

      <div className="hud-bottom-left">
        <div className="telemetry-card">
          <div className="telemetry-row">
            <span className="telemetry-label">
              {inputSource === 'gamepad'
                ? 'แรงดึงสายธนู (น้ำหนักปุ่ม R2)'
                : dualHandActive
                  ? 'โหมด 2 มือ: มือหน้าจับคันธนู · มือหลังดึงสาย'
                  : 'แรงดึงสายธนู (Draw Power)'}
            </span>
            <strong className="phase-pill phase-cocked">
              {Math.round(drawStrength * 100)}%
            </strong>
          </div>
          <div className="power-meter-track">
            <div
              className="power-meter-fill"
              style={{ width: `${Math.round(drawStrength * 100)}%` }}
            />
          </div>
        </div>
        <div className="hud-hint">
          {inputSource === 'gamepad'
            ? 'บีบ R2 ค้างเพื่อปรับแรงดึงสาย (บีบเบา = เบา · บีบสุด = แรงเต็ม) แล้วปล่อย R2 เพื่อยิงทันที'
            : 'มือหน้าจับคันธนูเล็งเป้า · มือหลังจีบนิ้วดึงสายแยกออกจากกัน → คลายนิ้วเพื่อยิง! (เล็งเผื่อแรงลมด้วย)'}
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
            <h2>จบการแข่งขันยิงธนู!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              คะแนนเต็ม 100 · เฉลี่ย {(score / TOTAL_ARROWS).toFixed(1)} แต้ม / ลูก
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

function randomWind(): number {
  return Number(((Math.random() - 0.5) * 7.6).toFixed(1));
}

function scoreArcheryHit(dist: number): { pts: number; label: string } {
  if (dist <= 0.16) return { pts: 10, label: 'GOLD X-RING!' };
  if (dist <= 0.32) return { pts: 8, label: 'RED 8' };
  if (dist <= 0.48) return { pts: 6, label: 'BLUE 6' };
  if (dist <= 0.64) return { pts: 4, label: 'BLACK 4' };
  if (dist <= 0.8) return { pts: 2, label: 'WHITE 2' };
  return { pts: 0, label: 'MISS' };
}

function createArcheryTargetMesh(): THREE.Group {
  const g = new THREE.Group();
  const rings = [
    { r: 0.8, color: 0xf8fafc, z: 0.01 },
    { r: 0.64, color: 0x0f172a, z: 0.015 },
    { r: 0.48, color: 0x2563eb, z: 0.02 },
    { r: 0.32, color: 0xdc2626, z: 0.025 },
    { r: 0.16, color: 0xfacc15, z: 0.03 },
  ];
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.84, 0.84, 0.12, 32),
    new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 })
  );
  base.rotation.x = Math.PI / 2;
  base.position.z = -0.06;
  g.add(base);

  rings.forEach(({ r, color, z }) => {
    const circle = new THREE.Mesh(
      new THREE.CircleGeometry(r, 32),
      new THREE.MeshBasicMaterial({ color })
    );
    circle.position.z = z;
    g.add(circle);
  });

  // Wooden tripod legs
  const legMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.85 });
  [-0.55, 0.55].forEach((lx) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.8, 8), legMat);
    leg.position.set(lx, -0.75, -0.1);
    leg.rotation.z = lx > 0 ? 0.25 : -0.25;
    g.add(leg);
  });

  return g;
}

function createArrowMesh(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.85, 8),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.4 })
  );
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.022, 0.09, 8),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9 })
  );
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.46;
  g.add(tip);

  const fletch = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.015, 0.14),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e })
  );
  fletch.position.z = -0.36;
  g.add(fletch);

  return g;
}
