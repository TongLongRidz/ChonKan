import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Monitor,
  Play,
  PlusCircle,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';
import { motionRemote } from '../core/remoteClient';
import { PlayableGameView, RoomState } from '../types';

export interface LocalMatchConfig {
  game: PlayableGameView;
  playerNames: string[];
}

interface MultiplayerLobbyProps {
  initialRoomCode?: string | null;
  onExit: () => void;
  onStartOnlineMatch: (game: PlayableGameView) => void;
  onStartLocalMatch: (config: LocalMatchConfig) => void;
}

type LobbyStep = 'choose' | 'local-setup' | 'create' | 'join-code' | 'join-name';

export const GAME_OPTIONS: { id: PlayableGameView; label: string }[] = [
  { id: 'darts-classic', label: 'ปาเป้า 10 ลูก (Classic)' },
  { id: 'darts-balloon', label: 'ปาลูกโป่ง 60 วิ (Balloon Pop)' },
  { id: 'ball-cans', label: 'ปาบอลล้มกระป๋อง (Can Knockdown)' },
  { id: 'ball-grid', label: 'ปาบอล 3×3 ช่อง (Bingo)' },
  { id: 'bowling', label: 'โบว์ลิ่ง 10 พิน (Bowling)' },
  { id: 'rifle-plushie', label: 'ยิงปืนลมตุ๊กตา (Plushie Gallery)' },
  { id: 'rifle-target', label: 'ยิงปืนลมเป้า (Target Range)' },
  { id: 'archery', label: 'ยิงธนู 10m–30m (Archery)' },
  { id: 'golf-drive', label: 'ตีกอล์ฟ (Driving Range)' },
  { id: 'golf-putt', label: 'ตีกอล์ฟ (Putting Challenge)' },
  { id: 'racket-tennis', label: 'เทนนิส (Tennis)' },
  { id: 'racket-pingpong', label: 'ปิงปอง (Ping Pong)' },
  { id: 'racket-badminton', label: 'แบดมินตัน (Badminton)' },
  { id: 'baseball', label: 'เบสบอล (Home Run Derby)' },
  { id: 'basketball', label: 'บาสเกตบอล (60s Shootout)' },
  { id: 'hole-in-wall', label: 'Hole in the Wall' },
  { id: 'dance', label: 'เกมเต้น (Rhythm Dance)' },
  { id: 'redlight-greenlight', label: 'เออีไอโอยู หยุด! (Red Light)' },
  { id: 'whack-a-mole', label: 'ทุบตุ่น 9 หลุม (Whack-a-Mole)' },
  { id: 'hurdles', label: 'วิ่งข้ามรั้ว 100 ม. (Hurdles)' },
];

function generateSixDigitCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  initialRoomCode,
  onExit,
  onStartOnlineMatch,
  onStartLocalMatch,
}) => {
  const [step, setStep] = useState<LobbyStep>(
    initialRoomCode && /^\d{6}$/.test(initialRoomCode) ? 'join-name' : 'choose'
  );
  const [generatedCode, setGeneratedCode] = useState<string>('');
  const [playerName, setPlayerName] = useState('');
  const [joinCode, setJoinCode] = useState(
    initialRoomCode && /^\d{6}$/.test(initialRoomCode) ? initialRoomCode : ''
  );
  const [checkingCode, setCheckingCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Local Pass-and-Play state
  const [localCount, setLocalCount] = useState<2 | 3 | 4>(2);
  const [localNames, setLocalNames] = useState<string[]>([
    'Player 1',
    'Player 2',
    'Player 3',
    'Player 4',
  ]);
  const [localGame, setLocalGame] = useState<PlayableGameView>('darts-classic');

  const [room, setRoom] = useState<RoomState | null>(() =>
    motionRemote.getRoomState()
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const myId = motionRemote.getClientId();
  const isHost = Boolean(room?.players.find((p) => p.id === myId)?.isHost);

  useEffect(() => {
    const unsubRoom = motionRemote.onRoomUpdate((nextRoom) => {
      setRoom(nextRoom);
      if (nextRoom && nextRoom.status === 'playing') {
        onStartOnlineMatch(nextRoom.game);
      }
    });
    const unsubErr = motionRemote.onError(setErrorMsg);
    return () => {
      unsubRoom();
      unsubErr();
    };
  }, [onStartOnlineMatch]);

  const handleOpenCreate = () => {
    setErrorMsg(null);
    setGeneratedCode(generateSixDigitCode());
    setPlayerName('');
    setStep('create');
  };

  const handleOpenJoin = () => {
    setErrorMsg(null);
    setJoinCode('');
    setPlayerName('');
    setStep('join-code');
  };

  const handleConfirmLocal = (e: React.FormEvent) => {
    e.preventDefault();
    const names = localNames
      .slice(0, localCount)
      .map((n, i) => n.trim() || `Player ${i + 1}`);
    onStartLocalMatch({ game: localGame, playerNames: names });
  };

  const handleConfirmCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = playerName.trim();
    if (!cleanName) {
      setErrorMsg('กรุณากรอกชื่อหัวห้องก่อนสร้างห้อง');
      return;
    }
    setErrorMsg(null);
    try {
      await motionRemote.createRoom(cleanName, 'darts-classic', generatedCode);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (กรุณารัน npm run server)'
      );
    }
  };

  const handleVerifyJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      setErrorMsg('กรุณากรอกเลขห้อง 6 หลักให้ครบ');
      return;
    }
    setErrorMsg(null);
    setCheckingCode(true);
    try {
      const res = await motionRemote.checkRoom(clean);
      if (!res.exists) {
        setErrorMsg(`ไม่พบห้องหมายเลข ${clean} กรุณาตรวจสอบเลขห้องอีกครั้ง`);
      } else {
        setJoinCode(clean);
        setStep('join-name');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (กรุณารัน npm run server)'
      );
    } finally {
      setCheckingCode(false);
    }
  };

  const handleConfirmJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = playerName.trim();
    if (!cleanName) {
      setErrorMsg('กรุณากรอกชื่อผู้เล่นก่อนเข้าร่วมห้อง');
      return;
    }
    setErrorMsg(null);
    try {
      await motionRemote.joinRoom(joinCode, cleanName);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'
      );
    }
  };

  const handleCopyCode = () => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleCopyInviteLink = () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.code}`;
    void navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleLeaveAndBack = () => {
    if (room) {
      motionRemote.leaveRoom();
    }
    onExit();
  };

  return (
    <div className="calibrate-page">
      <div className="top-bar">
        <button className="btn-ghost" onClick={handleLeaveAndBack}>
          <ArrowLeft size={18} />
          <span>กลับหน้าหลัก</span>
        </button>
        <div className="step-indicator">
          <span className="active">เล่นกับเพื่อน (Local & Online)</span>
        </div>
        <div />
      </div>

      <div className="phone-pair-card">
        {errorMsg && (
          <div className="error-banner">
            <WifiOff size={18} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Active Online Room Lobby */}
        {room ? (
          <div className="mp-room-panel">
            <div className="mp-room-header">
              <div>
                <span className="telemetry-label">เลขห้อง 6 หลัก (ส่งให้เพื่อนเข้าร่วม)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div className="mp-room-code">{room.code}</div>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={handleCopyCode}
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอกเลข'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '7px 12px', fontSize: 12.5 }}
                    onClick={handleCopyInviteLink}
                  >
                    {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedLink ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์ชวนเพื่อน'}</span>
                  </button>
                </div>
              </div>
              <button
                className="btn-secondary"
                onClick={() => {
                  motionRemote.leaveRoom();
                  setStep('choose');
                }}
              >
                ออกจากห้อง
              </button>
            </div>

            <div className="mp-game-select">
              <label>เกมที่จะแข่ง {isHost ? '(หัวห้องเลือกได้)' : '(รอหัวห้องเลือก)'}:</label>
              <select
                className="text-input"
                value={room.game}
                disabled={!isHost}
                onChange={(e) =>
                  motionRemote.selectRoomGame(e.target.value as PlayableGameView)
                }
              >
                {GAME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="mp-players-list">
              <h4>สมาชิกในห้อง ({room.players.length} คน)</h4>
              {room.players.map((p) => (
                <div key={p.id} className="mp-player-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    {p.isHost && <Crown size={15} style={{ color: '#eab308' }} />}
                    <strong>{p.name}</strong>
                    {p.isHost && <span className="mono-text">(หัวห้อง)</span>}
                    {p.id === myId && <span className="mono-text">· คุณ</span>}
                  </span>
                  <strong>{p.score} pts</strong>
                </div>
              ))}
            </div>

            {isHost ? (
              <button
                className="btn-primary"
                onClick={() => motionRemote.startRoom()}
              >
                <Play size={16} />
                <span>เริ่มแข่งพร้อมกันเลย!</span>
              </button>
            ) : (
              <p className="panel-desc" style={{ margin: 0 }}>
                เข้าร่วมห้องสำเร็จแล้ว — รอหัวห้องกดเริ่มเกม...
              </p>
            )}
          </div>
        ) : step === 'choose' ? (
          <>
            <div className="panel-title">
              <Users size={22} />
              <h2>เลือกวิธีเล่นกับเพื่อน</h2>
            </div>
            <p className="panel-desc">
              เล่นผลัดกันบนคอมเครื่องเดียวกันได้เลย หรือสร้าง/เข้าห้องออนไลน์ด้วยเลข 6 หลัก
            </p>

            <div className="mp-entry-grid mp-entry-grid--three">
              <div className="mp-box">
                <div className="panel-title">
                  <Monitor size={20} />
                  <h3>เล่นเครื่องเดียวกัน (Local)</h3>
                </div>
                <p className="panel-desc" style={{ margin: '4px 0 8px' }}>
                  ผลัดกันเล่น 2–4 คนบนเครื่องนี้ ไม่ต้องต่อเซิร์ฟเวอร์ แข่งสรุปคะแนนผู้ชนะทันที
                </p>
                <button
                  className="btn-primary"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep('local-setup');
                  }}
                >
                  เล่นเครื่องเดียวกัน
                </button>
              </div>

              <div className="mp-box">
                <div className="panel-title">
                  <PlusCircle size={20} />
                  <h3>สร้างห้องออนไลน์</h3>
                </div>
                <p className="panel-desc" style={{ margin: '4px 0 8px' }}>
                  สุ่มเลขห้อง 6 หลักให้คุณเป็นหัวห้อง ชวนเพื่อนข้ามเครื่องมาแข่งสดพร้อมกัน
                </p>
                <button className="btn-secondary" onClick={handleOpenCreate}>
                  สร้างห้อง 6 หลัก
                </button>
              </div>

              <div className="mp-box">
                <div className="panel-title">
                  <UserPlus size={20} />
                  <h3>เข้าร่วมกับเพื่อน</h3>
                </div>
                <p className="panel-desc" style={{ margin: '4px 0 8px' }}>
                  กรอกเลขห้อง 6 หลักจากหัวห้อง แล้วกรอกชื่อเพื่อเข้าห้องแข่ง
                </p>
                <button className="btn-secondary" onClick={handleOpenJoin}>
                  เข้าร่วมห้อง
                </button>
              </div>
            </div>
          </>
        ) : step === 'local-setup' ? (
          <form onSubmit={handleConfirmLocal} className="mp-room-panel">
            <div className="panel-title">
              <Monitor size={20} />
              <h2>ตั้งค่าเล่นเครื่องเดียวกัน (Pass-and-Play)</h2>
            </div>

            <div className="mp-game-select">
              <label>จำนวนผู้เล่น:</label>
              <div className="segmented-control" style={{ alignSelf: 'flex-start' }}>
                {([2, 3, 4] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    className={localCount === cnt ? 'active' : ''}
                    onClick={() => setLocalCount(cnt)}
                  >
                    {cnt} คน
                  </button>
                ))}
              </div>
            </div>

            <div className="mp-entry-grid">
              {Array.from({ length: localCount }, (_, idx) => (
                <label key={idx} className="field-label">
                  <span>ผู้เล่นคนที่ {idx + 1}</span>
                  <input
                    type="text"
                    className="text-input"
                    maxLength={18}
                    value={localNames[idx]}
                    onChange={(e) => {
                      const next = [...localNames];
                      next[idx] = e.target.value;
                      setLocalNames(next);
                    }}
                    placeholder={`Player ${idx + 1}`}
                  />
                </label>
              ))}
            </div>

            <div className="mp-game-select">
              <label>เลือกเกมที่จะแข่ง:</label>
              <select
                className="text-input"
                value={localGame}
                onChange={(e) => setLocalGame(e.target.value as PlayableGameView)}
              >
                {GAME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="panel-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setStep('choose')}
              >
                ← ย้อนกลับ
              </button>
              <button type="submit" className="btn-primary">
                <Play size={16} />
                <span>เริ่มแข่งผลัดกันเล่น!</span>
              </button>
            </div>
          </form>
        ) : step === 'create' ? (
          <form onSubmit={handleConfirmCreate} className="mp-room-panel">
            <div className="panel-title">
              <PlusCircle size={20} />
              <h2>สร้างห้องออนไลน์</h2>
            </div>

            <div className="mp-box">
              <span className="telemetry-label">เลขห้อง 6 หลักของคุณ</span>
              <div className="mp-room-code">{generatedCode}</div>
            </div>

            <label className="field-label">
              <span>ชื่อหัวห้อง</span>
              <input
                type="text"
                className="text-input"
                value={playerName}
                maxLength={18}
                autoFocus
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="กรอกชื่อของคุณ..."
              />
            </label>

            <div className="panel-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setErrorMsg(null);
                  setStep('choose');
                }}
              >
                ← ย้อนกลับ
              </button>
              <button type="submit" className="btn-primary">
                ยืนยันสร้างห้อง
              </button>
            </div>
          </form>
        ) : step === 'join-code' ? (
          <form onSubmit={handleVerifyJoinCode} className="mp-room-panel">
            <div className="panel-title">
              <UserPlus size={20} />
              <h2>เข้าร่วมกับเพื่อน — ขั้นที่ 1/2</h2>
            </div>
            <p className="panel-desc" style={{ margin: 0 }}>
              กรอกเลขห้อง 6 หลักที่ได้รับจากหัวห้อง
            </p>

            <label className="field-label">
              <span>เลขห้อง 6 หลัก</span>
              <input
                type="text"
                inputMode="numeric"
                className="text-input"
                value={joinCode}
                maxLength={6}
                autoFocus
                onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, ''))}
                placeholder="เช่น 482913"
                style={{ fontSize: 22, letterSpacing: 6, fontWeight: 700 }}
              />
            </label>

            <div className="panel-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setErrorMsg(null);
                  setStep('choose');
                }}
              >
                ← ย้อนกลับ
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={checkingCode || joinCode.length !== 6}
              >
                {checkingCode ? 'กำลังค้นหาห้อง...' : 'ถัดไป: กรอกชื่อ →'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleConfirmJoin} className="mp-room-panel">
            <div className="panel-title">
              <UserPlus size={20} />
              <h2>เข้าร่วมห้อง #{joinCode} — ขั้นที่ 2/2</h2>
            </div>
            <p className="panel-desc" style={{ margin: 0 }}>
              พบห้องแล้ว! กรอกชื่อของคุณเพื่อเข้าร่วมกับเพื่อน
            </p>

            <label className="field-label">
              <span>ชื่อผู้เล่น</span>
              <input
                type="text"
                className="text-input"
                value={playerName}
                maxLength={18}
                autoFocus
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="กรอกชื่อของคุณ..."
              />
            </label>

            <div className="panel-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setErrorMsg(null);
                  setStep('join-code');
                }}
              >
                ← เปลี่ยนเลขห้อง
              </button>
              <button type="submit" className="btn-primary">
                เข้าร่วมห้องเลย!
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
