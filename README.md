# CHONKAN

## Tech Stack

| Category | Technology | Role |
| :--- | :--- | :--- |
| Frontend Framework | React 18 + TypeScript + Vite | UI, state management, dev server, and bundler |
| Hand & Full-Body Tracking | `@mediapipe/tasks-vision` (HandLandmarker 2-hand + PoseLandmarker 33-point) | Real-time hand and full-body pose tracking in browser and mobile |
| Motion & Controller Input | DeviceOrientation/DeviceMotion API + Web Gamepad & WebHID Gyro API | Phone Gyro (Wii Remote style) and DualSense/DualShock/Switch Pro Gyro Joystick support |
| 3D Rendering | Three.js | 3D scenes for all 20 game modes |
| Physics | `@dimforge/rapier3d-compat` + Custom Ballistics (`src/core/physics.ts`) | Rigid body 3D physics and gravity/drag/wind trajectories |
| Multiplayer & Companion | Node.js + `ws` (`server/index.mjs`) + `qrcode` | Local Pass-and-Play (2-4 players) + WebSocket 6-digit Online Rooms & QR Phone Companion |
| Audio | Web Audio API (`src/core/sound.ts`) | Procedural sound effects and 118 BPM rhythm beat |
| Icons & Styling | `lucide-react` + CSS3 | Console Sports Launcher UI and broadcast HUD |

## Project Structure

