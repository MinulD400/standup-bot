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

const headIdle = keyframes`
  0%, 100% { transform: rotate(0deg) translateY(0px); }
  25% { transform: rotate(-4deg) translateY(-1px); }
  75% { transform: rotate(4deg) translateY(-1px); }
`;

const headSpeak = keyframes`
  0%, 100% { transform: rotate(0deg) translateY(0px); }
  20% { transform: rotate(-5deg) translateY(-2px); }
  50% { transform: rotate(4deg) translateY(1px); }
  80% { transform: rotate(-3deg) translateY(-1.5px); }
`;

const headThink = keyframes`
  0%, 100% { transform: rotate(7deg) translateY(-1px); }
  50% { transform: rotate(11deg) translateY(0px); }
`;

const rightArmIdle = keyframes`
  0%, 60%, 100% { transform: rotate(0deg); }
  68% { transform: rotate(-34deg); }
  76% { transform: rotate(-16deg); }
  84% { transform: rotate(-34deg); }
  92% { transform: rotate(-12deg); }
`;

const rightArmSpeak = keyframes`
  0%, 100% { transform: rotate(-10deg); }
  30% { transform: rotate(-36deg); }
  65% { transform: rotate(-18deg); }
`;

const leftArmIdle = keyframes`
  0%, 100% { transform: rotate(0deg); }
  50% { transform: rotate(8deg); }
`;

const leftArmSpeak = keyframes`
  0%, 100% { transform: rotate(8deg); }
  40% { transform: rotate(26deg); }
  75% { transform: rotate(12deg); }
`;

const blink = keyframes`
  0%, 44%, 48%, 92%, 96%, 100% { transform: scaleY(1); }
  46%, 94% { transform: scaleY(0.12); }
`;

