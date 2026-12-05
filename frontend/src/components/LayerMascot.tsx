import { Box } from '@mui/material';
import { keyframes } from '@mui/material/styles';

// The assistant: 3D-rendered three-layer mascot with stage-driven animations.
export type MascotMood =
  | 'idle'
  | 'greeting'
  | 'speaking'
  | 'asking'
  | 'listening'
  | 'thinking'
  | 'searching'
  | 'celebrating'
  | 'sleeping';

const MOODS: MascotMood[] = [
  'idle',
  'greeting',
  'speaking',
  'asking',
  'listening',
  'thinking',
  'searching',
  'celebrating',
  'sleeping',
];

const floatIdle = keyframes`
  0%, 100% { transform: translateY(0px) scale(1, 1); }
  50% { transform: translateY(-6px) scale(1.012, 0.992); }
`;

const greetBounce = keyframes`
  0%, 100% { transform: translateY(0px) rotate(-1.5deg) scale(1); }
  50% { transform: translateY(-8px) rotate(2deg) scale(1.02); }
`;

const talkPulse = keyframes`
  0%, 100% { transform: translateY(0px) scale(1, 1); }
  30% { transform: translateY(-5px) scale(1.022, 0.985); }
  65% { transform: translateY(-2px) scale(0.992, 1.015); }
`;

const askTilt = keyframes`
  0%, 100% { transform: translateY(0px) rotate(-2deg); }
  50% { transform: translateY(-5px) rotate(2.5deg); }
`;

const listenLean = keyframes`
  0%, 100% { transform: translateY(0px) rotate(-1.5deg) scale(1); }
  50% { transform: translateY(-4px) rotate(-3deg) scale(1.018); }
`;

const thinkHover = keyframes`
  0%, 100% { transform: translateY(-2px) rotate(-2.5deg); }
  50% { transform: translateY(-8px) rotate(1.5deg); }
`;

const searchScan = keyframes`
  0%, 100% { transform: translate(-4px, -2px) rotate(-2deg); }
  50% { transform: translate(5px, -6px) rotate(2deg); }
`;

const celebrateJump = keyframes`
  0%, 100% { transform: translateY(0px) scale(1.02, 0.97); }
  45% { transform: translateY(-14px) scale(0.98, 1.03); }
`;

const sleepBreathe = keyframes`
  0%, 100% { transform: translateY(4px) scale(1, 1); }
  50% { transform: translateY(2px) scale(1.025, 0.975); }
`;

const ringPulse = keyframes`
  0%, 100% { transform: scaleX(1) scaleY(1); opacity: 0.72; }
  50% { transform: scaleX(0.92) scaleY(0.92); opacity: 0.48; }
`;

const auraPulse = keyframes`
  0%, 100% { transform: scale(0.94); opacity: 0.45; }
  50% { transform: scale(1.08); opacity: 0.85; }
`;

const markPop = keyframes`
  0%, 100% { opacity: 0.45; transform: scale(0.9) translateY(0px); }
  50% { opacity: 1; transform: scale(1.1) translateY(-3px); }
`;

const wavePulse = keyframes`
  0%, 100% { opacity: 0.35; transform: translateX(2px) scale(0.94); }
  50% { opacity: 1; transform: translateX(-2px) scale(1.06); }
`;

const zzzRise = keyframes`
  0% { opacity: 0; transform: translate(-4px, 10px) scale(0.8); }
  35% { opacity: 0.95; }
  100% { opacity: 0; transform: translate(12px, -22px) scale(1.1); }
`;

