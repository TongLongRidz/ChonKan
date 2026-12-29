import React, { useEffect, useRef, useState } from 'react';
import { Home, Maximize2, Minimize2, Pause, Play, RotateCcw } from 'lucide-react';
import { nativeCaf, nativeRaf, setGamePaused } from '../core/pauseState';

interface PauseMenuProps {
  /** Only listen for the pause button while a game is actually running */
  enabled: boolean;
  gameTitle: string;
  onRestart: () => void;
  onExit: () => void;
}

/** Options / Start / Menu (9) and Share / Back / View (8) open the pause menu */
const PAUSE_BUTTONS = [9, 8];

export const PauseMenu: React.FC<PauseMenuProps> = ({
  enabled,
  gameTitle,
  onRestart,
  onExit,
}) => {
  const [open, setOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if browser blocks fullscreen
    }
  };

  // Poll every connected pad for the pause button (rising edge), using native rAF so it keeps
  // running while the game loops are frozen.
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      setGamePaused(false);
      return;
    }
    let rafId = 0;
    let prevPressed = true; // ignore a button that was already held on mount
    const loop = () => {
      rafId = nativeRaf(loop);
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let pressed = false;
      for (const p of pads) {
        if (!p || !p.connected) continue;
        if (PAUSE_BUTTONS.some((i) => p.buttons[i]?.pressed)) pressed = true;
      }
      if (pressed && !prevPressed) {
        const next = !openRef.current;
        setOpen(next);
        setGamePaused(next);
      }
      prevPressed = pressed;
    };
    rafId = nativeRaf(loop);
    return () => {
      nativeCaf(rafId);
      setGamePaused(false);
    };
  }, [enabled]);

  if (!enabled || !open) return null;

  const resume = () => {
    setOpen(false);
    setGamePaused(false);
  };

  return (
    <div className="summary-modal-backdrop pause-backdrop" style={{ position: 'fixed', zIndex: 70 }}>
      <div className="summary-modal pause-modal">
        <span className="pause-kicker">
          <Pause size={14} />
          <span>หยุดเกมชั่วคราว</span>
        </span>
        <h2>{gameTitle}</h2>
        <div className="pause-actions">
          <button
            type="button"
            className="btn-primary"
            data-gamepad-back="true"
            onClick={resume}
          >
            <Play size={16} />
            <span>เล่นต่อ</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setOpen(false);
              setGamePaused(false);
              onRestart();
            }}
          >
            <RotateCcw size={16} />
            <span>เริ่มใหม่</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span>{isFullscreen ? 'ออกจากเต็มจอ' : 'เต็มจอ (Fullscreen)'}</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setOpen(false);
              setGamePaused(false);
              onExit();
            }}
          >
            <Home size={16} />
            <span>ออกจากเกม</span>
          </button>
        </div>
        <p className="pause-hint">กด Options อีกครั้ง หรือ O เพื่อเล่นต่อ</p>
      </div>
    </div>
  );
};
