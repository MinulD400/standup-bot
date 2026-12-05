import { useId } from 'react';
import { Box } from '@mui/material';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

// The assistant: the logo's three floating layers as an expressive spring-animated character.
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

type Point = [number, number];

// A closed shape through the points, with its corners rounded.
function rounded(points: Point[], radius = 22): string {
  const toward = (from: Point, to: Point): string => {
    const t = Math.min(
      0.45,
      radius / Math.hypot(to[0] - from[0], to[1] - from[1]),
    );
    return `${from[0] + (to[0] - from[0]) * t} ${from[1] + (to[1] - from[1]) * t}`;
  };
  return (
    points
      .map((p, i) => {
        const before = points[(i + points.length - 1) % points.length];
        const after = points[(i + 1) % points.length];
        return `${i ? 'L' : 'M'} ${toward(p, before)} Q ${p[0]} ${p[1]} ${toward(p, after)}`;
      })
      .join(' ') + ' Z'
  );
}

const TOP = rounded(
  [
    [248, 188],
    [500, 101],
    [708, 205],
    [396, 238],
  ],
  34,
);
const MIDDLE = rounded(
  [
    [234, 298],
    [462, 196],
    [692, 322],
    [462, 402],
  ],
  30,
);
const BOTTOM = rounded(
  [
    [274, 418],
    [462, 330],
    [650, 434],
    [462, 508],
  ],
  28,
);

function Slab({
  d,
  depth,
  side,
  face,
  sheen,
  rimColor,
}: {
  d: string;
  depth: number;
  side: string;
  face: string;
  sheen: string;
  rimColor: string;
}) {
  return (
    <g>
      {[1, 0.78, 0.56, 0.34, 0.16].map((f) => (
        <path
          key={f}
          d={d}
          fill={side}
          transform={`translate(0 ${depth * f})`}
        />
      ))}
      <path d={d} fill={face} />
      <path d={d} fill={sheen} opacity={0.42} />
      <path
        d={d}
        fill="none"
        stroke={rimColor}
        strokeWidth="3.5"
        strokeOpacity="0.45"
      />
    </g>
  );
}

type Hand = 'fist' | 'open' | 'thumb';

function Arm({
  d,
  at,
  hand = 'fist',
  fill,
}: {
  d: string;
  at: Point;
  hand?: Hand;
  fill: string;
}) {
  const [x, y] = at;
  return (
    <g>
      <path
        d={d}
        fill="none"
        stroke="#13277a"
        strokeWidth="42"
        strokeLinecap="round"
      />
      <path
        d={d}
        fill="none"
        stroke="#2a52be"
        strokeWidth="12"
        strokeLinecap="round"
        opacity={0.35}
      />
      <g fill={fill}>
        {hand === 'thumb' && (
          <rect
            x={x - 6}
            y={y - 94}
            width="42"
            height="76"
            rx="21"
            transform={`rotate(8 ${x} ${y})`}
          />
        )}
        {hand === 'open' &&
          [-40, -12, 16, 44].map((angle) => (
            <rect
              key={angle}
              x={x - 13}
              y={y - 80}
              width="26"
              height="62"
              rx="13"
              transform={`rotate(${angle} ${x} ${y})`}
            />
          ))}
        <ellipse cx={x} cy={y} rx="46" ry="42" />
      </g>
    </g>
  );
}

const LEFT_DOWN = { d: 'M 300 400 Q 200 400 208 475', at: [208, 482] as Point };
const RIGHT_DOWN = {
  d: 'M 624 400 Q 724 400 716 475',
  at: [716, 482] as Point,
};

const SPRING_POSTURE = { type: 'spring' as const, stiffness: 170, damping: 18 };
const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 260, damping: 20 };

