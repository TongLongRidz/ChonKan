import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CameraOverlay } from '../../components/CameraOverlay';
import {
  BallThrowGestureDetector,
  createMouseBallThrow,
} from '../../core/ballGestureDetector';
import { soundEngine } from '../../core/sound';
import {
  BallMode,
  CalibrationConfig,
  HandFrame,
  InputSourceType,
  SwingPhase,
  ThrowTelemetry,
  Vec2,
} from '../../types';
import { BallCanvas, BallCanvasHandle } from './BallCanvas';

interface BallGameProps {
  mode: BallMode;
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

const BINGO_LINES: [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const getBallsForStage = (mode: BallMode, stage: number) => {
  if (mode === 'grid3x3') return 9;
  return stage === 1 ? 5 : 6;
};

export const BallGame: React.FC<BallGameProps> = ({
  mode,
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const canvasRef = useRef<BallCanvasHandle | null>(null);
  const detectorRef = useRef(new BallThrowGestureDetector());

  const [stage, setStage] = useState(1);
  const [score, setScore] = useState(0);
  const [ballsLeft, setBallsLeft] = useState(() => getBallsForStage(mode, 1));
  const [cansKnocked, setCansKnocked] = useState(0);
  const [totalCans, setTotalCans] = useState(6);
  const [flippedTiles, setFlippedTiles] = useState<number[]>([]);
  const [bingoCount, setBingoCount] = useState(0);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [stageCleared, setStageCleared] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [swingPhase, setSwingPhase] = useState<SwingPhase>('idle');
  const [lastTelemetry, setLastTelemetry] = useState<ThrowTelemetry | null>(null);

  const ballsLeftRef = useRef(ballsLeft);
  ballsLeftRef.current = ballsLeft;
  const isFinishedRef = useRef(isFinished);
  isFinishedRef.current = isFinished;

  useEffect(() => {
    onScoreUpdate?.(score, isFinished);
  }, [score, isFinished, onScoreUpdate]);
  const stageClearedRef = useRef(stageCleared);
  stageClearedRef.current = stageCleared;
  const flippedSetRef = useRef<Set<number>>(new Set());
  const completedLinesRef = useRef<Set<number>>(new Set());
  const endCheckTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const showBanner = useCallback((text: string) => {
    setBannerText(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBannerText(null), 1300);
  }, []);

  const scheduleOutOfBallsCheck = useCallback(() => {
    if (endCheckTimerRef.current) window.clearTimeout(endCheckTimerRef.current);
    endCheckTimerRef.current = window.setTimeout(() => {
      if (
        ballsLeftRef.current <= 0 &&
        !stageClearedRef.current &&
        !isFinishedRef.current
      ) {
        setIsFinished(true);
        soundEngine.playGameOver();
      }
    }, 2200);
  }, []);

  const consumeBallAndLaunch = useCallback(
    (throwEvent: ReturnType<typeof createMouseBallThrow>) => {
      if (isFinishedRef.current || stageClearedRef.current) return;
      if (ballsLeftRef.current <= 0) return;

      const nextBalls = ballsLeftRef.current - 1;
      ballsLeftRef.current = nextBalls;
      setBallsLeft(nextBalls);
      setLastTelemetry(throwEvent.telemetry);
      soundEngine.playThrow();
      canvasRef.current?.launchBall(throwEvent);

      if (nextBalls === 0) {
        scheduleOutOfBallsCheck();
      }
    },
    [scheduleOutOfBallsCheck]
  );

  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      const { state, throwEvent } = detectorRef.current.update(
        frame,
        calibration
      );
      setSwingPhase(state.swingPhase);
      canvasRef.current?.updateAim(
        state.aimOnBoard,
        state.isHolding,
        state.previewOrigin,
        state.previewVelocity
      );

      if (throwEvent) {
        consumeBallAndLaunch(throwEvent);
      }
    },
    [calibration, consumeBallAndLaunch]
  );

  const handleMouseThrow = useCallback(
    (aim: Vec2, flickVx: number, flickVy: number, holdMs: number) => {
      const ev = createMouseBallThrow(aim, flickVx, flickVy, holdMs, calibration);
      consumeBallAndLaunch(ev);
    },
    [calibration, consumeBallAndLaunch]
  );

  const handleCanKnocked = useCallback(
    (knocked: number, total: number, points: number, isExplosive: boolean) => {
      if (isExplosive) {
        soundEngine.playExplosion();
        showBanner('TNT BOOM! +50');
      } else {
        soundEngine.playCanClatter();
      }
      setCansKnocked(knocked);
      setTotalCans(total);
      setScore((s) => s + points);

      if (knocked >= total && !stageClearedRef.current) {
        if (endCheckTimerRef.current) window.clearTimeout(endCheckTimerRef.current);
        const bonus = ballsLeftRef.current * 40;
        setScore((s) => s + bonus);
        setStageCleared(true);
        stageClearedRef.current = true;
        soundEngine.playBingo();
        showBanner(
          bonus > 0 ? `STAGE CLEAR! BONUS +${bonus}` : 'STAGE CLEAR!'
        );
      }
    },
    [showBanner]
  );

  const handleTileFlipped = useCallback(
    (tileIndex: number) => {
      if (flippedSetRef.current.has(tileIndex)) return;
      flippedSetRef.current.add(tileIndex);
      const nextList = Array.from(flippedSetRef.current);
      setFlippedTiles(nextList);
      soundEngine.playPanelFlip();

      let earned = 30;
      let newBingos = 0;
      BINGO_LINES.forEach((line, lineIdx) => {
        if (
          !completedLinesRef.current.has(lineIdx) &&
          line.every((idx) => flippedSetRef.current.has(idx))
        ) {
          completedLinesRef.current.add(lineIdx);
          newBingos += 1;
        }
      });

      if (newBingos > 0) {
        earned += newBingos * 150;
        setBingoCount((b) => b + newBingos);
        soundEngine.playBingo();
        showBanner(`BINGO x${newBingos}! +${earned}`);
      } else {
        showBanner(`HIT #${tileIndex + 1} (+30)`);
      }

      setScore((s) => s + earned);

      if (nextList.length >= 9) {
        if (endCheckTimerRef.current) window.clearTimeout(endCheckTimerRef.current);
        const clearBonus = 250 + ballsLeftRef.current * 30;
        setScore((s) => s + clearBonus);
        setIsFinished(true);
        soundEngine.playBingo();
        showBanner(`STRIKEOUT! +${clearBonus}`);
      }
    },
    [showBanner]
  );

  const handleNextStage = () => {
    const nextStage = stage + 1;
    const nextBalls = getBallsForStage(mode, nextStage);
    setStage(nextStage);
    setBallsLeft(nextBalls);
    ballsLeftRef.current = nextBalls;
    setCansKnocked(0);
    setTotalCans(nextStage === 1 ? 6 : 10);
    setStageCleared(false);
    stageClearedRef.current = false;
    setBannerText(null);
    detectorRef.current.reset();
    canvasRef.current?.resetStage(nextStage);
  };

  const handleRestart = () => {
    if (endCheckTimerRef.current) window.clearTimeout(endCheckTimerRef.current);
    const freshBalls = getBallsForStage(mode, 1);
    setStage(1);
    setScore(0);
    setBallsLeft(freshBalls);
    ballsLeftRef.current = freshBalls;
    setCansKnocked(0);
    setTotalCans(6);
    setFlippedTiles([]);
    setBingoCount(0);
    flippedSetRef.current = new Set();
    completedLinesRef.current = new Set();
    setStageCleared(false);
    stageClearedRef.current = false;
    setIsFinished(false);
    isFinishedRef.current = false;
    setBannerText(null);
    detectorRef.current.reset();
    canvasRef.current?.resetStage(1);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  return (
    <div className="game-shell">
      <BallCanvas
        ref={canvasRef}
        mode={mode}
        stage={stage}
        calibration={calibration}
        allowMouseInput={false}
        isGameActive={!isFinished && !stageCleared}
        onCanKnocked={handleCanKnocked}
        onTileFlipped={handleTileFlipped}
        onMouseThrow={handleMouseThrow}
      />

      {/* Top HUD */}
      <div className="hud-top">
        <button className="btn-ghost" onClick={onExit}>
          <ArrowLeft size={17} />
          <span>หน้าหลัก</span>
        </button>

        <div className="sb-board sb-ball">
          <div className="sb-tag">{mode === 'cans' ? `ด่าน ${stage}` : 'ตาราง 3×3'}</div>
          <div className="sb-cell">
            <span className="sb-label">คะแนน</span>
            <strong className="sb-val">{score}</strong>
          </div>
          <div className="sb-cell">
            <span className="sb-label">ลูกบอล ({ballsLeft})</span>
            <div className="sb-pips">
              {Array.from({ length: Math.min(12, Math.max(ballsLeft, 6)) }).map((_, i) => (
                <span
                  key={i}
                  className={`sb-pip sb-pip--round ${i < ballsLeft ? 'sb-pip--amber' : ''}`}
                />
              ))}
            </div>
          </div>
          {mode === 'cans' ? (
            <div className="sb-cell">
              <span className="sb-label">กระป๋อง</span>
              <strong className="sb-val">
                {cansKnocked}/{totalCans}
              </strong>
            </div>
          ) : (
            <>
              <div className="sb-cell">
                <span className="sb-label">ช่อง</span>
                <div className="sb-mini-grid">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`sb-mini-tile ${flippedTiles.includes(idx) ? 'sb-mini-tile--hit' : ''}`}
                    />
                  ))}
                </div>
              </div>
              <div className="sb-cell">
                <span className="sb-label">บิงโก</span>
                <strong className="sb-val" style={{ color: '#facc15' }}>
                  {bingoCount}
                </strong>
              </div>
            </>
          )}
        </div>

        <div className="hud-actions">
          <button className="btn-ghost" onClick={toggleMute} title="เปิด/ปิดเสียง">
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <button className="btn-ghost" onClick={onOpenCalibration} title="ตั้งค่า & Calibrate">
            <Settings size={17} />
          </button>
          <button className="btn-ghost" onClick={handleRestart} title="เริ่มเกมใหม่">
            <RotateCcw size={17} />
          </button>
        </div>
      </div>

      {bannerText && <div className="hit-banner">{bannerText}</div>}

      {/* Compact Status Pill & Hint */}
      <div className="hud-bottom-left">
        <div className="telemetry-card">
          <div className="telemetry-row">
            <span className="telemetry-label">สถานะ</span>
            <strong className={`phase-pill phase-${swingPhase}`}>
              {swingPhase === 'swinging'
                ? 'กำลังเหวี่ยง! แบมือปล่อยบอล'
                : swingPhase === 'cocked'
                  ? 'กำมือจับบอลแล้ว'
                  : swingPhase === 'aiming'
                    ? 'เล็งเป้า (กำมือเพื่อจับบอล)'
                    : 'รอสัญญาณ...'}
            </strong>
          </div>
          {lastTelemetry && (
            <div className="telemetry-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <div>
                <span>ความเร็ว</span>
                <strong>{lastTelemetry.speedMs.toFixed(1)} m/s</strong>
              </div>
              <div>
                <span>มุมเงย</span>
                <strong>
                  {lastTelemetry.pitchDeg >= 0 ? '+' : ''}
                  {lastTelemetry.pitchDeg.toFixed(1)}°
                </strong>
              </div>
              <div>
                <span>มุมข้าง</span>
                <strong>
                  {lastTelemetry.yawDeg >= 0 ? '+' : ''}
                  {lastTelemetry.yawDeg.toFixed(1)}°
                </strong>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PiP Camera Overlay */}
      <div className="hud-pip">
        <CameraOverlay
          active={true}
          inputSource={inputSource}
          onHandFrame={handleHandFrame}
          compact
        />
      </div>

      {/* Stage Clear Modal (Can Knockdown) */}
      {stageCleared && mode === 'cans' && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>ผ่านด่าน {stage} แล้ว!</h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              {stage === 1
                ? 'ด่านต่อไป: พีระมิด 10 กระป๋อง!'
                : 'ด่านต่อไป: พีระมิด 10 กระป๋อง พร้อมกระป๋องระเบิด TNT!'}
            </p>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={onExit}>
                กลับหน้าหลัก
              </button>
              <button className="btn-primary" onClick={handleNextStage}>
                ลุยด่าน {stage + 1} ต่อ →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over / Summary Modal */}
      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>
              {mode === 'cans'
                ? 'หมดลูกบอลแล้ว!'
                : flippedTiles.length >= 9
                  ? 'STRIKEOUT! เคลียร์ครบ 9 ช่อง!'
                  : 'จบเกมปาบอล 3×3!'}
            </h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              {mode === 'cans'
                ? `มาถึงด่าน ${stage} · ล้มกระป๋องในด่านนี้ไป ${cansKnocked} / ${totalCans} ใบ`
                : `เปิดช่องไป ${flippedTiles.length} / 9 ช่อง · ทำ Bingo ได้ ${bingoCount} แถว`}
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
