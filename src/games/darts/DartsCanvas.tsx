import React, { useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { BOARD_VISUAL_RADIUS_M, getWorldGeometry } from '../../core/calibration';
import {
  evaluateDartboardHit,
  sampleLaunchArc,
  stepProjectile,
} from '../../core/physics';
import {
  createMarqueeBulbs,
  createOptimizedRenderer,
  disposeScene,
} from '../../core/sceneHelpers';
import {
  CalibrationConfig,
  DartHitResult,
  DartsMode,
  ThrowEvent,
  Vec2,
  Vec3,
} from '../../types';

export interface DartsCanvasHandle {
  launchDart: (throwEvent: ThrowEvent) => void;
  updateAim: (
    aim: Vec2,
    isHolding: boolean,
    chargePower: number,
    previewOrigin?: Vec3,
    previewVelocity?: Vec3
  ) => void;
  resetArena: () => void;
}

interface DartsCanvasProps {
  mode: DartsMode;
  calibration: CalibrationConfig;
  allowMouseInput: boolean;
  isGameActive: boolean;
  onClassicHit: (result: DartHitResult) => void;
  onBalloonPop: (points: number, isGolden: boolean) => void;
  onBalloonMiss: () => void;
  onMouseThrow: (aim: Vec2, flickVx: number, flickVy: number, holdMs: number) => void;
}

interface FlyingDart {
  mesh: THREE.Group;
  trailLine: THREE.Line;
  trailPoints: THREE.Vector3[];
  pos: Vec3;
  vel: Vec3;
  stuck: boolean;
  fadeTimer: number;
}

interface BalloonEntity {
  id: number;
  group: THREE.Group;
  baseX: number;
  baseY: number;
  radius: number;
  phase: number;
  speed: number;
  color: number;
  isGolden: boolean;
  alive: boolean;
}

interface ConfettiParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

const SECTOR_NUMBERS = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
];

const BALLOON_COLORS = [0xf43f5e, 0x38bdf8, 0xa855f7, 0x22c55e, 0xf97316, 0xec4899];

