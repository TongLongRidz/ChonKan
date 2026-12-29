import React from 'react';
import { InputSourceType, PlayableGameView } from '../types';

interface GripIllustrationProps {
  game: PlayableGameView;
  inputSource: InputSourceType;
  actionButtonLabel: string;
}

export interface GameGripGuide {
  headline: string;
  steps: string[];
  startPrompt: string;
}

export function getGameGripGuide(
  game: PlayableGameView,
  inputSource: InputSourceType,
  actionButtonLabel: string
): GameGripGuide {
  if (inputSource === 'gamepad') {
    const startPrompt = `กด ${actionButtonLabel} เพื่อเริ่มเกม`;
    switch (game) {
      case 'rifle-plushie':
      case 'rifle-target':
        return {
          headline: `ถือจอยแนวตั้งชี้เข้ากลางจอ · นิ้วชี้วางบน ${actionButtonLabel}`,
          steps: [
            `ถือจอยแนวตั้ง ชี้ฝั่ง ${actionButtonLabel} / R2 ตรงไปที่จุดกึ่งกลางหน้าจอเพื่อให้เป้าตรงตั้งแต่เริ่ม`,
            'ขยับข้อมือซ้าย-ขวา / ขึ้น-ลง เพื่อเล็งเป้า (ชี้เลยขอบจอกลับมาก็ยังตรงศูนย์)',
            `กด ${actionButtonLabel} ด้วยนิ้วชี้เพื่อยิง (กด △ เพื่อรีเซ็ตเป้ากลาง · Options เพื่อหยุดเกม)`,
          ],
          startPrompt: `ชี้กลางจอแล้วกด ${actionButtonLabel} เพื่อเริ่มเกม`,
        };
      case 'darts-classic':
      case 'darts-balloon':
        return {
          headline: 'ถือจอยแนวตั้งชี้เข้ากลางจอ · บีบ R2 ปรับแรงปา แล้วปล่อย',
          steps: [
            'ถือจอยแนวตั้งชี้ตรงเข้ากลางจอ วางนิ้วชี้บนปุ่ม R2',
            'เล็งเป้าด้วย Gyro แล้วบีบ R2 ตามแรงที่ต้องการ (บีบเบา = ปาเบา · บีบสุด = ปาแรง)',
            'ปล่อยปุ่ม R2 เพื่อปาลูกดอกทันที',
          ],
          startPrompt: 'ชี้กลางจอแล้วกด R2 เพื่อเริ่มเกม',
        };
      case 'ball-cans':
      case 'ball-grid':
        return {
          headline: 'ถือจอยแนวตั้งชี้เข้ากลางจอ · บีบ R2 ปรับแรงขว้าง แล้วปล่อย',
          steps: [
            'ถือจอยแนวตั้งชี้ตรงเข้ากลางจอ วางนิ้วชี้บนปุ่ม R2',
            'เล็งเป้าด้วย Gyro แล้วบีบ R2 ตามความแรง (บีบเบา = โยนเบา · บีบสุด = ขว้างแรง)',
            'ปล่อยปุ่ม R2 เพื่อปาบอลทันที',
          ],
          startPrompt: 'ชี้กลางจอแล้วกด R2 เพื่อเริ่มเกม',
        };
      case 'bowling':
        return {
          headline: 'จับจอยแนวปกติ · กด Touchpad ตรงกลางค้างแล้วเหวี่ยงปล่อย',
          steps: [
            'ถือจอยแนวปกติ (แนวนอน) หันด้านไฟ Lightbar ไปทางหน้าจอ',
            'กดปุ่ม Touchpad ตรงกลางจอยค้างไว้เพื่อจับลูกโบว์ลิ่ง และเล็งตำแหน่งบนเลน',
            'แกว่งแขนโยนไปข้างหน้าพร้อมปล่อย Touchpad (บิดข้อมือซ้าย/ขวาเพื่อทำลูกโค้ง)',
          ],
          startPrompt: 'กด Touchpad ตรงกลางเพื่อเริ่มเกม',
        };
      case 'basketball':
        return {
          headline: `จับจอยแนวตั้ง · กด ${actionButtonLabel} ค้างแล้วเหวี่ยงโยน`,
          steps: [
            `จับแนวตั้งเหมือนรีโมท นิ้วชี้แตะปุ่ม ${actionButtonLabel}`,
            `กด ${actionButtonLabel} ค้างไว้เพื่อจับลูก`,
            game === 'basketball'
              ? `สะบัดข้อมือขึ้นด้านบนพร้อมปล่อย ${actionButtonLabel} เพื่อชู้ต`
              : `เหวี่ยงแขนไปข้างหน้าพร้อมปล่อย ${actionButtonLabel} เพื่อโยนลูก`,
          ],
          startPrompt,
        };
      case 'archery':
        return {
          headline: 'ถือจอยแนวตั้งชี้เข้ากลางจอ · บีบ R2 ปรับแรงดึงสาย แล้วปล่อย',
          steps: [
            'ถือจอยแนวตั้งชี้ตรงเข้ากลางจอ และวางนิ้วชี้บนปุ่ม R2',
            'บีบ R2 เบา = ยิงเบา · บีบ R2 สุด = ดึงสายแรงเต็ม 100%',
            'เมื่อปล่อยปุ่ม R2 ลูกธนูจะพุ่งออกไปทันที (ดูแรงลมด้านบนกลางจอ)',
          ],
          startPrompt: 'ชี้กลางจอแล้วกด R2 เพื่อเริ่มเกม',
        };
      case 'golf-drive':
      case 'golf-putt':
        return {
          headline: 'จับจอยแนวตั้ง · กด Touchpad ล็อกทิศ · กด R2 ค้างแล้วเหวี่ยงสวิง',
          steps: [
            'หันจอยซ้าย-ขวาเพื่อปรับลูกศรเล็งทิศทางบนสนาม',
            'กด Touchpad ค้างไว้เพื่อล็อกทิศทางให้ตรงเป๊ะ',
            'กด R2 ค้างไว้แล้วเหวี่ยงจอยสวิง — ระบบจะจับความเร็ว Gyro เป็นแรงตีลูก',
          ],
          startPrompt,
        };
      case 'racket-tennis':
      case 'racket-pingpong':
      case 'racket-badminton':
        return {
          headline: 'จับจอยแนวตั้งเหมือนด้ามไม้แร็กเกต',
          steps: [
            `จับแนวตั้ง หันด้าน ${actionButtonLabel} ไปข้างหน้า`,
            'ขยับข้อมือซ้าย-ขวาเพื่อรับและหวดลูกสวนกลับ',
            `กด ${actionButtonLabel} เพื่อเสิร์ฟลูกในตาของคุณ`,
          ],
          startPrompt,
        };
      case 'baseball':
        return {
          headline: 'จับจอยแนวตั้งเหมือนด้ามไม้เบสบอล',
          steps: [
            'ตั้งท่าเตรียมตี จับจอยแนวตั้งกระชับมือ',
            `รอลูกพุ่งเข้ามาในโซนแล้วหวดจอย (หรือกด ${actionButtonLabel}) ให้ตรงจังหวะ`,
          ],
          startPrompt,
        };
      case 'whack-a-mole':
        return {
          headline: 'ถือจอยแนวตั้งเล็งหลุมตุ่น · กด R2 หรือตวัดลงเพื่อทุบ',
          steps: [
            'ใช้ Gyro เล็งค้อนไปเหนือหลุมที่มีตัวตุ่นโผล่ขึ้นมา',
            'กด R2 หรือตวัดข้อมือลงเร็วๆ เพื่อทุบตัวตุ่น (หลบตัวตุ่นดำระเบิด!)',
          ],
          startPrompt,
        };
      default:
        return {
          headline: `จับจอยแนวตั้ง · นิ้วชี้วางบน ${actionButtonLabel}`,
          steps: [
            `หันฝั่ง ${actionButtonLabel} ไปทางหน้าจอ`,
            `ใช้ Gyro เล็งและกด ${actionButtonLabel} เพื่อทำแอ็กชัน`,
          ],
          startPrompt,
        };
    }
  }

  if (inputSource === 'phone-remote') {
    return {
      headline: 'ถือมือถือแนวตั้งเหมือนจอย Wii หันหัวเครื่องไปทางจอ',
      steps: [
        'ใช้นิ้วโป้งวางบนปุ่ม Action บนหน้าจอมือถือ',
        'ขยับหรือเหวี่ยงข้อมือตามท่าของเกม พร้อมแตะ/ปล่อยปุ่มบนหน้าจอ',
      ],
      startPrompt: 'กดปุ่มบนหน้าจอมือถือเพื่อเริ่มเกม',
    };
  }

  // Webcam mode
  switch (game) {
    case 'rifle-plushie':
    case 'rifle-target':
      return {
        headline: 'ทำท่ามือเหมือนถือปืน · เล็งและกระดิกนิ้วชี้หรือนิ้วโป้งเพื่อยิง',
        steps: [
          'ยกมือขึ้นหน้ากล้องทำท่าปืน (ชูนิ้วชี้ + นิ้วโป้ง)',
          'ขยับมือเล็งไปที่เป้าหมาย แล้วงอนิ้วชี้หรือกดนิ้วโป้งลงเพื่อยิง',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'darts-classic':
    case 'darts-balloon':
      return {
        headline: 'จีบนิ้วชี้กับนิ้วโป้ง แล้วเหวี่ยงมือไปข้างหน้าพร้อมปล่อย',
        steps: [
          'จีบนิ้วค้างไว้เพื่อจับลูกดอกและเล็งเป้า',
          'เหวี่ยงมือไปข้างหน้าแล้วคลายนิ้วเพื่อปาลูกดอก',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'ball-cans':
    case 'ball-grid':
    case 'bowling':
      return {
        headline: 'กำมือค้างไว้แล้วเหวี่ยงพร้อมแบมือเพื่อโยนลูก',
        steps: [
          'กำมือให้กล้องเห็นเพื่อจับลูก',
          'เหวี่ยงแขนไปข้างหน้าแล้วแบมือออกเพื่อปล่อยลูก',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'basketball':
      return {
        headline: 'ถือลูกมือเดียวหรือสองมือ แล้วสะบัดข้อมือขึ้นเพื่อชู้ต',
        steps: [
          'ยกมือระดับอกหรือเหนือศีรษะในกรอบกล้อง',
          'สะบัดข้อมือขึ้นด้านบนอย่างรวดเร็วเพื่อชู้ตลูกลงห่วง',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'archery':
      return {
        headline: 'ใช้สองมือ · มือหน้าจับคันธนู มือหลังจีบนิ้วดึงสาย',
        steps: [
          'ยื่นมือหน้าไปทางเป้าเพื่อเล็งทิศทาง',
          'ใช้มือหลังจีบนิ้วดึงสายถอยหลังแล้วปล่อยเพื่อยิง',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'golf-drive':
    case 'golf-putt':
      return {
        headline: 'ยืนห่างกล้องเล็กน้อย แล้วเหวี่ยงแขนเป็นวงสวิงกอล์ฟ',
        steps: [
          'ประสานมือด้านล่างแล้วเหวี่ยงขึ้น-ลงผ่านหน้าลำตัว',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'racket-tennis':
    case 'racket-pingpong':
    case 'racket-badminton':
      return {
        headline: 'ยกมือขึ้นหน้ากล้องแล้วเหวี่ยงรับ-หวดลูก',
        steps: [
          'ขยับมือตามตำแหน่งลูกแล้วสะบัดข้อมือตีสวนกลับ',
          'หากเป็นฝ่ายเสิร์ฟ ให้เหวี่ยงมือขึ้นเพื่อโยนและตีเสิร์ฟ',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'baseball':
      return {
        headline: 'ตั้งท่าถือไม้เบสบอลแล้วเหวี่ยงแขนตัดหน้าลำตัว',
        steps: [
          'รอลูกเข้าโซนแล้วเหวี่ยงมือขวางลำตัวให้ตรงจังหวะ',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'hole-in-wall':
      return {
        headline: 'ถอยห่างกล้องให้เห็นทั้งตัว แล้วทำท่าให้พอดีช่องกำแพง',
        steps: [
          'ยืนให้กล้องเห็นหัว ไหล่ แขน และขาครบทั้งตัว',
          'จัดท่าทางให้ตรงกับรูปเงาบนกำแพงก่อนที่กำแพงจะชน',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'redlight-greenlight':
      return {
        headline: 'ยืนเต็มตัวหน้ากล้อง · ไฟเขียววิ่งซอยเท้า · ไฟแดงหยุดนิ่ง!',
        steps: [
          'ตอนไฟเขียว ให้ซอยเท้าหรือแกว่งแขนเพื่อวิ่งเข้าเส้นชัย 100 เมตร',
          'พอหุ่นหันกลับมาไฟแดง ต้องหยุดนิ่งสนิทห้ามกระดิก!',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'whack-a-mole':
      return {
        headline: 'เล็งมือเหนือหลุมแล้วตบลงหรือจีบนิ้วเพื่อทุบตุ่น!',
        steps: [
          'ขยับมือไปที่หลุมที่ตัวตุ่นโผล่ แล้วตบมือลงหรือจีบนิ้วเพื่อทุบ',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    case 'hurdles':
      return {
        headline: 'ยืนเต็มตัวหน้ากล้อง · ซอยเท้าวิ่งแล้วกระโดดจริงข้ามรั้ว!',
        steps: [
          'แกว่งแขนและซอยเท้าอยู่กับที่เพื่อเร่งความเร็ว',
          'กระโดดจริงเมื่อใกล้ถึงรั้วเพื่อข้ามรั้วสวยๆ รับโบนัสความเร็ว!',
        ],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
    default:
      return {
        headline: 'ยืนหน้ากล้องให้เห็นท่าทางชัดเจน',
        steps: ['เตรียมท่าทางให้พร้อมก่อนเริ่มนับถอยหลัง'],
        startPrompt: 'กดเริ่มเมื่อพร้อม',
      };
  }
}

export const GripIllustration: React.FC<GripIllustrationProps> = ({
  game,
  inputSource,
  actionButtonLabel,
}) => {
  if (inputSource === 'gamepad') {
    if (game === 'bowling') {
      return (
        <svg
          viewBox="0 0 360 220"
          className="grip-svg"
          role="img"
          aria-label="วิธีจับจอยแนวนอนกด Touchpad ตรงกลาง"
        >
          <rect x="0" y="0" width="360" height="220" rx="14" fill="#14171f" />

          {/* Forward arrow toward screen */}
          <g opacity="0.85">
            <path
              d="M 180 42 L 180 16"
              stroke="#94a3b8"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            <polygon points="180,10 174,20 186,20" fill="#94a3b8" />
            <text x="196" y="24" fill="#94a3b8" fontSize="11" fontWeight="600">
              หันไปทางจอ
            </text>
          </g>

          {/* Horizontal DualShock / DualSense controller */}
          <g transform="translate(68, 56)">
            {/* L1 / R1 top edges */}
            <rect x="26" y="0" width="34" height="10" rx="4" fill="#1f2430" stroke="#475569" strokeWidth="1.5" />
            <rect x="164" y="0" width="34" height="10" rx="4" fill="#1f2430" stroke="#475569" strokeWidth="1.5" />

            {/* Horizontal body with left & right grips */}
            <path
              d="M 30 8
                 L 194 8
                 C 212 10, 222 30, 220 56
                 L 214 114
                 C 210 132, 188 134, 178 118
                 L 164 90
                 L 60 90
                 L 46 118
                 C 36 134, 14 132, 10 114
                 L 4 56
                 C 2 30, 12 10, 30 8 Z"
              fill="#e2e8f0"
              stroke="#94a3b8"
              strokeWidth="2"
            />

            {/* Center Touchpad */}
            <rect
              x="76"
              y="14"
              width="72"
              height="40"
              rx="6"
              fill="#1e293b"
              stroke="#e11d48"
              strokeWidth="2.2"
            />
            {/* Lightbar */}
            <rect x="82" y="16" width="60" height="3.5" rx="1.5" fill="#38bdf8" />

            {/* D-Pad left */}
            <rect x="34" y="26" width="9" height="24" rx="2" fill="#334155" />
            <rect x="26.5" y="33.5" width="24" height="9" rx="2" fill="#334155" />

            {/* Face buttons right */}
            <circle cx="184" cy="26" r="5" fill="#334155" />
            <circle cx="196" cy="38" r="5" fill="#334155" />
            <circle cx="184" cy="50" r="5" fill="#334155" />
            <circle cx="172" cy="38" r="5" fill="#334155" />

            {/* Analog sticks */}
            <circle cx="78" cy="70" r="12" fill="#1e293b" stroke="#475569" strokeWidth="2" />
            <circle cx="78" cy="70" r="6.5" fill="#0f172a" />
            <circle cx="146" cy="70" r="12" fill="#1e293b" stroke="#475569" strokeWidth="2" />
            <circle cx="146" cy="70" r="6.5" fill="#0f172a" />

            {/* PS Button */}
            <circle cx="112" cy="70" r="5" fill="#334155" />
          </g>

          {/* Red highlight ring around center Touchpad */}
          <rect
            x="138"
            y="64"
            width="84"
            height="52"
            rx="10"
            fill="rgba(225, 29, 72, 0.14)"
            stroke="#e11d48"
            strokeWidth="2.4"
            strokeDasharray="5 3"
          />

          {/* Callout badge */}
          <rect
            x="92"
            y="176"
            width="176"
            height="32"
            rx="8"
            fill="#1d141b"
            stroke="#e11d48"
            strokeWidth="1.5"
          />
          <text
            x="180"
            y="196"
            textAnchor="middle"
            fill="#fda4af"
            fontSize="11.5"
            fontWeight="700"
          >
            กด Touchpad ตรงกลางค้าง · ปล่อยโยน
          </text>
        </svg>
      );
    }

    const isShooter = game === 'rifle-plushie' || game === 'rifle-target';
    const isAnalogR2Game =
      game === 'archery' ||
      game === 'darts-classic' ||
      game === 'darts-balloon' ||
      game === 'ball-cans' ||
      game === 'ball-grid';
    const displayButton = isAnalogR2Game ? 'R2' : actionButtonLabel;
    const isSwing =
      game === 'racket-tennis' ||
      game === 'racket-pingpong' ||
      game === 'racket-badminton' ||
      game === 'baseball' ||
      game === 'golf-drive' ||
      game === 'golf-putt';

    return (
      <svg
        viewBox="0 0 360 220"
        className="grip-svg"
        role="img"
        aria-label="วิธีจับจอยแนวตั้ง"
      >
        {/* Subtle grid backdrop */}
        <rect x="0" y="0" width="360" height="220" rx="14" fill="#14171f" />
        <line x1="24" y1="196" x2="336" y2="196" stroke="#232836" strokeWidth="1" />

        {/* Screen direction indicator (left side = toward TV/monitor) */}
        <g opacity="0.85">
          <path
            d="M 78 52 L 38 52"
            stroke="#94a3b8"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
          <polygon points="32,52 42,46 42,58" fill="#94a3b8" />
          <text x="26" y="38" fill="#94a3b8" fontSize="11" fontWeight="600">
            หันไปทางจอ
          </text>
        </g>

        {/* Forearm / wrist entering from right */}
        <path
          d="M 232 108 L 348 122 L 348 172 L 228 158 Z"
          fill="#d6a582"
          stroke="#9f7254"
          strokeWidth="1.5"
        />

        {/* Controller held vertically (DS4 / DualSense side-front profile matching user's photo) */}
        {/* Right grip on TOP, Left grip on BOTTOM, R1/R2 facing LEFT (forward toward screen) */}
        <g transform="translate(122, 16)">
          {/* R1 / R2 shoulder triggers on top-left edge */}
          <rect
            x="2"
            y="24"
            width="14"
            height="24"
            rx="5"
            fill="#1f2430"
            stroke="#e11d48"
            strokeWidth="2"
          />
          {/* L1 / L2 shoulder triggers on bottom-left edge */}
          <rect
            x="2"
            y="134"
            width="14"
            height="22"
            rx="5"
            fill="#1f2430"
            stroke="#475569"
            strokeWidth="1.5"
          />

          {/* Main vertical controller body */}
          <path
            d="M 28 10
               C 58 4, 96 14, 102 36
               L 106 54
               C 108 76, 108 106, 106 128
               L 102 148
               C 96 170, 58 180, 28 174
               C 14 170, 10 154, 14 132
               L 14 52
               C 10 30, 14 14, 28 10 Z"
            fill="#e2e8f0"
            stroke="#94a3b8"
            strokeWidth="2"
          />

          {/* Touchpad (center-left) */}
          <rect
            x="22"
            y="66"
            width="28"
            height="50"
            rx="5"
            fill="#1e293b"
            stroke="#334155"
            strokeWidth="1.5"
          />
          {/* Lightbar glow */}
          <rect x="24" y="70" width="3" height="42" rx="1.5" fill="#38bdf8" />

          {/* Face buttons on TOP lobe (Triangle, Circle, Cross, Square) */}
          <circle cx="52" cy="24" r="5" fill="#334155" />
          <circle cx="64" cy="36" r="5" fill="#334155" />
          <circle cx="52" cy="48" r="5" fill="#334155" />
          <circle cx="40" cy="36" r="5" fill="#334155" />

          {/* Two Analog Sticks */}
          <circle cx="76" cy="68" r="11" fill="#1e293b" stroke="#475569" strokeWidth="2" />
          <circle cx="76" cy="68" r="6" fill="#0f172a" />
          <circle cx="76" cy="116" r="11" fill="#1e293b" stroke="#475569" strokeWidth="2" />
          <circle cx="76" cy="116" r="6" fill="#0f172a" />

          {/* PS Home button */}
          <circle cx="74" cy="92" r="4.5" fill="#334155" />

          {/* D-pad on BOTTOM lobe */}
          <rect x="47" y="138" width="9" height="24" rx="2" fill="#334155" />
          <rect x="39.5" y="145.5" width="24" height="9" rx="2" fill="#334155" />
        </g>

        {/* Hand fingers wrapping around the vertical controller */}
        {/* Thumb wrapping over top-right */}
        <path
          d="M 220 56 C 234 52, 240 68, 228 84 L 214 96 C 204 92, 204 72, 220 56 Z"
          fill="#e2b493"
          stroke="#9f7254"
          strokeWidth="1.5"
        />
        {/* Index finger resting directly on R1! */}
        <path
          d="M 142 36 C 122 36, 114 48, 126 56 L 146 56 C 154 50, 152 38, 142 36 Z"
          fill="#e2b493"
          stroke="#9f7254"
          strokeWidth="1.5"
        />
        {/* Middle & ring fingers gripping touchpad side */}
        <rect
          x="122"
          y="74"
          width="36"
          height="16"
          rx="8"
          fill="#d6a582"
          stroke="#9f7254"
          strokeWidth="1.5"
        />
        <rect
          x="124"
          y="96"
          width="34"
          height="16"
          rx="8"
          fill="#d6a582"
          stroke="#9f7254"
          strokeWidth="1.5"
        />

        {/* Red highlight circle around R1 + Index Finger (matching user's photo) */}
        <circle
          cx="132"
          cy="48"
          r="22"
          fill="rgba(225, 29, 72, 0.14)"
          stroke="#e11d48"
          strokeWidth="2.5"
          strokeDasharray="5 3"
        />

        {/* Callout label pointing to R1 */}
        <line x1="112" y1="62" x2="88" y2="92" stroke="#e11d48" strokeWidth="1.8" />
        <rect
          x="18"
          y="92"
          width="94"
          height="38"
          rx="8"
          fill="#1d141b"
          stroke="#e11d48"
          strokeWidth="1.5"
        />
        <text
          x="65"
          y="108"
          textAnchor="middle"
          fill="#fda4af"
          fontSize="12"
          fontWeight="700"
        >
          {displayButton} (นิ้วชี้)
        </text>
        <text
          x="65"
          y="123"
          textAnchor="middle"
          fill="#cbd5e1"
          fontSize="10"
        >
          {isShooter
            ? 'กดเพื่อยิง'
            : isAnalogR2Game
              ? 'บีบปรับแรง · ปล่อยยิง/ปา'
              : 'กดทำแอ็กชัน'}
        </text>

        {/* Subtle motion indicator */}
        {isShooter ? (
          <g transform="translate(272, 34)">
            <circle cx="24" cy="24" r="16" fill="none" stroke="#f43f5e" strokeWidth="1.6" />
            <line x1="24" y1="4" x2="24" y2="44" stroke="#f43f5e" strokeWidth="1.2" />
            <line x1="4" y1="24" x2="44" y2="24" stroke="#f43f5e" strokeWidth="1.2" />
            <circle cx="24" cy="24" r="3" fill="#facc15" />
            <text x="24" y="56" textAnchor="middle" fill="#94a3b8" fontSize="10">
              เล็งด้วย Gyro
            </text>
          </g>
        ) : isSwing ? (
          <g transform="translate(260, 32)">
            <path
              d="M 10 38 Q 34 6, 58 34"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <polygon points="62,38 51,36 58,27" fill="#38bdf8" />
            <text x="34" y="56" textAnchor="middle" fill="#94a3b8" fontSize="10">
              เหวี่ยงข้อมือ
            </text>
          </g>
        ) : (
          <g transform="translate(260, 34)">
            <path
              d="M 52 36 Q 32 10, 10 24"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <polygon points="5,27 16,29 11,19" fill="#38bdf8" />
            <text x="32" y="54" textAnchor="middle" fill="#94a3b8" fontSize="10">
              เหวี่ยงแล้วปล่อย
            </text>
          </g>
        )}
      </svg>
    );
  }

  if (inputSource === 'phone-remote') {
    return (
      <svg
        viewBox="0 0 360 200"
        className="grip-svg"
        role="img"
        aria-label="วิธีถือมือถือเป็นจอย"
      >
        <rect x="0" y="0" width="360" height="200" rx="14" fill="#14171f" />
        {/* Phone body */}
        <rect
          x="146"
          y="28"
          width="68"
          height="136"
          rx="12"
          fill="#1e293b"
          stroke="#64748b"
          strokeWidth="2"
        />
        <rect x="153" y="42" width="54" height="106" rx="6" fill="#0f172a" />
        {/* Trigger pad on phone */}
        <rect
          x="159"
          y="74"
          width="42"
          height="64"
          rx="6"
          fill="rgba(225, 29, 72, 0.22)"
          stroke="#e11d48"
          strokeWidth="1.8"
        />
        <text x="180" y="110" textAnchor="middle" fill="#fda4af" fontSize="10" fontWeight="700">
          TOUCH
        </text>
        {/* Motion arcs */}
        <path
          d="M 118 68 Q 96 98, 118 128"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.2"
          strokeDasharray="4 3"
        />
        <path
          d="M 242 68 Q 264 98, 242 128"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.2"
          strokeDasharray="4 3"
        />
        <text x="180" y="184" textAnchor="middle" fill="#94a3b8" fontSize="11">
          ถือแนวตั้งหันหัวเครื่องไปทางจอ · ใช้นิ้วโป้งแตะปุ่ม
        </text>
      </svg>
    );
  }

  // Webcam gesture visual
  const isBody = game === 'hole-in-wall';
  const isRifle = game === 'rifle-plushie' || game === 'rifle-target';
  const isArchery = game === 'archery';

  return (
    <svg
      viewBox="0 0 360 200"
      className="grip-svg"
      role="img"
      aria-label="ท่าทางสำหรับกล้อง Webcam"
    >
      <rect x="0" y="0" width="360" height="200" rx="14" fill="#14171f" />
      {/* Camera framing corners */}
      <path d="M 32 42 L 32 26 L 48 26" fill="none" stroke="#475569" strokeWidth="2" />
      <path d="M 312 26 L 328 26 L 328 42" fill="none" stroke="#475569" strokeWidth="2" />
      <path d="M 32 158 L 32 174 L 48 174" fill="none" stroke="#475569" strokeWidth="2" />
      <path d="M 312 174 L 328 174 L 328 158" fill="none" stroke="#475569" strokeWidth="2" />

      {isBody ? (
        <g transform="translate(150, 38)">
          <circle cx="30" cy="18" r="14" fill="#e2e8f0" />
          <rect x="18" y="36" width="24" height="46" rx="10" fill="#e2e8f0" />
          <path d="M 18 44 L -12 24" stroke="#e2e8f0" strokeWidth="11" strokeLinecap="round" />
          <path d="M 42 44 L 72 24" stroke="#e2e8f0" strokeWidth="11" strokeLinecap="round" />
          <path d="M 22 80 L 14 122" stroke="#e2e8f0" strokeWidth="11" strokeLinecap="round" />
          <path d="M 38 80 L 46 122" stroke="#e2e8f0" strokeWidth="11" strokeLinecap="round" />
        </g>
      ) : isRifle ? (
        <g transform="translate(110, 48)">
          {/* Finger gun silhouette */}
          <rect x="28" y="40" width="96" height="16" rx="8" fill="#e2b493" />
          <rect x="82" y="16" width="16" height="40" rx="8" fill="#e2b493" />
          <rect x="78" y="54" width="46" height="40" rx="12" fill="#d6a582" />
          <circle cx="90" cy="20" r="12" fill="none" stroke="#e11d48" strokeWidth="2" strokeDasharray="4 3" />
          <text x="90" y="114" textAnchor="middle" fill="#fda4af" fontSize="11" fontWeight="600">
            ทำท่าปืน · กระดิกนิ้วชี้หรือนิ้วโป้งเพื่อยิง
          </text>
        </g>
      ) : isArchery ? (
        <g transform="translate(80, 44)">
          <path d="M 44 10 Q 16 56, 44 102" fill="none" stroke="#f59e0b" strokeWidth="4" />
          <line x1="44" y1="10" x2="130" y2="56" stroke="#cbd5e1" strokeWidth="1.5" />
          <line x1="44" y1="102" x2="130" y2="56" stroke="#cbd5e1" strokeWidth="1.5" />
          <line x1="20" y1="56" x2="130" y2="56" stroke="#e11d48" strokeWidth="2.5" />
          <circle cx="44" cy="56" r="10" fill="#e2b493" />
          <circle cx="132" cy="56" r="10" fill="#e2b493" />
          <text x="100" y="124" textAnchor="middle" fill="#cbd5e1" fontSize="11">
            มือหน้าจับคันธนู · มือหลังดึงสายแล้วปล่อย
          </text>
        </g>
      ) : (
        <g transform="translate(56, 36)">
          {/* Step 1: Closed Fist / Pinch Hand */}
          <g transform="translate(26, 20)">
            <rect x="0" y="20" width="44" height="44" rx="14" fill="#e2b493" stroke="#9f7254" strokeWidth="1.5" />
            <rect x="4" y="10" width="10" height="20" rx="5" fill="#d6a582" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="14" y="8" width="10" height="22" rx="5" fill="#d6a582" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="24" y="10" width="10" height="20" rx="5" fill="#d6a582" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="34" y="14" width="9" height="18" rx="4.5" fill="#d6a582" stroke="#9f7254" strokeWidth="1.2" />
            <text x="22" y="84" textAnchor="middle" fill="#cbd5e1" fontSize="11" fontWeight="600">
              กำมือ / จีบนิ้ว
            </text>
          </g>

          {/* Swing motion arrow */}
          <path
            d="M 94 52 Q 124 22, 154 46"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <polygon points="160,50 148,50 154,40" fill="#38bdf8" />

          {/* Step 2: Open Palm Release */}
          <g transform="translate(174, 14)">
            <rect x="8" y="34" width="40" height="36" rx="12" fill="#e2b493" stroke="#9f7254" strokeWidth="1.5" />
            <rect x="0" y="26" width="10" height="24" rx="5" transform="rotate(-24 5 38)" fill="#e2b493" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="10" y="6" width="9" height="32" rx="4.5" fill="#e2b493" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="21" y="2" width="9" height="35" rx="4.5" fill="#e2b493" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="32" y="6" width="9" height="32" rx="4.5" fill="#e2b493" stroke="#9f7254" strokeWidth="1.2" />
            <rect x="42" y="14" width="8" height="26" rx="4" fill="#e2b493" stroke="#9f7254" strokeWidth="1.2" />
            <text x="28" y="90" textAnchor="middle" fill="#fda4af" fontSize="11" fontWeight="600">
              เหวี่ยงแล้วแบมือปล่อย
            </text>
          </g>
        </g>
      )}
    </svg>
  );
};
