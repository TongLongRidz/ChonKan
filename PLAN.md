# CHONKAN — Development Plan (Roadmap)

เอกสารนี้สรุปแผนการพัฒนาแพลตฟอร์ม **CHONKAN** ตั้งแต่ Phase 1 (Webcam ปาเป้า) ไปจนถึง Phase 7 (Global Scoreboard & Leaderboard) โดยออกแบบสถาปัตยกรรมให้ต่อยอดได้โดยไม่ต้องรื้อโค้ดเดิม

## Phase 1 — Core Engine + ปาเป้า (Darts Arena) [Completed]

**หมายเหตุ:** ระบบ Calibration ใน Phase 1 ยังไม่เสถียร (รอปรับจูนและทดสอบเพิ่มเติม)

**เป้าหมาย:** สร้างระบบพื้นฐานที่เล่นผ่าน Webcam ของ Laptop/PC ได้จริง พร้อมระบบ Calibration

- [x] โครงสร้างโปรเจกต์ Vite + React + TypeScript + Three.js
- [x] `IHandInputSource` interface และ `WebcamHandTracker` ด้วย `@mediapipe/tasks-vision`
- [x] **Calibration Wizard:**
  - กรอกความสูงโต๊ะ, ระยะห่างที่ยืน, ส่วนสูงผู้เล่น, ความไวการเล็ง
  - ปาลูกทดสอบ 3 ลูก (3-Dart Auto-Zeroing) ชดเชยมุมเงยของกล้องโน้ตบุ๊ก
- [x] `DartGestureDetector` (Pinch-Hold-Flick / Air-Throw) + `Mouse Test Mode`
- [x] ฟิสิกส์วิถีโค้ง 3D (`solveThrowVelocity`, `sampleProjectile`)
- [x] **เกมปาเป้า 10 ลูก (10-Dart Classic):** กระดานเป้า 3D + คะแนน Bullseye/Double/Triple + สรุปรอบ
- [x] **เกมปาลูกโป่ง (Balloon Pop):** โหมด 60 วินาที, ลูกโป่งทองคำ, ระบบ Combo, เอฟเฟกต์คอนเฟตติ
- [x] Procedural Sound Effects (Web Audio API)

---

## Phase 2 — ปาบอล + ระบบฟิสิกส์เต็มรูปแบบ (Ball Throw Suite) [Completed]

**เป้าหมาย:** เพิ่ม Rigid Body Physics เพื่อให้วัตถุชน ล้ม และกระเด้งได้สมจริง

- [x] ติดตั้งและเชื่อมต่อ **Rapier 3D (`@dimforge/rapier3d-compat`)** เข้ากับ Three.js Scene
- [x] สร้าง `BallThrowGestureDetector` (กำมือเต็มฝ่ามือ = ถือบอล -> เหวี่ยงแขนและแบมือ = ขว้างบอล)
- [x] **เกมปาบอลล้มกระป๋อง (Can Knockdown):**
  - จัดเรียงกระป๋องเป็นพีระมิดหลายด่าน (6 กระป๋อง / 10 กระป๋อง / ด่านพิเศษมีกระป๋องระเบิด TNT)
  - จำกัดจำนวนบอลต่อด่าน + คำนวณคะแนนโบนัสจากบอลที่เหลือ
- [x] **เกมปาบอล 3×3 ช่อง (3×3 Target Grid / Strikeout):**
  - กระดานช่อง 3×3 แบบงานวัด แผ่นป้ายพลิกล้มเมื่อโดนบอล
  - โหมดเคลียร์ครบ 9 ช่อง และระบบบิงโก (เรียงแถวแนวนอน/แนวตั้ง/ทแยงรับโบนัส +150 แต้ม)
- [x] **เกมโบว์ลิ่ง 10 พิน (Bowling):**
  - เลนไม้พร้อมรางข้างและพิน 10 ใบด้วย Rapier 3D Physics
  - ระบบ 5 เฟรม (Strike / Spare / Gutter) + แรงโค้ง Hook ตามการบิดข้อมือ/เหวี่ยง