export const DartsCanvas = React.forwardRef<DartsCanvasHandle, DartsCanvasProps>(
  (
    {
      mode,
      calibration,
      allowMouseInput,
      isGameActive,
      onClassicHit,
      onBalloonPop,
      onBalloonMiss,
      onMouseThrow,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);

    const callbacksRef = useRef({
      onClassicHit,
      onBalloonPop,
      onBalloonMiss,
      onMouseThrow,
    });
    callbacksRef.current = {
      onClassicHit,
      onBalloonPop,
      onBalloonMiss,
      onMouseThrow,
    };

    const stateRef = useRef({
      mode,
      isGameActive,
      allowMouseInput,
      aim: { x: 0, y: 0 },
      isHolding: false,
      chargePower: 0,
      previewOrigin: null as Vec3 | null,
      previewVelocity: null as Vec3 | null,
      mouseDownAt: 0,
      mouseHistory: [] as { x: number; y: number; t: number }[],
    });
    stateRef.current.mode = mode;
    stateRef.current.isGameActive = isGameActive;
    stateRef.current.allowMouseInput = allowMouseInput;

    const sceneApiRef = useRef<{
      launchDart: (e: ThrowEvent) => void;
      resetArena: () => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      launchDart(throwEvent: ThrowEvent) {
        sceneApiRef.current?.launchDart(throwEvent);
      },
      updateAim(
        aim: Vec2,
        isHolding: boolean,
        chargePower: number,
        previewOrigin?: Vec3,
        previewVelocity?: Vec3
      ) {
        stateRef.current.aim = aim;
        stateRef.current.isHolding = isHolding;
        stateRef.current.chargePower = chargePower;
        stateRef.current.previewOrigin = previewOrigin ?? null;
        stateRef.current.previewVelocity = previewVelocity ?? null;
      },
      resetArena() {
        sceneApiRef.current?.resetArena();
      },
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const geo = getWorldGeometry(calibration);

      // Scene & Renderer
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0b1124);
      scene.fog = new THREE.Fog(0x0b1124, 3.8, 9.5);

      const camera = new THREE.PerspectiveCamera(
        46,
        container.clientWidth / container.clientHeight,
        0.1,
        25
      );
      camera.position.set(0, 0.04, Math.max(1.85, Math.min(2.75, geo.throwDistanceM * 1.1)));
      camera.lookAt(0, 0, 0);

      const renderer = createOptimizedRenderer(container, { shadows: true });

      // Lights
      const ambient = new THREE.AmbientLight(0xdbeafe, 0.8);
      scene.add(ambient);

      const spot = new THREE.SpotLight(0xfff7ed, 28, 12, Math.PI / 3.2, 0.45, 1.4);
      spot.position.set(0, 1.6, 2.2);
      spot.castShadow = true;
      scene.add(spot);

      const rimBlue = new THREE.PointLight(0x38bdf8, 5, 8);
      rimBlue.position.set(-1.8, 0.5, 1.2);
      scene.add(rimBlue);

      const rimPink = new THREE.PointLight(0xfb7185, 5, 8);
      rimPink.position.set(1.8, -0.4, 1.2);
      scene.add(rimPink);

      // Carnival Backboard Wall + Rich Pub/Arcade Surround
      const wallGeo = new THREE.PlaneGeometry(5.5, 3.4);
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0x162038,
        roughness: 0.85,
        metalness: 0.08,
      });
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.position.set(0, 0, -0.06);
      wall.receiveShadow = true;
      scene.add(wall);

      if (mode === 'classic10') {
        // Pub wood cabinet backing + overhead spotlight bar
        const cabinet = new THREE.Mesh(
          new THREE.BoxGeometry(1.42, 1.42, 0.03),
          new THREE.MeshStandardMaterial({ color: 0x2c1a10, roughness: 0.82 })
        );
        cabinet.position.set(0, 0, -0.045);
        scene.add(cabinet);

        const lightHood = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.045, 0.14),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5, roughness: 0.4 })
        );
        lightHood.position.set(0, 0.78, 0.08);
        scene.add(lightHood);
        const lightTube = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 0.018, 0.04),
          new THREE.MeshBasicMaterial({ color: 0xfef3c7 })
        );
        lightTube.position.set(0, 0.755, 0.09);
        scene.add(lightTube);
      } else {
        // Carnival marquee header + glowing warm bulbs around balloon board
        const bulbPts: [number, number, number][] = [];
        for (let x = -0.85; x <= 0.86; x += 0.17) {
          bulbPts.push([x, 0.62, 0.02]);
          bulbPts.push([x, -0.62, 0.02]);
        }
        for (let y = -0.45; y <= 0.46; y += 0.22) {
          bulbPts.push([-0.9, y, 0.02]);
          bulbPts.push([0.9, y, 0.02]);
        }
        scene.add(createMarqueeBulbs(bulbPts, 0.018, 0xfef08a));
      }

      // Decorative carnival frame border
      const boardOuterRadiusM = BOARD_VISUAL_RADIUS_M + 0.065;
      const frameRing = new THREE.Mesh(
        new THREE.TorusGeometry(boardOuterRadiusM + 0.015, 0.024, 16, 64),
        new THREE.MeshStandardMaterial({
          color: mode === 'classic10' ? 0x334155 : 0xf43f5e,
          metalness: 0.5,
          roughness: 0.35,
          emissive: mode === 'classic10' ? 0x0f172a : 0x4c0519,
        })
      );
      frameRing.position.z = -0.005;
      scene.add(frameRing);

      // Dartboard (Classic mode shows full dartboard; Balloon mode shows carnival cork wall)
      const boardGroup = new THREE.Group();
      scene.add(boardGroup);

      if (mode === 'classic10') {
        // Dark cylinder body for 3D depth
        const boardBody = new THREE.Mesh(
          new THREE.CylinderGeometry(boardOuterRadiusM, boardOuterRadiusM, 0.045, 64),
          new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.75 })
        );
        boardBody.rotation.x = Math.PI / 2;
        boardBody.position.z = -0.023;
        boardBody.receiveShadow = true;
        boardGroup.add(boardBody);

        // Front face using CircleGeometry so UV (+Y top = 20, +X right = 6) aligns 1:1 with scoring math
        const boardTex = createDartboardTexture(BOARD_VISUAL_RADIUS_M / boardOuterRadiusM);
        const boardFace = new THREE.Mesh(
          new THREE.CircleGeometry(boardOuterRadiusM, 64),
          new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.65 })
        );
        boardFace.position.z = 0.0005;
        boardFace.receiveShadow = true;
        boardGroup.add(boardFace);
      } else {
        // Carnival cork panel for Balloon Pop
        const corkMesh = new THREE.Mesh(
          new THREE.BoxGeometry(1.75, 1.18, 0.04),
          new THREE.MeshStandardMaterial({
            color: 0x3b2416,
            roughness: 0.9,
          })
        );
        corkMesh.position.z = -0.03;
        boardGroup.add(corkMesh);

        // Carnival neon border
        const borderEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.78, 1.21, 0.045));
        const borderLines = new THREE.LineSegments(
          borderEdges,
          new THREE.LineBasicMaterial({ color: 0xfacc15 })
        );
        borderLines.position.z = -0.02;
        boardGroup.add(borderLines);
      }

      // 3D Aim Crosshair
      const crosshairGroup = new THREE.Group();
      const outerRingMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
      });
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(0.038, 0.052, 32),
        outerRingMat
      );
      const centerDot = new THREE.Mesh(
        new THREE.CircleGeometry(0.009, 16),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      crosshairGroup.add(outerRing);
      crosshairGroup.add(centerDot);
      crosshairGroup.position.z = 0.035;
      scene.add(crosshairGroup);

      // Subtle short launch-angle arc preview (visible while holding/cocked)
      const previewArcMat = new THREE.LineDashedMaterial({
        color: 0xfacc15,
        dashSize: 0.04,
        gapSize: 0.03,
        transparent: true,
        opacity: 0.55,
      });
      const previewArcGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 1.5),
        new THREE.Vector3(0, 0, 1.0),
      ]);
      const previewArcLine = new THREE.Line(previewArcGeo, previewArcMat);
      previewArcLine.visible = false;
      scene.add(previewArcLine);

      // Entities storage
      const darts: FlyingDart[] = [];
      const balloons: BalloonEntity[] = [];
      const particles: ConfettiParticle[] = [];
      let nextBalloonId = 1;

      const spawnBalloon = (slotIndex?: number) => {
        const isGolden = Math.random() < 0.18;
        const color = isGolden
          ? 0xfacc15
          : BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)];
        const radius = isGolden ? 0.085 : 0.105;

        const g = new THREE.Group();
        // Smooth teardrop latex balloon profile via LatheGeometry
        const r = radius;
        const pts: THREE.Vector2[] = [
          new THREE.Vector2(0.001, -r * 1.18),
          new THREE.Vector2(r * 0.14, -r * 1.14),
          new THREE.Vector2(r * 0.08, -r * 1.04),
          new THREE.Vector2(r * 0.36, -r * 0.84),
          new THREE.Vector2(r * 0.68, -r * 0.48),
          new THREE.Vector2(r * 0.92, -r * 0.02),
          new THREE.Vector2(r * 0.96, r * 0.38),
          new THREE.Vector2(r * 0.80, r * 0.78),
          new THREE.Vector2(r * 0.46, r * 1.02),
          new THREE.Vector2(0.001, r * 1.10),
        ];

        const latexMat = new THREE.MeshPhysicalMaterial({
          color,
          roughness: isGolden ? 0.12 : 0.16,
          metalness: isGolden ? 0.72 : 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.08,
          reflectivity: 0.9,
          emissive: isGolden ? 0x713f12 : 0x000000,
          emissiveIntensity: isGolden ? 0.35 : 0,
        });

        const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), latexMat);
        body.castShadow = true;
        g.add(body);

        // Soft glossy highlight patch on upper-left of the balloon
        const shine = new THREE.Mesh(
          new THREE.SphereGeometry(r * 0.24, 12, 10),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: isGolden ? 0.42 : 0.28,
          })
        );
        shine.scale.set(0.55, 1.3, 0.35);
        shine.position.set(-r * 0.36, r * 0.42, r * 0.72);
        shine.rotation.z = 0.35;
        g.add(shine);

        // Thin dangling carnival string
        const stringLine = new THREE.Mesh(
          new THREE.CylinderGeometry(0.0025, 0.0025, r * 1.25, 6),
          new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.6 })
        );
        stringLine.position.y = -r * 1.8;
        g.add(stringLine);

        // Spread positions cleanly so balloons don't stack on top of each other
        const cols = 4;
        const rows = 2;
        let bx = (Math.random() - 0.5) * 1.35;
        let by = (Math.random() - 0.5) * 0.82;
        if (slotIndex !== undefined) {
          const col = slotIndex % cols;
          const row = Math.floor(slotIndex / cols) % rows;
          bx = -0.54 + col * 0.36 + (Math.random() - 0.5) * 0.12;
          by = 0.24 - row * 0.48 + (Math.random() - 0.5) * 0.12;
        }

        g.position.set(bx, by, 0.09);
        scene.add(g);

        balloons.push({
          id: nextBalloonId++,
          group: g,
          baseX: bx,
          baseY: by,
          radius,
          phase: Math.random() * Math.PI * 2,
          speed: (isGolden ? 2.4 : 1.15) + Math.random() * 0.7,
          color,
          isGolden,
          alive: true,
        });
      };

      const spawnConfetti = (pos: THREE.Vector3, color: number) => {
        for (let i = 0; i < 16; i++) {
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.018, 0.018, 0.018),
            new THREE.MeshBasicMaterial({ color })
          );
          mesh.position.copy(pos);
          scene.add(mesh);
          const angle = Math.random() * Math.PI * 2;
          const speed = 1.0 + Math.random() * 2.2;
          particles.push({
            mesh,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed + 0.8,
            vz: 0.4 + Math.random() * 1.2,
            life: 0.55 + Math.random() * 0.35,
          });
        }
      };

      const clearAllDarts = () => {
        darts.forEach((d) => {
          scene.remove(d.mesh);
          scene.remove(d.trailLine);
          d.trailLine.geometry.dispose();
        });
        darts.length = 0;
      };

      const resetBalloons = () => {
        balloons.forEach((b) => scene.remove(b.group));
        balloons.length = 0;
        if (mode === 'balloon') {
          for (let i = 0; i < 8; i++) {
            spawnBalloon(i);
          }
        }
      };

      resetBalloons();

      const launchDart = (throwEvent: ThrowEvent) => {
        const dartMesh = createDartMesh();
        dartMesh.position.set(
          throwEvent.origin.x,
          throwEvent.origin.y,
          throwEvent.origin.z
        );
        scene.add(dartMesh);

        const startPt = new THREE.Vector3(
          throwEvent.origin.x,
          throwEvent.origin.y,
          throwEvent.origin.z
        );
        const trailGeo = new THREE.BufferGeometry().setFromPoints([startPt]);
        const trailMat = new THREE.LineBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.72,
        });
        const trailLine = new THREE.Line(trailGeo, trailMat);
        scene.add(trailLine);

        darts.push({
          mesh: dartMesh,
          trailLine,
          trailPoints: [startPt],
          pos: { ...throwEvent.origin },
          vel: { ...throwEvent.velocity },
          stuck: false,
          fadeTimer: 1.6,
        });
      };

      sceneApiRef.current = {
        launchDart,
        resetArena() {
          clearAllDarts();
          resetBalloons();
        },
      };

      // Mouse fallback listeners
      const getMouseBoardCoords = (ev: MouseEvent): Vec2 => {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const hit = new THREE.Vector3();
        raycaster.ray.intersectPlane(plane, hit);
        return { x: hit.x, y: hit.y };
      };

      const onPointerMove = (ev: MouseEvent) => {
        if (!stateRef.current.allowMouseInput) return;
        const pt = getMouseBoardCoords(ev);
        stateRef.current.aim = pt;
        const now = performance.now();
        stateRef.current.mouseHistory.push({ x: pt.x, y: pt.y, t: now });
        while (
          stateRef.current.mouseHistory.length > 2 &&
          now - stateRef.current.mouseHistory[0].t > 140
        ) {
          stateRef.current.mouseHistory.shift();
        }
      };

      const onPointerDown = (ev: MouseEvent) => {
        if (!stateRef.current.allowMouseInput || !stateRef.current.isGameActive) return;
        const pt = getMouseBoardCoords(ev);
        stateRef.current.aim = pt;
        stateRef.current.isHolding = true;
        stateRef.current.mouseDownAt = performance.now();
        stateRef.current.mouseHistory = [{ x: pt.x, y: pt.y, t: performance.now() }];
      };

      const onPointerUp = (ev: MouseEvent) => {
        if (!stateRef.current.allowMouseInput || !stateRef.current.isGameActive) return;
        if (!stateRef.current.isHolding) return;
        stateRef.current.isHolding = false;
        const holdMs = performance.now() - stateRef.current.mouseDownAt;
        const aimPt = getMouseBoardCoords(ev);

        // Compute mouse flick velocity (m/s on board plane)
        let flickVx = 0;
        let flickVy = 0;
        const hist = stateRef.current.mouseHistory;
        if (hist.length >= 2) {
          const oldest = hist[0];
          const newest = hist[hist.length - 1];
          const dtSec = Math.max(0.03, (newest.t - oldest.t) / 1000);
          flickVx = (newest.x - oldest.x) / dtSec;
          flickVy = (newest.y - oldest.y) / dtSec;
        }
        callbacksRef.current.onMouseThrow(aimPt, flickVx, flickVy, holdMs);
      };

      renderer.domElement.addEventListener('mousemove', onPointerMove);
      renderer.domElement.addEventListener('mousedown', onPointerDown);
      window.addEventListener('mouseup', onPointerUp);

      // Resize handling
      const handleResize = () => {
        if (!container) return;
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
      };
      window.addEventListener('resize', handleResize);

      // Main animation loop
      let rafId = 0;
      let prevTime = performance.now();

      const animate = (now: number) => {
        rafId = requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - prevTime) / 1000);
        prevTime = now;
        const elapsedSec = now / 1000;

        // Update crosshair & short launch-angle arc preview (respecting showAimAssist setting)
        const { aim, isHolding, previewOrigin, previewVelocity } = stateRef.current;
        crosshairGroup.visible = calibration.showAimAssist;
        if (calibration.showAimAssist) {
          crosshairGroup.position.x += (aim.x - crosshairGroup.position.x) * 0.35;
          crosshairGroup.position.y += (aim.y - crosshairGroup.position.y) * 0.35;
          const targetScale = isHolding ? 0.68 : 1.0;
          crosshairGroup.scale.lerp(
            new THREE.Vector3(targetScale, targetScale, 1),
            0.25
          );
          outerRingMat.color.setHex(isHolding ? 0xfacc15 : 0x38bdf8);
        }

        if (calibration.showAimAssist && isHolding && previewOrigin && previewVelocity) {
          const arcPts = sampleLaunchArc(previewOrigin, previewVelocity, 10, 0.011).map(
            (p) => new THREE.Vector3(p.x, p.y, p.z)
          );
          previewArcLine.geometry.dispose();
          previewArcLine.geometry = new THREE.BufferGeometry().setFromPoints(arcPts);
          previewArcLine.computeLineDistances();
          previewArcLine.visible = true;
        } else {
          previewArcLine.visible = false;
        }

        // Animate balloons
        for (const b of balloons) {
          if (!b.alive) continue;
          b.group.position.x =
            b.baseX + Math.sin(elapsedSec * b.speed + b.phase) * (b.isGolden ? 0.14 : 0.06);
          b.group.position.y =
            b.baseY + Math.cos(elapsedSec * b.speed * 0.9 + b.phase) * 0.05;
        }

        // Update flying darts using real gravity (9.81 m/s^2) + air drag integration
        for (const d of darts) {
          if (d.stuck) {
            if (d.fadeTimer > 0) {
              d.fadeTimer -= dt;
              const mat = d.trailLine.material as THREE.LineBasicMaterial;
              mat.opacity = Math.max(0, (d.fadeTimer / 1.6) * 0.65);
              if (d.fadeTimer <= 0) {
                d.trailLine.visible = false;
              }
            }
            continue;
          }

          // Sub-step integration for high accuracy even on frame dips
          const subSteps = 3;
          const subDt = dt / subSteps;
          let hitOccurred = false;

          for (let s = 0; s < subSteps; s++) {
            const prevPos = d.pos;
            const stepped = stepProjectile(d.pos, d.vel, subDt);
            d.pos = stepped.pos;
            d.vel = stepped.vel;

            // Check balloon hit in balloon mode
            if (stateRef.current.mode === 'balloon' && d.pos.z <= 0.16 && d.pos.z >= -0.05) {
              let poppedAny = false;
              for (let i = balloons.length - 1; i >= 0; i--) {
                const b = balloons[i];
                if (!b.alive) continue;
                const dist = Math.hypot(
                  d.pos.x - b.group.position.x,
                  d.pos.y - b.group.position.y
                );
                if (dist <= b.radius + 0.045) {
                  b.alive = false;
                  poppedAny = true;
                  spawnConfetti(b.group.position.clone(), b.color);
                  scene.remove(b.group);
                  balloons.splice(i, 1);
                  callbacksRef.current.onBalloonPop(b.isGolden ? 30 : 10, b.isGolden);
                  window.setTimeout(() => {
                    if (stateRef.current.isGameActive) {
                      spawnBalloon();
                    }
                  }, 450);
                  break;
                }
              }
              if (poppedAny) {
                d.stuck = true;
                hitOccurred = true;
                scene.remove(d.mesh);
                break;
              }
            }

            // Impact with board plane z = 0 (interpolated exact crossing)
            if (d.pos.z <= 0) {
              const span = prevPos.z - d.pos.z;
              const frac = span > 1e-6 ? prevPos.z / span : 0;
              const impactX = prevPos.x + (d.pos.x - prevPos.x) * frac;
              const impactY = prevPos.y + (d.pos.y - prevPos.y) * frac;

              d.pos = { x: impactX, y: impactY, z: 0.005 };
              d.stuck = true;
              hitOccurred = true;

              if (stateRef.current.mode === 'classic10') {
                const hitResult = evaluateDartboardHit({ x: impactX, y: impactY });
                callbacksRef.current.onClassicHit(hitResult);
              } else {
                callbacksRef.current.onBalloonMiss();
                window.setTimeout(() => {
                  scene.remove(d.mesh);
                }, 900);
              }
              break;
            }

            // Dropped to floor before reaching the board (throw too weak/low)
            if (d.pos.y < -1.45) {
              d.stuck = true;
              hitOccurred = true;
              scene.remove(d.mesh);
              if (stateRef.current.mode === 'classic10') {
                callbacksRef.current.onClassicHit({
                  points: 0,
                  label: 'SHORT! (แรงไม่พอ)',
                  ring: 'miss',
                  hitPoint: { x: d.pos.x, y: d.pos.y },
                });
              } else {
                callbacksRef.current.onBalloonMiss();
              }
              break;
            }
          }

          d.mesh.position.set(d.pos.x, d.pos.y, d.pos.z);

          // Orient dart nose along instantaneous velocity tangent (shows realistic gravity dip!)
          const lookTarget = new THREE.Vector3(
            d.pos.x + d.vel.x,
            d.pos.y + d.vel.y,
            d.pos.z + d.vel.z
          );
          d.mesh.lookAt(lookTarget);

          // Append to glowing flight trail
          d.trailPoints.push(new THREE.Vector3(d.pos.x, d.pos.y, d.pos.z));
          if (d.trailPoints.length > 28) d.trailPoints.shift();
          d.trailLine.geometry.dispose();
          d.trailLine.geometry = new THREE.BufferGeometry().setFromPoints(d.trailPoints);

          if (hitOccurred) {
            d.fadeTimer = 1.4;
          }
        }

        // Update confetti particles
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.life -= dt;
          if (p.life <= 0) {
            scene.remove(p.mesh);
            particles.splice(i, 1);
            continue;
          }
          p.vy -= 5.5 * dt;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          p.mesh.rotation.x += 8 * dt;
          p.mesh.rotation.y += 6 * dt;
        }

        renderer.render(scene, camera);
      };

      rafId = requestAnimationFrame(animate);

      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('mouseup', onPointerUp);
        renderer.domElement.removeEventListener('mousemove', onPointerMove);
        renderer.domElement.removeEventListener('mousedown', onPointerDown);
        disposeScene(scene, renderer);
        sceneApiRef.current = null;
      };
    }, [mode, calibration]);

    return <div ref={containerRef} className="arena-canvas-host" />;
  }
);

