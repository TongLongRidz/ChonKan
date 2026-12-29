import React, { useEffect, useState } from 'react';
import {
  Camera,
  Gamepad2,
  LucideIcon,
  Maximize2,
  Minimize2,
  Settings,
  Smartphone,
  Users,
} from 'lucide-react';
import { ScreenView } from '../types';
import { GameArtId, GameArtwork } from './GameArtwork';

type ControlIconId = 'webcam' | 'gyro' | 'gamepad';
type GameCategory = 'all' | 'carnival' | 'sports' | 'action';

interface MainMenuProps {
  onNavigate: (view: ScreenView) => void;
}

interface GameTileConfig {
  id: GameArtId;
  category: Exclude<GameCategory, 'all'>;
  title: string;
  subtitle: string;
  controls: ControlIconId[];
  modes: { label: string; view: ScreenView; primary?: boolean }[];
}

const CATEGORY_TABS: { id: GameCategory; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'carnival', label: 'งานวัด & ปาร์ตี้' },
  { id: 'sports', label: 'กีฬา' },
  { id: 'action', label: 'แอคชั่น & ขยับทั้งตัว' },
];

const CategoryArtwork: React.FC<{ id: GameCategory }> = ({ id }) => {
  switch (id) {
    case 'all':
      return (
        <svg viewBox="0 0 120 68" className="cat-card-svg" aria-hidden="true">
          <rect width="120" height="68" fill="#181b26" />
          <circle cx="34" cy="34" r="18" fill="#e11d48" opacity="0.22" />
          <circle cx="34" cy="34" r="11" fill="none" stroke="#f43f5e" strokeWidth="3" />
          <circle cx="34" cy="34" r="4" fill="#fde047" />
          <circle cx="72" cy="24" r="10" fill="#ea580c" />
          <path d="M 62 24 H 82" stroke="#431407" strokeWidth="1.5" />
          <line x1="78" y1="54" x2="104" y2="26" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
          <line x1="104" y1="54" x2="78" y2="26" stroke="#f43f5e" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
    case 'carnival':
      return (
        <svg viewBox="0 0 120 68" className="cat-card-svg" aria-hidden="true">
          <rect width="120" height="68" fill="#1d1834" />
          <path d="M 10 22 L 60 6 L 110 22 Z" fill="#dc2626" />
          <path d="M 32 22 L 60 6 L 88 22 Z" fill="#fef3c7" />
          <circle cx="36" cy="44" r="12" fill="#f43f5e" />
          <circle cx="36" cy="44" r="6" fill="#fef08a" />
          <circle cx="82" cy="38" r="10" fill="#38bdf8" />
          <line x1="82" y1="48" x2="82" y2="62" stroke="#cbd5e1" strokeWidth="1.5" />
          <ellipse cx="60" cy="52" rx="14" ry="5" fill="none" stroke="#facc15" strokeWidth="3" />
        </svg>
      );
    case 'sports':
      return (
        <svg viewBox="0 0 120 68" className="cat-card-svg" aria-hidden="true">
          <rect width="120" height="68" fill="#102520" />
          <rect x="0" y="48" width="120" height="20" fill="#15803d" opacity="0.65" />
          <circle cx="34" cy="34" r="14" fill="#ea580c" />
          <path d="M 20 34 H 48 M 34 20 V 48" stroke="#431407" strokeWidth="1.5" />
          <circle cx="68" cy="28" r="10" fill="#d9f99d" stroke="#ffffff" strokeWidth="1.5" />
          <rect x="90" y="20" width="8" height="28" rx="4" fill="#f8fafc" />
          <rect x="90" y="27" width="8" height="3" fill="#e11d48" />
        </svg>
      );
    case 'action':
      return (
        <svg viewBox="0 0 120 68" className="cat-card-svg" aria-hidden="true">
          <rect width="120" height="68" fill="#1c1428" />
          <circle cx="36" cy="20" r="7" fill="#38bdf8" />
          <path d="M 20 32 L 36 29 L 52 32 M 36 29 V 48 M 28 60 L 36 48 L 44 60" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          <line x1="68" y1="54" x2="104" y2="16" stroke="#f43f5e" strokeWidth="4.5" strokeLinecap="round" />
          <line x1="104" y1="54" x2="68" y2="16" stroke="#facc15" strokeWidth="4.5" strokeLinecap="round" />
        </svg>
      );
  }
};

const CONTROL_META: Record<
  ControlIconId,
  { label: string; Icon: LucideIcon }
> = {
  webcam: { label: 'Webcam', Icon: Camera },
  gyro: { label: 'มือถือ Gyro / Camera', Icon: Smartphone },
  gamepad: { label: 'Gamepad / Joystick', Icon: Gamepad2 },
};

const GAME_TILES: GameTileConfig[] = [
  {
    id: 'darts',
    category: 'carnival',
    title: 'ปาเป้า (Darts)',
    subtitle: 'วัดความแม่นปา 10 ลูกเก็บแต้ม หรือจะไปลุยปาลูกโป่งงานวัดแข่งกับเวลาก็ได้',
    controls: ['webcam'],
    modes: [
      { label: 'ปา 10 ลูก', view: 'darts-classic', primary: true },
      { label: 'ปาลูกโป่ง', view: 'darts-balloon' },
    ],
  },
  {
    id: 'ball',
    category: 'carnival',
    title: 'ปาบอล (Ball Throw)',
    subtitle: 'ขว้างบอลถล่มกองกระป๋องให้ร่วงหมดโต๊ะ หรือปาเปิดป้าย 3×3 ลุ้นบิงโก',
    controls: ['webcam'],
    modes: [
      { label: 'ล้มกระป๋อง', view: 'ball-cans', primary: true },
      { label: 'ปา 3×3 ช่อง', view: 'ball-grid' },
    ],
  },
  {
    id: 'rifle',
    category: 'carnival',
    title: 'ยิงปืนลม (Air Rifle)',
    subtitle: 'เล็งให้ดีแล้วยิงตุ๊กตาบนชั้นให้ร่วง หรือจะซ้อมมือกับเป้าบีบีกันก็ได้',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [
      { label: 'ยิงตุ๊กตา', view: 'rifle-plushie', primary: true },
      { label: 'ยิงเป้า', view: 'rifle-target' },
    ],
  },
  {
    id: 'whack-a-mole',
    category: 'carnival',
    title: 'ทุบตุ่น 9 หลุม',
    subtitle: 'ทุบตัวตุ่นที่โผล่ขึ้นมาจากหลุมให้ทัน 60 วิ ลุ้นตุ่นทองคำ หลบตุ่นระเบิด',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เริ่มทุบตุ่น', view: 'whack-a-mole', primary: true }],
  },
  {
    id: 'bowling',
    category: 'sports',
    title: 'โบว์ลิ่ง (Bowling)',
    subtitle: 'แกว่งแขนโยนให้พินกระจาย ลองบิดข้อมือทำลูกโค้งเก็บสไตรค์ให้ได้',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เล่นโบว์ลิ่ง', view: 'bowling', primary: true }],
  },
  {
    id: 'archery',
    category: 'sports',
    title: 'ยิงธนู (Archery)',
    subtitle: 'ดึงสายเล็งดีๆ อย่าลืมดูทิศลมด้วย ยิ่งผ่านด่านเป้าจะยิ่งถอยไกลขึ้น',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เริ่มยิงธนู', view: 'archery', primary: true }],
  },
  {
    id: 'golf',
    category: 'sports',
    title: 'ตีกอล์ฟ (Golf)',
    subtitle: 'หวดวงสวิงตีไกลให้ลูกตกใกล้ธง หรือลองมาพัตต์เบาๆ ลงหลุม',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [
      { label: 'Driving Range', view: 'golf-drive', primary: true },
      { label: 'Putting', view: 'golf-putt' },
    ],
  },
  {
    id: 'tennis',
    category: 'sports',
    title: 'เทนนิส (Tennis)',
    subtitle: 'เหวี่ยงแร็กเก็ตหวดลูกข้ามเน็ต ตีโต้ VS AI หรือ PvP 2 คน',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เล่นเทนนิส', view: 'racket-tennis', primary: true }],
  },
  {
    id: 'pingpong',
    category: 'sports',
    title: 'ปิงปอง (Ping Pong)',
    subtitle: 'จังหวะไวต้องตาดีมือไว ตบลูกปิงปองโต้กลับบนโต๊ะให้ทัน',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เล่นปิงปอง', view: 'racket-pingpong', primary: true }],
  },
  {
    id: 'badminton',
    category: 'sports',
    title: 'แบดมินตัน (Badminton)',
    subtitle: 'ตบลูกขนไก่ให้ลงแดนคู่แข่ง ห้ามปล่อยตกพื้นแม้แต่ครั้งเดียว',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เล่นแบดมินตัน', view: 'racket-badminton', primary: true }],
  },
  {
    id: 'baseball',
    category: 'sports',
    title: 'เบสบอล (Baseball)',
    subtitle: 'จ้องลูกจากพิตเชอร์แล้วเหวี่ยงไม้หวดให้เต็มแรง ลุ้นโฮมรันข้ามรั้ว',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'เล่นเบสบอล', view: 'baseball', primary: true }],
  },
  {
    id: 'basketball',
    category: 'sports',
    title: 'บาสเกตบอล (Basketball)',
    subtitle: 'ถือลูก 1 หรือ 2 มือแล้วสะบัดชู้ตลงห่วงใน 60 วิ ลุ้น Swish กับลูกทองคำคูณสอง',
    controls: ['webcam', 'gyro', 'gamepad'],
    modes: [{ label: 'ชู้ตบาส', view: 'basketball', primary: true }],
  },
  {
    id: 'holeinwall',
    category: 'action',
    title: 'Hole in the Wall',
    subtitle: 'กำแพงพุ่งมาแล้ว รีบทำท่าให้ตรงช่องก่อนจะโดนชนตกน้ำ',
    controls: ['webcam'],
    modes: [{ label: 'เริ่มเล่น', view: 'hole-in-wall', primary: true }],
  },
  {
    id: 'dance',
    category: 'action',
    title: 'เกมเต้น (Rhythm Dance)',
    subtitle: 'ออกท่าเต้นเต็มตัวตามจังหวะ 118 BPM เลี้ยงคอมโบอย่าให้หลุด',
    controls: ['webcam'],
    modes: [{ label: 'เริ่มเต้น', view: 'dance', primary: true }],
  },
  {
    id: 'redlight-greenlight',
    category: 'action',
    title: 'เออีไอโอยู หยุด!',
    subtitle: 'ไฟเขียววิ่งซอยเท้าหน้ากล้อง · ไฟแดงยืนนิ่งสนิทห้ามกระดิก!',
    controls: ['webcam'],
    modes: [{ label: 'เข้าสนามแข่ง', view: 'redlight-greenlight', primary: true }],
  },
  {
    id: 'hurdles',
    category: 'action',
    title: 'วิ่งข้ามรั้ว 100 ม.',
    subtitle: 'ซอยเท้าเร่งสปีดหน้ากล้องแล้วกระโดดจริงข้ามรั้วเข้าเส้นชัย!',
    controls: ['webcam'],
    modes: [{ label: 'ลงลู่วิ่ง', view: 'hurdles', primary: true }],
  },
];

