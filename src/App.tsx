import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Crown,
  Gamepad2,
  Play,
  Smartphone,
  X,
} from 'lucide-react';
import { CountdownOverlay } from './components/CountdownOverlay';
import { MainMenu } from './components/MainMenu';
import {
  GAME_OPTIONS,
  LocalMatchConfig,
  MultiplayerLobby,
} from './components/MultiplayerLobby';
import { loadCalibration, saveCalibration } from './core/calibration';
import { gamepadMenuNav } from './core/gamepadMenuNav';
import { sharedGamepadTracker } from './core/gamepadTracker';
import { sharedWebcamTracker } from './core/handTracker';
import { setGamePaused } from './core/pauseState';
import { sharedPoseTracker } from './core/poseTracker';
import { motionRemote } from './core/remoteClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PauseMenu } from './components/PauseMenu';

// Screens that pull in the camera / MediaPipe stack are also loaded on demand
const CalibrationWizard = lazy(() =>
  import('./components/CalibrationWizard').then((m) => ({ default: m.CalibrationWizard }))
);
const CompanionView = lazy(() =>
  import('./components/CompanionView').then((m) => ({ default: m.CompanionView }))
);
const PhonePairModal = lazy(() =>
  import('./components/PhonePairModal').then((m) => ({ default: m.PhonePairModal }))
);
const FivePointCalibrator = lazy(() =>
  import('./components/FivePointCalibrator').then((m) => ({
    default: m.FivePointCalibrator,
  }))
);

// Each game is code-split so the main menu loads fast; Three.js / Rapier / MediaPipe load on demand
const ArcheryGame = lazy(() =>
  import('./games/archery/ArcheryGame').then((m) => ({ default: m.ArcheryGame }))
);
const BallGame = lazy(() =>
  import('./games/ball/BallGame').then((m) => ({ default: m.BallGame }))
);
const BaseballGame = lazy(() =>
  import('./games/baseball/BaseballGame').then((m) => ({ default: m.BaseballGame }))
);
const BasketballGame = lazy(() =>
  import('./games/basketball/BasketballGame').then((m) => ({ default: m.BasketballGame }))
);
const BowlingGame = lazy(() =>
  import('./games/bowling/BowlingGame').then((m) => ({ default: m.BowlingGame }))
);
const DanceGame = lazy(() =>
  import('./games/dance/DanceGame').then((m) => ({ default: m.DanceGame }))
);
const DartsGame = lazy(() =>
  import('./games/darts/DartsGame').then((m) => ({ default: m.DartsGame }))
);
const GolfGame = lazy(() =>
  import('./games/golf/GolfGame').then((m) => ({ default: m.GolfGame }))
);
const HoleInWallGame = lazy(() =>
  import('./games/holeinwall/HoleInWallGame').then((m) => ({ default: m.HoleInWallGame }))
);
const RacketSportsGame = lazy(() =>
  import('./games/racket/RacketSportsGame').then((m) => ({ default: m.RacketSportsGame }))
);
const AirRifleGame = lazy(() =>
  import('./games/rifle/AirRifleGame').then((m) => ({ default: m.AirRifleGame }))
);
const RedLightGame = lazy(() =>
  import('./games/redlight/RedLightGame').then((m) => ({ default: m.RedLightGame }))
);
const WhackAMoleGame = lazy(() =>
  import('./games/whackamole/WhackAMoleGame').then((m) => ({ default: m.WhackAMoleGame }))
);
const HurdlesGame = lazy(() =>
  import('./games/hurdles/HurdlesGame').then((m) => ({ default: m.HurdlesGame }))
);
import {
  CalibrationConfig,
  InputSourceType,
  PlayableGameView,
  RoomState,
  ScreenView,
} from './types';

interface LocalPlayerEntry {
  name: string;
  score: number;
  finished: boolean;
}

interface LocalSession {
  game: PlayableGameView;
  players: LocalPlayerEntry[];
  currentIndex: number;
  phase: 'handoff' | 'playing' | 'turn-done' | 'podium';
}

const WEBCAM_ONLY_GAMES: ScreenView[] = [
  'hole-in-wall',
  'dance',
  'redlight-greenlight',
  'hurdles',
];
const CAMERA_ONLY_GAMES: PlayableGameView[] = [
  'darts-classic',
  'darts-balloon',
  'ball-cans',
  'ball-grid',
];
const SELF_COUNTDOWN_GAMES: ScreenView[] = [
  'dance',
  'racket-tennis',
  'racket-pingpong',
  'racket-badminton',
  'baseball',
];