DartsCanvas.displayName = 'DartsCanvas';

/** Builds a crisp 3D dart (tip + barrel + flights) pointing along +Z so lookAt aims tip forward */
function createDartMesh(): THREE.Group {
  const group = new THREE.Group();

  // Steel tip
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.005, 0.036, 10),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.2 })
  );
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.018;
  group.add(tip);

  // Brass barrel
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.007, 0.075, 12),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.75, roughness: 0.28 })
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = -0.036;
  group.add(barrel);

  // Shaft
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0045, 0.0045, 0.06, 10),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 })
  );
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.095;
  group.add(shaft);

  // Cross flights
  const flightMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    roughness: 0.4,
  });
  const flight1 = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.055), flightMat);
  flight1.rotation.y = Math.PI / 2;
  flight1.position.z = -0.135;
  group.add(flight1);

  const flight2 = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.055), flightMat);
  flight2.rotation.x = Math.PI / 2;
  flight2.position.z = -0.135;
  group.add(flight2);

  return group;
}

/** Procedurally draws a crisp 1024x1024 authentic dartboard texture aligned 1:1 with CircleGeometry */
function createDartboardTexture(scoringRadiusRatio: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const fullR = size / 2;
  const maxR = fullR * scoringRadiusRatio;

  // Outer black number ring
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, size, size);

  const rDoubleOut = maxR * 0.96;
  const rDoubleIn = maxR * 0.87;
  const rTripleOut = maxR * 0.65;
  const rTripleIn = maxR * 0.56;
  const rOuterBull = maxR * 0.165;
  const rInnerBull = maxR * 0.075;

  const drawWedge = (
    startDeg: number,
    endDeg: number,
    rIn: number,
    rOut: number,
    color: string
  ) => {
    const a1 = ((startDeg - 90) * Math.PI) / 180;
    const a2 = ((endDeg - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(cx, cy, rOut, a1, a2);
    ctx.arc(cx, cy, rIn, a2, a1, true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };

  for (let i = 0; i < 20; i++) {
    const startDeg = i * 18 - 9;
    const endDeg = startDeg + 18;
    const isEven = i % 2 === 0;
    const singleColor = isEven ? '#111827' : '#f8f3e3';
    const ringColor = isEven ? '#dc2626' : '#16a34a';

    // Outer single
    drawWedge(startDeg, endDeg, rTripleOut, rDoubleIn, singleColor);
    // Inner single
    drawWedge(startDeg, endDeg, rOuterBull, rTripleIn, singleColor);
    // Double ring
    drawWedge(startDeg, endDeg, rDoubleIn, rDoubleOut, ringColor);
    // Triple ring
    drawWedge(startDeg, endDeg, rTripleIn, rTripleOut, ringColor);
  }

  // Outer Bull
  ctx.beginPath();
  ctx.arc(cx, cy, rOuterBull, 0, Math.PI * 2);
  ctx.fillStyle = '#16a34a';
  ctx.fill();

  // Inner Bullseye
  ctx.beginPath();
  ctx.arc(cx, cy, rInnerBull, 0, Math.PI * 2);
  ctx.fillStyle = '#dc2626';
  ctx.fill();

  // Spider wires
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.lineWidth = 3;
  [rDoubleOut, rDoubleIn, rTripleOut, rTripleIn, rOuterBull, rInnerBull].forEach(
    (r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  );
  for (let i = 0; i < 20; i++) {
    const a = (((i * 18 - 9) - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rOuterBull, cy + Math.sin(a) * rOuterBull);
    ctx.lineTo(cx + Math.cos(a) * rDoubleOut, cy + Math.sin(a) * rDoubleOut);
    ctx.stroke();
  }

  // Sector numbers centered inside the black outer rim
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const numR = (rDoubleOut + fullR) * 0.5;
  for (let i = 0; i < 20; i++) {
    const a = ((i * 18 - 90) * Math.PI) / 180;
    ctx.fillText(
      String(SECTOR_NUMBERS[i]),
      cx + Math.cos(a) * numR,
      cy + Math.sin(a) * numR
    );
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
