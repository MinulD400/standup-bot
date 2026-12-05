import { useEffect, useState } from 'react';
import { Box } from '@mui/material';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

// The assistant: 3D-rendered three-layer mascot with spring-driven Framer Motion animations.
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

const SPRING_SOFT = { type: 'spring' as const, stiffness: 180, damping: 20 };
const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 260, damping: 22 };

function getCharacterMotion(mood: MascotMood, talking: boolean, reduceMotion: boolean) {
  if (reduceMotion) {
    return {
      animate: { x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1 },
      transition: SPRING_SOFT,
    };
  }

  if (mood === 'celebrating') {
    return {
      animate: {
        x: 0,
        y: [0, -16, 0],
        rotate: [-1.5, 2, -1.5],
        scaleX: [1.03, 0.96, 1.03],
        scaleY: [0.96, 1.05, 0.96],
      },
      transition: { duration: 0.88, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (mood === 'greeting') {
    return {
      animate: {
        x: 0,
        y: [0, -8, 0],
        rotate: [-2, 2.5, -2],
        scaleX: [1, 1.018, 1],
        scaleY: [1, 1.018, 1],
      },
      transition: { duration: 1.35, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (mood === 'searching') {
    return {
      animate: {
        x: [-5, 6, -5],
        y: [-2, -7, -2],
        rotate: [-2.5, 2.5, -2.5],
        scaleX: 1,
        scaleY: 1,
      },
      transition: { duration: 2.1, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (mood === 'thinking') {
    return {
      animate: {
        x: 0,
        y: [-2, -9, -2],
        rotate: [-2.5, 1.5, -2.5],
        scaleX: 1,
        scaleY: 1,
      },
      transition: { duration: 2.6, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (mood === 'sleeping') {
    return {
      animate: {
        x: 0,
        y: [4, 1.5, 4],
        rotate: 0,
        scaleX: [1, 1.028, 1],
        scaleY: [1, 0.972, 1],
      },
      transition: { duration: 4.2, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (talking) {
    return {
      animate: {
        x: 0,
        y: [0, -6, -1.5, -4.5, 0],
        rotate: [-0.8, 1.2, -0.5, 0.9, -0.8],
        scaleX: [1, 1.024, 0.992, 1.016, 1],
        scaleY: [1, 0.982, 1.016, 0.99, 1],
      },
      transition: { duration: 0.72, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (mood === 'asking') {
    return {
      animate: {
        x: 0,
        y: [0, -6, 0],
        rotate: [-2, 3, -2],
        scaleX: 1,
        scaleY: 1,
      },
      transition: { duration: 2.3, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  if (mood === 'listening') {
    return {
      animate: {
        x: 0,
        y: [0, -5, 0],
        rotate: [-1.5, -3.5, -1.5],
        scaleX: [1, 1.015, 1],
        scaleY: [1, 1.015, 1],
      },
      transition: { duration: 2.4, ease: 'easeInOut' as const, repeat: Infinity },
    };
  }

  return {
    animate: {
      x: 0,
      y: [0, -7, 0],
      rotate: 0,
      scaleX: [1, 1.014, 1],
      scaleY: [1, 0.99, 1],
    },
    transition: { duration: 3.1, ease: 'easeInOut' as const, repeat: Infinity },
  };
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
  const reduceMotion = useReducedMotion() ?? false;
  const activeGlow =
    talking || mood === 'searching' || mood === 'thinking' || mood === 'celebrating';
  const happy = mood === 'greeting' || mood === 'celebrating';

  // When actively talking in idle state, show the expressive speaking render automatically
  const displayMood: MascotMood = talking && mood === 'idle' ? 'speaking' : mood;
  const motionProps = getCharacterMotion(displayMood, talking, reduceMotion);

  const auraBackground =
    displayMood === 'searching'
      ? 'radial-gradient(circle, rgba(56, 224, 245, 0.44) 0%, rgba(14, 165, 233, 0.15) 55%, transparent 75%)'
      : displayMood === 'celebrating'
        ? 'radial-gradient(circle, rgba(94, 234, 212, 0.44) 0%, rgba(56, 189, 248, 0.16) 56%, transparent 76%)'
        : talking || happy
          ? 'radial-gradient(circle, rgba(56, 189, 248, 0.38) 0%, rgba(124, 58, 237, 0.15) 58%, transparent 76%)'
          : displayMood === 'thinking'
            ? 'radial-gradient(circle, rgba(139, 92, 246, 0.34) 0%, rgba(56, 189, 248, 0.12) 58%, transparent 76%)'
            : 'radial-gradient(circle, rgba(56, 189, 248, 0.22) 0%, transparent 72%)';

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
      }}
    >
      {/* Ambient backdrop glow behind the 3D mascot */}
      <motion.div
        aria-hidden="true"
        animate={
          reduceMotion
            ? { scale: 1, opacity: activeGlow ? 0.72 : 0.45 }
            : {
                scale: activeGlow ? [0.94, 1.09, 0.94] : [0.94, 1.03, 0.94],
                opacity: activeGlow ? [0.55, 0.88, 0.55] : [0.38, 0.56, 0.38],
              }
        }
        transition={{
          duration: activeGlow ? 1.55 : 3.2,
          ease: 'easeInOut',
          repeat: reduceMotion ? 0 : Infinity,
        }}
        style={{
          position: 'absolute',
          inset: '14% 12% 18% 12%',
          borderRadius: '50%',
          background: auraBackground,
          filter: 'blur(14px)',
          pointerEvents: 'none',
          transition: 'background 300ms ease',
        }}
      />

      {/* Grounded floating shadow */}
      <motion.div
        aria-hidden="true"
        animate={
          reduceMotion
            ? { scaleX: 1, opacity: 0.65 }
            : displayMood === 'celebrating'
              ? { scaleX: [1, 0.78, 1], opacity: [0.74, 0.36, 0.74] }
              : { scaleX: [1, 0.9, 1], opacity: [0.72, 0.46, 0.72] }
        }
        transition={{
          duration:
            displayMood === 'celebrating'
              ? 0.88
              : displayMood === 'sleeping'
                ? 4.2
                : talking
                  ? 0.72
                  : 3.1,
          ease: 'easeInOut',
          repeat: reduceMotion ? 0 : Infinity,
        }}
        style={{
          position: 'absolute',
          bottom: '5%',
          width: '56%',
          height: '9%',
          borderRadius: '50%',
          background:
            'radial-gradient(ellipse at center, rgba(2, 6, 23, 0.72) 0%, rgba(2, 6, 23, 0.22) 60%, transparent 100%)',
          filter: 'blur(3px)',
          pointerEvents: 'none',
        }}
      />

      {/* Animated 3D character sprite stack with spring crossfade */}
      <motion.div
        animate={motionProps.animate}
        transition={motionProps.transition}
        style={{
          position: 'relative',
          width: '92%',
          height: '92%',
          zIndex: 1,
          transformOrigin: '50% 82%',
          filter: activeGlow
            ? 'drop-shadow(0 8px 18px rgba(56, 189, 248, 0.4))'
            : 'drop-shadow(0 8px 14px rgba(14, 165, 233, 0.22))',
          transition: 'filter 250ms ease',
          willChange: 'transform',
        }}
      >
        {MOODS.map((m) => {
          const active = m === displayMood;
          return (
            <motion.img
              key={m}
              src={`/mascot/${m}.png`}
              alt=""
              aria-hidden="true"
              draggable={false}
              initial={false}
              animate={{
                opacity: active ? 1 : 0,
                scale: active ? 1 : 0.95,
              }}
              transition={{
                opacity: { duration: 0.22, ease: 'easeOut' },
                scale: SPRING_SNAPPY,
              }}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                pointerEvents: 'none',
              }}
            />
          );
        })}
      </motion.div>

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
        <AnimatePresence>
          {(happy || talking) && (
            <motion.g
              key="sparks"
              stroke="#5eead4"
              strokeWidth="4.5"
              strokeLinecap="round"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
              transition={SPRING_SNAPPY}
            >
              <motion.g
                style={{ transformOrigin: '30px 44px' }}
                animate={
                  reduceMotion
                    ? { opacity: 0.9, scale: 1, y: 0 }
                    : {
                        opacity: [0.45, 1, 0.45],
                        scale: [0.9, 1.12, 0.9],
                        y: [0, -3, 0],
                      }
                }
                transition={{
                  duration: 1.1,
                  ease: 'easeInOut',
                  repeat: reduceMotion ? 0 : Infinity,
                }}
              >
                <path d="M 28 32 L 34 42" />
                <path d="M 16 44 L 27 49" />
              </motion.g>
              {displayMood === 'celebrating' && (
                <motion.g
                  style={{ transformOrigin: '170px 44px' }}
                  animate={
                    reduceMotion
                      ? { opacity: 0.9, scale: 1, y: 0 }
                      : {
                          opacity: [0.45, 1, 0.45],
                          scale: [0.9, 1.12, 0.9],
                          y: [0, -3, 0],
                        }
                  }
                  transition={{
                    duration: 1.1,
                    delay: 0.25,
                    ease: 'easeInOut',
                    repeat: reduceMotion ? 0 : Infinity,
                  }}
                >
                  <path d="M 172 32 L 166 42" />
                  <path d="M 184 44 L 173 49" />
                </motion.g>
              )}
            </motion.g>
          )}

          {displayMood === 'listening' && (
            <motion.g
              key="listen-waves"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.5"
              strokeLinecap="round"
              style={{ transformOrigin: '20px 88px' }}
              initial={{ opacity: 0, scale: 0.75 }}
              animate={
                reduceMotion
                  ? { opacity: 0.9, scale: 1, x: 0 }
                  : {
                      opacity: [0.35, 1, 0.35],
                      x: [2, -2, 2],
                      scale: [0.94, 1.07, 0.94],
                    }
              }
              exit={{ opacity: 0, scale: 0.75 }}
              transition={
                reduceMotion
                  ? SPRING_SNAPPY
                  : { duration: 1.3, ease: 'easeInOut', repeat: Infinity }
              }
            >
              <path d="M 24 72 Q 16 86 24 100" />
              <path d="M 15 64 Q 4 86 15 108" opacity="0.7" />
            </motion.g>
          )}

          {displayMood === 'asking' && (
            <motion.text
              key="asking-mark"
              x="166"
              y="48"
              fill="#5eead4"
              fontSize="36"
              fontWeight="800"
              style={{
                transformOrigin: '174px 36px',
                filter: 'drop-shadow(0 0 8px rgba(94, 234, 212, 0.7))',
              }}
              initial={{ opacity: 0, scale: 0.6, y: 6 }}
              animate={
                reduceMotion
                  ? { opacity: 1, scale: 1, y: 0 }
                  : {
                      opacity: [0.55, 1, 0.55],
                      scale: [0.92, 1.1, 0.92],
                      y: [0, -4, 0],
                    }
              }
              exit={{ opacity: 0, scale: 0.6 }}
              transition={
                reduceMotion
                  ? SPRING_SNAPPY
                  : { duration: 1.25, ease: 'easeInOut', repeat: Infinity }
              }
            >
              ?
            </motion.text>
          )}

          {displayMood === 'thinking' && (
            <motion.g
              key="thinking-dots"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {[0, 1, 2].map((i) => (
                <motion.circle
                  key={i}
                  cx={152 + i * 12}
                  cy={48 - i * 10}
                  r={3.5 + i * 1.4}
                  fill="#7dd3fc"
                  style={{
                    filter: 'drop-shadow(0 0 6px rgba(125, 211, 252, 0.7))',
                  }}
                  animate={
                    reduceMotion
                      ? { opacity: 0.9, scale: 1, y: 0 }
                      : {
                          opacity: [0.45, 1, 0.45],
                          scale: [0.9, 1.14, 0.9],
                          y: [0, -3, 0],
                        }
                  }
                  transition={{
                    duration: 1.2,
                    delay: i * 0.22,
                    ease: 'easeInOut',
                    repeat: reduceMotion ? 0 : Infinity,
                  }}
                />
              ))}
            </motion.g>
          )}

          {displayMood === 'sleeping' && (
            <motion.g
              key="sleep-zzz"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {[0, 1, 2].map((i) => (
                <motion.text
                  key={i}
                  x={144 + i * 12}
                  y={54 - i * 12}
                  fill="#7dd3fc"
                  fontSize={14 + i * 4}
                  fontWeight="800"
                  style={{
                    filter: 'drop-shadow(0 0 6px rgba(125, 211, 252, 0.6))',
                  }}
                  animate={
                    reduceMotion
                      ? { opacity: 0.9, x: 0, y: 0, scale: 1 }
                      : {
                          opacity: [0, 0.95, 0],
                          x: [-4, 12],
                          y: [10, -22],
                          scale: [0.8, 1.1],
                        }
                  }
                  transition={{
                    duration: 2.7,
                    delay: i * 0.85,
                    ease: 'easeOut',
                    repeat: reduceMotion ? 0 : Infinity,
                  }}
                >
                  z
                </motion.text>
              ))}
            </motion.g>
          )}
        </AnimatePresence>
      </Box>
    </Box>
  );
}

const WELCOME_MOODS: MascotMood[] = [
  'greeting',
  'idle',
  'speaking',
  'asking',
  'thinking',
  'listening',
  'celebrating',
];

/** Ambient background mascot that smoothly cycles through moods on login/join screens. */
export function CyclingMascot({
  size = 340,
  intervalMs = 3400,
}: {
  size?: number;
  intervalMs?: number;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduceMotion) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % WELCOME_MOODS.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs, reduceMotion]);

  const mood = WELCOME_MOODS[index];

  return (
    <Box
      aria-hidden="true"
      sx={{
        position: 'absolute',
        right: { md: '3%', lg: '8%', xl: '12%' },
        top: '50%',
        transform: 'translateY(-50%)',
        display: { xs: 'none', md: 'flex' },
        alignItems: 'center',
        justifyContent: 'center',
        width: { md: size * 0.78, lg: size },
        pointerEvents: 'none',
        opacity: 0.9,
        zIndex: 0,
      }}
    >
      <LayerMascot mood={mood} talking={mood === 'speaking'} size={size} />
    </Box>
  );
}
