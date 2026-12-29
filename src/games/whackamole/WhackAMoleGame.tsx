import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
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
  Vec2,
} from '../../types';

interface WhackAMoleGameProps {
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

type MoleKind = 'normal' | 'golden' | 'bomb';

interface MoleSlot {
  index: number;
  x: number;
  z: number;
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  noseMat: THREE.MeshBasicMaterial;
  crown: THREE.Mesh;
  kind: MoleKind;
  state: 'down' | 'up' | 'whacked';
  timer: number;
  popY: number;
}

const ROUND_SECONDS = 60;
const GRID_SPACING = 0.62;

export const WhackAMoleGame: React.FC<WhackAMoleGameProps> = ({
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [score, setScore] = useState(0);
  const [whacked, setWhacked] = useState(0);
  const [combo, setCombo] = useState(0);
  const [timeLeft, setTimeLeft] = useState(ROUND_SECONDS);
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const timeLeftRef = useRef(ROUND_SECONDS);
  const isFinishedRef = useRef(false);
  const aimRef = useRef<Vec2>({ x: 0, y: 0 });
  const prevTriggerRef = useRef(false);
  const prevHandYRef = useRef(0);
  const lastWhackAtRef = useRef(0);
  const whackAtRef = useRef<((aim: Vec2) => void) | null>(null);
  const resetBoardRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 900);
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
          soundEngine.playGameOver();
          onScoreUpdateRef.current?.(scoreRef.current, true);
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isFinished]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x131629);
    scene.fog = new THREE.Fog(0x131629, 4.5, 12);

    const camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / container.clientHeight,
      0.1,
      25
    );
    camera.position.set(0, 2.35, 2.35);
    camera.lookAt(0, -0.05, -0.15);

    const renderer = createOptimizedRenderer(container, { shadows: true });

    scene.add(new THREE.HemisphereLight(0xfef3c7, 0x1e293b, 0.95));
    const spot = new THREE.SpotLight(0xfff7ed, 32, 12, Math.PI / 2.5, 0.45);
    spot.position.set(0.4, 3.8, 1.5);
    spot.castShadow = true;
    scene.add(spot);

    // Carnival Whack-a-Mole cabinet & green meadow top
    const cabinetBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.9, 2.25),
      new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.72 })
    );
    cabinetBase.position.set(0, -0.5, 0);
    scene.add(cabinetBase);

    const boardTop = new THREE.Mesh(
      new THREE.BoxGeometry(2.26, 0.1, 2.16),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 })
    );
    boardTop.position.set(0, 0, 0);
    boardTop.receiveShadow = true;
    scene.add(boardTop);

    // Carnival marquee backdrop behind cabinet + warm glowing bulbs
    const backPanel = new THREE.Mesh(
      new THREE.BoxGeometry(2.45, 1.35, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.78 })
    );
    backPanel.position.set(0, 0.65, -1.16);
    scene.add(backPanel);

    const bulbPts: [number, number, number][] = [];
    for (let x = -1.1; x <= 1.11; x += 0.22) {
      bulbPts.push([x, 1.24, -1.08]);
    }
    scene.add(createMarqueeBulbs(bulbPts, 0.025, 0xfef08a));

    // Build 3x3 holes + 9 animated moles
    const holeGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20);
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x090a0f });
    const rimGeo = new THREE.TorusGeometry(0.21, 0.025, 8, 24);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });

    const moleGeo = new THREE.CapsuleGeometry(0.14, 0.16, 8, 14);
    const eyeGeo = new THREE.SphereGeometry(0.022, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x090a0f });
    const noseGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const crownGeo = new THREE.ConeGeometry(0.075, 0.09, 6);
    const crownMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    const slots: MoleSlot[] = [];
    let idx = 0;
    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        const x = col * GRID_SPACING;
        const z = row * GRID_SPACING;

        const hole = new THREE.Mesh(holeGeo, holeMat);
        hole.position.set(x, 0.048, z);
        scene.add(hole);

        const rim = new THREE.Mesh(rimGeo, rimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(x, 0.056, z);
        scene.add(rim);

        const grp = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.6 });
        const body = new THREE.Mesh(moleGeo, bodyMat);
        const lEye = new THREE.Mesh(eyeGeo, eyeMat);
        lEye.position.set(-0.05, 0.09, 0.125);
        const rEye = new THREE.Mesh(eyeGeo, eyeMat);
        rEye.position.set(0.05, 0.09, 0.125);
        const noseMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
        const nose = new THREE.Mesh(noseGeo, noseMat);
        nose.position.set(0, 0.04, 0.145);
        const crown = new THREE.Mesh(crownGeo, crownMat);
        crown.position.set(0, 0.25, 0);
        crown.visible = false;

        grp.add(body, lEye, rEye, nose, crown);
        grp.position.set(x, -0.24, z);
        scene.add(grp);

        slots.push({
          index: idx++,
          x,
          z,
          group: grp,
          bodyMat,
          noseMat,
          crown,
          kind: 'normal',
          state: 'down',
          timer: 0,
          popY: -0.24,
        });
      }
    }

    // 3D Wooden Mallet cursor
    const malletPivot = new THREE.Group();
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.028, 0.52, 8),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.55 })
    );
    handle.rotation.x = Math.PI / 2.2;
    handle.position.set(0, 0.18, 0.26);
    const head = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.26, 14),
      new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.4 })
    );
    head.rotation.z = Math.PI / 2;
    head.position.set(0, 0.2, 0);
    malletPivot.add(handle, head);
    malletPivot.position.set(0, 0.32, 0);
    scene.add(malletPivot);

    // Highlight ring under mallet
    const aimRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.26, 24),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide })
    );
    aimRing.rotation.x = -Math.PI / 2;
    aimRing.position.set(0, 0.062, 0);
    scene.add(aimRing);

    let malletSwing = 0;
    let spawnCooldown = 0.65;

    const popRandomMole = () => {
      const hidden = slots.filter((s) => s.state === 'down');
      if (hidden.length === 0) return;
      const slot = hidden[Math.floor(Math.random() * hidden.length)];
      const roll = Math.random();
      const kind: MoleKind = roll < 0.14 ? 'bomb' : roll < 0.3 ? 'golden' : 'normal';
      slot.kind = kind;
      slot.state = 'up';
      const speedFactor = 1 + (ROUND_SECONDS - timeLeftRef.current) / 60; // speeds up over round!
      slot.timer = Math.max(0.75, (kind === 'golden' ? 1.15 : 1.55) / speedFactor);

      slot.bodyMat.color.setHex(
        kind === 'bomb' ? 0x18181b : kind === 'golden' ? 0xeab308 : 0x92400e
      );
      slot.noseMat.color.setHex(kind === 'bomb' ? 0xef4444 : 0xfb7185);
      slot.crown.visible = kind === 'golden';
    };

    whackAtRef.current = (aim: Vec2) => {
      if (isFinishedRef.current) return;
      malletSwing = 1.0;

      const wx = Math.max(-0.95, Math.min(0.95, aim.x * 0.92));
      const wz = Math.max(-0.95, Math.min(0.95, -aim.y * 0.92));

      let hitSlot: MoleSlot | null = null;
      let bestDist = 0.42;
      for (const s of slots) {
        if (s.state !== 'up') continue;
        const d = Math.hypot(wx - s.x, wz - s.z);
        if (d < bestDist) {
          bestDist = d;
          hitSlot = s;
        }
      }

      if (hitSlot) {
        hitSlot.state = 'whacked';
        hitSlot.timer = 0.22;
        if (hitSlot.kind === 'bomb') {
          comboRef.current = 0;
          setCombo(0);
          scoreRef.current = Math.max(0, scoreRef.current - 40);
          setScore(scoreRef.current);
          soundEngine.playExplosion();
          showBanner('ตุ่นระเบิด! -40');
        } else {
          comboRef.current += 1;
          setCombo(comboRef.current);
          setWhacked((w) => w + 1);
          const base = hitSlot.kind === 'golden' ? 60 : 20;
          const pts = base + Math.min(30, (comboRef.current - 1) * 5);
          scoreRef.current += pts;
          setScore(scoreRef.current);
          onScoreUpdateRef.current?.(scoreRef.current, false);
          soundEngine.playGolfHit(hitSlot.kind === 'golden' ? 1.0 : 0.7);
          showBanner(
            hitSlot.kind === 'golden'
              ? `ตุ่นทองคำ! +${pts}`
              : comboRef.current >= 3
                ? `คอมโบ x${comboRef.current}! +${pts}`
                : `โป๊ก! +${pts}`
          );
        }
      } else {
        soundEngine.playThrow();
      }
    };

    resetBoardRef.current = () => {
      for (const s of slots) {
        s.state = 'down';
        s.popY = -0.24;
        s.group.position.y = -0.24;
      }
      spawnCooldown = 0.5;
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

      const wx = Math.max(-0.95, Math.min(0.95, aimRef.current.x * 0.92));
      const wz = Math.max(-0.95, Math.min(0.95, -aim.yClamp(aimRef.current.y) * 0.92));
      malletPivot.position.x += (wx - malletPivot.position.x) * 0.35;
      malletPivot.position.z += (wz - malletPivot.position.z) * 0.35;
      aimRing.position.x = malletPivot.position.x;
      aimRing.position.z = malletPivot.position.z;

      if (malletSwing > 0) {
        malletSwing = Math.max(0, malletSwing - dt * 7.5);
        const slam = Math.sin(malletSwing * Math.PI);
        malletPivot.rotation.x = -slam * 1.15;
        malletPivot.position.y = 0.32 - slam * 0.16;
      } else {
        malletPivot.rotation.x = 0;
        malletPivot.position.y = 0.32;
      }

      if (!isFinishedRef.current) {
        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          popRandomMole();
          const elapsedFrac = (ROUND_SECONDS - timeLeftRef.current) / ROUND_SECONDS;
          spawnCooldown = Math.max(0.32, 0.78 - elapsedFrac * 0.38);
        }

        for (const s of slots) {
          if (s.state === 'up') {
            s.popY += (0.17 - s.popY) * Math.min(1, dt * 16);
            s.timer -= dt;
            if (s.timer <= 0) {
              s.state = 'down';
              if (s.kind !== 'bomb') {
                comboRef.current = 0;
                setCombo(0);
              }
            }
          } else if (s.state === 'whacked') {
            s.popY += (-0.24 - s.popY) * Math.min(1, dt * 24);
            s.timer -= dt;
            if (s.timer <= 0) s.state = 'down';
          } else {
            s.popY += (-0.24 - s.popY) * Math.min(1, dt * 14);
          }
          s.group.position.y = s.popY;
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

  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected || isFinishedRef.current) return;
      const now = frame.timestamp;
      const mapped = mapHandToBoardPlane(frame.palmCenter, calibration);
      aimRef.current = mapped;

      const pressed = Boolean(
        frame.isTriggerPulled ||
          frame.isPinching ||
          frame.isFist ||
          (frame.analogTrigger ?? 0) > 0.35
      );
      // Downward wrist whack motion also triggers bonk!
      const downwardFlick = prevHandYRef.current - frame.palmCenter.y > 0.14;
      prevHandYRef.current = frame.palmCenter.y;

      if (
        ((pressed && !prevTriggerRef.current) || downwardFlick) &&
        now - lastWhackAtRef.current > 180
      ) {
        lastWhackAtRef.current = now;
        whackAtRef.current?.(mapped);
      }
      prevTriggerRef.current = pressed;
    },
    [calibration]
  );

  const handleRestart = () => {
    scoreRef.current = 0;
    comboRef.current = 0;
    timeLeftRef.current = ROUND_SECONDS;
    isFinishedRef.current = false;
    setScore(0);
    setWhacked(0);
    setCombo(0);
    setTimeLeft(ROUND_SECONDS);
    setIsFinished(false);
    setBanner(null);
    resetBoardRef.current?.();
  };

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-mole">
          <div className="sb-tag">ทุบตุ่น</div>
          <div className="sb-cell">
            <span className="sb-label">เวลา</span>
            <strong className={`sb-val ${timeLeft <= 10 ? 'balloon-time-urgent' : ''}`}>
              {timeLeft} วิ
            </strong>
          </div>
          <div className="sb-cell sb-cell--score">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ทุบได้</span>
            <strong className="sb-val">{whacked}</strong>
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
          {inputSource === 'gamepad'
            ? 'เล็งค้อนด้วย Gyro แล้วกด R2 (หรือตวัดลง) เพื่อทุบตุ่น · ระวังตุ่นดำระเบิด!'
            : 'ขยับมือเล็งหลุมแล้วตบลงหรือจีบนิ้วเพื่อทุบตุ่น · ตุ่นทองได้แต้มคูณ!'}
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
            <h2>หมดเวลาทุบตุ่น!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">ทุบตัวตุ่นไปทั้งหมด {whacked} ตัว</p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleRestart}>
                ทุบอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const aim = {
  yClamp: (y: number) => Math.max(-1, Math.min(1, y)),
};
