import { useId } from "react";
import { Box } from "@mui/material";
import { keyframes } from "@mui/material/styles";

// The assistant: the logo's three floating layers as a character.
export type MascotMood =
  | "idle"
  | "greeting"
  | "speaking"
  | "asking"
  | "listening"
  | "thinking"
  | "searching"
  | "celebrating"
  | "sleeping";

const float = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-9px); }
`;
const jump = keyframes`
  0%, 100% { transform: translateY(0) scale(1, 0.98); }
  45% { transform: translateY(-34px) scale(0.99, 1.02); }
`;
const lean = keyframes`
  0%, 100% { transform: rotate(-3deg); }
  50% { transform: rotate(-5deg); }
`;
const curious = keyframes`
  0%, 100% { transform: rotate(4deg); }
  50% { transform: rotate(7deg); }
`;
const ponder = keyframes`
  0%, 100% { transform: rotate(-6deg) translateY(-6px); }
  50% { transform: rotate(-9deg) translateY(-12px); }
`;
const spreadUp = keyframes`
  0%, 100% { transform: translateY(-6px); }
  50% { transform: translateY(-26px); }
`;
const spreadDown = keyframes`
  0%, 100% { transform: translateY(2px); }
  50% { transform: translateY(14px); }
`;
const wave = keyframes`
  0%, 100% { transform: rotate(-12deg); }
  50% { transform: rotate(14deg); }
`;
const gesture = keyframes`
  0%, 100% { transform: rotate(0deg); }
  50% { transform: rotate(-9deg); }
`;
const tap = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-9px); }
`;
const scan = keyframes`
  0%, 100% { transform: translate(-70px, 0); }
  50% { transform: translate(45px, -14px); }
`;
const look = keyframes`
  0%, 100% { transform: translateX(-9px); }
  50% { transform: translateX(9px); }
`;
const blink = keyframes`
  0%, 44%, 48%, 100% { transform: scaleY(1); }
  46% { transform: scaleY(0.1); }
`;
const talk = keyframes`
  0%, 100% { transform: scaleY(0.35); }
  30% { transform: scaleY(1); }
  55% { transform: scaleY(0.6); }
  80% { transform: scaleY(0.9); }
`;
const pop = keyframes`
  0%, 100% { opacity: 0.45; transform: scale(0.9); }
  50% { opacity: 1; transform: scale(1.1); }
`;
const rise = keyframes`
  0% { opacity: 0; transform: translate(-10px, 24px); }
  40% { opacity: 1; }
  100% { opacity: 0; transform: translate(18px, -34px); }
`;
const shadow = keyframes`
  0%, 100% { transform: scaleX(1); opacity: 0.5; }
  50% { transform: scaleX(0.86); opacity: 0.3; }
`;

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
        return `${i ? "L" : "M"} ${toward(p, before)} Q ${p[0]} ${p[1]} ${toward(p, after)}`;
      })
      .join(" ") + " Z"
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
}: {
  d: string;
  depth: number;
  side: string;
  face: string;
}) {
  return (
    <g>
      {[1, 0.75, 0.5, 0.25].map((f) => (
        <path
          key={f}
          d={d}
          fill={side}
          transform={`translate(0 ${depth * f})`}
        />
      ))}
      <path d={d} fill={face} />
    </g>
  );
}

type Hand = "fist" | "open" | "thumb";