function motionFor(mood: MascotMood, talking: boolean): string {
  if (mood === 'celebrating') return `${celebrateJump} 0.9s ease-in-out infinite`;
  if (mood === 'greeting') return `${greetBounce} 1.35s ease-in-out infinite`;
  if (mood === 'searching') return `${searchScan} 2.1s ease-in-out infinite`;
  if (mood === 'thinking') return `${thinkHover} 2.6s ease-in-out infinite`;
  if (mood === 'sleeping') return `${sleepBreathe} 4.2s ease-in-out infinite`;
  if (talking) return `${talkPulse} 0.65s ease-in-out infinite`;
  if (mood === 'asking') return `${askTilt} 2.3s ease-in-out infinite`;
  if (mood === 'listening') return `${listenLean} 2.5s ease-in-out infinite`;
  return `${floatIdle} 3.2s ease-in-out infinite`;
}

export function LayerMascot({
  mood = 'idle',
  talking = false,
  size = 200,
}: {
  mood?: MascotMood;
  talking?: boolean;
  size?: number;
}) {
  const activeGlow = talking || mood === 'searching' || mood === 'thinking' || mood === 'celebrating';
  const happy = mood === 'greeting' || mood === 'celebrating';

  return (
    <Box
      role="img"
      aria-label={`AI assistant: ${mood}`}
      sx={{
        position: 'relative',
        width: '100%',
        maxWidth: size,
        aspectRatio: '1 / 1',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 1,
        minHeight: 0,
        userSelect: 'none',
        '@media (prefers-reduced-motion: reduce)': {
          '& *': { animation: 'none !important' },
          '& .zzz': { opacity: 0.9 },
        },
      }}
    >
      {/* Ambient backdrop glow behind the 3D mascot */}
      <Box
        aria-hidden="true"
        sx={{
          position: 'absolute',
          inset: '14% 12% 18% 12%',
          borderRadius: '50%',
          background:
            mood === 'searching'
              ? 'radial-gradient(circle, rgba(56, 224, 245, 0.42) 0%, rgba(14, 165, 233, 0.14) 55%, transparent 75%)'
              : talking || happy
                ? 'radial-gradient(circle, rgba(56, 189, 248, 0.36) 0%, rgba(124, 58, 237, 0.14) 58%, transparent 76%)'
                : mood === 'thinking'
                  ? 'radial-gradient(circle, rgba(139, 92, 246, 0.32) 0%, rgba(56, 189, 248, 0.12) 58%, transparent 76%)'
                  : 'radial-gradient(circle, rgba(56, 189, 248, 0.22) 0%, transparent 72%)',
          filter: 'blur(12px)',
          animation: `${auraPulse} ${activeGlow ? '1.6s' : '3.4s'} ease-in-out infinite`,
          transition: 'background 300ms ease',
          pointerEvents: 'none',
        }}
      />

      {/* Glowing neon-blue floor ring matching the concept art */}
      <Box
        aria-hidden="true"
        sx={{
          position: 'absolute',
          bottom: '5%',
          left: '14%',
          right: '14%',
          height: '13%',
          borderRadius: '50%',
          border: '1.5px solid rgba(56, 189, 248, 0.65)',
          background: 'radial-gradient(ellipse at center, rgba(14, 165, 233, 0.32) 0%, rgba(2, 6, 23, 0.55) 65%, transparent 100%)',
          boxShadow: activeGlow
            ? '0 0 18px 2px rgba(56, 189, 248, 0.5), inset 0 0 10px rgba(56, 189, 248, 0.35)'
            : '0 0 10px 1px rgba(56, 189, 248, 0.28)',
          animation: `${ringPulse} ${mood === 'celebrating' ? '0.9s' : mood === 'sleeping' ? '4.2s' : '3.2s'} ease-in-out infinite`,
          transition: 'box-shadow 250ms ease',
          pointerEvents: 'none',
        }}
      />

      {/* Animated 3D character sprite stack (smooth crossfade between moods) */}
      <Box
        sx={{
          position: 'relative',
          width: '92%',
          height: '92%',
          zIndex: 1,
          animation: motionFor(mood, talking),
          filter: activeGlow
            ? 'drop-shadow(0 8px 18px rgba(56, 189, 248, 0.38))'
            : 'drop-shadow(0 8px 14px rgba(14, 165, 233, 0.22))',
          transition: 'filter 250ms ease',
          willChange: 'transform',
        }}
      >
        {MOODS.map((m) => (
          <Box
            key={m}
            component="img"
            src={`/mascot/${m}.png`}
            alt=""
            aria-hidden="true"
            draggable={false}
            sx={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              opacity: m === mood ? 1 : 0,
              transform: m === mood ? 'scale(1)' : 'scale(0.97)',
              transition: 'opacity 200ms ease, transform 220ms ease',
              pointerEvents: 'none',
            }}
          />
        ))}
      </Box>

      {/* Stage-specific animated floating overlays */}
      <Box
        component="svg"
        aria-hidden="true"
        viewBox="0 0 200 200"
        sx={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          overflow: 'visible',
          zIndex: 2,
          pointerEvents: 'none',
        }}
      >
        {/* Welcome / celebration sparks */}
        {(happy || talking) && (
          <g
            stroke="#5eead4"
            strokeWidth="4.5"
            strokeLinecap="round"
            style={{
              transformBox: 'fill-box',
              transformOrigin: 'center',
            }}
          >
            <Box
              component="g"
              sx={{
                transformOrigin: '30px 44px',
                animation: `${markPop} 1.1s ease-in-out infinite`,
              }}
            >
              <path d="M 28 32 L 34 42" />
              <path d="M 16 44 L 27 49" />
            </Box>
            {mood === 'celebrating' && (
              <Box
                component="g"
                sx={{
                  transformOrigin: '170px 44px',
                  animation: `${markPop} 1.1s ease-in-out 0.25s infinite`,
                }}
              >
                <path d="M 172 32 L 166 42" />
                <path d="M 184 44 L 173 49" />
              </Box>
            )}
          </g>
        )}

        {/* Listening sound wave arcs */}
        {mood === 'listening' && (
          <Box
            component="g"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="3.5"
            strokeLinecap="round"
            sx={{
              transformOrigin: '20px 88px',
              animation: `${wavePulse} 1.3s ease-in-out infinite`,
            }}
          >
            <path d="M 24 72 Q 16 86 24 100" />
            <path d="M 15 64 Q 4 86 15 108" opacity="0.7" />
          </Box>
        )}

        {/* Asking floating question mark */}
        {mood === 'asking' && (
          <Box
            component="text"
            x="166"
            y="48"
            fill="#5eead4"
            fontSize="36"
            fontWeight="800"
            sx={{
              transformOrigin: '174px 36px',
              filter: 'drop-shadow(0 0 8px rgba(94, 234, 212, 0.7))',
              animation: `${markPop} 1.25s ease-in-out infinite`,
            }}
          >
            ?
          </Box>
        )}

        {/* Thinking floating dots */}
        {mood === 'thinking' &&
          [0, 1, 2].map((i) => (
            <Box
              key={i}
              component="circle"
              cx={152 + i * 12}
              cy={48 - i * 10}
              r={3.5 + i * 1.4}
              fill="#7dd3fc"
              sx={{
                filter: 'drop-shadow(0 0 6px rgba(125, 211, 252, 0.7))',
                animation: `${markPop} 1.2s ease-in-out ${i * 0.22}s infinite`,
              }}
            />
          ))}

        {/* Sleeping rising Zzz */}
        {mood === 'sleeping' &&
          [0, 1, 2].map((i) => (
            <Box
              key={i}
              className="zzz"
              component="text"
              x={144 + i * 12}
              y={54 - i * 12}
              fill="#7dd3fc"
              fontSize={14 + i * 4}
              fontWeight="800"
              sx={{
                opacity: 0,
                filter: 'drop-shadow(0 0 6px rgba(125, 211, 252, 0.6))',
                animation: `${zzzRise} 2.7s ease-out ${i * 0.85}s infinite`,
              }}
            >
              z
            </Box>
          ))}
      </Box>
    </Box>
  );
}