---

## Phase 3 — ยิงปืนลม · ยิงธนู · ตีกอล์ฟ (Dual-Hand & Pose Expansion) [Completed]

**เป้าหมาย:** อัปเกรดระบบ Tracking ให้รองรับ **2 มือ (`numHands: 2`)** สำหรับเกมที่ต้องใช้ท่าทางทั้งสองมือ

- [x] อัปเกรด `WebcamHandTracker` ให้รองรับการจับ 2 มือพร้อมกันและท่า Finger Gun ใน `src/core/handTracker.ts`
- [x] **เกมยิงปืนลมงานวัด (Air Rifle Gallery):**
  - **โหมดยิงตุ๊กตา:** ตุ๊กตาหลายขนาดวางบนชั้นเลื่อนไปมา ยิงให้ตกลงจากชั้นพร้อมโบนัสตุ๊กตาทองคำ
  - **โหมดยิงเป้า (Target Range):** เป้าเหล็กเคลื่อนที่พร้อมระบบ Combo
  - **ท่าควบคุม:** ท่ามือปืน (Finger Gun — นิ้วชี้เล็ง + กดนิ้วโป้ง/จีบนิ้วยิง) หรือใช้สองมือ (มือหน้าเล็ง มือหลังยิง)
- [x] **เกมยิงธนู (Archery):**
  - **ท่าควบคุม:** มือหน้าเล็ง + มือหลังจีบนิ้วดึงสาย (ระยะห่างสองมือ = แรงดึง) -> คลายนิ้วเพื่อยิง (รองรับโหมด 1 มือและเมาส์)
  - ใส่ระบบ **แรงลม (Wind System)** และเป้าหลายระยะ (10m / 20m / 30m)
- [x] **เกมตีกอล์ฟ (Golf):**
  - **ท่าควบคุม:** ประสานสองมือ (หรือกำมือข้างเดียว) จับความเร็ววงสวิงและมุมโค้ง Slice/Hook
  - โหมด **Driving Range (ตีไกลใกล้ธง 120m)** และ **Putting Challenge (พัตต์ลงหลุม 8m)**

---

## Phase 4 — มือถือเป็นกล้อง & Multiplayer เลขห้อง [Completed]

**เป้าหมาย:** ยกระดับความสะดวกในการตั้งกล้อง (โดยเฉพาะเกมกอล์ฟ/ธนู) และเพิ่มความสนุกแบบเล่นกับเพื่อน

### 4.1 โหมดใช้มือถือ (Phone Gyro Controller & Phone Camera) + Gamepad/Joystick
- [x] สร้างหน้า Companion (`/?companion=XXXX`) รองรับ 2 โหมด:
  - **Gyro Controller (Wii Remote Style):** ใช้ `DeviceOrientationEvent` + `DeviceMotionEvent` จับมุมเอียงและแรงเหวี่ยงจริงพร้อมปุ่มกดค้างบนจอและปุ่ม Recenter
  - **Camera Tracking:** มือถือรัน MediaPipe บนเครื่องมือถือเองแล้วส่ง JSON Landmarks ผ่าน WebSocket
- [x] หน้าจอคอมแสดง **QR Code + รหัสจับคู่ 4 หลัก** (`PhonePairModal.tsx`)
- [x] เพิ่ม **Gamepad / Joystick Input** (`src/core/gamepadTracker.ts`) ผ่าน Web Gamepad API เล่นได้ทุกเกมด้วยจอย Xbox / DualSense / Switch Pro / Bluetooth Joystick

