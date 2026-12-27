import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { theme } from "../theme";

type Props = {
  text: string;
  delay?: number;
  stagger?: number;
  size?: number;
  color?: string;
  highlight?: string[]; // palavras destacadas
  highlightColor?: string;
  weight?: number;
  align?: "left" | "center";
};

// Palavras entrando uma a uma, de baixo para cima, com mola.
export const KineticText: React.FC<Props> = ({
  text,
  delay = 0,
  stagger = 4,
  size = 96,
  color = theme.white,
  highlight = [],
  highlightColor = theme.primaryLight,
  weight = 800,
  align = "center",
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(" ");
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: align === "left" ? "flex-start" : "center",
        gap: `0 ${size * 0.28}px`,
        fontFamily: theme.font,
        fontWeight: weight,
        fontSize: size,
        lineHeight: 1.12,
        letterSpacing: "-0.03em",
        textAlign: align,
      }}
    >
      {words.map((w, i) => {
        const s = spring({ frame: frame - delay - i * stagger, fps, config: { damping: 14, mass: 0.6 } });
        const clean = w.replace(/[^\p{L}\p{N}]/gu, "");
        const isHi = highlight.includes(clean);
        return (
          <span key={i} style={{ overflow: "hidden", display: "inline-block", paddingBottom: size * 0.08 }}>
            <span
              style={{
                display: "inline-block",
                transform: `translateY(${interpolate(s, [0, 1], [110, 0])}%)`,
                opacity: s,
                color: isHi ? highlightColor : color,
              }}
            >
              {w}
            </span>
          </span>
        );
      })}
    </div>
  );
};
