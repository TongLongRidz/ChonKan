import React, { useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { getWorldGeometry } from '../../core/calibration';
import { sampleLaunchArc } from '../../core/physics';
import {
  createMarqueeBulbs,
  createOptimizedRenderer,
  disposeScene,
} from '../../core/sceneHelpers';
import {
  BallMode,
  CalibrationConfig,
  ThrowEvent,
  Vec2,
  Vec3,
} from '../../types';

export interface BallCanvasHandle {
  launchBall: (throwEvent: ThrowEvent) => void;
  updateAim: (
    aim: Vec2,
    isHolding: boolean,
    previewOrigin?: Vec3,
    previewVelocity?: Vec3
  ) => void;
  resetStage: (stageNumber: number) => void;
}

interface BallCanvasProps {
  mode: BallMode;
  stage: number;
  calibration: CalibrationConfig;
  allowMouseInput: boolean;
  isGameActive: boolean;
  onCanKnocked: (
    knockedCount: number,
    totalCans: number,
    points: number,
    isExplosive: boolean
  ) => void;
  onTileFlipped: (tileIndex: number) => void;
  onMouseThrow: (
    aim: Vec2,
    flickVx: number,
    flickVy: number,
    holdMs: number
  ) => void;
}

interface DynamicBall {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  trailLine: THREE.Line;
  trailPoints: THREE.Vector3[];
  age: number;
}

interface CanEntity {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  isExplosive: boolean;
  exploded: boolean;
  knocked: boolean;
}

interface GridTileEntity {
  index: number; // 0..8
  pivot: THREE.Group;
  colliderHandle: number | null;
  center: THREE.Vector3;
  flipped: boolean;
  flipProgress: number; // 0..1
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

const SHELF_TOP_Y = -0.36;
const CAN_RADIUS = 0.056;
const CAN_HEIGHT = 0.165;
const BALL_RADIUS = 0.068;

let rapierInitPromise: Promise<void> | null = null;
function ensureRapier(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

export const BallCanvas = React.forwardRef<BallCanvasHandle, BallCanvasProps>(
  (
    {
      mode,
      stage,
      calibration,
      allowMouseInput,
      isGameActive,
      onCanKnocked,
      onTileFlipped,
      onMouseThrow,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);

    const callbacksRef = useRef({
      onCanKnocked,
      onTileFlipped,
      onMouseThrow,
    });
    callbacksRef.current = { onCanKnocked, onTileFlipped, onMouseThrow };

    const stateRef = useRef({
      mode,
      stage,
      isGameActive,
      allowMouseInput,
      showAimAssist: calibration.showAimAssist,
      aim: { x: 0, y: 0 },
      isHolding: false,
      previewOrigin: null as Vec3 | null,
      previewVelocity: null as Vec3 | null,
      mouseDownAt: 0,
      mouseHistory: [] as { x: number; y: number; t: number }[],
    });
    stateRef.current.mode = mode;
    stateRef.current.stage = stage;
    stateRef.current.isGameActive = isGameActive;
    stateRef.current.allowMouseInput = allowMouseInput;
    stateRef.current.showAimAssist = calibration.showAimAssist;

    const apiRef = useRef<{
      launchBall: (e: ThrowEvent) => void;
      resetStage: (stageNum: number) => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      launchBall(throwEvent: ThrowEvent) {
        apiRef.current?.launchBall(throwEvent);
      },
      updateAim(
        aim: Vec2,
        isHolding: boolean,
        previewOrigin?: Vec3,
        previewVelocity?: Vec3
      ) {
        stateRef.current.aim = aim;
        stateRef.current.isHolding = isHolding;
        stateRef.current.previewOrigin = previewOrigin ?? null;
        stateRef.current.previewVelocity = previewVelocity ?? null;
      },
      resetStage(stageNum: number) {
        apiRef.current?.resetStage(stageNum);
      },
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let disposed = false;
      let rafId = 0;

      const geo = getWorldGeometry(calibration);

      // Three.js Scene
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0c1226);
      scene.fog = new THREE.Fog(0x0c1226, 4.5, 11);

      const camera = new THREE.PerspectiveCamera(
        mode === 'grid3x3' ? 32 : 48,
        container.clientWidth / container.clientHeight,
        0.1,
        30
      );
      if (mode === 'grid3x3') {
        // Straight-on level camera with narrow FOV so the 3x3 board sits flat & parallel to the screen
        camera.position.set(0, 0.04, 3.6);
        camera.lookAt(0, 0.04, 0);
      } else {
        camera.position.set(
          0,
          0.16,
          Math.max(2.3, Math.min(3.1, geo.throwDistanceM * 1.25))
        );
        camera.lookAt(0, -0.02, 0);
      }

      const renderer = createOptimizedRenderer(container, { shadows: true });

      // Lighting
      scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));

      const spot = new THREE.SpotLight(0xfff7ed, 34, 14, Math.PI / 2.8, 0.45, 1.3);
      spot.position.set(0.3, 2.2, 2.6);
      spot.castShadow = true;
      scene.add(spot);

      const warmLeft = new THREE.PointLight(0xf97316, 6, 9);
      warmLeft.position.set(-2.0, 0.6, 1.4);
      scene.add(warmLeft);

      const coolRight = new THREE.PointLight(0x38bdf8, 6, 9);
      coolRight.position.set(2.0, 0.6, 1.4);
      scene.add(coolRight);

      // Carnival Booth Back Wall, Side Pillars, Striped Canopy & Floor
      const wall = new THREE.Mesh(
        new THREE.PlaneGeometry(7, 4.2),
        new THREE.MeshStandardMaterial({ color: 0x17213a, roughness: 0.88 })
      );
      wall.position.set(0, 0.4, -0.55);
      wall.receiveShadow = true;
      scene.add(wall);

      // Wooden booth side posts + carnival marquee awning at top
      const postMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.78 });
      [-1.35, 1.35].forEach((px) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.5, 0.16), postMat);
        post.position.set(px, 0.02, -0.18);
        scene.add(post);
      });
      if (mode === 'cans') {
        for (let i = 0; i < 9; i++) {
          const stripe = new THREE.Mesh(
            new THREE.BoxGeometry(0.32, 0.22, 0.14),
            new THREE.MeshStandardMaterial({
              color: i % 2 === 0 ? 0xe11d48 : 0xfef3c7,
              roughness: 0.65,
            })
          );
          stripe.position.set(-1.28 + i * 0.32, 1.06, -0.12);
          scene.add(stripe);
        }
        const bulbPts: [number, number, number][] = [];
        for (let x = -1.2; x <= 1.21; x += 0.3) {
          bulbPts.push([x, 0.92, -0.04]);
        }
        scene.add(createMarqueeBulbs(bulbPts, 0.024, 0xfef08a));
      }

      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(9, 7),
        new THREE.MeshStandardMaterial({ color: 0x090e1c, roughness: 0.9 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -1.25;
      floor.receiveShadow = true;
      scene.add(floor);

      // 3D Aim Crosshair
      const crosshairGroup = new THREE.Group();
      const outerRingMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
      });
      crosshairGroup.add(
        new THREE.Mesh(new THREE.RingGeometry(0.045, 0.06, 32), outerRingMat)
      );
      crosshairGroup.add(
        new THREE.Mesh(
          new THREE.CircleGeometry(0.01, 16),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        )
      );
      crosshairGroup.position.z = 0.22;
      scene.add(crosshairGroup);

      // Short launch arc preview
      const previewArcMat = new THREE.LineDashedMaterial({
        color: 0xfacc15,
        dashSize: 0.045,
        gapSize: 0.03,
        transparent: true,
        opacity: 0.55,
      });
      const previewArcLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 2),
          new THREE.Vector3(0, 0, 1.5),
        ]),
        previewArcMat
      );
      previewArcLine.visible = false;
      scene.add(previewArcLine);

      // Visual static props for each mode
      if (mode === 'cans') {
        const tableMesh = new THREE.Mesh(
          new THREE.BoxGeometry(1.35, 0.08, 0.52),
          new THREE.MeshStandardMaterial({ color: 0x7c3f1d, roughness: 0.72 })
        );
        tableMesh.position.set(0, SHELF_TOP_Y - 0.04, 0);
        tableMesh.receiveShadow = true;
        tableMesh.castShadow = true;
        scene.add(tableMesh);

        // Carnival striped skirt below table
        const skirt = new THREE.Mesh(
          new THREE.BoxGeometry(1.26, 0.85, 0.44),
          new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.8 })
        );
        skirt.position.set(0, SHELF_TOP_Y - 0.5, 0);
        scene.add(skirt);
      } else {
        // 3x3 Frame surround
        const frameOuter = new THREE.Mesh(
          new THREE.BoxGeometry(1.14, 1.14, 0.08),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.2 })
        );
        frameOuter.position.set(0, 0.06, -0.07);
        scene.add(frameOuter);

        const frameGlow = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(1.16, 1.16, 0.09)),
          new THREE.LineBasicMaterial({ color: 0x38bdf8 })
        );
        frameGlow.position.set(0, 0.06, -0.06);
        scene.add(frameGlow);
      }

      // Dynamic entities
      const balls: DynamicBall[] = [];
      const cans: CanEntity[] = [];
      const tiles: GridTileEntity[] = [];
      const particles: Particle[] = [];

      let world: RAPIER.World | null = null;
      let knockedCount = 0;

      const spawnBurst = (pos: THREE.Vector3, color: number, count = 18, force = 2.5) => {
        for (let i = 0; i < count; i++) {
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.024, 0.024, 0.024),
            new THREE.MeshBasicMaterial({ color })
          );
          mesh.position.copy(pos);
          scene.add(mesh);
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.random() * Math.PI;
          const spd = force * (0.45 + Math.random() * 0.9);
          particles.push({
            mesh,
            vx: Math.sin(phi) * Math.cos(theta) * spd,
            vy: Math.abs(Math.cos(phi)) * spd + 0.8,
            vz: Math.sin(phi) * Math.sin(theta) * spd,
            life: 0.55 + Math.random() * 0.4,
          });
        }
      };

      const clearBalls = () => {
        if (!world) return;
        for (const b of balls) {
          scene.remove(b.mesh);
          scene.remove(b.trailLine);
          b.trailLine.geometry.dispose();
          world.removeRigidBody(b.body);
        }
        balls.length = 0;
      };

      const clearCans = () => {
        if (!world) return;
        for (const c of cans) {
          scene.remove(c.mesh);
          world.removeRigidBody(c.body);
        }
        cans.length = 0;
        knockedCount = 0;
      };

      const clearTiles = () => {
        if (!world) return;
        for (const t of tiles) {
          scene.remove(t.pivot);
          if (t.colliderHandle !== null) {
            const col = world.getCollider(t.colliderHandle);
            if (col) world.removeCollider(col, false);
          }
        }
        tiles.length = 0;
      };

      const buildCanStage = (stageNum: number) => {
        if (!world) return;
        clearCans();
        clearBalls();

        // Stage 1: 6 cans (3-2-1), Stage 2: 10 cans (4-3-2-1), Stage 3+: 10 cans with TNT explosives
        const baseCount = stageNum === 1 ? 3 : 4;
        const hasExplosives = stageNum >= 3;
        const spacingX = CAN_RADIUS * 2.18;

        for (let row = 0; row < baseCount; row++) {
          const countInRow = baseCount - row;
          const y = SHELF_TOP_Y + CAN_HEIGHT * 0.5 + row * (CAN_HEIGHT + 0.002);
          const startX = -((countInRow - 1) * spacingX) / 2;

          for (let col = 0; col < countInRow; col++) {
            const x = startX + col * spacingX;
            const isExplosive =
              hasExplosives &&
              ((row === 1 && col === 1) || (row === 0 && (col === 1 || col === 2)));

            const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
              .setTranslation(x, y, 0)
              .setLinearDamping(0.25)
              .setAngularDamping(0.35);
            const body = world.createRigidBody(bodyDesc);
            const colliderDesc = RAPIER.ColliderDesc.cylinder(
              CAN_HEIGHT * 0.5,
              CAN_RADIUS
            )
              .setDensity(1.0)
              .setFriction(0.65)
              .setRestitution(0.22);
            world.createCollider(colliderDesc, body);

            const canGroup = createCanMesh(isExplosive, row + col);
            canGroup.position.set(x, y, 0);
            scene.add(canGroup);

            cans.push({
              mesh: canGroup,
              body,
              isExplosive,
              exploded: false,
              knocked: false,
            });
          }
        }
      };

      const buildGrid3x3 = () => {
        if (!world) return;
        clearTiles();
        clearBalls();

        const spacing = 0.34;
        for (let idx = 0; idx < 9; idx++) {
          const row = Math.floor(idx / 3);
          const col = idx % 3;
          const x = (col - 1) * spacing;
          const y = 0.06 + (1 - row) * spacing;

          const pivot = new THREE.Group();
          // Pivot along top edge so panel flips backward cleanly like a carnival hinged tile
          pivot.position.set(x, y + 0.145, 0);

          const tileTex = createNumberTileTexture(idx + 1);
          const panel = new THREE.Mesh(
            new THREE.BoxGeometry(0.29, 0.29, 0.036),
            [
              new THREE.MeshStandardMaterial({ color: 0x334155 }),
              new THREE.MeshStandardMaterial({ color: 0x334155 }),
              new THREE.MeshStandardMaterial({ color: 0x334155 }),
              new THREE.MeshStandardMaterial({ color: 0x334155 }),
              new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.45 }),
              new THREE.MeshStandardMaterial({ color: 0x0f172a }),
            ]
          );
          panel.position.y = -0.145;
          pivot.add(panel);
          scene.add(pivot);

          const colDesc = RAPIER.ColliderDesc.cuboid(0.145, 0.145, 0.025)
            .setTranslation(x, y, 0)
            .setRestitution(0.5);
          const collider = world.createCollider(colDesc);

          tiles.push({
            index: idx,
            pivot,
            colliderHandle: collider.handle,
            center: new THREE.Vector3(x, y, 0),
            flipped: false,
            flipProgress: 0,
          });
        }
      };

      const triggerExplosion = (epicenter: THREE.Vector3) => {
        if (!world) return;
        spawnBurst(epicenter, 0xf97316, 28, 4.2);
        spawnBurst(epicenter, 0xfacc15, 16, 3.2);

        // Apply radial blast impulse to nearby cans
        for (const c of cans) {
          const t = c.body.translation();
          const dx = t.x - epicenter.x;
          const dy = t.y - epicenter.y;
          const dz = t.z - epicenter.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 0.75 && dist > 0.01) {
            const strength = (1 - dist / 0.75) * 0.42;
            c.body.applyImpulse(
              {
                x: (dx / dist) * strength,
                y: (dy / dist + 0.65) * strength,
                z: (dz / dist - 0.4) * strength,
              },
              true
            );
          }
        }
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

      const handleResize = () => {
        if (!container) return;
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
      };
      window.addEventListener('resize', handleResize);

      // Initialize Rapier WASM & start loop
      void ensureRapier().then(() => {
        if (disposed) return;

        world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

        // Floor & back wall colliders
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(5, 0.1, 4).setTranslation(0, -1.35, 0)
        );
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(4, 3, 0.1).setTranslation(0, 0.4, -0.62)
        );

        if (mode === 'cans') {
          // Table shelf collider
          world.createCollider(
            RAPIER.ColliderDesc.cuboid(0.675, 0.04, 0.26)
              .setTranslation(0, SHELF_TOP_Y - 0.04, 0)
              .setFriction(0.7)
          );
          buildCanStage(stage);
        } else {
          buildGrid3x3();
        }

        apiRef.current = {
          launchBall(throwEvent: ThrowEvent) {
            if (!world) return;
            const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
              .setTranslation(
                throwEvent.origin.x,
                throwEvent.origin.y,
                throwEvent.origin.z
              )
              .setLinvel(
                throwEvent.velocity.x,
                throwEvent.velocity.y,
                throwEvent.velocity.z
              )
              .setCcdEnabled(true);
            const body = world.createRigidBody(bodyDesc);
            world.createCollider(
              RAPIER.ColliderDesc.ball(BALL_RADIUS)
                .setDensity(2.4)
                .setRestitution(0.42)
                .setFriction(0.5),
              body
            );

            // Carnival stitched red/white baseball mesh
            const mesh = new THREE.Mesh(
              new THREE.SphereGeometry(BALL_RADIUS, 20, 16),
              new THREE.MeshStandardMaterial({
                color: 0xf8fafc,
                roughness: 0.35,
                metalness: 0.05,
              })
            );
            mesh.castShadow = true;
            mesh.position.set(
              throwEvent.origin.x,
              throwEvent.origin.y,
              throwEvent.origin.z
            );
            scene.add(mesh);

            const startPt = mesh.position.clone();
            const trailLine = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([startPt]),
              new THREE.LineBasicMaterial({
                color: 0xfacc15,
                transparent: true,
                opacity: 0.65,
              })
            );
            scene.add(trailLine);

            balls.push({
              mesh,
              body,
              trailLine,
              trailPoints: [startPt],
              age: 0,
            });
          },
          resetStage(stageNum: number) {
            if (mode === 'cans') {
              buildCanStage(stageNum);
            } else {
              buildGrid3x3();
            }
          },
        };

        let prevTime = performance.now();

        const animate = (now: number) => {
          if (disposed || !world) return;
          rafId = requestAnimationFrame(animate);

          const dt = Math.min(0.033, (now - prevTime) / 1000);
          prevTime = now;

          // Step Rapier 3D world
          world.timestep = dt > 0 ? dt : 1 / 60;
          world.step();

          // Update crosshair & arc preview
          const { aim, isHolding, showAimAssist, previewOrigin, previewVelocity } =
            stateRef.current;
          crosshairGroup.visible = showAimAssist;
          if (showAimAssist) {
            crosshairGroup.position.x += (aim.x - crosshairGroup.position.x) * 0.35;
            crosshairGroup.position.y += (aim.y - crosshairGroup.position.y) * 0.35;
            const s = isHolding ? 0.7 : 1.0;
            crosshairGroup.scale.lerp(new THREE.Vector3(s, s, 1), 0.25);
            outerRingMat.color.setHex(isHolding ? 0xfacc15 : 0x38bdf8);
          }

          if (showAimAssist && isHolding && previewOrigin && previewVelocity) {
            const pts = sampleLaunchArc(previewOrigin, previewVelocity, 10, 0.012).map(
              (p) => new THREE.Vector3(p.x, p.y, p.z)
            );
            previewArcLine.geometry.dispose();
            previewArcLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
            previewArcLine.computeLineDistances();
            previewArcLine.visible = true;
          } else {
            previewArcLine.visible = false;
          }

          // Sync balls & check collisions for 3x3 tiles / TNT cans
          for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];
            b.age += dt;
            const t = b.body.translation();
            const r = b.body.rotation();
            b.mesh.position.set(t.x, t.y, t.z);
            b.mesh.quaternion.set(r.x, r.y, r.z, r.w);

            if (b.age < 1.1) {
              b.trailPoints.push(new THREE.Vector3(t.x, t.y, t.z));
              if (b.trailPoints.length > 22) b.trailPoints.shift();
              b.trailLine.geometry.dispose();
              b.trailLine.geometry = new THREE.BufferGeometry().setFromPoints(
                b.trailPoints
              );
            } else {
              b.trailLine.visible = false;
            }

            // Check 3x3 tile hits when ball nears z = 0
            if (mode === 'grid3x3' && Math.abs(t.z) < 0.14) {
              for (const tile of tiles) {
                if (tile.flipped) continue;
                const dx = Math.abs(t.x - tile.center.x);
                const dy = Math.abs(t.y - tile.center.y);
                if (dx < 0.175 && dy < 0.175) {
                  tile.flipped = true;
                  if (tile.colliderHandle !== null) {
                    const col = world.getCollider(tile.colliderHandle);
                    if (col) world.removeCollider(col, false);
                    tile.colliderHandle = null;
                  }
                  spawnBurst(tile.center, 0x38bdf8, 16, 2.4);
                  callbacksRef.current.onTileFlipped(tile.index);
                }
              }
            }

            // Clean up old balls after 4.5s
            if (b.age > 4.5 || t.y < -3) {
              scene.remove(b.mesh);
              scene.remove(b.trailLine);
              b.trailLine.geometry.dispose();
              world.removeRigidBody(b.body);
              balls.splice(i, 1);
            }
          }

          // Sync cans & check knocked-off / explosive triggers
          if (mode === 'cans') {
            for (const c of cans) {
              const t = c.body.translation();
              const r = c.body.rotation();
              const lv = c.body.linvel();
              c.mesh.position.set(t.x, t.y, t.z);
              c.mesh.quaternion.set(r.x, r.y, r.z, r.w);

              // Trigger TNT explosion if hit hard
              const speed = Math.hypot(lv.x, lv.y, lv.z);
              if (c.isExplosive && !c.exploded && speed > 1.25) {
                c.exploded = true;
                triggerExplosion(new THREE.Vector3(t.x, t.y, t.z));
              }

              // Count can knocked down once it falls off shelf
              if (!c.knocked && (t.y < SHELF_TOP_Y - 0.14 || Math.abs(t.z) > 0.45)) {
                c.knocked = true;
                knockedCount += 1;
                callbacksRef.current.onCanKnocked(
                  knockedCount,
                  cans.length,
                  c.isExplosive ? 50 : 25,
                  c.isExplosive
                );
              }
            }
          }

          // Animate flipped 3x3 tiles
          if (mode === 'grid3x3') {
            for (const tile of tiles) {
              if (tile.flipped && tile.flipProgress < 1) {
                tile.flipProgress = Math.min(1, tile.flipProgress + dt * 6.5);
                tile.pivot.rotation.x = -tile.flipProgress * (Math.PI * 0.52);
              }
            }
          }

          // Update particles
          for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life -= dt;
            if (p.life <= 0) {
              scene.remove(p.mesh);
              particles.splice(i, 1);
              continue;
            }
            p.vy -= 6.5 * dt;
            p.mesh.position.x += p.vx * dt;
            p.mesh.position.y += p.vy * dt;
            p.mesh.position.z += p.vz * dt;
            p.mesh.rotation.x += 7 * dt;
            p.mesh.rotation.y += 5 * dt;
          }

          renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(animate);
      });

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('mouseup', onPointerUp);
        renderer.domElement.removeEventListener('mousemove', onPointerMove);
        renderer.domElement.removeEventListener('mousedown', onPointerDown);
        disposeScene(scene, renderer);
        apiRef.current = null;
        if (world) {
          world.free();
          world = null;
        }
      };
    }, [mode, stage, calibration]);

    return <div ref={containerRef} className="arena-canvas-host" />;
  }
);