```text
MotionGame/
├── index.html                      # HTML entry point
├── package.json                    # Dependencies and npm scripts
├── tsconfig.json                   # TypeScript configuration
├── vite.config.ts                  # Vite configuration
├── README.md                       # Tech stack, project structure, and how to run
├── PLAN.md                         # Development roadmap (Phase 1 - Phase 7)
├── server/
│   └── index.mjs                   # WebSocket server for 6-digit Multiplayer Rooms & Phone Companion
└── src/
    ├── main.tsx                    # React entry point
    ├── App.tsx                     # Root router (Menu / Settings / All Games / Companion / Multiplayer)
    ├── index.css                   # Console Sports Launcher & broadcast Game HUD styles
    ├── types/
    │   └── index.ts                # Shared TypeScript interfaces
    ├── core/
    │   ├── calibration.ts          # Table height, distance, 5-point screen bounds, and auto-zeroing
    │   ├── handTracker.ts          # MediaPipe Dual-Hand tracker (pinch, fist, finger-gun, pitch)
    │   ├── poseTracker.ts          # MediaPipe 33-point full-body PoseLandmarker tracker
    │   ├── gamepadTracker.ts       # Web Gamepad + WebHID Gyro (DualSense/DS4/Switch Pro, Touchpad, R2, 2P)
    │   ├── gamepadMenuNav.ts       # Spatial console gamepad navigation across all menus (D-Pad, X, O)
    │   ├── pauseState.ts           # Global in-game pause coordinator for rAF loops and timers
    │   ├── sceneHelpers.ts         # Shared 3D optimization helpers (renderer, disposal, instanced scenery, zero-alloc trails)
    │   ├── swing.ts                # Proportional gyro angular-velocity swing detector
    │   ├── gestureDetector.ts      # Ballistic dart swing-phase detector
    │   ├── ballGestureDetector.ts  # Full-hand fist-to-open ball throw detector
    │   ├── physics.ts              # 3D ballistic projectile math and dartboard scoring
    │   ├── remoteClient.ts         # Auto-reconnecting WebSocket client for Phone Companion & Rooms
    │   └── sound.ts                # Web Audio API sound effects (carnival air rifle, BB gun, dance beat)
    ├── components/
    │   ├── MainMenu.tsx            # 16-card categorized visual game launcher (20 playable modes)
    │   ├── GameArtwork.tsx         # Custom geometric SVG poster artwork & hover animations per sport
    │   ├── FivePointCalibrator.tsx # First-time 5-point screen-bounds calibration (Webcam/Gamepad/Phone)
    │   ├── CountdownOverlay.tsx    # Pre-game grip guide + translucent 3-2-1-GO countdown overlay
    │   ├── GripIllustration.tsx    # Per-game controller/hand/phone grip SVG illustrations
    │   ├── PauseMenu.tsx           # In-game gamepad pause modal (Options/Start)
    │   ├── ErrorBoundary.tsx       # Runtime and lazy-chunk error recovery screen
    │   ├── CalibrationWizard.tsx   # Categorized Settings (Controller, Calibration, Display & Audio)
    │   ├── CameraOverlay.tsx       # Webcam PiP / Phone Gyro / Gamepad compact status overlay
    │   ├── PhonePairModal.tsx      # PC QR code pairing screen (Phone Gyro & Phone Camera modes)
    │   ├── CompanionView.tsx       # Mobile companion (Gamepad-style Gyro R2/Touchpad & Camera)
    │   └── MultiplayerLobby.tsx    # Local Pass-and-Play & 6-digit Online Room Code lobby
    └── games/
        ├── darts/
        │   ├── DartsCanvas.tsx     # Three.js 3D Darts arena (Classic 10 & glossy latex Balloon Pop)
        │   └── DartsGame.tsx       # Darts state, HUD, telemetry, and summary modal
        ├── ball/
        │   ├── BallCanvas.tsx      # Three.js + Rapier 3D Can Knockdown & flat 3x3 Grid
        │   └── BallGame.tsx        # Ball games state, stages, 9-ball 3x3 bingo scoring, and HUD
        ├── bowling/
        │   └── BowlingGame.tsx     # 10-frame Rapier 3D Bowling with adjacent dark lanes & Touchpad hook
        ├── rifle/
        │   └── AirRifleGame.tsx    # Carnival Plushie Air Rifle & Precision Bullseye BB Gun Range
        ├── archery/
        │   └── ArcheryGame.tsx     # 3D Archery Range (10m-30m, centered wind HUD, analog R2 draw)
        ├── golf/
        │   └── GolfGame.tsx        # 3D Golf (Driving Range 120m & Putting 8m, Touchpad aim lock, R2 swing)
        ├── racket/
        │   └── RacketSportsGame.tsx # Wii-style 3D Tennis, Ping Pong, Badminton (VS AI / 2P, Forehand/Backhand)
        ├── baseball/
        │   └── BaseballGame.tsx    # 3D Home Run Derby (VS AI / PvP, varied pitches, Left/Right batter)
        ├── basketball/
        │   └── BasketballGame.tsx  # 3D Rapier Basketball 60s Shootout (Swish & Money Ball)
        ├── holeinwall/
        │   └── HoleInWallGame.tsx  # Full-body 3D Hole in the Wall pose-matching game
        ├── dance/
        │   └── DanceGame.tsx       # Full-body 3D Rhythm Dance (118 BPM, 6 pictogram poses)
        ├── redlight/
        │   └── RedLightGame.tsx    # Full-body 3D Red Light, Green Light (Webcam Pose)
        ├── whackamole/
        │   └── WhackAMoleGame.tsx  # 3D Carnival 9-Hole Whack-a-Mole (Camera / Gyro / Gamepad)
        └── hurdles/
            └── HurdlesGame.tsx     # Full-body 3D 100m Hurdles Sprint & Jump (Webcam Pose)
```

## How to Run

1. Install dependencies:
   ```bash
   npm install
   ```

2. Local development (hot reload):
   ```bash
   # Terminal 1: Web app (proxies /ws to localhost:3001)
   npm run dev

   # Terminal 2: WebSocket server (for Phone Gyro/Cam & 6-digit Multiplayer)
   npm run server
   ```
   Open `http://localhost:5173` in your browser.

3. Online Hosting on `https://chonkan.longridz.dev` (Cloudflare Tunnel):
   ```powershell
   .\start-online.ps1
   ```
   Or run in two separate terminals:
   ```bash
   # Terminal 1: Build & start single-port HTTP + WebSocket (/ws) server on port 3001
   npm run start

   # Terminal 2: Start Cloudflare Tunnel -> https://chonkan.longridz.dev
   npm run tunnel
   ```
