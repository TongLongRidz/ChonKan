import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, RotateCcw, Settings, Volume2, VolumeX } from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import { CountdownOverlay } from '../../components/CountdownOverlay';
import { createOptimizedRenderer, disposeScene } from '../../core/sceneHelpers';
import { soundEngine } from '../../core/sound';
import {
  CalibrationConfig,
  HandFrame,
  InputSourceType,
  PlayableGameView,
  RacketMode,
} from '../../types';

interface RacketSportsGameProps {
  mode: RacketMode;
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

type MatchType = 'ai' | 'pvp';

const SPORT_SPEC = {
  tennis: {
    title: 'Tennis',
    courtW: 7.5,
    courtL: 15,
    netH: 0.95,
    courtColor: 0x1d4ed8,
    ballColor: 0xd9f99d,
    ballR: 0.14,
    gravity: 9.81,
    drag: 0.12,
    bounce: 0.76,
    allowBounce: true,
    playerZ: 6.4,
    aiZ: -6.4,
    shotSpeed: 13.5,
    shotLoft: 5.2,
  },
  pingpong: {
    title: 'Ping Pong',
    courtW: 2.2,
    courtL: 3.8,
    netH: 0.22,
    courtColor: 0x0f766e,
    ballColor: 0xffffff,
    ballR: 0.06,
    gravity: 9.81,
    drag: 0.08,
    bounce: 0.85,
    allowBounce: true,
    playerZ: 1.85,
    aiZ: -1.85,
    shotSpeed: 5.8,
    shotLoft: 2.3,
  },
  badminton: {
    title: 'Badminton',
    courtW: 5.8,
    courtL: 12.5,
    netH: 1.55,
    courtColor: 0x15803d,
    ballColor: 0xffffff,
    ballR: 0.11,
    gravity: 8.6,
    drag: 1.45,
    bounce: 0,
    allowBounce: false,
    playerZ: 5.2,
    aiZ: -5.2,
    shotSpeed: 17.5,
    shotLoft: 9.2,
  },
};

const WIN_POINTS = 5;

export const RacketSportsGame: React.FC<RacketSportsGameProps> = ({
  mode,
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const spec = SPORT_SPEC[mode];

  const [matchType, setMatchType] = useState<MatchType | null>(null);
  const [countdownDone, setCountdownDone] = useState(false);
  const [p1Pts, setP1Pts] = useState(0);
  const [p2Pts, setP2Pts] = useState(0);
  const [rally, setRally] = useState(0);
  const [serverSide, setServerSide] = useState<'p1' | 'p2'>('p1');
  const [waitingServe, setWaitingServe] = useState(true);
  const [stanceLabel, setStanceLabel] = useState<'Forehand' | 'Backhand'>('Forehand');
  const [banner, setBanner] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());

  const matchTypeRef = useRef<MatchType>('ai');
  if (matchType) matchTypeRef.current = matchType;

  const p1PtsRef = useRef(0);
  const p2PtsRef = useRef(0);
  const rallyRef = useRef(0);
  const serverRef = useRef<'p1' | 'p2'>('p1');
  const waitingServeRef = useRef(true);
  const isFinishedRef = useRef(false);

  const p1HandRef = useRef({ x: 0, y: 0.5, pitch: 0, roll: 0 });
  const p2HandRef = useRef({ x: 0, y: 0.5, pitch: 0, roll: 0 });
  const p1StanceRef = useRef<'forehand' | 'backhand'>('forehand');
  const p2StanceRef = useRef<'forehand' | 'backhand'>('forehand');
  const p1SwingAnimRef = useRef(0);
  const p1SwingStrengthRef = useRef(0.7);
  const p1SwingStrokeRef = useRef<'forehand' | 'backhand'>('forehand');
  const p2SwingAnimRef = useRef(0);
  const p2SwingStrengthRef = useRef(0.7);
  const p2SwingStrokeRef = useRef<'forehand' | 'backhand'>('forehand');
  const lastP1SwingAtRef = useRef(0);
  const lastP2SwingAtRef = useRef(0);
  const p1HistRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const p2HistRef = useRef<{ x: number; y: number; t: number }[]>([]);
  const triggerP1SwingRef = useRef<
    ((aimVx: number, power: number, stroke: 'forehand' | 'backhand') => void) | null
  >(null);
  const triggerP2SwingRef = useRef<
    ((aimVx: number, power: number, stroke: 'forehand' | 'backhand') => void) | null
  >(null);
  const resetMatchRef = useRef<(() => void) | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const onScoreUpdateRef = useRef(onScoreUpdate);
  onScoreUpdateRef.current = onScoreUpdate;

  const showBanner = useCallback((text: string) => {
    setBanner(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 1200);
  }, []);

  useEffect(() => {
    if (!matchType) return;
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111827);
    scene.fog = new THREE.Fog(0x111827, spec.courtL * 0.9, spec.courtL * 2.5);

    const camera = new THREE.PerspectiveCamera(
      48,
      container.clientWidth / container.clientHeight,
      0.1,
      80
    );
    camera.position.set(
      0,
      mode === 'pingpong' ? 1.98 : 3.2,
      spec.playerZ + (mode === 'pingpong' ? 2.85 : 3.6)
    );
    camera.lookAt(
      0,
      mode === 'pingpong' ? 0.22 : spec.netH * 0.6,
      mode === 'pingpong' ? -0.35 : 0
    );

    const renderer = createOptimizedRenderer(container);

    scene.add(new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.75);
    sun.position.set(4, 12, 6);
    scene.add(sun);

    // Surrounding stadium / indoor hall floor
    const arenaFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.courtW * 4.5, spec.courtL * 3.2),
      new THREE.MeshStandardMaterial({
        color: mode === 'pingpong' ? 0x181c28 : 0x0f172a,
        roughness: 0.82,
      })
    );
    arenaFloor.rotation.x = -Math.PI / 2;
    arenaFloor.position.set(0, mode === 'pingpong' ? -0.78 : -0.16, 0);
    scene.add(arenaFloor);