export const MainMenu: React.FC<MainMenuProps> = ({ onNavigate }) => {
  const [activeCategory, setActiveCategory] = useState<GameCategory>('all');
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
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

  return (
    <div className="launcher-page">
      <header className="launcher-header">
        <div className="launcher-brand">
          <h1 className="brand-title">CHONKAN</h1>
        </div>

        <div className="launcher-toolbar">
          <button
            className="toolbar-action toolbar-action--mp"
            onClick={() => onNavigate('multiplayer')}
          >
            <Users size={16} />
            <span>เล่นกับเพื่อน</span>
          </button>

          <button
            className="toolbar-icon-btn"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'ออกจากเต็มจอ' : 'เต็มจอ (Fullscreen)'}
            aria-label={isFullscreen ? 'ออกจากเต็มจอ' : 'เต็มจอ'}
          >
            {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>

          <button
            className="toolbar-icon-btn"
            onClick={() => onNavigate('calibrate')}
            title="ตั้งค่าอุปกรณ์ควบคุม & Calibrate"
            aria-label="ตั้งค่า"
          >
            <Settings size={20} />
          </button>
        </div>
      </header>

      <nav className="menu-category-grid" aria-label="หมวดหมู่เกม">
        {CATEGORY_TABS.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`menu-cat-card ${activeCategory === cat.id ? 'active' : ''}`}
            onClick={() => setActiveCategory(cat.id)}
          >
            <div className="menu-cat-art">
              <CategoryArtwork id={cat.id} />
            </div>
            <div className="menu-cat-info">
              <div className="menu-cat-head">
                <strong>{cat.label}</strong>
              </div>
            </div>
          </button>
        ))}
      </nav>

      <main className="poster-grid">
        {GAME_TILES.filter(
          (g) => activeCategory === 'all' || g.category === activeCategory
        ).map((game) => (
          <article key={game.id} className="poster-card">
            <div className="poster-art-wrap">
              <GameArtwork id={game.id} />
            </div>
            <div className="poster-body">
              <div className="poster-title-row">
                <h2>{game.title}</h2>
                <div className="poster-control-icons">
                  {game.controls.map((cid) => {
                    const { label, Icon } = CONTROL_META[cid];
                    return (
                      <span
                        key={cid}
                        className="control-icon-item"
                        title={label}
                        aria-label={label}
                      >
                        <Icon size={14} />
                      </span>
                    );
                  })}
                </div>
              </div>
              <p>{game.subtitle}</p>
              <div className="poster-actions">
                {game.modes.map((m) => (
                  <button
                    key={m.view}
                    className={m.primary ? 'btn-play' : 'btn-play-alt'}
                    onClick={() => onNavigate(m.view)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </article>
        ))}
      </main>
    </div>
  );
};