export function LayerMascot({
  mood = 'idle',
  talking = false,
  size = 200,
}: {
  mood?: MascotMood;
  talking?: boolean;
  size?: number;
}) {
  const id = useId().replace(/:/g, '');
  const reduceMotion = useReducedMotion() ?? false;
  const url = (name: string) => `url(#${id}-${name})`;
  const glove = url('glove');
  const sheen = url('sheen');

  const happy = mood === 'greeting' || mood === 'celebrating';
  const closed = mood === 'sleeping';
  const busy = mood === 'thinking' || mood === 'searching';
  const chinUp = mood === 'thinking';
  const activeGlow = busy || talking || happy;

  const pace =
    mood === 'sleeping'
      ? 4.4
      : mood === 'speaking' || mood === 'greeting'
        ? 1.75
        : mood === 'celebrating'
          ? 1.2
          : 2.9;

  // Aura gradient adapts smoothly to the assistant's current mood & speech state
  const auraBackground =
    mood === 'searching'
      ? 'radial-gradient(circle, rgba(56, 224, 245, 0.44) 0%, rgba(14, 165, 233, 0.16) 54%, transparent 75%)'
      : mood === 'celebrating'
        ? 'radial-gradient(circle, rgba(126, 242, 208, 0.44) 0%, rgba(56, 189, 248, 0.18) 54%, transparent 76%)'
        : talking || happy
          ? 'radial-gradient(circle, rgba(56, 189, 248, 0.38) 0%, rgba(124, 58, 237, 0.15) 56%, transparent 76%)'
          : mood === 'thinking'
            ? 'radial-gradient(circle, rgba(139, 92, 246, 0.34) 0%, rgba(56, 189, 248, 0.12) 56%, transparent 76%)'
            : 'radial-gradient(circle, rgba(56, 189, 248, 0.2) 0%, transparent 72%)';

  // Body posture & motion targets
  const bodyAnimate = reduceMotion
    ? {
        rotate: mood === 'listening' ? -4 : mood === 'asking' ? 5 : 0,
        y: mood === 'sleeping' ? 10 : 0,
        scaleX: 1,
        scaleY: 1,
      }
    : mood === 'celebrating'
      ? {
          y: [0, -32, 0],
          scaleX: [1.02, 0.97, 1.02],
          scaleY: [0.97, 1.04, 0.97],
          rotate: 0,
        }
      : mood === 'listening'
        ? { rotate: [-3, -5.5, -3], y: 0, scaleX: 1, scaleY: 1 }
        : mood === 'asking'
          ? { rotate: [3.5, 6.5, 3.5], y: 0, scaleX: 1, scaleY: 1 }
          : mood === 'sleeping'
            ? { rotate: 0, y: [8, 13, 8], scaleX: [1, 1.015, 1], scaleY: [1, 0.985, 1] }
            : { rotate: 0, y: 0, scaleX: 1, scaleY: 1 };

  const bodyTransition = reduceMotion
    ? SPRING_POSTURE
    : mood === 'celebrating'
      ? { duration: 0.85, ease: 'easeInOut' as const, repeat: Infinity }
      : mood === 'listening'
        ? { duration: 2.4, ease: 'easeInOut' as const, repeat: Infinity }
        : mood === 'asking'
          ? { duration: 2.2, ease: 'easeInOut' as const, repeat: Infinity }
          : mood === 'sleeping'
            ? { duration: 4.4, ease: 'easeInOut' as const, repeat: Infinity }
            : SPRING_POSTURE;

  // Top slab tilt / spread
  const topTiltAnimate = reduceMotion
    ? {
        rotate: mood === 'thinking' ? -7 : 0,
        y: mood === 'sleeping' ? 18 : mood === 'searching' ? -14 : 0,
      }
    : mood === 'thinking'
      ? { rotate: [-5.5, -9, -5.5], y: [-5, -12, -5] }
      : mood === 'searching'
        ? { rotate: 0, y: [-6, -26, -6] }
        : mood === 'sleeping'
          ? { rotate: 0, y: 18 }
          : { rotate: 0, y: 0 };

  const topTiltTransition = reduceMotion
    ? SPRING_POSTURE
    : mood === 'thinking'
      ? { duration: 2.2, ease: 'easeInOut' as const, repeat: Infinity }
      : mood === 'searching'
        ? { duration: 1.4, ease: 'easeInOut' as const, repeat: Infinity }
        : SPRING_POSTURE;

  // Bottom slab spread when searching
  const bottomSpreadAnimate =
    !reduceMotion && mood === 'searching'
      ? { y: [2, 14, 2] }
      : { y: mood === 'searching' ? 10 : 0 };

  const bottomSpreadTransition =
    !reduceMotion && mood === 'searching'
      ? { duration: 1.4, ease: 'easeInOut' as const, repeat: Infinity }
      : SPRING_POSTURE;

  // Pupil gaze target
  const pupilAnimate = reduceMotion
    ? { x: chinUp ? 8 : mood === 'listening' ? -5 : 0, y: chinUp ? -9 : 0 }
    : mood === 'searching'
      ? { x: [-10, 10, -10], y: 0 }
      : chinUp
        ? { x: 8, y: -9 }
        : mood === 'listening'
          ? { x: -5, y: 0 }
          : { x: 0, y: 0 };

  const pupilTransition =
    !reduceMotion && mood === 'searching'
      ? { duration: 1.8, ease: 'easeInOut' as const, repeat: Infinity }
      : SPRING_SNAPPY;

  // Float helper for the 3 stacked slabs
  const slabFloat = (delay: number) =>
    reduceMotion
      ? { animate: { y: 0 }, transition: SPRING_POSTURE }
      : {
          animate: { y: [0, -9, 0] },
          transition: {
            duration: pace,
            ease: 'easeInOut' as const,
            repeat: Infinity,
            delay,
          },
        };

  return (
    <Box
      sx={{
        position: 'relative',
        width: '100%',
        maxWidth: size,
        flexShrink: 1,
        minHeight: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
      }}
    >
      {/* Ambient backdrop aura behind the mascot */}
      <motion.div
        aria-hidden="true"
        animate={
          reduceMotion
            ? { scale: 1, opacity: activeGlow ? 0.72 : 0.42 }
            : {
                scale: activeGlow ? [0.95, 1.07, 0.95] : [0.94, 1.02, 0.94],
                opacity: activeGlow ? [0.58, 0.88, 0.58] : [0.35, 0.52, 0.35],
              }
        }
        transition={{
          duration: activeGlow ? 1.7 : 3.4,
          ease: 'easeInOut',
          repeat: reduceMotion ? 0 : Infinity,
        }}
        style={{
          position: 'absolute',
          inset: '14% 12% 16% 12%',
          borderRadius: '50%',
          background: auraBackground,
          filter: 'blur(16px)',
          pointerEvents: 'none',
          transition: 'background 320ms ease',
        }}
      />

      <Box
        component="svg"
        role="img"
        aria-label={`AI assistant: ${mood}`}
        viewBox="62 0 800 660"
        sx={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          height: 'auto',
          overflow: 'visible',
          filter: `drop-shadow(0 0 ${busy || talking ? 16 : 9}px rgba(56, 189, 248, ${busy || talking ? 0.48 : 0.24}))`,
          transition: 'filter 280ms ease',
        }}
      >
        <defs>
          <linearGradient id={`${id}-top`} x1="0" y1="0" x2="1" y2="0.3">
            <stop offset="0%" stopColor="#93f9dc" />
            <stop offset="48%" stopColor="#32d8df" />
            <stop offset="100%" stopColor="#1494f2" />
          </linearGradient>
          <linearGradient id={`${id}-middle`} x1="0.05" y1="0" x2="0.6" y2="1">
            <stop offset="0%" stopColor="#0f53d1" />
            <stop offset="55%" stopColor="#1474e6" />
            <stop offset="100%" stopColor="#26a3ff" />
          </linearGradient>
          <linearGradient id={`${id}-bottom`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0c2270" />
            <stop offset="60%" stopColor="#1744b0" />
            <stop offset="100%" stopColor="#2260d8" />
          </linearGradient>
          <linearGradient id={`${id}-sheen`} x1="0.2" y1="0" x2="0.7" y2="0.85">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
            <stop offset="38%" stopColor="#ffffff" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${id}-glove`} cx="0.32" cy="0.28" r="0.78">
            <stop offset="0%" stopColor="#f4f8ff" />
            <stop offset="55%" stopColor="#b9d4ff" />
            <stop offset="100%" stopColor="#729cf0" />
          </radialGradient>
          <radialGradient id={`${id}-shadow`} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0%" stopColor="#020617" stopOpacity="0.62" />
            <stop offset="70%" stopColor="#020617" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#020617" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ground shadow */}
        <motion.ellipse
          cx="462"
          cy="628"
          rx="235"
          ry="20"
          fill={url('shadow')}
          style={{ transformOrigin: '462px 628px' }}
          animate={
            reduceMotion
              ? { scaleX: 1, opacity: 0.7 }
              : mood === 'celebrating'
                ? { scaleX: [1, 0.76, 1], opacity: [0.75, 0.35, 0.75] }
                : { scaleX: [1, 0.88, 1], opacity: [0.75, 0.48, 0.75] }
          }
          transition={{
            duration: mood === 'celebrating' ? 0.85 : pace,
            ease: 'easeInOut',
            repeat: reduceMotion ? 0 : Infinity,
          }}
        />

        <motion.g
          style={{ transformOrigin: '462px 600px' }}
          animate={bodyAnimate}
          transition={bodyTransition}
        >
          {/* Legs and shoes */}
          <g stroke="#13277a" strokeWidth="58" strokeLinecap="round" fill="none">
            <path d="M 392 470 Q 365 520 345 585" />
            <path d="M 532 470 Q 540 525 560 585" />
          </g>
          {[
            'M 242 612 Q 242 548 318 548 Q 388 552 388 612 Q 388 632 362 632 L 268 632 Q 242 632 242 612 Z',
            'M 482 612 Q 482 552 552 548 Q 628 548 628 612 Q 628 632 602 632 L 508 632 Q 482 632 482 612 Z',
          ].map((d) => (
            <path key={d} d={d} fill={glove} stroke="#13277a" strokeWidth="8" />
          ))}

          {/* Left arm (behind layers) */}
          <AnimatePresence mode="wait" initial={false}>
            {mood === 'greeting' ? (
              <motion.g
                key="left-greeting"
                style={{ transformOrigin: '300px 400px' }}
                initial={{ opacity: 0, rotate: -22 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, rotate: 0 }
                    : { opacity: 1, rotate: [-12, 16, -12] }
                }
                exit={{ opacity: 0, rotate: -18 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.16 },
                        rotate: {
                          duration: 0.68,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <Arm
                  d="M 300 400 Q 150 400 165 270"
                  at={[165, 245]}
                  hand="open"
                  fill={glove}
                />
              </motion.g>
            ) : mood === 'celebrating' ? (
              <motion.g
                key="left-celebrating"
                style={{ transformOrigin: '300px 400px' }}
                initial={{ opacity: 0, y: 14 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, y: 0 }
                    : { opacity: 1, y: [0, -14, 0] }
                }
                exit={{ opacity: 0, y: 14 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.16 },
                        y: {
                          duration: 0.85,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <Arm
                  d="M 300 400 Q 170 370 160 240"
                  at={[158, 225]}
                  fill={glove}
                />
              </motion.g>
            ) : mood === 'listening' ? (
              <motion.g
                key="left-listening"
                style={{ transformOrigin: '300px 400px' }}
                initial={{ opacity: 0, rotate: -14 }}
                animate={{ opacity: 1, rotate: 0 }}
                exit={{ opacity: 0, rotate: -14 }}
                transition={SPRING_SNAPPY}
              >
                <Arm
                  d="M 300 400 Q 150 420 180 315"
                  at={[188, 292]}
                  hand="open"
                  fill={glove}
                />
              </motion.g>
            ) : (
              <motion.g
                key="left-down"
                style={{ transformOrigin: '300px 400px' }}
                initial={{ opacity: 0, rotate: 10 }}
                animate={{ opacity: 1, rotate: 0 }}
                exit={{ opacity: 0, rotate: 10 }}
                transition={SPRING_SNAPPY}
              >
                <Arm {...LEFT_DOWN} fill={glove} />
              </motion.g>
            )}
          </AnimatePresence>

          {/* Right arm (behind layers) */}
          <AnimatePresence mode="wait" initial={false}>
            {mood === 'celebrating' ? (
              <motion.g
                key="right-celebrating"
                style={{ transformOrigin: '624px 400px' }}
                initial={{ opacity: 0, y: 14 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, y: 0 }
                    : { opacity: 1, y: [0, -14, 0] }
                }
                exit={{ opacity: 0, y: 14 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.16 },
                        y: {
                          duration: 0.85,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <Arm
                  d="M 624 400 Q 754 370 764 240"
                  at={[766, 225]}
                  fill={glove}
                />
              </motion.g>
            ) : mood === 'speaking' ? (
              <motion.g
                key="right-speaking"
                style={{ transformOrigin: '624px 400px' }}
                initial={{ opacity: 0, rotate: 14 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, rotate: 0 }
                    : { opacity: 1, rotate: [0, -10, 0] }
                }
                exit={{ opacity: 0, rotate: 14 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.16 },
                        rotate: {
                          duration: 1.05,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <Arm
                  d="M 624 400 Q 750 420 755 320"
                  at={[757, 298]}
                  hand="thumb"
                  fill={glove}
                />
              </motion.g>
            ) : mood === 'asking' ? (
              <motion.g
                key="right-asking"
                style={{ transformOrigin: '624px 400px' }}
                initial={{ opacity: 0, rotate: 14 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, rotate: 0 }
                    : { opacity: 1, rotate: [0, -9, 0] }
                }
                exit={{ opacity: 0, rotate: 14 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.16 },
                        rotate: {
                          duration: 1.2,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <Arm
                  d="M 624 400 Q 720 460 760 385"
                  at={[765, 372]}
                  hand="open"
                  fill={glove}
                />
              </motion.g>
            ) : !chinUp && mood !== 'searching' ? (
              <motion.g
                key="right-down"
                style={{ transformOrigin: '624px 400px' }}
                initial={{ opacity: 0, rotate: -10 }}
                animate={{ opacity: 1, rotate: 0 }}
                exit={{ opacity: 0, rotate: -10 }}
                transition={SPRING_SNAPPY}
              >
                <Arm {...RIGHT_DOWN} fill={glove} />
              </motion.g>
            ) : null}
          </AnimatePresence>

          {/* Bottom slab */}
          <motion.g animate={bottomSpreadAnimate} transition={bottomSpreadTransition}>
            <motion.g {...slabFloat(pace * 0.24)}>
              <Slab
                d={BOTTOM}
                depth={26}
                side="#08195a"
                face={url('bottom')}
                sheen={sheen}
                rimColor="#5ea2ff"
              />
            </motion.g>
          </motion.g>

          {/* Middle slab + Face */}
          <motion.g {...slabFloat(pace * 0.12)}>
            <Slab
              d={MIDDLE}
              depth={28}
              side="#0a3da8"
              face={url('middle')}
              sheen={sheen}
              rimColor="#7dd3fc"
            />

            {/* Eyes */}
            <motion.g
              style={{ transformOrigin: '455px 308px' }}
              animate={
                reduceMotion || closed || happy
                  ? { scaleY: 1 }
                  : { scaleY: [1, 1, 0.08, 1, 1] }
              }
              transition={{
                duration: 4.2,
                times: [0, 0.44, 0.465, 0.49, 1],
                repeat: reduceMotion || closed || happy ? 0 : Infinity,
              }}
            >
              {closed || happy ? (
                <g
                  fill="none"
                  stroke="#f4faff"
                  strokeWidth="17"
                  strokeLinecap="round"
                >
                  {[370, 540].map((x) => (
                    <motion.path
                      key={x}
                      initial={{ pathLength: 0.7, opacity: 0.4 }}
                      animate={{ pathLength: 1, opacity: 1 }}
                      transition={{ duration: 0.2 }}
                      d={
                        closed
                          ? `M ${x - 28} 303 Q ${x} 332 ${x + 28} 303`
                          : `M ${x - 29} 318 Q ${x} 270 ${x + 29} 318`
                      }
                    />
                  ))}
                </g>
              ) : (
                [370, 540].map((x) => (
                  <g key={x}>
                    <ellipse cx={x} cy="305" rx="30" ry="34" fill="#f4faff" />
                    <motion.g animate={pupilAnimate} transition={pupilTransition}>
                      <ellipse cx={x} cy="308" rx="18" ry="23" fill="#0a1650" />
                      <circle cx={x + 7} cy="298" r="7" fill="#fff" />
                      <circle
                        cx={x - 5}
                        cy="318"
                        r="3.2"
                        fill="#7dd3fc"
                        opacity={0.7}
                      />
                    </motion.g>
                  </g>
                ))
              )}
            </motion.g>

            {/* Mouth (independently driven by `talking` for instant lip-sync) */}
            {talking || happy ? (
              <motion.g
                style={{ transformOrigin: '455px 338px' }}
                animate={
                  talking && !reduceMotion
                    ? {
                        scaleY: [0.36, 1.04, 0.54, 0.94, 0.42, 0.86, 0.36],
                        scaleX: [1.04, 0.95, 1.02, 0.96, 1.03, 0.97, 1.04],
                      }
                    : { scaleY: 1, scaleX: 1 }
                }
                transition={
                  talking && !reduceMotion
                    ? { duration: 0.62, ease: 'easeInOut', repeat: Infinity }
                    : SPRING_SNAPPY
                }
              >
                <path
                  d="M 420 336 Q 455 330 490 336 Q 486 384 455 384 Q 424 384 420 336 Z"
                  fill="#0a1650"
                />
                <path
                  d="M 433 368 Q 455 352 477 368 Q 468 383 455 383 Q 442 383 433 368 Z"
                  fill="#ff8fb1"
                />
              </motion.g>
            ) : mood === 'asking' || mood === 'searching' ? (
              <motion.ellipse
                cx="455"
                cy="353"
                rx="13"
                ry="15"
                fill="#0a1650"
                initial={{ scale: 0.7, opacity: 0.5 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={SPRING_SNAPPY}
              />
            ) : (
              <motion.path
                d={
                  chinUp
                    ? 'M 436 352 Q 458 347 480 352'
                    : 'M 428 345 Q 455 368 482 345'
                }
                fill="none"
                stroke="#0a1650"
                strokeWidth="12"
                strokeLinecap="round"
                initial={false}
                animate={{ opacity: 1 }}
                transition={SPRING_SNAPPY}
              />
            )}
          </motion.g>

          {/* Top slab */}
          <motion.g
            style={{ transformOrigin: '470px 180px' }}
            animate={topTiltAnimate}
            transition={topTiltTransition}
          >
            <motion.g {...slabFloat(0)}>
              <Slab
                d={TOP}
                depth={30}
                side="#0b62c4"
                face={url('top')}
                sheen={sheen}
                rimColor="#b8fff0"
              />
            </motion.g>
          </motion.g>

          {/* Foreground hands / props */}
          <AnimatePresence>
            {chinUp && (
              <motion.g
                key="chin-hand"
                initial={{ opacity: 0, y: 24 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, y: 0 }
                    : { opacity: 1, y: [0, -8, 0] }
                }
                exit={{ opacity: 0, y: 20 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.2 },
                        y: {
                          duration: 1.15,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <Arm
                  d="M 640 420 Q 640 520 520 420"
                  at={[505, 402]}
                  hand="thumb"
                  fill={glove}
                />
              </motion.g>
            )}

            {mood === 'searching' && (
              <motion.g
                key="magnifying-glass"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={
                  reduceMotion
                    ? { opacity: 1, scale: 1, x: 0, y: 0 }
                    : {
                        opacity: 1,
                        scale: 1,
                        x: [-68, 44, -68],
                        y: [0, -14, 0],
                      }
                }
                exit={{ opacity: 0, scale: 0.8 }}
                transition={
                  reduceMotion
                    ? SPRING_SNAPPY
                    : {
                        opacity: { duration: 0.2 },
                        scale: SPRING_SNAPPY,
                        x: {
                          duration: 2.3,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                        y: {
                          duration: 2.3,
                          ease: 'easeInOut',
                          repeat: Infinity,
                        },
                      }
                }
              >
                <path
                  d="M 600 360 L 690 440"
                  stroke="#7ef2d0"
                  strokeWidth="26"
                  strokeLinecap="round"
                />
                <circle
                  cx="550"
                  cy="310"
                  r="68"
                  fill="rgba(190, 240, 255, 0.26)"
                  stroke="#7ef2d0"
                  strokeWidth="18"
                />
                <path
                  d="M 516 286 Q 532 266 558 266"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="9"
                  strokeLinecap="round"
                  opacity={0.7}
                />
                <ellipse cx="682" cy="434" rx="42" ry="38" fill={glove} />
              </motion.g>
            )}
          </AnimatePresence>
        </motion.g>

        {/* Expressive marks around the character */}
        <AnimatePresence>
          {(happy || talking) && (
            <motion.g
              key="sparks"
              stroke="#4ee6f0"
              strokeWidth="20"
              strokeLinecap="round"
              style={{ transformOrigin: '175px 165px' }}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={
                reduceMotion
                  ? { opacity: 0.9, scale: 1 }
                  : { opacity: [0.45, 1, 0.45], scale: [0.9, 1.12, 0.9] }
              }
              exit={{ opacity: 0, scale: 0.6 }}
              transition={
                reduceMotion
                  ? { duration: 0.2 }
                  : { duration: 1.15, ease: 'easeInOut', repeat: Infinity }
              }
            >
              <path d="M 186 132 L 204 164" />
              <path d="M 146 180 L 178 198" />
            </motion.g>
          )}

          {mood === 'listening' && (
            <motion.g
              key="listen-waves"
              fill="none"
              stroke="#4ee6f0"
              strokeWidth="14"
              strokeLinecap="round"
              style={{ transformOrigin: '100px 292px' }}
              initial={{ opacity: 0, scale: 0.7 }}
              animate={
                reduceMotion
                  ? { opacity: 0.9, scale: 1 }
                  : { opacity: [0.4, 1, 0.4], scale: [0.92, 1.1, 0.92] }
              }
              exit={{ opacity: 0, scale: 0.7 }}
              transition={
                reduceMotion
                  ? { duration: 0.2 }
                  : { duration: 1.25, ease: 'easeInOut', repeat: Infinity }
              }
            >
              <path d="M 122 250 Q 100 292 122 334" />
              <path d="M 90 228 Q 54 292 90 356" />
            </motion.g>
          )}

          {mood === 'asking' && (
            <motion.text
              key="asking-mark"
              x="740"
              y="170"
              fill="#4ee6f0"
              fontSize="150"
              fontWeight="800"
              style={{ transformOrigin: '775px 125px' }}
              initial={{ opacity: 0, scale: 0.5, y: 12 }}
              animate={
                reduceMotion
                  ? { opacity: 1, scale: 1, y: 0 }
                  : {
                      opacity: [0.65, 1, 0.65],
                      scale: [0.94, 1.08, 0.94],
                      y: [0, -8, 0],
                    }
              }
              exit={{ opacity: 0, scale: 0.5 }}
              transition={
                reduceMotion
                  ? SPRING_SNAPPY
                  : { duration: 1.3, ease: 'easeInOut', repeat: Infinity }
              }
            >
              ?
            </motion.text>
          )}

          {chinUp && (
            <motion.g
              key="thought-dots"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {[0, 1, 2].map((i) => (
                <motion.circle
                  key={i}
                  cx={714 + i * 50}
                  cy={150 - i * 36}
                  r={13 + i * 5}
                  fill="#4ee6f0"
                  animate={
                    reduceMotion
                      ? { opacity: 0.9, scale: 1 }
                      : { opacity: [0.4, 1, 0.4], scale: [0.88, 1.14, 0.88] }
                  }
                  transition={{
                    duration: 1.2,
                    delay: i * 0.24,
                    ease: 'easeInOut',
                    repeat: reduceMotion ? 0 : Infinity,
                  }}
                />
              ))}
            </motion.g>
          )}

          {closed && (
            <motion.g
              key="sleep-zzz"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {[0, 1, 2].map((i) => (
                <motion.text
                  key={i}
                  x={690 + i * 38}
                  y={190 - i * 38}
                  fill="#4ee6f0"
                  fontSize={56 + i * 18}
                  fontWeight="800"
                  animate={
                    reduceMotion
                      ? { opacity: 0.85, x: 0, y: 0 }
                      : {
                          opacity: [0, 1, 0],
                          x: [-10, 18],
                          y: [22, -34],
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