    // Table legs for Ping Pong, or perimeter stadium barriers & stands for Tennis / Badminton
    if (mode === 'pingpong') {
      const legMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.35 });
      const legGeo = new THREE.BoxGeometry(0.08, 0.72, 0.08);
      [
        [-spec.courtW * 0.42, -spec.courtL * 0.38],
        [spec.courtW * 0.42, -spec.courtL * 0.38],
        [-spec.courtW * 0.42, spec.courtL * 0.38],
        [spec.courtW * 0.42, spec.courtL * 0.38],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(lx, -0.44, lz);
        scene.add(leg);
      });
    }

    // Court-side perimeter barrier boards + tiered arena stands behind opponent
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const accentMat = new THREE.MeshBasicMaterial({
      color: mode === 'tennis' ? 0x3b82f6 : mode === 'pingpong' ? 0xe11d48 : 0x22c55e,
    });
    const backWallZ = -spec.courtL * 0.85;
    const backBarrier = new THREE.Mesh(
      new THREE.BoxGeometry(spec.courtW * 2.4, mode === 'pingpong' ? 0.9 : 1.15, 0.16),
      barrierMat
    );
    backBarrier.position.set(0, mode === 'pingpong' ? -0.32 : 0.42, backWallZ);
    scene.add(backBarrier);

    const backStripe = new THREE.Mesh(
      new THREE.BoxGeometry(spec.courtW * 2.38, 0.1, 0.18),
      accentMat
    );
    backStripe.position.set(0, mode === 'pingpong' ? 0.12 : 0.95, backWallZ);
    scene.add(backStripe);

    // Overhead arena light bars
    const overheadMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    [-spec.courtW * 0.5, spec.courtW * 0.5].forEach((lx) => {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.08, spec.courtL * 0.7),
        overheadMat
      );
      bar.position.set(lx, mode === 'pingpong' ? 3.2 : 6.4, 0);
      scene.add(bar);
    });

    const court = new THREE.Mesh(
      new THREE.BoxGeometry(spec.courtW, 0.14, spec.courtL),
      new THREE.MeshStandardMaterial({ color: spec.courtColor, roughness: 0.7 })
    );
    court.position.set(0, -0.07, 0);
    scene.add(court);

    // Authentic court center line & service lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.05, spec.courtL), lineMat);
    centerLine.rotation.x = -Math.PI / 2;
    centerLine.position.set(0, 0.006, 0);
    scene.add(centerLine);

    [-spec.courtL * 0.25, spec.courtL * 0.25].forEach((sz) => {
      const srvLine = new THREE.Mesh(new THREE.PlaneGeometry(spec.courtW, 0.05), lineMat);
      srvLine.rotation.x = -Math.PI / 2;
      srvLine.position.set(0, 0.006, sz);
      scene.add(srvLine);
    });

    const border = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(spec.courtW, 0.15, spec.courtL)),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    border.position.set(0, -0.06, 0);
    scene.add(border);

    // Net + white top tape + net posts
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.courtW + 0.3, spec.netH),
      new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      })
    );
    net.position.set(0, spec.netH / 2, 0);
    scene.add(net);

    const netTape = new THREE.Mesh(
      new THREE.BoxGeometry(spec.courtW + 0.32, 0.04, 0.03),
      lineMat
    );
    netTape.position.set(0, spec.netH, 0);
    scene.add(netTape);

    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 });
    [-1, 1].forEach((side) => {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, spec.netH + 0.1, 8),
        postMat
      );
      post.position.set(side * (spec.courtW / 2 + 0.15), (spec.netH + 0.1) / 2, 0);
      scene.add(post);
    });

    const p1Racket = createRacketMesh(mode, 0xe11d48);
    p1Racket.position.set(0, 0.8, spec.playerZ);
    scene.add(p1Racket);

    const p2Racket = createRacketMesh(mode, 0x38bdf8);
    p2Racket.position.set(0, 0.8, spec.aiZ);
    scene.add(p2Racket);

    const ballMesh =
      mode === 'badminton'
        ? createShuttlecockMesh()
        : new THREE.Mesh(
            new THREE.SphereGeometry(spec.ballR, 18, 16),
            new THREE.MeshStandardMaterial({ color: spec.ballColor, roughness: 0.3 })
          );
    scene.add(ballMesh);

    const ballPos = new THREE.Vector3(0, 1.1, spec.playerZ - 0.3);
    const ballVel = new THREE.Vector3(0, 0, 0);
    let lastHitter: 'p1' | 'p2' = 'p1';
    let bouncesOnSide = 0;
    let aiServeDelay = 0;

    const setupServe = () => {
      const totalPoints = p1PtsRef.current + p2PtsRef.current;
      const nextServer: 'p1' | 'p2' = Math.floor(totalPoints / 2) % 2 === 0 ? 'p1' : 'p2';
      serverRef.current = nextServer;
      setServerSide(nextServer);
      waitingServeRef.current = true;
      setWaitingServe(true);
      rallyRef.current = 0;
      setRally(0);
      bouncesOnSide = 0;
      ballVel.set(0, 0, 0);

      if (nextServer === 'p2' && matchTypeRef.current === 'ai') {
        aiServeDelay = 0.85;
      } else {
        aiServeDelay = 0;
        showBanner(nextServer === 'p1' ? 'P1 เสิร์ฟ! เหวี่ยงไม้เลย' : 'P2 เสิร์ฟ! เหวี่ยงไม้เลย');
      }
    };

    const launchServe = (side: 'p1' | 'p2', aimVx: number, power: number) => {
      waitingServeRef.current = false;
      setWaitingServe(false);
      lastHitter = side;
      bouncesOnSide = 0;
      const clampedP = Math.max(0.85, Math.min(1.18, power));
      const dirZ = side === 'p1' ? -1 : 1;
      ballVel.set(
        Math.max(-spec.courtW * 0.45, Math.min(spec.courtW * 0.45, aimVx * 2.4)),
        spec.shotLoft * clampedP,
        dirZ * spec.shotSpeed * clampedP
      );
      soundEngine.playRacketHit(mode);
      showBanner('เสิร์ฟ!');
    };

    const awardPoint = (winner: 'p1' | 'p2', reason: string) => {
      if (isFinishedRef.current) return;
      if (winner === 'p1') {
        p1PtsRef.current += 1;
        setP1Pts(p1PtsRef.current);
        soundEngine.playBingo();
        showBanner(`P1 ได้แต้ม! (${reason})`);
      } else {
        p2PtsRef.current += 1;
        setP2Pts(p2PtsRef.current);
        soundEngine.playDartHit('miss');
        showBanner(`${matchTypeRef.current === 'ai' ? 'AI' : 'P2'} ได้แต้ม (${reason})`);
      }

      const totalScore = p1PtsRef.current * 100 + rallyRef.current * 10;
      const done = p1PtsRef.current >= WIN_POINTS || p2PtsRef.current >= WIN_POINTS;
      onScoreUpdateRef.current?.(totalScore, done);

      if (done) {
        isFinishedRef.current = true;
        setIsFinished(true);
        soundEngine.playGameOver();
      } else {
        setupServe();
      }
    };

    const performP1Swing = (
      aimVx: number,
      power: number,
      stroke: 'forehand' | 'backhand'
    ) => {
      if (isFinishedRef.current) return;
      const clampedPower = Math.max(0.52, Math.min(1.45, power));
      p1SwingAnimRef.current = 1.0;
      p1SwingStrengthRef.current = clampedPower;
      p1SwingStrokeRef.current = stroke;

      if (waitingServeRef.current && serverRef.current === 'p1') {
        launchServe('p1', aimVx, Math.max(0.82, Math.min(1.18, clampedPower)));
        return;
      }

      const distZ = Math.abs(ballPos.z - p1Racket.position.z);
      const distX = Math.abs(ballPos.x - p1Racket.position.x);
      const reachZ = mode === 'pingpong' ? 1.15 : 2.35;
      const reachX = mode === 'pingpong' ? 0.9 : 1.85;

      if (!waitingServeRef.current && ballVel.z > 0 && distZ < reachZ && distX < reachX) {
        // Soft slow swing -> higher gentle arc; Fast smash -> flat rocket shot
        const loftFactor = clampedPower < 0.8 ? 1.18 : clampedPower > 1.15 ? 0.84 : 1.0;
        const speedFactor = 0.62 + (clampedPower - 0.52) * 0.92;
        ballVel.set(
          Math.max(-spec.courtW * 0.65, Math.min(spec.courtW * 0.65, aimVx * 3.0)),
          spec.shotLoft * loftFactor,
          -spec.shotSpeed * speedFactor
        );
        lastHitter = 'p1';
        bouncesOnSide = 0;
        rallyRef.current += 1;
        setRally(rallyRef.current);
        soundEngine.playRacketHit(mode);
        const strokeTag = stroke === 'forehand' ? 'FOREHAND' : 'BACKHAND';
        showBanner(
          clampedPower > 1.18
            ? `${strokeTag} SMASH!`
            : clampedPower < 0.72
              ? `${strokeTag} DROP`
              : `${strokeTag} x${rallyRef.current}`
        );
      }
    };

    const performP2Swing = (
      aimVx: number,
      power: number,
      stroke: 'forehand' | 'backhand'
    ) => {
      if (isFinishedRef.current || matchTypeRef.current !== 'pvp') return;
      const clampedPower = Math.max(0.52, Math.min(1.45, power));
      p2SwingAnimRef.current = 1.0;
      p2SwingStrengthRef.current = clampedPower;
      p2SwingStrokeRef.current = stroke;

      if (waitingServeRef.current && serverRef.current === 'p2') {
        launchServe('p2', aimVx, Math.max(0.82, Math.min(1.18, clampedPower)));
        return;
      }

      const distZ = Math.abs(ballPos.z - p2Racket.position.z);
      const distX = Math.abs(ballPos.x - p2Racket.position.x);
      const reachZ = mode === 'pingpong' ? 1.15 : 2.35;
      const reachX = mode === 'pingpong' ? 0.9 : 1.85;

      if (!waitingServeRef.current && ballVel.z < 0 && distZ < reachZ && distX < reachX) {
        const loftFactor = clampedPower < 0.8 ? 1.18 : clampedPower > 1.15 ? 0.84 : 1.0;
        const speedFactor = 0.62 + (clampedPower - 0.52) * 0.92;
        ballVel.set(
          Math.max(-spec.courtW * 0.65, Math.min(spec.courtW * 0.65, aimVx * 3.0)),
          spec.shotLoft * loftFactor,
          spec.shotSpeed * speedFactor
        );
        lastHitter = 'p2';
        bouncesOnSide = 0;
        rallyRef.current += 1;
        setRally(rallyRef.current);
        soundEngine.playRacketHit(mode);
        const strokeTag = stroke === 'forehand' ? 'FOREHAND' : 'BACKHAND';
        showBanner(`P2 ${strokeTag} x${rallyRef.current}`);
      }
    };

    triggerP1SwingRef.current = performP1Swing;
    triggerP2SwingRef.current = performP2Swing;
    resetMatchRef.current = () => {
      p1PtsRef.current = 0;
      p2PtsRef.current = 0;
      rallyRef.current = 0;
      isFinishedRef.current = false;
      setP1Pts(0);
      setP2Pts(0);
      setRally(0);
      setIsFinished(false);
      setupServe();
    };

    setupServe();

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
      const dt = Math.min(0.035, (now - prevTime) / 1000);
      prevTime = now;

      // Move P1 racket smoothly in X (left/right), Y (height), and Z (in/out of table!)
      const maxX = spec.courtW * (mode === 'pingpong' ? 0.68 : 0.56);
      const targetP1x = Math.max(-maxX, Math.min(maxX, p1HandRef.current.x * maxX));
      const depthSpan = mode === 'pingpong' ? 0.95 : 1.5;
      const depthInput = Math.max(-1.2, Math.min(1.2, p1HandRef.current.y));
      const swingLunge =
        p1SwingAnimRef.current * (mode === 'pingpong' ? 0.28 : 0.45);
      const minZ = spec.playerZ - (mode === 'pingpong' ? 1.05 : 1.8);
      const maxZ = spec.playerZ + (mode === 'pingpong' ? 0.72 : 1.15);
      const targetP1z = Math.max(
        minZ,
        Math.min(maxZ, spec.playerZ - depthInput * depthSpan - swingLunge)
      );
      const targetP1y =
        mode === 'pingpong'
          ? Math.max(0.22, Math.min(0.82, 0.42 + depthInput * 0.22))
          : Math.max(0.3, 0.78 + depthInput * 0.6);

      // Responsive tracking: follows slow movement smoothly and fast movement crisply
      p1Racket.position.x += (targetP1x - p1Racket.position.x) * 0.42;
      p1Racket.position.y += (targetP1y - p1Racket.position.y) * 0.42;
      p1Racket.position.z += (targetP1z - p1Racket.position.z) * 0.38;

      const p1BaseRotZ =
        (p1StanceRef.current === 'forehand' ? -0.38 : 0.44) +
        p1HandRef.current.roll * 0.55;
      const p1BaseRotY = p1StanceRef.current === 'forehand' ? 0.34 : -0.38;

      if (p1SwingAnimRef.current > 0) {
        const decayRate = 3.2 + p1SwingStrengthRef.current * 3.4;
        p1SwingAnimRef.current = Math.max(0, p1SwingAnimRef.current - dt * decayRate);
        const amp = Math.min(1.25, 0.45 + p1SwingStrengthRef.current * 0.6);
        const dir = p1SwingStrokeRef.current === 'forehand' ? 1 : -1;
        p1Racket.rotation.x = -p1SwingAnimRef.current * 0.78 * amp;
        p1Racket.rotation.y = p1BaseRotY - dir * p1SwingAnimRef.current * 0.85 * amp;
        p1Racket.rotation.z = p1BaseRotZ - dir * p1SwingAnimRef.current * 0.35 * amp;
      } else {
        p1Racket.rotation.x += (p1HandRef.current.pitch * 0.5 - p1Racket.rotation.x) * 0.28;
        p1Racket.rotation.y += (p1BaseRotY - p1Racket.rotation.y) * 0.22;
        p1Racket.rotation.z += (p1BaseRotZ - p1Racket.rotation.z) * 0.22;
      }

      if (p2SwingAnimRef.current > 0) {
        const decayRate = 3.2 + p2SwingStrengthRef.current * 3.4;
        p2SwingAnimRef.current = Math.max(0, p2SwingAnimRef.current - dt * decayRate);
        const amp = Math.min(1.25, 0.45 + p2SwingStrengthRef.current * 0.6);
        const dir = p2SwingStrokeRef.current === 'forehand' ? 1 : -1;
        p2Racket.rotation.x = p2SwingAnimRef.current * 0.78 * amp;
        p2Racket.rotation.y = dir * p2SwingAnimRef.current * 0.85 * amp;
      } else {
        p2Racket.rotation.x = 0;
        p2Racket.rotation.y = 0;
      }

      if (matchTypeRef.current === 'pvp') {
        const targetP2x = Math.max(-maxX, Math.min(maxX, p2HandRef.current.x * maxX));
        const p2Depth = Math.max(-1.2, Math.min(1.2, p2HandRef.current.y));
        const targetP2z = spec.aiZ + p2Depth * depthSpan;
        const targetP2y =
          mode === 'pingpong'
            ? Math.max(0.22, Math.min(0.82, 0.42 + p2Depth * 0.22))
            : Math.max(0.3, 0.78 + p2Depth * 0.6);
        p2Racket.position.x += (targetP2x - p2Racket.position.x) * 0.35;
        p2Racket.position.y += (targetP2y - p2Racket.position.y) * 0.35;
        p2Racket.position.z += (targetP2z - p2Racket.position.z) * 0.35;
      }

      if (isFinishedRef.current) {
        renderer.render(scene, camera);
        return;
      }

      // Waiting for Serve
      if (waitingServeRef.current) {
        const bob = Math.sin(now * 0.008) * 0.06;
        if (serverRef.current === 'p1') {
          ballPos.set(
            p1Racket.position.x,
            p1Racket.position.y + 0.18 + bob,
            p1Racket.position.z - 0.35
          );
        } else {
          ballPos.set(
            p2Racket.position.x,
            p2Racket.position.y + 0.18 + bob,
            p2Racket.position.z + 0.35
          );
          if (matchTypeRef.current === 'ai') {
            aiServeDelay -= dt;
            if (aiServeDelay <= 0) {
              launchServe('p2', (Math.random() - 0.5) * 0.8, 0.94);
            }
          }
        }
        ballMesh.position.copy(ballPos);
        renderer.render(scene, camera);
        return;
      }

      // Live Ball / Shuttlecock Physics
      ballVel.y -= spec.gravity * dt;
      const dragFactor = Math.max(0, 1 - spec.drag * dt);
      ballVel.multiplyScalar(dragFactor);
      ballPos.addScaledVector(ballVel, dt);
      ballMesh.position.copy(ballPos);

      if (mode === 'badminton') {
        ballMesh.lookAt(ballPos.clone().add(ballVel));
      }

      // AI tracking & return (only in VS AI mode)
      if (matchTypeRef.current === 'ai') {
        const aiTrackSpeed = mode === 'pingpong' ? 3.8 : 4.5;
        p2Racket.position.x +=
          Math.sign(ballPos.x - p2Racket.position.x) *
          Math.min(Math.abs(ballPos.x - p2Racket.position.x), aiTrackSpeed * dt);

        if (ballVel.z < 0 && ballPos.z <= spec.aiZ + 0.35 && ballPos.z >= spec.aiZ - 0.8) {
          const aiReach = mode === 'pingpong' ? 0.58 : 1.35;
          if (Math.abs(ballPos.x - p2Racket.position.x) < aiReach) {
            p2SwingAnimRef.current = 1.0;
            const returnX = (Math.random() - 0.5) * (spec.courtW * 0.55);
            ballVel.set(
              (returnX - ballPos.x) * (mode === 'pingpong' ? 1.2 : 0.75),
              spec.shotLoft * 0.95,
              spec.shotSpeed * 0.94
            );
            lastHitter = 'p2';
            bouncesOnSide = 0;
            soundEngine.playRacketHit(mode);
          }
        }
      }

      // Floor / Table bounce check
      if (ballPos.y <= spec.ballR) {
        const inBounds =
          Math.abs(ballPos.x) <= spec.courtW / 2 + 0.25 &&
          Math.abs(ballPos.z) <= spec.courtL / 2 + 0.25;

        if (!spec.allowBounce) {
          if (ballPos.z < 0 && inBounds) {
            awardPoint('p1', 'ลงแดนคู่แข่ง');
          } else if (ballPos.z >= 0) {
            awardPoint('p2', 'ลูกลงพื้น');
          } else {
            awardPoint('p2', 'ลูกออกนอกเส้น');
          }
        } else {
          if (!inBounds && bouncesOnSide === 0) {
            awardPoint(lastHitter === 'p1' ? 'p2' : 'p1', 'OUT');
          } else {
            ballPos.y = spec.ballR;
            ballVel.y = Math.abs(ballVel.y) * spec.bounce;
            bouncesOnSide += 1;
            if (bouncesOnSide >= 2) {
              awardPoint(ballPos.z < 0 ? 'p1' : 'p2', '2 BOUNCES');
            }
          }
        }
      }

      if (ballPos.z > spec.playerZ + 1.8) {
        awardPoint('p2', 'รับไม่ทัน');
      } else if (ballPos.z < spec.aiZ - 1.8) {
        awardPoint('p1', 'WINNER!');
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      disposeScene(scene, renderer);
    };
  }, [matchType, mode, spec, showBanner]);

  // Wii-style swing detection (supports 1-player VS AI and 2-player Split-Hand PvP!)
  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      if (!frame.detected) return;
      const now = frame.timestamp;

      const processHand = (
        hand: {
          palmCenter: { x: number; y: number };
          isTriggerPulled: boolean;
          handPitchRad: number;
          handYawRad: number;
        },
        posRef: React.MutableRefObject<{ x: number; y: number; pitch: number; roll: number }>,
        stanceRef: React.MutableRefObject<'forehand' | 'backhand'>,
        histRef: React.MutableRefObject<{ x: number; y: number; t: number }[]>,
        lastRef: React.MutableRefObject<number>,
        swingFn:
          | ((aimVx: number, power: number, stroke: 'forehand' | 'backhand') => void)
          | null,
        isP1: boolean,
        gyroRate?: { x: number; y: number; z: number }
      ) => {
        const nextX = hand.palmCenter.x * calibration.sensitivity;
        const nextY = hand.palmCenter.y * calibration.sensitivity;
        posRef.current = {
          x: nextX,
          y: nextY,
          pitch: hand.handPitchRad,
          roll: hand.handYawRad,
        };

        // Update natural Forehand (right side) vs Backhand (left side) stance
        const nextStance: 'forehand' | 'backhand' =
          nextX < -0.14 ? 'backhand' : 'forehand';
        if (stanceRef.current !== nextStance) {
          stanceRef.current = nextStance;
          if (isP1) {
            setStanceLabel(nextStance === 'forehand' ? 'Forehand' : 'Backhand');
          }
        }

        const hist = histRef.current;
        hist.push({ x: hand.palmCenter.x, y: hand.palmCenter.y, t: now });
        while (hist.length > 2 && now - hist[0].t > 140) hist.shift();

        if (hist.length >= 2 && now - lastRef.current > 290) {
          const a = hist[0];
          const b = hist[hist.length - 1];
          const dt = Math.max(0.03, (b.t - a.t) / 1000);
          const vx = (b.x - a.x) / dt;
          const vy = (b.y - a.y) / dt;
          const camSpd = Math.hypot(vx, vy);

          // When Gamepad Gyro is active, use real angular velocity so slow motion = soft shot, fast whip = smash!
          const gyroSpd = gyroRate
            ? Math.hypot(gyroRate.x, gyroRate.y, gyroRate.z * 0.7)
            : 0;
          const usingGyro = Boolean(gyroRate && gyroSpd > 0.05);
          const effectiveSpd = usingGyro ? gyroSpd : camSpd;
          const swingThreshold = usingGyro ? 0.65 : 1.15;

          if (effectiveSpd > swingThreshold || hand.isTriggerPulled) {
            lastRef.current = now;

            // Determine Forehand vs Backhand from swing direction (or side of body if trigger serve)
            let stroke: 'forehand' | 'backhand' = stanceRef.current;
            if (usingGyro && gyroRate && Math.abs(gyroRate.x) > 0.35) {
              // Positive yawRate (swinging right->left across body) = Forehand; Negative (left->right) = Backhand
              stroke = gyroRate.x > 0 ? 'forehand' : 'backhand';
            } else if (!usingGyro && Math.abs(vx) > 0.45) {
              stroke = vx < 0 ? 'forehand' : 'backhand';
            }
            if (isP1) {
              setStanceLabel(stroke === 'forehand' ? 'Forehand' : 'Backhand');
            }

            // Proportional power: slow motion (0.55) -> medium (0.95) -> fast smash (1.42)
            const power = hand.isTriggerPulled && effectiveSpd <= swingThreshold
              ? 0.92
              : usingGyro
                ? Math.max(0.54, Math.min(1.42, 0.44 + gyroSpd * 0.24))
                : Math.max(0.54, Math.min(1.42, 0.48 + camSpd * 0.22));

            const aimVx = usingGyro && gyroRate
              ? -gyroRate.x * 0.32
              : vx * 0.45;
            swingFn?.(aimVx, power, stroke);
          }
        }
      };

      if (matchTypeRef.current === 'pvp' && frame.hands.length >= 2) {
        // For Gamepad PvP: Pad 1 = P1, Pad 2 = P2 directly. For Webcam PvP: sort left-to-right.
        const [p1Hand, p2Hand] =
          inputSource === 'gamepad'
            ? [frame.hands[0], frame.hands[1]]
            : [...frame.hands].sort((a, b) => a.palmCenter.x - b.palmCenter.x);
        processHand(
          p1Hand,
          p1HandRef,
          p1StanceRef,
          p1HistRef,
          lastP1SwingAtRef,
          triggerP1SwingRef.current,
          true,
          inputSource === 'gamepad' ? frame.gyroRate : undefined
        );
        processHand(
          p2Hand,
          p2HandRef,
          p2StanceRef,
          p2HistRef,
          lastP2SwingAtRef,
          triggerP2SwingRef.current,
          false
        );
      } else {
        processHand(
          frame,
          p1HandRef,
          p1StanceRef,
          p1HistRef,
          lastP1SwingAtRef,
          triggerP1SwingRef.current,
          true,
          frame.gyroRate
        );
      }
    },
    [calibration.sensitivity, inputSource]
  );

  // Pre-match VS AI vs PvP Selector
  if (!matchType) {
    return (
      <div className="calibrate-page">
        <div className="top-bar">
          <button className="btn-ghost" onClick={onExit}>
            <ArrowLeft size={18} />
            <span>กลับหน้าหลัก</span>
          </button>
          <div className="step-indicator">
            <span className="active">{spec.title} — เลือกโหมดการแข่ง</span>
          </div>
          <div />
        </div>

        <div className="phone-pair-card">
          <div className="panel-title">
            <h2>{spec.title} (Wii Motion Style)</h2>
          </div>
          <p className="panel-desc">
            เลือกแข่งกับบอท AI หรือเล่น PvP 2 คนพร้อมกันหน้ากล้อง (มีระบบเสิร์ฟลูกสลับทุก 2 แต้ม)
          </p>
          <div className="mp-entry-grid">
            <div className="mp-box">
              <h3>VS AI (1 คน)</h3>
              <p className="panel-desc" style={{ margin: '4px 0 10px' }}>
                เสิร์ฟลูกและตีโต้กับบอท AI ใครถึง {WIN_POINTS} แต้มก่อนชนะ
              </p>
              <button
                className="btn-primary"
                onClick={() => {
                  setCountdownDone(false);
                  setMatchType('ai');
                }}
              >
                เริ่มแข่ง VS AI
              </button>
            </div>
            <div className="mp-box">
              <h3>VS Player (PvP 2 คน)</h3>
              <p className="panel-desc" style={{ margin: '4px 0 10px' }}>
                ยืนคู่กันหน้ากล้อง (คนซ้าย P1 · คนขวา P2) หรือต่อจอย 2 ตัวพร้อมกัน (จอย 1 = P1 · จอย 2 = P2)
              </p>
              <button
                className="btn-secondary"
                onClick={() => {
                  setCountdownDone(false);
                  setMatchType('pvp');
                }}
              >
                เริ่มแข่ง PvP 2 คน
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const racketGameId: PlayableGameView =
    mode === 'tennis'
      ? 'racket-tennis'
      : mode === 'pingpong'
        ? 'racket-pingpong'
        : 'racket-badminton';

  return (
    <div className="game-shell">
      <div ref={containerRef} className="arena-canvas-host" />
      {!countdownDone && (
        <CountdownOverlay
          game={racketGameId}
          gameTitle={`${spec.title} · ${matchType === 'ai' ? 'VS AI' : 'PvP 2 คน'}`}
          inputSource={inputSource}
          onComplete={() => setCountdownDone(true)}
          onBack={() => {
            setMatchType(null);
            setCountdownDone(false);
          }}
        />
      )}

      <div className="hud-top">
        <button className="hud-btn" onClick={onExit}>
          <ArrowLeft size={16} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-racket">
          <div className="sb-racket-players">
            <div className="sb-racket-row">
              <span className="sb-racket-bar" style={{ background: '#e11d48' }} />
              <span className="sb-racket-name">P1</span>
              {serverSide === 'p1' && <span className="sb-serve-dot" title="ฝ่ายเสิร์ฟ" />}
              <strong className="sb-racket-pts">{p1Pts}</strong>
            </div>
            <div className="sb-racket-row">
              <span className="sb-racket-bar" style={{ background: '#38bdf8' }} />
              <span className="sb-racket-name">{matchType === 'ai' ? 'AI' : 'P2'}</span>
              {serverSide === 'p2' && <span className="sb-serve-dot" title="ฝ่ายเสิร์ฟ" />}
              <strong className="sb-racket-pts">{p2Pts}</strong>
            </div>
          </div>
          <div className="sb-cell">
            <span className="sb-label">โต้กลับ</span>
            <strong className="sb-val">{rally}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">หน้าไม้</span>
            <strong className="sb-val" style={{ fontSize: 13 }}>
              {stanceLabel === 'Forehand' ? 'โฟร์แฮนด์' : 'แบ็กแฮนด์'}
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
          <button className="hud-btn" onClick={() => resetMatchRef.current?.()}>
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      {banner && <div className="hit-banner">{banner}</div>}

      <div className="hud-bottom-left">
        <div className="hud-hint">
          {waitingServe
            ? serverSide === 'p1'
              ? 'ตา P1 เสิร์ฟ! เหวี่ยงไม้ (หรือคลิก) เพื่อเสิร์ฟลูกข้ามเน็ต'
              : matchType === 'pvp'
                ? 'ตา P2 เสิร์ฟ! คนขวาเหวี่ยงไม้เพื่อเสิร์ฟลูก'
                : 'AI กำลังเตรียมเสิร์ฟ...'
            : matchType === 'pvp'
              ? 'PvP 2 คน: คนซ้ายคุมไม้แดง P1 · คนขวาคุมไม้ฟ้า P2 เหวี่ยงตีโต้กันเลย!'
              : `เหวี่ยงแขนตีโต้ลูก ${spec.title} (ครบ ${WIN_POINTS} แต้มชนะ)`}
        </div>
      </div>

      <div className="hud-pip">
        <CameraOverlay
          active={countdownDone}
          inputSource={inputSource}
          onHandFrame={handleHandFrame}
          compact
        />
      </div>

      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>
              {p1Pts >= WIN_POINTS
                ? 'P1 ชนะ!'
                : matchType === 'ai'
                  ? 'AI ชนะรอบนี้!'
                  : 'P2 ชนะ!'}
            </h2>
            <div className="summary-score">
              {p1Pts} – {p2Pts}
            </div>
            <p className="summary-sub">{spec.title} Match Complete</p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={() => resetMatchRef.current?.()}>
                แข่งอีกรอบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function createRacketMesh(mode: RacketMode, color: number): THREE.Group {
  const g = new THREE.Group();
  const scale = mode === 'pingpong' ? 0.35 : 0.85;
  const head = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32 * scale, 0.32 * scale, 0.04 * scale, 20),
    new THREE.MeshStandardMaterial({ color, roughness: 0.4 })
  );
  head.rotation.x = Math.PI / 2;
  head.position.y = 0.25 * scale;
  g.add(head);

  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05 * scale, 0.05 * scale, 0.42 * scale, 10),
    new THREE.MeshStandardMaterial({ color: 0x27272a })
  );
  handle.position.y = -0.18 * scale;
  g.add(handle);
  return g;
}

function createShuttlecockMesh(): THREE.Group {
  const g = new THREE.Group();
  const cork = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xfacc15 })
  );
  cork.position.z = 0.07;
  g.add(cork);

  const skirt = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.2, 12, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  );
  skirt.rotation.x = Math.PI / 2;
  skirt.position.z = -0.05;
  g.add(skirt);
  return g;
}
