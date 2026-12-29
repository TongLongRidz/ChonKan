import React from 'react';

export type GameArtId =
  | 'darts'
  | 'ball'
  | 'bowling'
  | 'rifle'
  | 'archery'
  | 'golf'
  | 'tennis'
  | 'pingpong'
  | 'badminton'
  | 'baseball'
  | 'basketball'
  | 'holeinwall'
  | 'dance'
  | 'redlight-greenlight'
  | 'whack-a-mole'
  | 'hurdles';

/**
 * Custom geometric SVG sport poster illustrations with per-game hover animation classes.
 */
export const GameArtwork: React.FC<{ id: GameArtId }> = ({ id }) => {
  switch (id) {
    case 'darts': {
      const wedgePath = (i: number, rIn: number, rOut: number) => {
        const a1 = ((i * 18 - 9 - 90) * Math.PI) / 180;
        const a2 = ((i * 18 + 9 - 90) * Math.PI) / 180;
        const x1 = Math.cos(a1) * rOut;
        const y1 = Math.sin(a1) * rOut;
        const x2 = Math.cos(a2) * rOut;
        const y2 = Math.sin(a2) * rOut;
        const x3 = Math.cos(a2) * rIn;
        const y3 = Math.sin(a2) * rIn;
        const x4 = Math.cos(a1) * rIn;
        const y4 = Math.sin(a1) * rIn;
        return `M ${x1} ${y1} A ${rOut} ${rOut} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${rIn} ${rIn} 0 0 0 ${x4} ${y4} Z`;
      };
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-darts" aria-hidden="true">
          <rect width="320" height="140" fill="#182c25" />
          <line x1="0" y1="28" x2="320" y2="28" stroke="#1f3830" strokeWidth="2" />
          <line x1="0" y1="112" x2="320" y2="112" stroke="#1f3830" strokeWidth="2" />
          {/* Authentic 20-sector Dartboard centered at (215, 70) */}
          <g transform="translate(215, 70)">
            <circle r="56" fill="#0f1116" stroke="#3f475c" strokeWidth="2" />
            {Array.from({ length: 20 }, (_, i) => {
              const even = i % 2 === 0;
              const singleFill = even ? '#14171f' : '#f2ead3';
              const ringFill = even ? '#dc2626' : '#16a34a';
              return (
                <g key={i}>
                  <path d={wedgePath(i, 12, 28)} fill={singleFill} />
                  <path d={wedgePath(i, 28, 34)} fill={ringFill} />
                  <path d={wedgePath(i, 34, 44)} fill={singleFill} />
                  <path d={wedgePath(i, 44, 49)} fill={ringFill} />
                </g>
              );
            })}
            {/* Thin spider rings & radial wires */}
            <circle r="49" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="0.8" />
            <circle r="44" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="0.8" />
            <circle r="34" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="0.8" />
            <circle r="28" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="0.8" />
            <circle r="12" fill="#16a34a" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" />
            <circle r="5.5" fill="#dc2626" stroke="rgba(255,255,255,0.6)" strokeWidth="0.8" />
          </g>
          {/* Dart aligned horizontally with bullseye y=70; tip at x=141 -> hover +74px lands dead-center at (215, 70) */}
          <g className="anim-dart-fly">
            <g transform="translate(55, 70)">
              <polygon points="0,-13 18,-2 4,-2" fill="#dc2626" />
              <polygon points="0,13 18,2 4,2" fill="#dc2626" />
              <rect x="14" y="-2" width="22" height="4" fill="#27272a" />
              <rect x="36" y="-4.5" width="32" height="9" rx="2" fill="#d97706" />
              <polygon points="68,-3.5 86,0 68,3.5" fill="#e4e4e7" />
            </g>
          </g>
        </svg>
      );
    }

    case 'ball':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-ball" aria-hidden="true">
          <defs>
            <clipPath id="ball-trail-clip">
              <rect className="anim-ball-trail-clip" x="88" y="0" width="120" height="140" />
            </clipPath>
          </defs>
          <rect width="320" height="140" fill="#2c1d18" />
          <rect x="0" y="106" width="320" height="34" fill="#5c3622" />
          <rect x="0" y="106" width="320" height="5" fill="#7c4a2e" />
          <g transform="translate(184, 0)">
            {/* Bottom row */}
            <rect x="0" y="76" width="24" height="30" rx="3" fill="#d97706" />
            <rect x="0" y="87" width="24" height="8" fill="#fef3c7" />
            <rect x="28" y="76" width="24" height="30" rx="3" fill="#dc2626" />
            <rect x="28" y="87" width="24" height="8" fill="#fde047" />
            <rect x="56" y="76" width="24" height="30" rx="3" fill="#2563eb" />
            <rect x="56" y="87" width="24" height="8" fill="#dbeafe" />
            {/* Middle row (topples after ball impact) */}
            <g className="anim-can-mid-l">
              <rect x="14" y="45" width="24" height="30" rx="3" fill="#16a34a" />
              <rect x="14" y="56" width="24" height="8" fill="#dcfce7" />
            </g>
            <g className="anim-can-mid-r">
              <rect x="42" y="45" width="24" height="30" rx="3" fill="#dc2626" />
              <rect x="42" y="56" width="24" height="8" fill="#fde047" />
            </g>
            {/* Top can (flies off after ball impact) */}
            <g className="anim-can-top">
              <rect x="28" y="14" width="24" height="30" rx="3" fill="#eab308" />
              <rect x="28" y="25" width="24" height="8" fill="#fef9c3" />
            </g>
          </g>
          {/* Dashed path from ball (88, 66) to cans (202, 36) — erases behind the ball */}
          <line
            x1="88"
            y1="66"
            x2="202"
            y2="36"
            stroke="#f5f5f4"
            strokeWidth="2.5"
            strokeDasharray="6 6"
            opacity="0.55"
            clipPath="url(#ball-trail-clip)"
          />
          <g className="anim-ball-throw">
            <g transform="translate(88, 66)">
              <circle cx="0" cy="0" r="16" fill="#fafaf9" />
              <path d="M -8 -12 Q 0 0 -8 12" fill="none" stroke="#dc2626" strokeWidth="2.2" />
              <path d="M 8 -12 Q 0 0 8 12" fill="none" stroke="#dc2626" strokeWidth="2.2" />
            </g>
          </g>
        </svg>
      );

    case 'bowling':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-bowling" aria-hidden="true">
          <rect width="320" height="140" fill="#1f1b18" />
          <polygon points="72,140 128,42 192,42 248,140" fill="#c9965c" />
          <polygon points="54,140 118,42 128,42 72,140" fill="#2e2925" />
          <polygon points="248,140 192,42 202,42 266,140" fill="#2e2925" />
          {/* 6 Pins with individual scatter animations triggered on ball impact */}
          {[
            { px: 160, py: 50, cls: 'anim-pin-1' },
            { px: 149, py: 45, cls: 'anim-pin-2' },
            { px: 171, py: 45, cls: 'anim-pin-3' },
            { px: 138, py: 40, cls: 'anim-pin-4' },
            { px: 160, py: 40, cls: 'anim-pin-5' },
            { px: 182, py: 40, cls: 'anim-pin-6' },
          ].map(({ px, py, cls }, i) => (
            <g key={i} transform={`translate(${px}, ${py})`}>
              <g className={cls}>
                <rect x="-3.5" y="-12" width="7" height="15" rx="3" fill="#fafaf9" />
                <rect x="-3" y="-8" width="6" height="2" fill="#dc2626" />
              </g>
            </g>
          ))}
          <g className="anim-bowling-ball">
            <circle cx="148" cy="108" r="22" fill="#b91c1c" />
            <circle cx="141" cy="99" r="3" fill="#450a0a" />
            <circle cx="150" cy="97" r="3" fill="#450a0a" />
            <circle cx="146" cy="106" r="3.2" fill="#450a0a" />
          </g>
        </svg>
      );

    case 'rifle':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-rifle" aria-hidden="true">
          <rect width="320" height="140" fill="#231c2e" />
          <rect x="24" y="54" width="272" height="7" rx="2" fill="#78350f" />
          <rect x="24" y="108" width="272" height="7" rx="2" fill="#78350f" />
          <g transform="translate(96, 36)">
            <circle r="17" fill="#fafaf9" />
            <circle r="11" fill="#2563eb" />
            <circle r="5" fill="#dc2626" />
          </g>
          <g transform="translate(218, 34)">
            <circle cx="-9" cy="-12" r="5" fill="#eab308" />
            <circle cx="9" cy="-12" r="5" fill="#eab308" />
            <circle cx="0" cy="-4" r="11" fill="#eab308" />
            <ellipse cx="0" cy="12" rx="13" ry="11" fill="#ca8a04" />
          </g>
          <g transform="translate(154, 90)">
            <circle r="17" fill="#fafaf9" />
            <circle r="11" fill="#dc2626" />
            <circle r="5" fill="#facc15" />
          </g>
          <g className="anim-rifle-scope">
            <g transform="translate(154, 90)">
              <circle r="24" fill="none" stroke="#ef4444" strokeWidth="2" />
              <line x1="-30" y1="0" x2="-18" y2="0" stroke="#ef4444" strokeWidth="2" />
              <line x1="18" y1="0" x2="30" y2="0" stroke="#ef4444" strokeWidth="2" />
              <line x1="0" y1="-30" x2="0" y2="-18" stroke="#ef4444" strokeWidth="2" />
              <line x1="0" y1="18" x2="0" y2="30" stroke="#ef4444" strokeWidth="2" />
            </g>
          </g>
        </svg>
      );

    case 'archery':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-archery" aria-hidden="true">
          <rect width="320" height="140" fill="#132238" />
          <rect x="0" y="96" width="320" height="44" fill="#166534" />
          <line x1="205" y1="70" x2="182" y2="122" stroke="#78350f" strokeWidth="5" />
          <line x1="205" y1="70" x2="228" y2="122" stroke="#78350f" strokeWidth="5" />
          {/* 5-ring Archery Target centered at (205, 66) */}
          <g transform="translate(205, 66)">
            <circle r="40" fill="#fafaf9" />
            <circle r="32" fill="#18181b" />
            <circle r="24" fill="#2563eb" />
            <circle r="16" fill="#dc2626" />
            <circle r="8" fill="#eab308" />
          </g>
          <g className="anim-wind-lines">
            <path d="M 38 36 Q 70 30 102 36" fill="none" stroke="#93c5fd" strokeWidth="2" opacity="0.5" />
            <path d="M 48 48 Q 80 42 112 48" fill="none" stroke="#93c5fd" strokeWidth="2" opacity="0.32" />
          </g>
          {/* Sleek realistic arrow at y=66; tip at 36+88=124 -> hover +81px hits dead-center (205, 66) */}
          <g className="anim-arrow-shoot">
            <g transform="translate(36, 66)">
              {/* Swept feather fletching */}
              <polygon points="4,-1.5 0,-7.5 14,-7.5 19,-1.5" fill="#dc2626" />
              <polygon points="4,1.5 0,7.5 14,7.5 19,1.5" fill="#dc2626" />
              <line x1="7" y1="-6.5" x2="10" y2="-1.5" stroke="#fafaf9" strokeWidth="1.2" />
              <line x1="7" y1="6.5" x2="10" y2="1.5" stroke="#fafaf9" strokeWidth="1.2" />
              {/* Slim shaft */}
              <line x1="2" y1="0" x2="76" y2="0" stroke="#e4e4e7" strokeWidth="2.6" strokeLinecap="round" />
              {/* Sharp steel broadhead tip */}
              <polygon points="73,-4.5 88,0 73,4.5 76,0" fill="#f8fafc" />
            </g>
          </g>
        </svg>
      );

    case 'golf':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-golf" aria-hidden="true">
          <defs>
            <clipPath id="golf-arc-clip">
              <rect className="anim-golf-clip-rect" x="50" y="0" width="180" height="140" />
            </clipPath>
          </defs>
          <rect width="320" height="140" fill="#14293a" />
          <path d="M 0 92 Q 95 68 185 88 T 320 82 L 320 140 L 0 140 Z" fill="#15803d" />
          <ellipse cx="220" cy="108" rx="68" ry="18" fill="#22c55e" />
          <ellipse cx="224" cy="106" rx="10" ry="4" fill="#09090b" />
          <line x1="224" y1="106" x2="224" y2="34" stroke="#fafaf9" strokeWidth="3" />
          <polygon className="anim-golf-flag" points="225,35 262,46 225,58" fill="#dc2626" />
          {/* Dashed parabolic trajectory from tee (52,114) into cup (224,106) */}
          <path
            d="M 52 114 Q 138 14 224 106"
            fill="none"
            stroke="#fafaf9"
            strokeWidth="2.2"
            strokeDasharray="5 5"
            opacity="0.6"
            clipPath="url(#golf-arc-clip)"
          />
          {/* Golf ball follows the exact quadratic curve via CSS offset-path and sinks into the cup */}
          <circle className="anim-golf-ball" cx="0" cy="0" r="6.5" fill="#ffffff" />
        </svg>
      );

    case 'tennis':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-tennis" aria-hidden="true">
          <rect width="320" height="140" fill="#172554" />
          <polygon points="36,140 94,64 226,64 284,140" fill="#1d4ed8" />
          <line x1="76" y1="88" x2="244" y2="88" stroke="#f8fafc" strokeWidth="3" />
          <g className="anim-racket-swing">
            <g transform="translate(106, 80) rotate(-25)">
              <ellipse cx="0" cy="-20" rx="20" ry="25" fill="none" stroke="#e11d48" strokeWidth="4.5" />
              <line x1="-18" y1="-20" x2="18" y2="-20" stroke="#e11d48" strokeWidth="1" opacity="0.5" />
              <line x1="0" y1="-44" x2="0" y2="4" stroke="#e11d48" strokeWidth="1" opacity="0.5" />
              <rect x="-3" y="6" width="6" height="28" rx="2" fill="#e4e4e7" />
            </g>
          </g>
          <circle className="anim-tennis-ball" cx="194" cy="48" r="11" fill="#d9f99d" />
        </svg>
      );

    case 'pingpong':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-pingpong" aria-hidden="true">
          <rect width="320" height="140" fill="#132a2e" />
          <polygon points="44,134 92,72 228,72 276,134" fill="#0f766e" stroke="#f8fafc" strokeWidth="2.5" />
          <line x1="160" y1="72" x2="160" y2="134" stroke="#f8fafc" strokeWidth="1.5" opacity="0.5" />
          <line x1="70" y1="98" x2="250" y2="98" stroke="#e2e8f0" strokeWidth="4" />
          <g className="anim-paddle-hit">
            <g transform="translate(102, 74) rotate(-22)">
              <circle cx="0" cy="-14" r="20" fill="#dc2626" />
              <rect x="-4" y="4" width="8" height="24" rx="3" fill="#c9965c" />
            </g>
          </g>
          <circle className="anim-pingpong-ball" cx="172" cy="54" r="8" fill="#ffffff" />
        </svg>
      );

    case 'badminton':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-badminton" aria-hidden="true">
          <rect width="320" height="140" fill="#0f291e" />
          <polygon points="44,140 96,74 224,74 276,140" fill="#15803d" />
          <line x1="74" y1="96" x2="246" y2="96" stroke="#f8fafc" strokeWidth="2.5" strokeDasharray="4 3" />
          <g className="anim-racket-swing">
            <g transform="translate(104, 78) rotate(-28)">
              <ellipse cx="0" cy="-24" rx="16" ry="22" fill="none" stroke="#facc15" strokeWidth="3.5" />
              <rect x="-2" y="-2" width="4" height="34" fill="#e4e4e7" />
            </g>
          </g>
          {/* Realistic feathered shuttlecock */}
          <g className="anim-shuttle-arc">
            <g transform="translate(198, 48) rotate(32)">
              {/* Feather skirt silhouette */}
              <polygon points="-18,-13 2,-5 2,5 -18,13" fill="#f8fafc" opacity="0.92" />
              {/* Individual feather ribs */}
              <line x1="-18" y1="-12" x2="2" y2="-4" stroke="#cbd5e1" strokeWidth="1.2" />
              <line x1="-18" y1="-6" x2="2" y2="-2" stroke="#cbd5e1" strokeWidth="1.2" />
              <line x1="-18" y1="0" x2="2" y2="0" stroke="#cbd5e1" strokeWidth="1.2" />
              <line x1="-18" y1="6" x2="2" y2="2" stroke="#cbd5e1" strokeWidth="1.2" />
              <line x1="-18" y1="12" x2="2" y2="4" stroke="#cbd5e1" strokeWidth="1.2" />
              {/* Two cross binding threads */}
              <line x1="-12" y1="-10" x2="-12" y2="10" stroke="#94a3b8" strokeWidth="1" />
              <line x1="-5" y1="-7" x2="-5" y2="7" stroke="#94a3b8" strokeWidth="1" />
              {/* Red tape band & rounded white cork head */}
              <rect x="2" y="-5" width="3" height="10" fill="#e11d48" />
              <path d="M 5 -5 A 6.5 5 0 1 1 5 5 Z" fill="#ffffff" />
            </g>
          </g>
        </svg>
      );

    case 'baseball':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-baseball" aria-hidden="true">
          <defs>
            <clipPath id="baseball-arc-clip">
              <rect className="anim-baseball-clip-rect" x="116" y="0" width="175" height="140" />
            </clipPath>
          </defs>
          <rect width="320" height="140" fill="#132238" />
          <path d="M 0 100 Q 160 80 320 100 L 320 140 L 0 140 Z" fill="#15803d" />
          <rect x="0" y="88" width="320" height="14" fill="#1e3a8a" />
          <rect x="0" y="86" width="320" height="3" fill="#facc15" />
          {/* Wooden Bat */}
          <g className="anim-bat-swing">
            <g transform="translate(96, 98) rotate(-32)">
              <rect x="-4" y="-58" width="12" height="62" rx="6" fill="#d97706" />
              <rect x="-2" y="2" width="8" height="20" rx="2" fill="#27272a" />
            </g>
          </g>
          {/* Dashed Home Run arc from bat contact (118,68) over fence (278,36) — erases behind ball */}
          <path
            d="M 118 68 Q 186 4 278 36"
            fill="none"
            stroke="#f43f5e"
            strokeWidth="2.5"
            strokeDasharray="5 5"
            opacity="0.7"
            clipPath="url(#baseball-arc-clip)"
          />
          {/* Baseball follows the exact dashed home-run curve via CSS offset-path */}
          <g className="anim-homerun-ball">
            <circle cx="0" cy="0" r="8.5" fill="#ffffff" />
            <path d="M -4 -6 Q 0 0 -4 6" fill="none" stroke="#dc2626" strokeWidth="1.4" />
            <path d="M 4 -6 Q 0 0 4 6" fill="none" stroke="#dc2626" strokeWidth="1.4" />
          </g>
        </svg>
      );

    case 'basketball':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-basketball" aria-hidden="true">
          <defs>
            <clipPath id="bball-arc-clip">
              <rect className="anim-bball-clip-rect" x="62" y="0" width="165" height="140" />
            </clipPath>
          </defs>
          <rect width="320" height="140" fill="#231a16" />
          <rect x="0" y="114" width="320" height="26" fill="#9a6436" />
          {/* Backboard & Rim */}
          <rect x="242" y="24" width="10" height="58" rx="2" fill="#e2e8f0" />
          <rect x="239" y="42" width="4" height="24" fill="#e11d48" />
          {/* White Net */}
          <polygon
            className="anim-bball-net"
            points="204,64 236,64 230,96 210,96"
            fill="none"
            stroke="#f8fafc"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
          <line x1="202" y1="64" x2="242" y2="64" stroke="#ea580c" strokeWidth="4.5" strokeLinecap="round" />
          {/* Dashed shooting arc into hoop (220, 68) */}
          <path
            d="M 64 106 Q 146 6 220 72"
            fill="none"
            stroke="#fed7aa"
            strokeWidth="2.2"
            strokeDasharray="5 5"
            opacity="0.6"
            clipPath="url(#bball-arc-clip)"
          />
          {/* Basketball follows exact shooting arc into the net */}
          <g className="anim-bball-shot">
            <circle cx="0" cy="0" r="13" fill="#ea580c" />
            <line x1="-13" y1="0" x2="13" y2="0" stroke="#431407" strokeWidth="1.5" />
            <path d="M -5 -12 Q 2 0 -5 12" fill="none" stroke="#431407" strokeWidth="1.5" />
            <path d="M 5 -12 Q -2 0 5 12" fill="none" stroke="#431407" strokeWidth="1.5" />
          </g>
        </svg>
      );

    case 'holeinwall':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-holeinwall" aria-hidden="true">
          <rect width="320" height="140" fill="#132238" />
          <rect x="0" y="114" width="320" height="26" fill="#0284c7" />
          <g className="anim-wall-approach">
            <rect x="82" y="18" width="156" height="96" rx="4" fill="#cbd5e1" stroke="#e11d48" strokeWidth="4" />
            <circle cx="160" cy="44" r="11" fill="#132238" />
            <rect x="148" y="56" width="24" height="58" fill="#132238" />
            <rect x="108" y="58" width="104" height="16" rx="4" fill="#132238" />
          </g>
        </svg>
      );

    case 'dance':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg art-dance" aria-hidden="true">
          <rect width="320" height="140" fill="#1a1625" />
          <circle className="anim-ring-pulse" cx="96" cy="46" r="20" fill="none" stroke="#e11d48" strokeWidth="4" />
          <circle className="anim-ring-pulse" cx="224" cy="46" r="20" fill="none" stroke="#2563eb" strokeWidth="4" />
          <circle className="anim-ring-pulse" cx="96" cy="98" r="20" fill="none" stroke="#eab308" strokeWidth="4" />
          <circle className="anim-ring-pulse" cx="224" cy="98" r="20" fill="none" stroke="#22c55e" strokeWidth="4" />
          <rect className="anim-eq-1" x="140" y="64" width="8" height="30" rx="2" fill="#e11d48" />
          <rect className="anim-eq-2" x="152" y="46" width="8" height="48" rx="2" fill="#eab308" />
          <rect className="anim-eq-3" x="164" y="54" width="8" height="40" rx="2" fill="#22c55e" />
          <rect className="anim-eq-4" x="176" y="70" width="8" height="24" rx="2" fill="#2563eb" />
        </svg>
      );

    case 'redlight-greenlight':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg" aria-hidden="true">
          <rect width="320" height="140" fill="#17243b" />
          <rect x="0" y="96" width="320" height="44" fill="#c2956e" />
          <line x1="0" y1="106" x2="320" y2="106" stroke="#e11d48" strokeWidth="4" />
          <rect x="136" y="18" width="48" height="76" rx="10" fill="#1e293b" stroke="#475569" strokeWidth="2" />
          <circle cx="160" cy="40" r="13" fill="#ef4444" />
          <circle cx="160" cy="72" r="13" fill="#22c55e" />
        </svg>
      );

    case 'whack-a-mole':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg" aria-hidden="true">
          <rect width="320" height="140" fill="#171b2e" />
          <rect x="28" y="84" width="264" height="42" rx="8" fill="#15803d" />
          <ellipse cx="92" cy="100" rx="26" ry="9" fill="#090a0f" />
          <ellipse cx="160" cy="100" rx="26" ry="9" fill="#090a0f" />
          <ellipse cx="228" cy="100" rx="26" ry="9" fill="#090a0f" />
          <path d="M 140 98 V 68 A 20 20 0 0 1 180 68 V 98 Z" fill="#92400e" />
          <circle cx="153" cy="68" r="3" fill="#090a0f" />
          <circle cx="167" cy="68" r="3" fill="#090a0f" />
          <circle cx="160" cy="75" r="4" fill="#fb7185" />
          <rect x="184" y="26" width="38" height="22" rx="5" fill="#e11d48" transform="rotate(-24 203 37)" />
          <rect x="206" y="42" width="8" height="44" rx="3" fill="#d97706" transform="rotate(-24 210 64)" />
        </svg>
      );

    case 'hurdles':
      return (
        <svg viewBox="0 0 320 140" className="game-art-svg" aria-hidden="true">
          <rect width="320" height="140" fill="#10213d" />
          <rect x="0" y="96" width="320" height="44" fill="#b91c1c" />
          <line x1="0" y1="114" x2="320" y2="114" stroke="#ffffff" strokeWidth="2" opacity="0.6" />
          <rect x="112" y="64" width="6" height="44" fill="#e2e8f0" />
          <rect x="202" y="64" width="6" height="44" fill="#e2e8f0" />
          <rect x="108" y="60" width="104" height="12" rx="2" fill="#ffffff" />
          <rect x="132" y="60" width="56" height="12" fill="#e11d48" />
          <circle cx="160" cy="30" r="9" fill="#facc15" />
          <path d="M 142 46 L 160 40 L 178 46" stroke="#facc15" strokeWidth="4" strokeLinecap="round" fill="none" />
        </svg>
      );
  }
};