function Arm({
  d,
  at,
  hand = "fist",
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
      <g fill={fill}>
        {hand === "thumb" && (
          <rect
            x={x - 6}
            y={y - 94}
            width="42"
            height="76"
            rx="21"
            transform={`rotate(8 ${x} ${y})`}
          />
        )}
        {hand === "open" &&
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

const LEFT_DOWN = { d: "M 300 400 Q 200 400 208 475", at: [208, 482] as Point };
const RIGHT_DOWN = {
  d: "M 624 400 Q 724 400 716 475",
  at: [716, 482] as Point,
};

export function LayerMascot({
  mood = "idle",
  talking = false,
  size = 200,
}: {
  mood?: MascotMood;
  talking?: boolean;
  size?: number;
}) {
  const id = useId().replace(/:/g, "");
  const url = (name: string) => `url(#${id}-${name})`;
  const glove = url("glove");

  const happy = mood === "greeting" || mood === "celebrating";
  const closed = mood === "sleeping";
  const busy = mood === "thinking" || mood === "searching";
  const chinUp = mood === "thinking";

  const bodyMotion =
    mood === "celebrating"
      ? `${jump} 0.9s ease-in-out infinite`
      : mood === "listening"
        ? `${lean} 2.4s ease-in-out infinite`
        : mood === "asking"
          ? `${curious} 2.2s ease-in-out infinite`
          : "none";
  const pace =
    mood === "sleeping"
      ? 4.6
      : mood === "speaking" || mood === "greeting"
        ? 1.7
        : 3;

  const sparks = (color: string) => (
    <g className="mark" stroke={color} strokeWidth="20" strokeLinecap="round">
      <path d="M 186 132 L 204 164" />
      <path d="M 146 180 L 178 198" />
    </g>
  );

  return (
    <Box
      component="svg"
      role="img"
      aria-label={`AI assistant: ${mood}`}
      viewBox="62 0 800 660"
      sx={{
        width: "100%",
        maxWidth: size,
        height: "auto",
        flexShrink: 1,
        minHeight: 0,
        overflow: "visible",
        userSelect: "none",
        filter: `drop-shadow(0 0 ${busy || talking ? 18 : 10}px rgba(56, 189, 248, ${busy || talking ? 0.55 : 0.28}))`,
        transition: "filter 250ms ease",
        "& .body": { transformOrigin: "462px 600px", animation: bodyMotion },
        "& .top": { animation: `${float} ${pace}s ease-in-out infinite` },
        "& .middle": {
          animation: `${float} ${pace}s ease-in-out -${pace * 0.88}s infinite`,
        },
        "& .bottom": {
          animation: `${float} ${pace}s ease-in-out -${pace * 0.76}s infinite`,
        },
        "& .tilt": {
          transformOrigin: "470px 180px",
          animation:
            mood === "thinking"
              ? `${ponder} 2.2s ease-in-out infinite`
              : mood === "searching"
                ? `${spreadUp} 1.4s ease-in-out infinite`
                : "none",
          transform: mood === "sleeping" ? "translateY(20px)" : "none",
        },
        "& .spread": {
          animation:
            mood === "searching"
              ? `${spreadDown} 1.4s ease-in-out infinite`
              : "none",
        },
        "& .eyes": {
          transformOrigin: "455px 308px",
          animation: closed || happy ? "none" : `${blink} 4.2s infinite`,
        },
        "& .pupils": {
          animation:
            mood === "searching" ? `${look} 1.8s ease-in-out infinite` : "none",
        },
        "& .mouth": {
          transformOrigin: "455px 336px",
          animation: talking ? `${talk} 0.55s ease-in-out infinite` : "none",
        },
        "& .wave": {
          transformOrigin: "300px 400px",
          animation: `${wave} 0.7s ease-in-out infinite`,
        },
        "& .gesture": {
          transformOrigin: "624px 400px",
          animation: `${gesture} 1.1s ease-in-out infinite`,
        },
        "& .tap": { animation: `${tap} 1.1s ease-in-out infinite` },
        "& .scan": { animation: `${scan} 2.4s ease-in-out infinite` },
        "& .mark": {
          transformBox: "fill-box",
          transformOrigin: "center",
          animation: `${pop} 1.2s ease-in-out infinite`,
        },
        "& .zzz": { opacity: 0, animation: `${rise} 2.7s ease-out infinite` },
        "& .shadow": {
          transformOrigin: "462px 628px",
          animation: `${shadow} ${pace}s ease-in-out infinite`,
        },
        "@media (prefers-reduced-motion: reduce)": {
          "& *": { animation: "none !important" },
          "& .zzz": { opacity: 1 },
        },
      }}
    >
      <defs>
        <linearGradient id={`${id}-top`} x1="0" y1="0" x2="1" y2="0.25">
          <stop offset="0%" stopColor="#7ef2d0" />
          <stop offset="55%" stopColor="#2fd0d8" />
          <stop offset="100%" stopColor="#1497f0" />
        </linearGradient>
        <linearGradient id={`${id}-middle`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#0a45b8" />
          <stop offset="100%" stopColor="#1a8cf0" />
        </linearGradient>
        <linearGradient id={`${id}-bottom`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0c2270" />
          <stop offset="100%" stopColor="#1c4fc4" />
        </linearGradient>
        <radialGradient id={`${id}-glove`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0%" stopColor="#e4efff" />
          <stop offset="100%" stopColor="#7ea8f5" />
        </radialGradient>
      </defs>

      <ellipse
        className="shadow"
        cx="462"
        cy="628"
        rx="230"
        ry="18"
        fill="#020617"
      />

      <g className="body">
        {/* Legs and shoes */}
        <g stroke="#13277a" strokeWidth="58" strokeLinecap="round" fill="none">
          <path d="M 392 470 Q 365 520 345 585" />
          <path d="M 532 470 Q 540 525 560 585" />
        </g>
        {[
          "M 242 612 Q 242 548 318 548 Q 388 552 388 612 Q 388 632 362 632 L 268 632 Q 242 632 242 612 Z",
          "M 482 612 Q 482 552 552 548 Q 628 548 628 612 Q 628 632 602 632 L 508 632 Q 482 632 482 612 Z",
        ].map((d) => (
          <path key={d} d={d} fill={glove} stroke="#13277a" strokeWidth="8" />
        ))}

        {/* Arms that stay behind the layers */}
        {mood === "greeting" ? (
          <g className="wave">
            <Arm
              d="M 300 400 Q 150 400 165 270"
              at={[165, 245]}
              hand="open"
              fill={glove}
            />
          </g>
        ) : mood === "celebrating" ? (
          <g className="tap">
            <Arm d="M 300 400 Q 170 370 160 240" at={[158, 225]} fill={glove} />
          </g>
        ) : mood === "listening" ? (
          <Arm
            d="M 300 400 Q 150 420 180 315"
            at={[188, 292]}
            hand="open"
            fill={glove}
          />
        ) : (
          <Arm {...LEFT_DOWN} fill={glove} />
        )}

        {mood === "celebrating" ? (
          <g className="tap">
            <Arm d="M 624 400 Q 754 370 764 240" at={[766, 225]} fill={glove} />
          </g>
        ) : mood === "speaking" ? (
          <g className="gesture">
            <Arm
              d="M 624 400 Q 750 420 755 320"
              at={[757, 298]}
              hand="thumb"
              fill={glove}
            />
          </g>
        ) : mood === "asking" ? (
          <g className="gesture">
            <Arm
              d="M 624 400 Q 720 460 760 385"
              at={[765, 372]}
              hand="open"
              fill={glove}
            />
          </g>
        ) : (
          !chinUp &&
          mood !== "searching" && <Arm {...RIGHT_DOWN} fill={glove} />
        )}

        <g className="spread">
          <g className="bottom">
            <Slab d={BOTTOM} depth={26} side="#08195a" face={url("bottom")} />
          </g>
        </g>

        <g className="middle">
          <Slab d={MIDDLE} depth={28} side="#0a3da8" face={url("middle")} />

          {/* Face */}
          <g className="eyes">
            {closed || happy ? (
              <g
                fill="none"
                stroke="#f4faff"
                strokeWidth="17"
                strokeLinecap="round"
              >
                {[370, 540].map((x) => (
                  <path
                    key={x}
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
                  <g className="pupils">
                    <g transform={chinUp ? "translate(8 -9)" : undefined}>
                      <ellipse cx={x} cy="308" rx="18" ry="23" fill="#0a1650" />
                      <circle cx={x + 7} cy="298" r="7" fill="#fff" />
                    </g>
                  </g>
                </g>
              ))
            )}
          </g>

          {talking || happy ? (
            <g className="mouth">
              <path
                d="M 420 336 Q 455 330 490 336 Q 486 384 455 384 Q 424 384 420 336 Z"
                fill="#0a1650"
              />
              <path
                d="M 433 368 Q 455 352 477 368 Q 468 383 455 383 Q 442 383 433 368 Z"
                fill="#ff8fb1"
              />
            </g>
          ) : mood === "asking" || mood === "searching" ? (
            <ellipse cx="455" cy="353" rx="13" ry="15" fill="#0a1650" />
          ) : (
            <path
              d={
                chinUp
                  ? "M 436 352 Q 458 347 480 352"
                  : "M 428 345 Q 455 368 482 345"
              }
              fill="none"
              stroke="#0a1650"
              strokeWidth="12"
              strokeLinecap="round"
            />
          )}
        </g>

        <g className="tilt">
          <g className="top">
            <Slab d={TOP} depth={30} side="#0b62c4" face={url("top")} />
          </g>
        </g>

        {/* Hands that come in front of the layers */}
        {chinUp && (
          <g className="tap">
            <Arm
              d="M 640 420 Q 640 520 520 420"
              at={[505, 402]}
              hand="thumb"
              fill={glove}
            />
          </g>
        )}
        {mood === "searching" && (
          <g className="scan">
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
              fill="rgba(190, 240, 255, 0.22)"
              stroke="#7ef2d0"
              strokeWidth="18"
            />
            <ellipse cx="682" cy="434" rx="42" ry="38" fill={glove} />
          </g>
        )}
      </g>

      {/* Marks around the character */}
      {(happy || talking) && sparks("#4ee6f0")}
      {mood === "listening" && (
        <g
          className="mark"
          fill="none"
          stroke="#4ee6f0"
          strokeWidth="14"
          strokeLinecap="round"
        >
          <path d="M 122 250 Q 100 292 122 334" />
          <path d="M 90 228 Q 54 292 90 356" />
        </g>
      )}
      {mood === "asking" && (
        <text
          className="mark"
          x="740"
          y="170"
          fill="#4ee6f0"
          fontSize="150"
          fontWeight="800"
        >
          ?
        </text>
      )}
      {chinUp &&
        [0, 1, 2].map((i) => (
          <circle
            key={i}
            className="mark"
            cx={714 + i * 50}
            cy={150 - i * 36}
            r={13 + i * 5}
            fill="#4ee6f0"
            style={{ animationDelay: `${i * 0.25}s` }}
          />
        ))}
      {closed &&
        [0, 1, 2].map((i) => (
          <text
            key={i}
            className="zzz"
            x={690 + i * 38}
            y={190 - i * 38}
            fill="#4ee6f0"
            fontSize={56 + i * 18}
            fontWeight="800"
            style={{ animationDelay: `${i * 0.9}s` }}
          >
            z
          </text>
        ))}
    </Box>
  );
}
