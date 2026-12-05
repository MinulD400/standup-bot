import { Box } from '@mui/material';
import { keyframes } from '@mui/material/styles';

const float = keyframes`
  0%, 100% { transform: translateY(0px); }
  50% { transform: translateY(-6px); }
`;

const shadowPulse = keyframes`
  0%, 100% { transform: scaleX(1); opacity: 0.45; }
  50% { transform: scaleX(0.84); opacity: 0.25; }
`;

const blink = keyframes`
  0%, 44%, 48%, 92%, 96%, 100% { transform: scaleY(1); }
  46%, 94% { transform: scaleY(0.12); }
`;

const antennaPulse = keyframes`
  0%, 100% { opacity: 0.65; transform: scale(0.92); }
  50% { opacity: 1; transform: scale(1.18); }
`;

const speakBar = keyframes`
  0%, 100% { transform: scaleY(0.28); }
  50% { transform: scaleY(1); }
`;

const thinkDot = keyframes`
  0%, 80%, 100% { opacity: 0.25; transform: translateY(0px); }
  40% { opacity: 1; transform: translateY(-2px); }
`;

export function TallieRobot({
  speaking = false,
  thinking = false,
  size = 118,
}: {
  speaking?: boolean;
  thinking?: boolean;
  size?: number;
}) {
  const accent = speaking ? '#2dd4bf' : thinking ? '#a78bfa' : '#38bdf8';

  return (
    <Box
      aria-label="Tallie AI Assistant"
      sx={{
        position: 'relative',
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
    >
      <Box
        component="svg"
        viewBox="0 0 140 148"
        sx={{
          width: '100%',
          height: '100%',
          overflow: 'visible',
          filter: speaking
            ? 'drop-shadow(0 0 16px rgba(45, 212, 191, 0.48))'
            : thinking
              ? 'drop-shadow(0 0 14px rgba(139, 92, 246, 0.48))'
              : 'drop-shadow(0 8px 18px rgba(14, 165, 233, 0.25))',
          transition: 'filter 250ms ease',
        }}
      >
        <defs>
          <linearGradient id="tallie-shell" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="55%" stopColor="#dbeafe" />
            <stop offset="100%" stopColor="#94a3b8" />
          </linearGradient>
          <linearGradient id="tallie-visor" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#1e1b4b" />
          </linearGradient>
          <linearGradient id="tallie-accent" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#2dd4bf" />
            <stop offset="50%" stopColor="#0ea5e9" />
            <stop offset="100%" stopColor="#7c3aed" />
          </linearGradient>
          <clipPath id="tallie-chest-clip">
            <circle cx="70" cy="109" r="14" />
          </clipPath>
        </defs>

        {/* Ground hover shadow */}
        <Box
          component="ellipse"
          cx="70"
          cy="141"
          rx="32"
          ry="5"
          fill="#020617"
          sx={{
            transformOrigin: '70px 141px',
            animation: `${shadowPulse} 2.8s ease-in-out infinite`,
            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }}
        />

        {/* Floating robot body */}
        <Box
          component="g"
          sx={{
            animation: `${float} ${speaking ? '1.6s' : '2.8s'} ease-in-out infinite`,
            '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
          }}
        >
          {/* Antenna */}
          <line x1="70" y1="26" x2="70" y2="13" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" />
          <Box
            component="circle"
            cx="70"
            cy="10"
            r="6"
            fill={accent}
            sx={{
              transformOrigin: '70px 10px',
              animation: `${antennaPulse} ${speaking || thinking ? '0.8s' : '2.2s'} ease-in-out infinite`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }}
          />

          {/* Side headphone ear-cups */}
          <rect x="19" y="45" width="11" height="26" rx="5.5" fill="url(#tallie-accent)" />
          <rect x="110" y="45" width="11" height="26" rx="5.5" fill="url(#tallie-accent)" />
          <rect x="22" y="51" width="3" height="14" rx="1.5" fill="#e0f2fe" opacity="0.7" />
          <rect x="115" y="51" width="3" height="14" rx="1.5" fill="#e0f2fe" opacity="0.7" />

          {/* Head */}
          <rect
            x="27"
            y="25"
            width="86"
            height="62"
            rx="24"
            fill="url(#tallie-shell)"
            stroke="url(#tallie-accent)"
            strokeWidth="2.2"
          />

          {/* Visor screen */}
          <rect x="36" y="34" width="68" height="44" rx="15" fill="url(#tallie-visor)" />
          {/* Subtle visor reflection */}
          <path d="M46 38 H82" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="2.5" strokeLinecap="round" />

          {/* Blinking glowing eyes */}
          <Box
            component="g"
            sx={{
              transformOrigin: '70px 51px',
              animation: `${blink} 4.4s ease-in-out infinite`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }}
          >
            <rect x="49" y="45" width="12" height="12" rx="6" fill={accent} />
            <rect x="79" y="45" width="12" height="12" rx="6" fill={accent} />
            <circle cx="53" cy="48.5" r="2.2" fill="#f8fafc" opacity="0.9" />
            <circle cx="83" cy="48.5" r="2.2" fill="#f8fafc" opacity="0.9" />
          </Box>

          {/* Mouth: speaking equalizer / thinking dots / friendly smile */}
          {speaking ? (
            <g>
              {[56, 62, 68, 74, 80].map((x, idx) => (
                <Box
                  key={x}
                  component="rect"
                  x={x}
                  y={62}
                  width="3.4"
                  height="10"
                  rx="1.7"
                  fill="#2dd4bf"
                  sx={{
                    transformOrigin: `${x + 1.7}px 67px`,
                    animation: `${speakBar} 0.55s ease-in-out ${idx * 0.09}s infinite`,
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                  }}
                />
              ))}
            </g>
          ) : thinking ? (
            <g>
              {[60, 70, 80].map((cx, idx) => (
                <Box
                  key={cx}
                  component="circle"
                  cx={cx}
                  cy={67}
                  r="2.6"
                  fill="#c4b5fd"
                  sx={{
                    animation: `${thinkDot} 1.1s ease-in-out ${idx * 0.18}s infinite`,
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                  }}
                />
              ))}
            </g>
          ) : (
            <path
              d="M60 66 Q70 73 80 66"
              fill="none"
              stroke={accent}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          )}

          {/* Neck */}
          <rect x="60" y="86" width="20" height="7" rx="3" fill="#475569" />

          {/* Torso */}
          <rect
            x="38"
            y="91"
            width="64"
            height="38"
            rx="18"
            fill="url(#tallie-shell)"
            stroke="url(#tallie-accent)"
            strokeWidth="2"
          />

          {/* Little arms */}
          <rect x="24" y="97" width="11" height="24" rx="5.5" fill="url(#tallie-shell)" stroke="#64748b" strokeWidth="1.2" />
          <rect x="105" y="97" width="11" height="24" rx="5.5" fill="url(#tallie-shell)" stroke="#64748b" strokeWidth="1.2" />

          {/* Glowing chest core with Tallie logo */}
          <circle cx="70" cy="109" r="15.5" fill="#ffffff" stroke="url(#tallie-accent)" strokeWidth="2.2" />
          <image
            href="/logo.webp"
            x="57"
            y="96"
            width="26"
            height="26"
            preserveAspectRatio="xMidYMid meet"
            clipPath="url(#tallie-chest-clip)"
          />
        </Box>
      </Box>
    </Box>
  );
}
