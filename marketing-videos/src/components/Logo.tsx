import { theme } from "../theme";

export const Leaf: React.FC<{ size?: number; color?: string }> = ({ size = 64, color = theme.primaryLight }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <path
      d="M5 21c0-9 5-15 15-16-1 10-7 15-16 15"
      stroke={color}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M5 21c3-5 6-8 10-11" stroke={color} strokeWidth={2.2} strokeLinecap="round" />
  </svg>
);

export const Wordmark: React.FC<{ size?: number; dark?: boolean }> = ({ size = 88, dark = true }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.25, fontFamily: theme.font }}>
    <div
      style={{
        width: size * 1.3,
        height: size * 1.3,
        borderRadius: size * 0.32,
        background: theme.primary,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxShadow: `0 20px 60px -10px ${theme.primary}aa`,
      }}
    >
      <Leaf size={size * 0.8} color={theme.white} />
    </div>
    <span style={{ fontSize: size, fontWeight: 800, letterSpacing: "-0.04em", color: dark ? theme.white : theme.slate900 }}>
      Manejo<span style={{ color: theme.primaryLight }}>ORG</span>
    </span>
  </div>
);