BallCanvas.displayName = 'BallCanvas';

function createCanMesh(isExplosive: boolean, colorSeed: number): THREE.Group {
  const g = new THREE.Group();
  const palette = [0x38bdf8, 0xf43f5e, 0x22c55e, 0xa855f7, 0xf59e0b];
  const color = isExplosive ? 0xef4444 : palette[colorSeed % palette.length];

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS, CAN_HEIGHT, 20),
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.55,
      roughness: 0.28,
      emissive: isExplosive ? 0x7f1d1d : 0x000000,
    })
  );
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Silver metallic top & bottom rims
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.2,
  });
  const topRim = new THREE.Mesh(
    new THREE.CylinderGeometry(CAN_RADIUS * 1.02, CAN_RADIUS * 1.02, 0.012, 20),
    rimMat
  );
  topRim.position.y = CAN_HEIGHT * 0.48;
  g.add(topRim);

  const stripe = new THREE.Mesh(
    new THREE.CylinderGeometry(
      CAN_RADIUS * 1.015,
      CAN_RADIUS * 1.015,
      0.036,
      20
    ),
    new THREE.MeshStandardMaterial({
      color: isExplosive ? 0xfacc15 : 0xf8fafc,
      roughness: 0.4,
    })
  );
  g.add(stripe);

  return g;
}

function createNumberTileTexture(num: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#1e3a8a');
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 126px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), size / 2, size / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
