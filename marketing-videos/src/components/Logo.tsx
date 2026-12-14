import "@fontsource/montserrat/800.css";
import { Easing, interpolate, useCurrentFrame } from "remotion";

// Logo oficial do ManejoORG redesenhada em vetor (original em public/brand/logo-original.jpg).
export const brand = {
  green: "#1f8a3b", // ícone
  greenDark: "#1d6b35", // texto
};

const PATHS = {
  circle: "M 100 12 A 88 88 0 1 1 99.99 12",
  leaf: "M 52 128 C 46 98, 60 76, 90 66 C 112 58, 130 52, 141 37 C 152 62, 150 98, 132 124 C 118 142, 98 149, 80 146",
  stem: "M 57 170 C 66 140, 84 118, 104 102 C 112 95, 119 87, 124 79",
  veinUp: "M 81 118 C 84 108, 86 98, 87 88",
  veinRight: "M 96 110 C 106 109, 116 110, 125 113",
};

const ease = Easing.inOut(Easing.cubic);
const prog = (f: number, a: number, b: number) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });

/**
 * Ícone (círculo + folha). Com `draw`, os traços se desenham a partir do frame `delay`
 * (círculo → caule → folha → nervuras). Sem `draw`, aparece estático.
 */
export const LogoIcon: React.FC<{ size?: number; color?: string; draw?: boolean; delay?: number }> = ({
  size = 200,
  color = brand.green,
  draw = false,
  delay = 0,
}) => {
  const f = useCurrentFrame() - delay;
  const p = draw
    ? {
        circle: prog(f, 0, 24),
        stem: prog(f, 10, 28),
        leaf: prog(f, 16, 40),
        veinUp: prog(f, 34, 44),
        veinRight: prog(f, 38, 48),
      }
    : { circle: 1, stem: 1, leaf: 1, veinUp: 1, veinRight: 1 };
  const width = { circle: 8, leaf: 9, stem: 7.5, veinUp: 6, veinRight: 6 } as const;
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" fill="none">
      {(Object.keys(PATHS) as (keyof typeof PATHS)[]).map((k) => (
        <path
          key={k}
          d={PATHS[k]}
          pathLength={1}
          stroke={color}
          strokeWidth={width[k]}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="1 1"
          strokeDashoffset={1 - p[k]}
          opacity={p[k] > 0 ? 1 : 0}
        />
      ))}
    </svg>
  );
};

/** Ícone sobre a palavra "MANEJO / ORG", empilhados como na logo original. */
export const LogoLockup: React.FC<{
  size?: number;
  iconColor?: string;
  textColor?: string;
  draw?: boolean;
  delay?: number;
}> = ({ size = 420, iconColor = brand.green, textColor = brand.greenDark, draw = false, delay = 0 }) => {
  const f = useCurrentFrame() - delay;
  const textIn = draw ? prog(f, 30, 50) : 1;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <LogoIcon size={size} color={iconColor} draw={draw} delay={delay} />
      <div
        style={{
          fontFamily: "Montserrat, sans-serif",
          fontWeight: 800,
          color: textColor,
          fontSize: size * 0.3,
          lineHeight: 1.02,
          letterSpacing: "0.01em",
          textAlign: "center",
          marginTop: size * 0.05,
          opacity: textIn,
          transform: `translateY(${(1 - textIn) * size * 0.08}px)`,
        }}
      >
        MANEJO
        <br />
        ORG
      </div>
    </div>
  );
};