function isPlayableGame(v: ScreenView): v is PlayableGameView {
  return (
    v !== 'menu' &&
    v !== 'calibrate' &&
    v !== 'multiplayer' &&
    v !== 'phone-pair' &&
    v !== 'companion'
  );
}

function getCompanionCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('companion');
}

function getInviteRoomFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('room');
  return code && /^\d{6}$/.test(code) ? code : null;
}

export const App: React.FC = () => (
  <ErrorBoundary>
    <Suspense
      fallback={
        <div className="countdown-screen">
          <div className="countdown-sub">กำลังโหลด...</div>
        </div>
      }
    >
      <AppInner />
    </Suspense>
  </ErrorBoundary>
);

const AppInner: React.FC = () => {
  const companionCode = getCompanionCodeFromUrl();
  const inviteRoomCode = getInviteRoomFromUrl();
  const [view, setView] = useState<ScreenView>(
    companionCode ? 'companion' : inviteRoomCode ? 'multiplayer' : 'menu'
  );
  const [inputSource, setInputSource] = useState<InputSourceType | null>(null);
  const [pendingGame, setPendingGame] = useState<PlayableGameView | null>(null);
  const [pickerCameraSubstep, setPickerCameraSubstep] = useState(false);
  const [phonePairMode, setPhonePairMode] = useState<'gyro' | 'camera'>('gyro');
  const [pendingLocalConfig, setPendingLocalConfig] =
    useState<LocalMatchConfig | null>(null);
  const [localSession, setLocalSession] = useState<LocalSession | null>(null);
  const [countdownDone, setCountdownDone] = useState(false);
  const [countdownPhase, setCountdownPhase] = useState<'ready' | 'countdown'>('ready');
  const [returnAfterPair, setReturnAfterPair] = useState<ScreenView>('calibrate');
  const [returnFromCalibrate, setReturnFromCalibrate] = useState<ScreenView>('menu');
  const [calibration, setCalibration] = useState<CalibrationConfig>(() =>
    loadCalibration()
  );
  const [roomState, setRoomState] = useState<RoomState | null>(() =>
    motionRemote.getRoomState()
  );
  const [gamepadConnected, setGamepadConnected] = useState(false);
  const [gameRunId, setGameRunId] = useState(0);
  const [sessionCalibrated, setSessionCalibrated] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const unsub = motionRemote.onRoomUpdate((next) => {
      setRoomState(next);
      // If Host triggers rematch / back to lobby while guests are still in a game screen
      if (next && next.status === 'lobby') {
        setView((prev) => (isPlayableGame(prev) ? 'multiplayer' : prev));
      }
    });
    return unsub;
  }, []);

  // Enable global Gamepad menu navigation (D-Pad/Stick + A/X Select + B/O Back)
  useEffect(() => {
    gamepadMenuNav.start();
    const unsub = gamepadMenuNav.onConnectionChange(setGamepadConnected);
    return () => {
      unsub();
      gamepadMenuNav.stop();
    };
  }, []);

  // Sync configured gamepad action button (default R2 = 7)
  useEffect(() => {
    sharedGamepadTracker.setActionButton(calibration.gamepadActionButton ?? 7);
  }, [calibration.gamepadActionButton]);

  // Reset 3-second countdown whenever entering a new game or starting a new local player turn
  const currentLocalTurnKey = localSession
    ? `${localSession.currentIndex}-${localSession.phase}`
    : 'solo';
  useEffect(() => {
    if (isPlayableGame(view) && !SELF_COUNTDOWN_GAMES.includes(view)) {
      if (!localSession || localSession.phase === 'playing') {
        setCountdownDone(false);
        setCountdownPhase('ready');
      }
    } else {
      setCountdownDone(true);
    }
  }, [view, currentLocalTurnKey]);

  const handleScoreUpdate = useCallback((score: number, finished: boolean) => {
    if (motionRemote.getRoomState()) {
      motionRemote.sendScore(score, finished);
    }
    setLocalSession((prev) => {
      if (!prev || prev.phase !== 'playing') return prev;
      const players = prev.players.map((p, idx) =>
        idx === prev.currentIndex ? { ...p, score, finished } : p
      );
      return {
        ...prev,
        players,
        phase: finished ? 'turn-done' : 'playing',
      };
    });
  }, []);

  const startLocalSessionWithInput = (
    cfg: LocalMatchConfig,
    src: InputSourceType | null
  ) => {
    if (src) setInputSource(src);
    setLocalSession({
      game: cfg.game,
      players: cfg.playerNames.map((name) => ({
        name,
        score: 0,
        finished: false,
      })),
      currentIndex: 0,
      phase: 'handoff',
    });
    setView(cfg.game);
  };

  const openSettingsFrom = (origin: ScreenView) => {
    setReturnFromCalibrate(origin);
    setView('calibrate');
  };

  const handleNavigate = (target: ScreenView) => {
    if (target === 'calibrate') {
      openSettingsFrom('menu');
      return;
    }
    if (isPlayableGame(target)) {
      setLocalSession(null);
      if (WEBCAM_ONLY_GAMES.includes(target)) {
        setView(target);
      } else {
        setPendingLocalConfig(null);
        setPickerCameraSubstep(CAMERA_ONLY_GAMES.includes(target));
        setPendingGame(target);
      }
      return;
    }
    setView(target);
  };

  const handleStartLocalMatch = (cfg: LocalMatchConfig) => {
    if (WEBCAM_ONLY_GAMES.includes(cfg.game)) {
      startLocalSessionWithInput(cfg, 'webcam');
    } else {
      setPendingLocalConfig(cfg);
      setPickerCameraSubstep(CAMERA_ONLY_GAMES.includes(cfg.game));
      setPendingGame(cfg.game);
    }
  };

  const handleSelectInputForPendingGame = (
    src: InputSourceType,
    pairMode: 'gyro' | 'camera' = 'gyro'
  ) => {
    if (!pendingGame) return;
    const nextGame = pendingGame;
    const localCfg = pendingLocalConfig;
    setPendingGame(null);
    setPickerCameraSubstep(false);
    setPendingLocalConfig(null);

    if (src === 'phone-remote') {
      setPhonePairMode(pairMode);
      if (!motionRemote.isPhoneConnected()) {
        if (localCfg) {
          setLocalSession({
            game: localCfg.game,
            players: localCfg.playerNames.map((name) => ({
              name,
              score: 0,
              finished: false,
            })),
            currentIndex: 0,
            phase: 'handoff',
          });
        }
        setReturnAfterPair(nextGame);
        setView('phone-pair');
        return;
      }
    }

    if (localCfg) {
      startLocalSessionWithInput(localCfg, src);
    } else {
      setInputSource(src);
      setView(nextGame);
    }
  };

  if (companionCode && view === 'companion') {
    return <CompanionView pairCode={companionCode} />;
  }

  const effectiveInput: InputSourceType = inputSource ?? 'webcam';

  const renderGamepadHintBar = () => {
    if (!gamepadConnected) return null;
    return (
      <div className="gamepad-nav-hint" aria-hidden="true">
        <span>
          <kbd>D-Pad</kbd> เลื่อน
        </span>
        <span>
          <span className="ps-btn ps-btn--cross">
            <svg viewBox="0 0 16 16" width="11" height="11">
              <path
                d="M4 4 L12 12 M12 4 L4 12"
                stroke="#7cb2e8"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
          </span>
          เลือก
        </span>
        <span>
          <span className="ps-btn ps-btn--circle">
            <svg viewBox="0 0 16 16" width="11" height="11">
              <circle
                cx="8"
                cy="8"
                r="4.5"
                fill="none"
                stroke="#f26b6b"
                strokeWidth="2.1"
              />
            </svg>
          </span>
          ย้อนกลับ
        </span>
      </div>
    );
  };

  if (view === 'calibrate') {
    return (
      <>
        <CalibrationWizard
          calibration={calibration}
          inputSource={effectiveInput}
          onChangeInputSource={setInputSource}
          onOpenPhonePair={() => {
            setReturnAfterPair('calibrate');
            setView('phone-pair');
          }}
          onUpdateCalibration={setCalibration}
          onDone={() => setView(returnFromCalibrate)}
        />
        {renderGamepadHintBar()}
      </>
    );
  }

  if (view === 'phone-pair') {
    return (
      <>
        <PhonePairModal
          defaultMode={phonePairMode}
          onDone={(activatePhone) => {
            if (activatePhone) {
              setInputSource('phone-remote');
              setView(returnAfterPair);
            } else {
              setLocalSession(null);
              setView(returnAfterPair === 'calibrate' ? 'calibrate' : 'menu');
            }
          }}
        />
        {renderGamepadHintBar()}
      </>
    );
  }

  if (view === 'multiplayer') {
    return (
      <>
        <MultiplayerLobby
          initialRoomCode={inviteRoomCode}
          onExit={() => {
            setLocalSession(null);
            setView('menu');
          }}
          onStartOnlineMatch={(game) => {
            setLocalSession(null);
            if (WEBCAM_ONLY_GAMES.includes(game)) {
              setInputSource('webcam');
              setView(game);
            } else {
              // Let every player pick their own controller before the online match starts
              setPendingLocalConfig(null);
              setPickerCameraSubstep(CAMERA_ONLY_GAMES.includes(game));
              setPendingGame(game);
            }
          }}
          onStartLocalMatch={handleStartLocalMatch}
        />
        {pendingGame && renderInputPickerModal()}
        {renderGamepadHintBar()}
      </>
    );
  }

  function renderInputPickerModal() {
    if (!pendingGame) return null;
    const closePicker = () => {
      setPendingGame(null);
      setPickerCameraSubstep(false);
      setPendingLocalConfig(null);
    };
    return (
      <div
        className="summary-modal-backdrop"
        style={{ position: 'fixed' }}
        onClick={closePicker}
      >
        <div
          className="summary-modal"
          style={{ maxWidth: 480 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="picker-modal-head">
            <h2>
              {pickerCameraSubstep ? 'เลือกกล้องจับท่าทาง' : 'เลือกอุปกรณ์ควบคุม'}
            </h2>
            <button
              type="button"
              className="toolbar-icon-btn"
              style={{ width: 32, height: 32 }}
              onClick={closePicker}
              aria-label="ปิด"
            >
              <X size={16} />
            </button>
          </div>
          <p className="summary-sub" style={{ marginBottom: 18 }}>
            {pickerCameraSubstep
              ? 'เลือกใช้กล้องเว็บแคมของคอม หรือสแกน QR ใช้กล้องมือถือ'
              : 'เลือกวิธีเล่นที่ต้องการก่อนเข้าสนาม'}
          </p>

          {pickerCameraSubstep ? (
            <>
              <div className="input-picker-grid">
                <button
                  type="button"
                  className="input-picker-card"
                  onClick={() => handleSelectInputForPendingGame('webcam')}
                >
                  <Camera size={24} />
                  <strong>กล้องคอม (Webcam)</strong>
                  <span>ใช้เว็บแคมของโน้ตบุ๊ก/คอม</span>
                </button>
                <button
                  type="button"
                  className="input-picker-card"
                  onClick={() =>
                    handleSelectInputForPendingGame('phone-remote', 'camera')
                  }
                >
                  <Smartphone size={24} />
                  <strong>กล้องมือถือ (Phone Cam)</strong>
                  <span>สแกน QR ใช้กล้องมือถือจับท่าทาง</span>
                </button>
              </div>
              {!CAMERA_ONLY_GAMES.includes(pendingGame) && (
                <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setPickerCameraSubstep(false)}
                  >
                    ← กลับ
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="input-picker-grid input-picker-grid--three">
              <button
                type="button"
                className="input-picker-card"
                onClick={() => setPickerCameraSubstep(true)}
              >
                <Camera size={24} />
                <strong>กล้องจับท่าทาง</strong>
                <span>Webcam คอม หรือ กล้องมือถือ</span>
              </button>
              <button
                type="button"
                className="input-picker-card"
                onClick={() =>
                  handleSelectInputForPendingGame('phone-remote', 'gyro')
                }
              >
                <Smartphone size={24} />
                <strong>มือถือ Gyro</strong>
                <span>สแกน QR ใช้มือถือเป็นจอย Wii</span>
              </button>
              <button
                type="button"
                className="input-picker-card"
                onClick={() => handleSelectInputForPendingGame('gamepad')}
              >
                <Gamepad2 size={24} />
                <strong>Gamepad</strong>
                <span>จอย Gyro / DualSense / Joystick</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const exitToMenuOrLobby = () => {
    // Stop all active trackers, timers, and pause locks immediately on game exit
    setGamePaused(false);
    sharedWebcamTracker.stop();
    sharedPoseTracker.stop();
    sharedGamepadTracker.setGripOrientation('vertical-pistol');
    sharedGamepadTracker.stop(true);
    setCountdownDone(true);
    setCountdownPhase('ready');
    setPendingGame(null);
    setPickerCameraSubstep(false);
    setPendingLocalConfig(null);

    if (localSession) {
      setLocalSession(null);
      setView('multiplayer');
    } else if (roomState) {
      setView('multiplayer');
    } else {
      setView('menu');
    }
  };

  const renderLiveScoreboard = () => {
    if (localSession && view !== 'menu') {
      return (
        <div className="live-mp-board">
          <div className="live-mp-title">
            Local · ตาของ {localSession.players[localSession.currentIndex]?.name}
          </div>
          {localSession.players.map((p, idx) => (
            <div
              key={idx}
              className="live-mp-row"
              style={{
                color: idx === localSession.currentIndex ? '#facc15' : undefined,
                fontWeight: idx === localSession.currentIndex ? 700 : 400,
              }}
            >
              <span>
                {idx + 1}. {p.name}
              </span>
              <strong>{p.score}</strong>
            </div>
          ))}
        </div>
      );
    }

    if (!roomState || view === 'menu') return null;
    const sorted = [...roomState.players].sort((a, b) => b.score - a.score);
    const myId = motionRemote.getClientId();
    const isHost = Boolean(roomState.players.find((p) => p.id === myId)?.isHost);
    return (
      <>
        <div className="live-mp-board">
          <div className="live-mp-title">Room #{roomState.code}</div>
          {sorted.map((p, idx) => (
            <div key={p.id} className="live-mp-row">
              <span>
                {idx + 1}. {p.name}
                {p.finished ? ' ✓' : ''}
              </span>
              <strong>{p.score}</strong>
            </div>
          ))}
        </div>

        {roomState.status === 'finished' && (
          <div className="summary-modal-backdrop" style={{ zIndex: 45 }}>
            <div className="summary-modal">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#eab308', marginBottom: 6 }}>
                <Crown size={24} />
                <span style={{ fontWeight: 700, fontSize: 13 }}>
                  ผลการแข่งขันออนไลน์ · ห้อง #{roomState.code}
                </span>
              </div>
              <h2>{sorted[0]?.name} ชนะ!</h2>
              <div className="mp-players-list" style={{ margin: '14px 0 18px', textAlign: 'left' }}>
                {sorted.map((p, i) => (
                  <div key={p.id} className="mp-player-row">
                    <span>
                      {i === 0 ? 'อันดับ 1 · ' : `อันดับ ${i + 1} · `}
                      <strong>{p.name}</strong>
                    </span>
                    <strong>{p.score} pts</strong>
                  </div>
                ))}
              </div>
              <div className="summary-actions">
                <button className="btn-secondary" onClick={exitToMenuOrLobby}>
                  กลับหน้าห้อง
                </button>
                {isHost && (
                  <button
                    className="btn-primary"
                    onClick={() => {
                      motionRemote.rematchRoom();
                      setView('multiplayer');
                    }}
                  >
                    เลือกเกมใหม่ / แข่งต่อ
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </>
    );
  };

  const renderLocalOverlays = () => {
    if (!localSession) return null;
    const currentPlayer = localSession.players[localSession.currentIndex];
    const gameLabel =
      GAME_OPTIONS.find((g) => g.id === localSession.game)?.label ??
      localSession.game;

    if (localSession.phase === 'handoff') {
      return (
        <div className="summary-modal-backdrop" style={{ position: 'fixed', zIndex: 40 }}>
          <div className="summary-modal">
            <span className="telemetry-label">{gameLabel} · Local Pass-and-Play</span>
            <h2 style={{ marginTop: 6 }}>ตาของ {currentPlayer.name}</h2>
            <p className="summary-sub">
              ผู้เล่นคนที่ {localSession.currentIndex + 1} จาก {localSession.players.length} คน — ส่งต่ออุปกรณ์ให้เรียบร้อยแล้วกดเริ่ม
            </p>
            <div className="mp-players-list" style={{ marginBottom: 18 }}>
              {localSession.players.map((p, idx) => (
                <div key={idx} className="mp-player-row">
                  <span>
                    {p.name} {idx === localSession.currentIndex ? '(กำลังจะเล่น)' : ''}
                  </span>
                  <strong>{p.finished ? `${p.score} pts` : '—'}</strong>
                </div>
              ))}
            </div>
            <div className="summary-actions">
              <button
                className="btn-secondary"
                onClick={exitToMenuOrLobby}
              >
                ออก
              </button>
              <button
                className="btn-primary"
                onClick={() =>
                  setLocalSession((prev) =>
                    prev ? { ...prev, phase: 'playing' } : prev
                  )
                }
              >
                <Play size={16} />
                <span>เริ่มตาของ {currentPlayer.name}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (localSession.phase === 'turn-done') {
      const hasNext = localSession.currentIndex + 1 < localSession.players.length;
      const nextPlayer = hasNext
        ? localSession.players[localSession.currentIndex + 1]
        : null;

      return (
        <div className="summary-modal-backdrop" style={{ position: 'fixed', zIndex: 40 }}>
          <div className="summary-modal">
            <h2>จบตาของ {currentPlayer.name}!</h2>
            <div className="summary-score">{currentPlayer.score}</div>
            <p className="summary-sub">
              {nextPlayer
                ? `คิวถัดไป: ${nextPlayer.name}`
                : 'เล่นครบทุกคนแล้ว! กดดูสรุปผลผู้ชนะ'}
            </p>
            <div className="summary-actions">
              <button
                className="btn-primary"
                onClick={() =>
                  setLocalSession((prev) => {
                    if (!prev) return prev;
                    if (prev.currentIndex + 1 < prev.players.length) {
                      return {
                        ...prev,
                        currentIndex: prev.currentIndex + 1,
                        phase: 'handoff',
                      };
                    }
                    return { ...prev, phase: 'podium' };
                  })
                }
              >
                {nextPlayer
                  ? `ส่งต่อให้ ${nextPlayer.name} →`
                  : 'ดูสรุปผลผู้ชนะ →'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (localSession.phase === 'podium') {
      const ranked = [...localSession.players].sort((a, b) => b.score - a.score);
      const winner = ranked[0];
      return (
        <div className="summary-modal-backdrop" style={{ position: 'fixed', zIndex: 40 }}>
          <div className="summary-modal">
            <Crown size={32} style={{ color: '#eab308', marginBottom: 6 }} />
            <h2>ผู้ชนะคือ {winner.name}!</h2>
            <p className="summary-sub">{gameLabel}</p>
            <div className="mp-players-list" style={{ marginBottom: 18 }}>
              {ranked.map((p, idx) => (
                <div key={idx} className="mp-player-row">
                  <span>
                    #{idx + 1} {p.name}
                  </span>
                  <strong>{p.score} pts</strong>
                </div>
              ))}
            </div>
            <div className="summary-actions">
              <button className="btn-secondary" onClick={exitToMenuOrLobby}>
                เปลี่ยนเกม
              </button>
              <button
                className="btn-primary"
                onClick={() =>
                  setLocalSession((prev) =>
                    prev
                      ? {
                          ...prev,
                          currentIndex: 0,
                          phase: 'handoff',
                          players: prev.players.map((p) => ({
                            ...p,
                            score: 0,
                            finished: false,
                          })),
                        }
                      : prev
                  )
                }
              >
                แข่งเกมเดิมอีกรอบ
              </button>
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  const turnKey = localSession ? `local-turn-${localSession.currentIndex}` : 'solo';
  const gameKey = `${turnKey}-run${gameRunId}`;

  let gameNode: React.ReactNode = null;

  if (view === 'darts-classic' || view === 'darts-balloon') {
    gameNode = (
      <DartsGame
        key={gameKey}
        mode={view === 'darts-classic' ? 'classic10' : 'balloon'}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'ball-cans' || view === 'ball-grid') {
    gameNode = (
      <BallGame
        key={gameKey}
        mode={view === 'ball-cans' ? 'cans' : 'grid3x3'}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'bowling') {
    gameNode = (
      <BowlingGame
        key={gameKey}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'rifle-plushie' || view === 'rifle-target') {
    gameNode = (
      <AirRifleGame
        key={gameKey}
        mode={view === 'rifle-plushie' ? 'plushie' : 'target'}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'archery') {
    gameNode = (
      <ArcheryGame
        key={gameKey}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'golf-drive' || view === 'golf-putt') {
    gameNode = (
      <GolfGame
        key={gameKey}
        mode={view === 'golf-drive' ? 'drive' : 'putt'}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'hole-in-wall') {
    gameNode = (
      <HoleInWallGame
        key={gameKey}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'dance') {
    gameNode = (
      <DanceGame
        key={gameKey}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'baseball') {
    gameNode = (
      <BaseballGame
        key={gameKey}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'basketball') {
    gameNode = (
      <BasketballGame
        key={gameKey}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (
    view === 'racket-tennis' ||
    view === 'racket-pingpong' ||
    view === 'racket-badminton'
  ) {
    gameNode = (
      <RacketSportsGame
        key={gameKey}
        mode={
          view === 'racket-tennis'
            ? 'tennis'
            : view === 'racket-pingpong'
              ? 'pingpong'
              : 'badminton'
        }
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'redlight-greenlight') {
    gameNode = (
      <RedLightGame
        key={gameKey}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'whack-a-mole') {
    gameNode = (
      <WhackAMoleGame
        key={gameKey}
        calibration={calibration}
        inputSource={effectiveInput}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  } else if (view === 'hurdles') {
    gameNode = (
      <HurdlesGame
        key={gameKey}
        onExit={exitToMenuOrLobby}
        onOpenCalibration={() => openSettingsFrom(view)}
        onScoreUpdate={handleScoreUpdate}
      />
    );
  }

  if (gameNode) {
    const activeInput: InputSourceType = WEBCAM_ONLY_GAMES.includes(view)
      ? 'webcam'
      : effectiveInput;

    // First-time 5-point calibration per input source in this session (skip for full-body games)
    const needsFirstTimeCalib =
      isPlayableGame(view) &&
      !WEBCAM_ONLY_GAMES.includes(view) &&
      !sessionCalibrated[activeInput] &&
      (!localSession || localSession.phase === 'playing');

    if (needsFirstTimeCalib) {
      return (
        <FivePointCalibrator
          inputSource={activeInput}
          onComplete={(bounds) => {
            const nextCalib: CalibrationConfig = {
              ...calibration,
              fivePointBounds: bounds ?? undefined,
              zeroOffsetX: 0,
              zeroOffsetY: 0,
              isCalibrated: Boolean(bounds) || calibration.isCalibrated,
            };
            setCalibration(nextCalib);
            saveCalibration(nextCalib);
            setSessionCalibrated((prev) => ({ ...prev, [activeInput]: true }));
          }}
          onSkip={() => {
            const nextCalib: CalibrationConfig = {
              ...calibration,
              fivePointBounds: undefined,
            };
            setCalibration(nextCalib);
            saveCalibration(nextCalib);
            setSessionCalibrated((prev) => ({ ...prev, [activeInput]: true }));
          }}
        />
      );
    }

    const needsCountdown =
      isPlayableGame(view) &&
      !SELF_COUNTDOWN_GAMES.includes(view) &&
      !countdownDone &&
      (!localSession || localSession.phase === 'playing');

    const activeGameTitle =
      GAME_OPTIONS.find((g) => g.id === view)?.label ?? 'CHONKAN';

    // Only mount the 3D game scene once the Ready screen transitions to 3-2-1-GO countdown
    // so CountdownOverlay's webcam preview never competes with the game's CameraOverlay!
    const showGameUnderneath = !needsCountdown || countdownPhase === 'countdown';

    return (
      <>
        {showGameUnderneath && gameNode}
        {showGameUnderneath && renderLiveScoreboard()}
        {renderLocalOverlays()}
        {needsCountdown && (
          <CountdownOverlay
            game={view}
            gameTitle={activeGameTitle}
            inputSource={activeInput}
            onPhaseChange={setCountdownPhase}
            onComplete={() => setCountdownDone(true)}
            onBack={exitToMenuOrLobby}
          />
        )}
        <PauseMenu
          enabled={!needsCountdown && (!localSession || localSession.phase === 'playing')}
          gameTitle={activeGameTitle}
          onRestart={() => setGameRunId((n) => n + 1)}
          onExit={exitToMenuOrLobby}
        />
      </>
    );
  }

  return (
    <>
      <MainMenu onNavigate={handleNavigate} />
      {pendingGame && renderInputPickerModal()}
      {renderGamepadHintBar()}
    </>
  );
};

export default App;
