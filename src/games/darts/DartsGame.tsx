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
  createMouseBallisticThrow,
  DartGestureDetector,
} from '../../core/gestureDetector';
import { GRAVITY } from '../../core/physics';
import { isGamePaused } from '../../core/pauseState';
import { soundEngine } from '../../core/sound';
import {
  CalibrationConfig,
  DartHitResult,
  DartLogEntry,
  DartsMode,
  HandFrame,
  InputSourceType,
  SwingPhase,
  ThrowTelemetry,
  Vec2,
} from '../../types';
import { DartsCanvas, DartsCanvasHandle } from './DartsCanvas';

interface DartsGameProps {
  mode: DartsMode;
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onExit: () => void;
  onOpenCalibration: () => void;
  onScoreUpdate?: (score: number, finished: boolean) => void;
}

const CLASSIC_TOTAL_DARTS = 10;
const BALLOON_DURATION_SEC = 60;

export const DartsGame: React.FC<DartsGameProps> = ({
  mode,
  calibration,
  inputSource,
  onExit,
  onOpenCalibration,
  onScoreUpdate,
}) => {
  const canvasRef = useRef<DartsCanvasHandle | null>(null);
  const detectorRef = useRef(new DartGestureDetector());

  const [score, setScore] = useState(0);
  const [dartsLeft, setDartsLeft] = useState(CLASSIC_TOTAL_DARTS);
  const [timeLeft, setTimeLeft] = useState(BALLOON_DURATION_SEC);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [poppedCount, setPoppedCount] = useState(0);
  const [dartLog, setDartLog] = useState<DartLogEntry[]>([]);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [isFinished, setIsFinished] = useState(false);
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [swingPhase, setSwingPhase] = useState<SwingPhase>('idle');
  const [lastTelemetry, setLastTelemetry] = useState<ThrowTelemetry | null>(null);
  const [livePitchDeg, setLivePitchDeg] = useState(0);

  const isGameActive = !isFinished;
  const isGameActiveRef = useRef(isGameActive);
  isGameActiveRef.current = isGameActive;

  useEffect(() => {
    onScoreUpdate?.(score, isFinished);
  }, [score, isFinished, onScoreUpdate]);

  const dartsThrownRef = useRef(0);
  const bannerTimerRef = useRef<number | null>(null);

  const showBanner = useCallback((text: string) => {
    setBannerText(text);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setBannerText(null);
    }, 1150);
  }, []);

  // Countdown timer for Balloon Pop mode
  useEffect(() => {
    if (mode !== 'balloon' || isFinished) return;
    const id = window.setInterval(() => {
      if (isGamePaused()) return;
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setIsFinished(true);
          soundEngine.playGameOver();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, isFinished]);

  const handleRestart = useCallback(() => {
    setScore(0);
    setDartsLeft(CLASSIC_TOTAL_DARTS);
    setTimeLeft(BALLOON_DURATION_SEC);
    setCombo(0);
    setBestCombo(0);
    setPoppedCount(0);
    setDartLog([]);
    setBannerText(null);
    setIsFinished(false);
    dartsThrownRef.current = 0;
    detectorRef.current.reset();
    canvasRef.current?.resetArena();
  }, []);

  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      const { state, throwEvent } = detectorRef.current.update(
        frame,
        calibration
      );
      setSwingPhase(state.swingPhase);
      setLivePitchDeg(state.liveTelemetry.pitchDeg);

      canvasRef.current?.updateAim(
        state.aimOnBoard,
        state.isHolding,
        state.chargePower,
        state.previewOrigin,
        state.previewVelocity
      );

      if (throwEvent && isGameActiveRef.current) {
        if (mode === 'classic10') {
          if (dartsThrownRef.current >= CLASSIC_TOTAL_DARTS) return;
          dartsThrownRef.current += 1;
          setDartsLeft(Math.max(0, CLASSIC_TOTAL_DARTS - dartsThrownRef.current));
        }
        setLastTelemetry(throwEvent.telemetry);
        soundEngine.playThrow();
        canvasRef.current?.launchDart(throwEvent);
      }
    },
    [calibration, mode]
  );

  const handleMouseThrow = useCallback(
    (aim: Vec2, flickVx: number, flickVy: number, holdMs: number) => {
      if (!isGameActiveRef.current) return;
      if (mode === 'classic10') {
        if (dartsThrownRef.current >= CLASSIC_TOTAL_DARTS) return;
        dartsThrownRef.current += 1;
        setDartsLeft(Math.max(0, CLASSIC_TOTAL_DARTS - dartsThrownRef.current));
      }
      const throwEvent = createMouseBallisticThrow(
        aim,
        flickVx,
        flickVy,
        holdMs,
        calibration
      );
      setLastTelemetry(throwEvent.telemetry);
      soundEngine.playThrow();
      canvasRef.current?.launchDart(throwEvent);
    },
    [calibration, mode]
  );

  const handleClassicHit = useCallback(
    (result: DartHitResult) => {
      soundEngine.playDartHit(result.ring);
      setScore((prev) => prev + result.points);
      showBanner(
        result.points > 0 ? `${result.label} (+${result.points})` : 'MISS!'
      );
      setDartLog((prev) => {
        const next = [
          ...prev,
          {
            dartNumber: prev.length + 1,
            points: result.points,
            label: result.label,
            ring: result.ring,
          },
        ];
        if (next.length >= CLASSIC_TOTAL_DARTS) {
          window.setTimeout(() => {
            setIsFinished(true);
            soundEngine.playGameOver();
          }, 700);
        }
        return next;
      });
    },
    [showBanner]
  );

  const handleBalloonPop = useCallback(
    (basePoints: number, isGolden: boolean) => {
      soundEngine.playBalloonPop();
      setPoppedCount((c) => c + 1);
      setCombo((prev) => {
        const nextCombo = prev + 1;
        setBestCombo((best) => Math.max(best, nextCombo));
        const bonus = Math.min(20, (nextCombo - 1) * 5);
        const total = basePoints + bonus;
        setScore((s) => s + total);
        showBanner(
          isGolden
            ? `GOLDEN POP! +${total} (x${nextCombo})`
            : nextCombo > 1
              ? `POP! +${total} · COMBO x${nextCombo}`
              : `POP! +${total}`
        );
        return nextCombo;
      });
    },
    [showBanner]
  );

  const handleBalloonMiss = useCallback(() => {
    setCombo(0);
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  return (
    <div className="game-shell">
      <DartsCanvas
        ref={canvasRef}
        mode={mode}
        calibration={calibration}
        allowMouseInput={false}
        isGameActive={isGameActive}
        onClassicHit={handleClassicHit}
        onBalloonPop={handleBalloonPop}
        onBalloonMiss={handleBalloonMiss}
        onMouseThrow={handleMouseThrow}
      />

      {/* Top HUD */}
      <div className="hud-top">
        <button className="btn-ghost" onClick={onExit}>
          <ArrowLeft size={17} />
          <span>หน้าหลัก</span>
        </button>

        {mode === 'classic10' ? (
          /* Authentic 10-Dart Scoreboard (slots 1..10 + Total) */
          <div className="darts-scoreboard">
            <div className="darts-slots-grid">
              {Array.from({ length: CLASSIC_TOTAL_DARTS }).map((_, i) => {
                const entry = dartLog[i];
                const isCurrent = !isFinished && i === dartLog.length;
                return (
                  <div
                    key={i}
                    className={`darts-slot ${isCurrent ? 'darts-slot--active' : ''}`}
                  >
                    <div className="darts-slot-num">{i + 1}</div>
                    <div
                      className={`darts-slot-val ${
                        entry?.ring === 'bullseye' || entry?.ring === 'outer-bull'
                          ? 'is-bull'
                          : entry?.ring === 'triple'
                            ? 'is-triple'
                            : entry?.ring === 'double'
                              ? 'is-double'
                              : entry?.ring === 'miss'
                                ? 'is-miss'
                                : ''
                      }`}
                    >
                      {entry
                        ? entry.ring === 'miss'
                          ? '—'
                          : entry.label
                        : ''}
                    </div>
                  </div>
                );
              })}
              <div className="darts-slot darts-slot--total">
                <div className="darts-slot-num">รวม</div>
                <div className="darts-total-val">{score}</div>
              </div>
            </div>
            <div className="darts-board-footer">
              <span>ปาเป้า 10 ลูก</span>
              <span>
                เหลือ <strong>{dartsLeft}</strong> ดอก
              </span>
            </div>
          </div>
        ) : (
          /* Carnival Arcade Balloon Pop Scoreboard */
          <div className="balloon-scoreboard">
            <div className="balloon-sb-row">
              <div className="sb-cell">
                <span className="sb-label">เวลา</span>
                <strong
                  className={`sb-val sb-val--lg ${timeLeft <= 10 ? 'balloon-time-urgent' : ''}`}
                >
                  {timeLeft} วิ
                </strong>
              </div>
              <div className="sb-cell sb-cell--score">
                <span className="sb-label">คะแนน</span>
                <strong className="sb-val sb-val--lg sb-val--led">{score}</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">แตกแล้ว</span>
                <strong className="sb-val">{poppedCount}</strong>
              </div>
              <div className="sb-cell">
                <span className="sb-label">คอมโบ</span>
                <strong className="sb-val" style={{ color: '#38bdf8' }}>
                  x{combo}
                </strong>
              </div>
            </div>
            <div className="balloon-time-track">
              <div
                className={`balloon-time-fill ${timeLeft <= 10 ? 'is-urgent' : ''}`}
                style={{
                  width: `${Math.round((timeLeft / BALLOON_DURATION_SEC) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="hud-actions">
          <button className="btn-ghost" onClick={toggleMute} title="เปิด/ปิดเสียง">
            {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <button className="btn-ghost" onClick={onOpenCalibration} title="ตั้งค่า & Calibrate">
            <Settings size={17} />
          </button>
          <button className="btn-ghost" onClick={handleRestart} title="เริ่มรอบใหม่">
            <RotateCcw size={17} />
          </button>
        </div>
      </div>

      {/* Floating Hit Banner */}
      {bannerText && <div className="hit-banner">{bannerText}</div>}

      {/* Ballistic Telemetry & Controls Hint */}
      <div className="hud-bottom-left">
        <div className="telemetry-card">
          <div className="telemetry-row">
            <span className="telemetry-label">สถานะท่าปา</span>
            <strong className={`phase-pill phase-${swingPhase}`}>
              {swingPhase === 'swinging'
                ? 'กำลังเหวี่ยง! ปล่อยนิ้วเลย'
                : swingPhase === 'cocked'
                  ? 'ง้างมือแล้ว (Pinch)'
                  : swingPhase === 'aiming'
                    ? 'เล็งเป้า (จีบนิ้วเพื่อจับ)'
                    : 'รอสัญญาณ...'}
            </strong>
          </div>
          <div className="telemetry-grid">
            <div>
              <span>ความเร็วปา</span>
              <strong>
                {lastTelemetry ? `${lastTelemetry.speedMs.toFixed(1)} m/s` : '—'}
              </strong>
            </div>
            <div>
              <span>มุมเงย (Pitch)</span>
              <strong>
                {lastTelemetry
                  ? `${lastTelemetry.pitchDeg >= 0 ? '+' : ''}${lastTelemetry.pitchDeg.toFixed(1)}°`
                  : `${livePitchDeg >= 0 ? '+' : ''}${livePitchDeg.toFixed(1)}°`}
              </strong>
            </div>
            <div>
              <span>มุมข้าง (Yaw)</span>
              <strong>
                {lastTelemetry
                  ? `${lastTelemetry.yawDeg >= 0 ? '+' : ''}${lastTelemetry.yawDeg.toFixed(1)}°`
                  : '—'}
              </strong>
            </div>
            <div>
              <span>แรงโน้มถ่วง</span>
              <strong>{GRAVITY} m/s²</strong>
            </div>
          </div>
        </div>

        <div className="hud-hint">
          <strong>ฟิสิกส์จริง:</strong> จีบนิ้วง้างมือ → เหวี่ยงแขนไปข้างหน้าพร้อมยกองศาเล็กน้อย → คลายนิ้วปล่อย! (ปาเบาเกินไปลูกจะตกตามแรงโน้มถ่วง)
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

      {/* End-of-round Summary Modal */}
      {isFinished && (
        <div className="summary-modal-backdrop">
          <div className="summary-modal">
            <h2>
              {mode === 'classic10' ? 'จบเกมปาเป้า 10 ลูก!' : 'หมดเวลาปาลูกโป่ง!'}
            </h2>
            <div className="summary-score">{score}</div>
            <p className="summary-sub">
              {mode === 'classic10'
                ? `คะแนนเฉลี่ย ${(score / CLASSIC_TOTAL_DARTS).toFixed(1)} แต้ม / ลูก`
                : `ทำลายลูกโป่งไป ${poppedCount} ลูก · คอมโบสูงสุด x${bestCombo}`}
            </p>

            {mode === 'classic10' && (
              <div className="dart-log-chips">
                {dartLog.map((entry) => (
                  <span
                    key={entry.dartNumber}
                    className={`dart-chip ${entry.ring === 'bullseye' ? 'bullseye' : ''}`}
                  >
                    #{entry.dartNumber}: {entry.points}
                  </span>
                ))}
              </div>
            )}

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