const antennaPulse = keyframes`
  0%, 100% { opacity: 0.7; transform: scale(0.92); }
  50% { opacity: 1; transform: scale(1.2); }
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
  size = 172,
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
        viewBox="0 0 180 184"
        sx={{
          width: '100%',
          height: '100%',
          overflow: 'visible',
          filter: speaking
            ? 'drop-shadow(0 0 20px rgba(45, 212, 191, 0.52))'
            : thinking
              ? 'drop-shadow(0 0 18px rgba(139, 92, 246, 0.5))'
              : 'drop-shadow(0 10px 22px rgba(14, 165, 233, 0.28))',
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
            <rect x="64" y="108" width="52" height="50" rx="14" />
          </clipPath>
        </defs>

        {/* Ground hover shadow */}
        <Box
          component="ellipse"
          cx="90"
          cy="176"
          rx="42"
          ry="6"
          fill="#020617"
          sx={{
            transformOrigin: '90px 176px',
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
          {/* Left articulated arm + hand */}
          <Box
            component="g"
            sx={{
              transformOrigin: '45px 116px',
              animation: `${speaking ? leftArmSpeak : leftArmIdle} ${speaking ? '1.1s' : '3.2s'} ease-in-out infinite`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }}
          >
            <rect x="26" y="109" width="16" height="34" rx="8" fill="url(#tallie-shell)" stroke="#64748b" strokeWidth="1.5" />
            <circle cx="34" cy="146" r="8.5" fill="url(#tallie-accent)" stroke="#e0f2fe" strokeWidth="1.5" />
          </Box>

          {/* Right articulated arm + waving hand */}
          <Box
            component="g"
            sx={{
              transformOrigin: '135px 116px',
              animation: `${speaking ? rightArmSpeak : rightArmIdle} ${speaking ? '0.95s' : '4.5s'} ease-in-out infinite`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }}
          >
            <rect x="138" y="109" width="16" height="34" rx="8" fill="url(#tallie-shell)" stroke="#64748b" strokeWidth="1.5" />
            <circle cx="146" cy="146" r="8.5" fill="url(#tallie-accent)" stroke="#e0f2fe" strokeWidth="1.5" />
          </Box>

          {/* Neck */}
          <rect x="78" y="92" width="24" height="10" rx="4" fill="#475569" />

          {/* Torso */}
          <rect
            x="45"
            y="99"
            width="90"
            height="66"
            rx="24"
            fill="url(#tallie-shell)"
            stroke="url(#tallie-accent)"
            strokeWidth="2.4"
          />

          {/* Large crisp Tallie logo chest emblem */}
          <rect
            x="62"
            y="106"
            width="56"
            height="54"
            rx="16"
            fill="#ffffff"
            stroke="url(#tallie-accent)"
            strokeWidth="2.4"
          />
          <image
            href="/logo.webp"
            x="52"
            y="96"
            width="76"
            height="74"
            preserveAspectRatio="xMidYMid slice"
            clipPath="url(#tallie-chest-clip)"
          />

          {/* Articulated Head group (tilts & nods) */}
          <Box
            component="g"
            sx={{
              transformOrigin: '90px 92px',
              animation: `${speaking ? headSpeak : thinking ? headThink : headIdle} ${speaking ? '1.3s' : thinking ? '2.4s' : '4.2s'} ease-in-out infinite`,
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }}
          >
            {/* Antenna */}
            <line x1="90" y1="26" x2="90" y2="12" stroke="#94a3b8" strokeWidth="4" strokeLinecap="round" />
            <Box
              component="circle"
              cx="90"
              cy="9"
              r="7"
              fill={accent}
              sx={{
                transformOrigin: '90px 9px',
                animation: `${antennaPulse} ${speaking || thinking ? '0.8s' : '2.2s'} ease-in-out infinite`,
                '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
              }}
            />

            {/* Side headphone ear-cups */}
            <rect x="28" y="46" width="13" height="30" rx="6.5" fill="url(#tallie-accent)" />
            <rect x="139" y="46" width="13" height="30" rx="6.5" fill="url(#tallie-accent)" />
            <rect x="32" y="53" width="3.5" height="16" rx="1.75" fill="#e0f2fe" opacity="0.75" />
            <rect x="144.5" y="53" width="3.5" height="16" rx="1.75" fill="#e0f2fe" opacity="0.75" />

            {/* Head shell */}
            <rect
              x="38"
              y="24"
              width="104"
              height="70"
              rx="28"
              fill="url(#tallie-shell)"
              stroke="url(#tallie-accent)"
              strokeWidth="2.5"
            />

            {/* Visor screen */}
            <rect x="49" y="34" width="82" height="50" rx="17" fill="url(#tallie-visor)" />
            <path d="M60 39 H104" stroke="#38bdf8" strokeOpacity="0.24" strokeWidth="2.8" strokeLinecap="round" />

            {/* Blinking glowing eyes */}
            <Box
              component="g"
              sx={{
                transformOrigin: '90px 54px',
                animation: `${blink} 4.2s ease-in-out infinite`,
                '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
              }}
            >
              <rect x="65" y="47" width="14" height="14" rx="7" fill={accent} />
              <rect x="101" y="47" width="14" height="14" rx="7" fill={accent} />
              <circle cx="70" cy="51" r="2.6" fill="#f8fafc" opacity="0.92" />
              <circle cx="106" cy="51" r="2.6" fill="#f8fafc" opacity="0.92" />
            </Box>

            {/* Mouth: speaking equalizer / thinking dots / friendly smile */}
            {speaking ? (
              <g>
                {[74, 81, 88, 95, 102].map((x, idx) => (
                  <Box
                    key={x}
                    component="rect"
                    x={x}
                    y={66}
                    width="4"
                    height="12"
                    rx="2"
                    fill="#2dd4bf"
                    sx={{
                      transformOrigin: `${x + 2}px 72px`,
                      animation: `${speakBar} 0.55s ease-in-out ${idx * 0.09}s infinite`,
                      '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                    }}
                  />
                ))}
              </g>
            ) : thinking ? (
              <g>
                {[78, 90, 102].map((cx, idx) => (
                  <Box
                    key={cx}
                    component="circle"
                    cx={cx}
                    cy={72}
                    r="3"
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
                d="M78 70 Q90 79 102 70"
                fill="none"
                stroke={accent}
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
