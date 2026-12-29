import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Crosshair,
  Gamepad2,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Volume2,
} from 'lucide-react';
import {
  computeZeroOffsetFromSamples,
  getWorldGeometry,
  resetCalibration,
  saveCalibration,
} from '../core/calibration';
import {
  GAMEPAD_BUTTON_OPTIONS,
  sharedGamepadTracker,
} from '../core/gamepadTracker';
import { DartGestureDetector } from '../core/gestureDetector';
import { soundEngine } from '../core/sound';
import {
  CalibrationConfig,
  HandFrame,
  InputSourceType,
  Vec2,
} from '../types';
import { CameraOverlay } from './CameraOverlay';

interface CalibrationWizardProps {
  calibration: CalibrationConfig;
  inputSource: InputSourceType;
  onChangeInputSource: (src: InputSourceType) => void;
  onOpenPhonePair: () => void;
  onUpdateCalibration: (next: CalibrationConfig) => void;
  onDone: () => void;
}

type SettingsTab = 'controller' | 'calibrate' | 'gameplay';

const REQUIRED_ZERO_DARTS = 3;

export const CalibrationWizard: React.FC<CalibrationWizardProps> = ({
  calibration,
  inputSource,
  onChangeInputSource,
  onOpenPhonePair,
  onUpdateCalibration,
  onDone,
}) => {
  const [tab, setTab] = useState<SettingsTab>('controller');
  const [draft, setDraft] = useState<CalibrationConfig>({ ...calibration });
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [zeroingOpen, setZeroingOpen] = useState(false);
  const [aim, setAim] = useState<Vec2>({ x: 0, y: 0 });
  const [isHolding, setIsHolding] = useState(false);
  const [samples, setSamples] = useState<Vec2[]>([]);
  const [steadyProgress, setSteadyProgress] = useState<number | null>(null);
  const [calibResult, setCalibResult] = useState<{
    spreadCm: number;
    quality: 'good' | 'fair' | 'poor';
  } | null>(null);
  const steadyBufferRef = useRef<{ start: number; pts: Vec2[] } | null>(null);
  const [gyroStatus, setGyroStatus] = useState<string>(() =>
    sharedGamepadTracker.isGyroHIDConnected()
      ? `เชื่อมต่อ Gyro แล้ว: ${sharedGamepadTracker.getHIDProductName()}`
      : ''
  );
  const [gyroDebug, setGyroDebug] = useState('');

  const detectorRef = useRef(new DartGestureDetector());
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const geo = getWorldGeometry(draft);

  // Persist draft updates cleanly
  const updateDraft = (patch: Partial<CalibrationConfig>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      saveCalibration(next);
      onUpdateCalibration(next);
      return next;
    });
  };

  useEffect(() => {
    if (inputSource !== 'gamepad') return;
    const id = window.setInterval(() => {
      setGyroDebug(sharedGamepadTracker.getGyroDebugText());
    }, 150);
    return () => window.clearInterval(id);
  }, [inputSource]);

  const handleSampleHit = useCallback(
    (hitPoint: Vec2) => {
      soundEngine.playDartHit('single');
      setSamples((prev) => {
        if (prev.length >= REQUIRED_ZERO_DARTS) return prev;
        const next = [...prev, hitPoint];
        if (next.length === REQUIRED_ZERO_DARTS) {
          const offsets = computeZeroOffsetFromSamples(next, draftRef.current);
          const finalized: CalibrationConfig = {
            ...draftRef.current,
            zeroOffsetX: offsets.zeroOffsetX,
            zeroOffsetY: offsets.zeroOffsetY,
            isCalibrated: true,
          };
          setDraft(finalized);
          saveCalibration(finalized);
          onUpdateCalibration(finalized);
          setCalibResult({ spreadCm: offsets.spreadCm, quality: offsets.quality });
          soundEngine.playDartHit('bullseye');
        }
        return next;
      });
    },
    [onUpdateCalibration]
  );

  const handleHandFrame = useCallback(
    (frame: HandFrame) => {
      const { state, throwEvent } = detectorRef.current.update(
        frame,
        draftRef.current
      );
      setAim(state.aimOnBoard);
      setIsHolding(state.isHolding);

      // Multi-frame steady-hand zeroing (~1.2s averaging with outlier rejection)
      if (tab === 'calibrate' && zeroingOpen && steadyBufferRef.current && frame.detected) {
        const buf = steadyBufferRef.current;
        buf.pts.push({ ...state.aimOnBoard });
        const elapsed = frame.timestamp - buf.start;
        const pct = Math.min(100, Math.round((elapsed / 1200) * 100));
        setSteadyProgress(pct);
        if (elapsed >= 1200 && buf.pts.length >= 8) {
          steadyBufferRef.current = null;
          setSteadyProgress(null);
          const offsets = computeZeroOffsetFromSamples(buf.pts, draftRef.current);
          const finalized: CalibrationConfig = {
            ...draftRef.current,
            zeroOffsetX: offsets.zeroOffsetX,
            zeroOffsetY: offsets.zeroOffsetY,
            isCalibrated: true,
          };
          setDraft(finalized);
          saveCalibration(finalized);
          onUpdateCalibration(finalized);
          setCalibResult({ spreadCm: offsets.spreadCm, quality: offsets.quality });
          setSamples([
            { x: 0, y: 0 },
            { x: 0, y: 0 },
            { x: 0, y: 0 },
          ]);
          soundEngine.playDartHit('bullseye');
        }
        return;
      }

      if (tab === 'calibrate' && zeroingOpen && throwEvent) {
        soundEngine.playThrow();
        handleSampleHit(throwEvent.predictedHitOnBoard);
      }
    },
    [tab, zeroingOpen, handleSampleHit]
  );

  const handleResetAll = () => {
    const fresh = resetCalibration();
    sharedGamepadTracker.setActionButton(fresh.gamepadActionButton);
    setDraft(fresh);
    setSamples([]);
    onUpdateCalibration(fresh);
  };

  const handleSaveAndClose = () => {
    const finalized: CalibrationConfig = { ...draft, isCalibrated: true };
    saveCalibration(finalized);
    onUpdateCalibration(finalized);
    onDone();
  };

  const toPercent = (v: number) => Math.max(4, Math.min(96, 50 + (v / 0.65) * 50));

  return (
    <div className="calibrate-page">
      <div className="top-bar">
        <button className="btn-ghost" onClick={handleSaveAndClose}>
          <ArrowLeft size={18} />
          <span>กลับหน้าหลัก</span>
        </button>

        <div className="settings-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === 'controller'}
            className={tab === 'controller' ? 'active' : ''}
            onClick={() => setTab('controller')}
          >
            <Gamepad2 size={15} />
            <span>อุปกรณ์ควบคุม</span>
          </button>
          <button
            role="tab"
            aria-selected={tab === 'calibrate'}
            className={tab === 'calibrate' ? 'active' : ''}
            onClick={() => setTab('calibrate')}
          >
            <Crosshair size={15} />
            <span>พื้นที่เล่น & Calibrate</span>
          </button>
          <button
            role="tab"
            aria-selected={tab === 'gameplay'}
            className={tab === 'gameplay' ? 'active' : ''}
            onClick={() => setTab('gameplay')}
          >
            <SlidersHorizontal size={15} />
            <span>การแสดงผล & เสียง</span>
          </button>
        </div>

        <button className="btn-primary" onClick={handleSaveAndClose}>
          เสร็จสิ้น
        </button>
      </div>

      <div className="calibrate-grid">
        <div className="calibrate-panel">
          {/* TAB 1: CONTROLLER & INPUT */}
          {tab === 'controller' && (
            <>
              <div className="panel-title">
                <Gamepad2 size={20} />
                <h2>อุปกรณ์ควบคุม (Controller)</h2>
              </div>
              <p className="panel-desc">
                เลือกวิธีควบคุมเกมหลัก และปรับความไวหรือเชื่อมต่อเซ็นเซอร์ Gyro
              </p>

              <div className="settings-section">
                <span className="settings-section-label">ประเภทอุปกรณ์</span>
                <div className="controller-bar controller-bar--three" role="group">
                  <button
                    className={inputSource === 'webcam' ? 'active' : ''}
                    onClick={() => onChangeInputSource('webcam')}
                  >
                    <Camera size={15} />
                    <span>Webcam</span>
                  </button>
                  <button
                    className={inputSource === 'phone-remote' ? 'active' : ''}
                    onClick={() => onChangeInputSource('phone-remote')}
                  >
                    <Smartphone size={15} />
                    <span>มือถือ Gyro</span>
                  </button>
                  <button
                    className={inputSource === 'gamepad' ? 'active' : ''}
                    onClick={() => onChangeInputSource('gamepad')}
                  >
                    <Gamepad2 size={15} />
                    <span>Gamepad</span>
                  </button>
                </div>
              </div>

              {inputSource === 'phone-remote' && (
                <div className="gamepad-config-box">
                  <span className="settings-section-label">
                    เชื่อมต่อมือถือ (Gyro Wii-Style / กล้องมือถือ)
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ width: '100%' }}
                    onClick={onOpenPhonePair}
                  >
                    <Smartphone size={15} />
                    <span>เปิดหน้าสแกน QR จับคู่มือถือ</span>
                  </button>
                </div>
              )}

              {inputSource === 'gamepad' && (
                <div className="gamepad-config-box">
                  <span className="settings-section-label">
                    ตั้งค่าจอย & Gyroscope (WebHID)
                  </span>
                  <div className="gamepad-config-row">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        try {
                          const name = await sharedGamepadTracker.connectGyroHID();
                          setGyroStatus(`เชื่อมต่อ Gyro สำเร็จ: ${name}`);
                        } catch (err) {
                          setGyroStatus(
                            err instanceof Error
                              ? err.message
                              : 'เชื่อมต่อ WebHID ไม่สำเร็จ'
                          );
                        }
                      }}
                    >
                      <Gamepad2 size={15} />
                      <span>เชื่อมต่อ Gyro จอย</span>
                    </button>

                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => sharedGamepadTracker.recenterGyro()}
                    >
                      ตั้งศูนย์ Gyro ใหม่
                    </button>
                  </div>

                  {gyroStatus && (
                    <small style={{ color: '#a1a1aa', display: 'block', marginTop: 8 }}>
                      {gyroStatus}
                    </small>
                  )}
                  {gyroDebug && (
                    <small className="mono-text" style={{ display: 'block', marginTop: 4, fontSize: 11 }}>
                      {gyroDebug}
                    </small>
                  )}

                  <label className="field-label" style={{ marginTop: 12 }}>
                    <span>ปุ่ม Action / ยิงปืน (กด Triangle/Y เพื่อตั้งศูนย์ Gyro):</span>
                    <select
                      className="text-input"
                      value={draft.gamepadActionButton}
                      onChange={(e) => {
                        const btnIdx = Number(e.target.value);
                        sharedGamepadTracker.setActionButton(btnIdx);
                        updateDraft({ gamepadActionButton: btnIdx });
                      }}
                    >
                      {GAMEPAD_BUTTON_OPTIONS.map((opt) => (
                        <option key={opt.index} value={opt.index}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <div className="slider-group" style={{ marginTop: 18 }}>
                <label>
                  <span>ความไวในการเล็งและเหวี่ยง (Sensitivity)</span>
                  <strong>{draft.sensitivity.toFixed(2)}x</strong>
                </label>
                <input
                  type="range"
                  min={0.7}
                  max={1.5}
                  step={0.05}
                  value={draft.sensitivity}
                  onChange={(e) =>
                    updateDraft({ sensitivity: Number(e.target.value) })
                  }
                />
              </div>
            </>
          )}

          {/* TAB 2: SPACE & CALIBRATION */}
          {tab === 'calibrate' && (
            <>
              <div className="panel-title">
                <Crosshair size={20} />
                <h2>พื้นที่เล่น & Calibrate</h2>
              </div>
              <p className="panel-desc">
                ระบุความสูงโต๊ะและระยะที่ยืน เพื่อให้ฟิสิกส์วิถีโค้ง 3D ตรงกับระยะจริงของคุณ
              </p>

              {!zeroingOpen ? (
                <>
                  <div className="slider-group">
                    <label>
                      <span>ความสูงโต๊ะที่วางกล้อง/โน้ตบุ๊ก</span>
                      <strong>{draft.tableHeightCm} cm</strong>
                    </label>
                    <input
                      type="range"
                      min={40}
                      max={120}
                      step={1}
                      value={draft.tableHeightCm}
                      onChange={(e) =>
                        updateDraft({ tableHeightCm: Number(e.target.value) })
                      }
                    />
                    <small>โต๊ะทำงานทั่วไป ≈ 72–78 cm</small>
                  </div>

                  <div className="slider-group">
                    <label>
                      <span>ระยะห่างจากที่ยืนถึงกล้อง</span>
                      <strong>
                        {(draft.playerDistanceCm / 100).toFixed(2)} m ({draft.playerDistanceCm} cm)
                      </strong>
                    </label>
                    <input
                      type="range"
                      min={100}
                      max={350}
                      step={5}
                      value={draft.playerDistanceCm}
                      onChange={(e) =>
                        updateDraft({ playerDistanceCm: Number(e.target.value) })
                      }
                    />
                  </div>

                  <div className="slider-group">
                    <label>
                      <span>ส่วนสูงผู้เล่น</span>
                      <strong>{draft.playerHeightCm} cm</strong>
                    </label>
                    <input
                      type="range"
                      min={130}
                      max={205}
                      step={1}
                      value={draft.playerHeightCm}
                      onChange={(e) =>
                        updateDraft({ playerHeightCm: Number(e.target.value) })
                      }
                    />
                  </div>

                  <div className="geometry-summary">
                    <div>
                      <span>ระดับกล้อง</span>
                      <strong>{(geo.cameraHeightM * 100).toFixed(0)} cm</strong>
                    </div>
                    <div>
                      <span>ระดับปล่อยมือ</span>
                      <strong>{(geo.releaseHeightM * 100).toFixed(0)} cm</strong>
                    </div>
                    <div>
                      <span>มุมเงยกล้อง</span>
                      <strong>{((geo.cameraElevationRad * 180) / Math.PI).toFixed(1)}°</strong>
                    </div>
                  </div>

                  <div className="panel-actions">
                    <button
                      className="btn-secondary"
                      onClick={() => {
                        setSamples([]);
                        setZeroingOpen(true);
                      }}
                    >
                      <Crosshair size={15} />
                      <span>ปาทดสอบ 3 ลูก (ปรับศูนย์เล็ง Auto-Zero)</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="panel-desc" style={{ marginBottom: 10 }}>
                    ยืนในตำแหน่งจริง เล็งจุดแดงตรงกลาง จีบนิ้ว (หรือกดปุ่ม Action) แล้วปล่อย 3 ครั้ง
                  </p>

                  <div className="zeroing-board">
                    <div className="z-ring z-ring-outer" />
                    <div className="z-ring z-ring-mid" />
                    <div className="z-ring z-ring-bull" />
                    <div className="z-cross-h" />
                    <div className="z-cross-v" />

                    {samples.map((s, idx) => (
                      <div
                        key={idx}
                        className="z-sample-dot"
                        style={{
                          left: `${toPercent(s.x)}%`,
                          top: `${100 - toPercent(s.y)}%`,
                        }}
                      >
                        {idx + 1}
                      </div>
                    ))}

                    <div
                      className={`z-aim-cursor ${isHolding ? 'holding' : ''}`}
                      style={{
                        left: `${toPercent(aim.x)}%`,
                        top: `${100 - toPercent(aim.y)}%`,
                      }}
                    />
                  </div>

                  <div className="zeroing-status">
                    {steadyProgress !== null ? (
                      <span>
                        กำลังเก็บค่าเฉลี่ยหลายเฟรม... ถือมือนิ่งๆ ตรงกลาง <strong>{steadyProgress}%</strong>
                      </span>
                    ) : samples.length < REQUIRED_ZERO_DARTS ? (
                      <span>
                        ปาไปแล้ว <strong>{samples.length} / {REQUIRED_ZERO_DARTS}</strong> ลูก (หรือกดปุ่มตั้งศูนย์แบบถือมือนิ่งด้านล่าง)
                      </span>
                    ) : (
                      <div>
                        <span className="zeroing-done">
                          <CheckCircle2 size={18} />
                          ปรับศูนย์เล็งเรียบร้อย! (Offset X: {(draft.zeroOffsetX * 100).toFixed(1)}cm, Y: {(draft.zeroOffsetY * 100).toFixed(1)}cm)
                        </span>
                        {calibResult && (
                          <div className={`calib-quality calib-quality--${calibResult.quality}`}>
                            <span>ความนิ่งของการตั้งศูนย์:</span>
                            <strong>
                              {calibResult.quality === 'good'
                                ? `ดีมาก (±${calibResult.spreadCm.toFixed(1)} cm)`
                                : calibResult.quality === 'fair'
                                  ? `พอใช้ (±${calibResult.spreadCm.toFixed(1)} cm)`
                                  : `มือสั่นเกินไป (±${calibResult.spreadCm.toFixed(1)} cm) แนะนำลองใหม่`}
                            </strong>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="panel-actions">
                    <button
                      className="btn-primary"
                      disabled={steadyProgress !== null}
                      onClick={() => {
                        setSamples([]);
                        setCalibResult(null);
                        steadyBufferRef.current = { start: performance.now(), pts: [] };
                        setSteadyProgress(0);
                      }}
                    >
                      <Crosshair size={15} />
                      <span>ตั้งศูนย์แบบถือมือนิ่ง 1.2 วิ (แม่นยำสูง)</span>
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() => {
                        steadyBufferRef.current = null;
                        setSteadyProgress(null);
                        setZeroingOpen(false);
                      }}
                    >
                      ← กลับไปตั้งค่าระยะ
                    </button>
                    {samples.length > 0 && (
                      <button
                        className="btn-ghost"
                        onClick={() => {
                          setSamples([]);
                          setCalibResult(null);
                        }}
                      >
                        ทดสอบใหม่
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {/* TAB 3: GAMEPLAY & AUDIO */}
          {tab === 'gameplay' && (
            <>
              <div className="panel-title">
                <Volume2 size={20} />
                <h2>การแสดงผล & เสียง</h2>
              </div>
              <p className="panel-desc">
                ปรับตัวช่วยการเล็งในสนาม 3D และเสียงเอฟเฟกต์ของเกม
              </p>

              <div className="setting-toggle-row">
                <div className="setting-toggle-text">
                  <span>แสดงตำแหน่งช่วยเล็ง (Aim Assist)</span>
                  <small>
                    {draft.showAimAssist
                      ? 'เปิดอยู่: แสดงวงกลมเป้าเล็งและเส้นประมุมปล่อยในสนาม 3D'
                      : 'ปิดอยู่: ซ่อนเป้าช่วยเล็งทั้งหมดเพื่อความสมจริงสูงสุด'}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.showAimAssist}
                  className={`switch-btn ${draft.showAimAssist ? 'on' : 'off'}`}
                  onClick={() =>
                    updateDraft({ showAimAssist: !draft.showAimAssist })
                  }
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="setting-toggle-row">
                <div className="setting-toggle-text">
                  <span>เสียงเอฟเฟกต์ (Sound Effects)</span>
                  <small>
                    {!muted
                      ? 'เปิดเสียงเอฟเฟกต์และเสียงนับถอยหลัง 3-2-1'
                      : 'ปิดเสียงทั้งหมด'}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!muted}
                  className={`switch-btn ${!muted ? 'on' : 'off'}`}
                  onClick={() => {
                    const nextMuted = !muted;
                    setMuted(nextMuted);
                    soundEngine.setMuted(nextMuted);
                  }}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="panel-actions" style={{ marginTop: 22 }}>
                <button className="btn-ghost" onClick={handleResetAll}>
                  <RotateCcw size={15} />
                  <span>รีเซ็ตการตั้งค่าทั้งหมดเป็นค่าเริ่มต้น</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right Live Preview Column */}
        <div className="calibrate-preview">
          <CameraOverlay
            active={true}
            inputSource={inputSource}
            onHandFrame={handleHandFrame}
          />

          <div className="setup-diagram">
            <h4>ภาพจำลองระยะโต๊ะและผู้เล่น</h4>
            <svg viewBox="0 0 360 150" className="diagram-svg">
              <line x1="15" y1="130" x2="345" y2="130" stroke="#475569" strokeWidth="2" />
              <rect
                x="35"
                y={130 - draft.tableHeightCm * 0.65}
                width="60"
                height={draft.tableHeightCm * 0.65}
                fill="#1e293b"
                stroke="#38bdf8"
                strokeWidth="2"
                rx="3"
              />
              <path
                d={`M 55 ${130 - draft.tableHeightCm * 0.65} L 78 ${130 - draft.tableHeightCm * 0.65} L 72 ${130 - draft.tableHeightCm * 0.65 - 18}`}
                fill="none"
                stroke="#facc15"
                strokeWidth="3"
              />
              <line
                x1="80"
                y1="142"
                x2={Math.min(315, 90 + draft.playerDistanceCm * 0.62)}
                y2="142"
                stroke="#38bdf8"
                strokeDasharray="4 3"
              />
              {(() => {
                const px = Math.min(315, 90 + draft.playerDistanceCm * 0.62);
                const headY = 130 - draft.playerHeightCm * 0.56;
                return (
                  <g stroke="#fb7185" strokeWidth="2.5" fill="none">
                    <circle cx={px} cy={headY} r="7" fill="#fb7185" />
                    <line x1={px} y1={headY + 7} x2={px} y2={headY + 46} />
                    <line x1={px} y1={headY + 20} x2={px - 18} y2={headY + 14} />
                    <line x1={px} y1={headY + 46} x2={px - 10} y2={130} />
                    <line x1={px} y1={headY + 46} x2={px + 10} y2={130} />
                  </g>
                );
              })()}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
};