### 4.2 โหมด Multiplayer (Local Pass-and-Play & Online เลขห้อง 6 หลัก)
- [x] **Local Pass-and-Play (2–4 คนบนเครื่องเดียว):** ตั้งชื่อผู้เล่น เลือกเกม สลับตาพร้อมหน้าจอส่งต่อ ตารางคะแนนสด และหน้าสรุปผู้ชนะ
- [x] สร้าง Single-Port HTTP + WebSocket Server ด้วย **Node.js + `ws`** (`server/index.mjs`) รันด้วย `npm run start` หรือ `npm run server`
- [x] ระบบ **Create Room / Join Room ด้วยเลขห้อง 6 หลัก** + ตั้งชื่อผู้เล่นและเช็คห้องจริง
- [x] เลือกแข่งได้ครบทั้ง 16 โหมด พร้อม Live Scoreboard แสดงคะแนนเพื่อนแบบเรียลไทม์ระหว่างเล่นและปุ่ม Rematch

### 4.3 UI & Game HUD Polish
- [x] ยกเครื่อง UI เป็นสไตล์ Console Sports Launcher พร้อมภาพปก SVG เฉพาะของแต่ละกีฬา และย้าย Input + Calibration ไปไว้ในปุ่มตั้งค่าฟันเฟือง

---

## Phase 5 — Full-Body Pose Games & Wii Racket Sports [Completed]

**เป้าหมาย:** เพิ่ม MediaPipe `PoseLandmarker` (33 จุดเต็มตัว) และเอนจินกีฬาแร็กเก็ตสไตล์ Wii

- [x] เพิ่ม `src/core/poseTracker.ts` (MediaPipe `PoseLandmarker` 33 จุด)
- [x] **Hole in the Wall:** กำแพง 3D เจาะช่องท่าทาง (T-Pose, Hands Up, Left/Right Up, Crouch) พุ่งเข้าหาผู้เล่นพร้อมจับท่าทางเต็มตัว
- [x] **เกมเต้น (Rhythm Dance):** ตรวจจับเต็มตัว 33 จุด + เอามืออังวงกลม START ค้างไว้ 3 วิแล้วเริ่มเพลง + 6 ท่าเต้นตามจังหวะ 118 BPM
- [x] **Wii-Style Racket Sports (`RacketSportsGame.tsx`):** เลือกโหมด VS AI หรือ PvP 2 คน พร้อมระบบเสิร์ฟลูกสลับทุก 2 แต้ม
  - **Tennis:** คอร์ทฮาร์ดคอร์ท + ลูกเด้ง 1 ครั้ง
  - **Ping Pong:** โต๊ะปิงปองความเร็วสูง + จังหวะตีโต้ไว
  - **Badminton:** คอร์ทแบดมินตัน + ลูกขนไก่แรงต้านอากาศสูงตกชัน (ห้ามตกพื้น)
- [x] **เบสบอล (Home Run Derby):** เลือกโหมด VS AI (10 ลูก) หรือ PvP 2 คน (คนละ 5 ลูก) เหวี่ยงไม้จับจังหวะหวดข้ามรั้ว 95m
- [x] **บาสเกตบอล (Basketball Shootout):** ชู้ตบาส 60 วิลงห่วง 3D ด้วย Rapier Physics พร้อม Swish (+3) และ Money Ball (x2)

---

## Phase 6 — Party Expansion, 3D Environment Overhaul & Optimization [Completed]

**เป้าหมาย:** ขยายคลังเกมปาร์ตี้ให้ครบทุกแนว ปรับปรุงฉาก 3D, HUD/Scoreboard, ระบบ Multiplayer และ Optimize ประสิทธิภาพเต็มรูปแบบ

- [x] **เพิ่มเกมใหม่ 3 เกม (รวม 16 โปสเตอร์ / 20 โหมดเล่น):**
  - **เออีไอโอยู หยุด! (Red Light, Green Light):** วิ่งซอยเท้าหน้ากล้องตอนไฟเขียว และหยุดนิ่งสนิทตอนไฟแดง
  - **ทุบตุ่น 9 หลุม (Whack-a-Mole):** ค้อนไม้ 3D เล็งทุบตัวตุ่นใน 60 วิ มีตุ่นทองคำและตุ่นระเบิด
  - **วิ่งข้ามรั้ว 100 ม. (Hurdles Sprint):** ซอยเท้าวิ่งหน้ากล้องและกระโดดจริงข้ามรั้วในสนามกรีฑา 3D
- [x] **UX/UI & Game HUD Overhaul:**
  - เพิ่มการ์ดรูปภาพกรองหมวดหมู่ในหน้า MainMenu (`ทั้งหมด`, `งานวัด & ปาร์ตี้`, `กีฬา`, `แอคชั่น & ขยับทั้งตัว`)
  - ปรับ Game HUD และ Scoreboard ทุกเกมให้โปร่ง กะทัดรัด ไม่บังจุดสำคัญในเกม และเปิด/ปิด Settings จากในเกมแล้วกลับเข้าเกมเดิมได้ทันที
  - เพิ่มปุ่ม Fullscreen, ปุ่มคัดลอกลิงก์ชวนเพื่อนเข้าห้องออนไลน์ (`/?room=XXXXXX`), และหน้าสรุปอันดับผู้ชนะออนไลน์พร้อม Rematch
- [x] **3D Scenery & Performance Optimization (`src/core/sceneHelpers.ts`):**
  - เพิ่ม Sky Dome, Instanced Trees, สนามกีฬา/อัฒจันทร์/ไฟสนาม/ซุ้มงานวัด ให้ทุกเกมมีบรรยากาศสมบูรณ์ไม่โล่ง
  - บังคับ ACES Filmic tone mapping, จำกัด Pixel Ratio, ใช้ Zero-Allocation Trail Buffer, แชร์ Geometry/Material, Throttle React State Updates และ Dispose WebGL Scene ทุกครั้งที่ออกจากเกม

---

## Phase 7 — Global Scoreboard, Leaderboard & Player Profiles [Planned]

**เป้าหมาย:** เพิ่มระบบบันทึกสถิติคะแนนถาวร ตารางอันดับ (Scoreboard / Leaderboard) และประวัติผู้เล่นสำหรับแข่งทำลายสถิติ

- [ ] **Local & Online Persistent Scoreboard:**
  - บันทึก High Score แยกตามเกมและโหมดลงฐานข้อมูลฝั่งเซิร์ฟเวอร์ (SQLite / JSON Store หรือ PostgreSQL) พร้อม Fallback เป็น `localStorage` สำหรับโหมดออฟไลน์
  - API `GET /api/scores/:gameId` และ `POST /api/scores` พร้อมตัวกรองรายวัน (Daily), รายสัปดาห์ (Weekly) และตลอดกาล (All-Time)
- [ ] **Scoreboard UI & Hall of Fame:**
  - เพิ่มหน้าตารางอันดับ (Leaderboard) เข้าถึงได้จากปุ่มบน Header ของ MainMenu และแสดงอันดับ Top 10 + Personal Best (PB) ทันทีหลังจบเกม
  - แสดง Badge พิเศษเมื่อทำลายสถิติใหม่ (`NEW BEST`) พร้อมสถิติแยกประเภทอุปกรณ์ควบคุม (Webcam / Phone Gyro / Gamepad)
- [ ] **Room Tournament & Match History:**
  - โหมดทัวร์นาเมนต์หลายเกมต่อเนื่องในห้องออนไลน์ (สะสมคะแนนรวมข้ามเกม เช่น แข่ง 3 เกมติดแล้วสรุปแชมป์รวม)
  - บันทึกประวัติการแข่งย้อนหลัง (Match History) และสถิติชนะ/แพ้ (Win Rate) สำหรับโหมด PvP
- [ ] **Player Profiles & Custom Avatars:**
  - ตั้งชื่อประจำตัว, เลือกสีธีม/ไอคอนผู้เล่น, และระบบปลดล็อกฉายา/ความสำเร็จ (Achievements) เช่น Perfect 300 Bowling, Whack-a-Mole Champion, Home Run King
