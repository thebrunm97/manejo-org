import { theme } from "../theme";
import { LogoIcon } from "./Logo";

// Mockup simples de celular com o cabeçalho do chat do WhatsApp.
export const Phone: React.FC<{ children: React.ReactNode; title: string; subtitle: string }> = ({
  children,
  title,
  subtitle,
}) => (
  <div
    style={{
      width: 700,
      height: 1300,
      borderRadius: 90,
      background: "#111",
      padding: 22,
      boxShadow: "0 60px 120px -30px rgba(0,0,0,0.6), inset 0 0 0 3px #333",
    }}
  >
    <div
      style={{
        width: "100%",
        height: "100%",
        borderRadius: 70,
        overflow: "hidden",
        background: theme.whatsappBg,
        display: "flex",
        flexDirection: "column",
        fontFamily: theme.font,
      }}
    >
      <div
        style={{
          background: "#075e54",
          padding: "70px 34px 26px",
          display: "flex",
          alignItems: "center",
          gap: 22,
          color: "white",
        }}
      >
        <div
          style={{
            width: 76,
            height: 76,
            borderRadius: 38,
            background: theme.primary,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <LogoIcon size={58} color="white" />
        </div>
        <div>
          <div style={{ fontSize: 34, fontWeight: 700 }}>{title}</div>
          <div style={{ fontSize: 24, opacity: 0.8 }}>{subtitle}</div>
        </div>
      </div>
      <div style={{ flex: 1, padding: "30px 26px", display: "flex", flexDirection: "column", gap: 22 }}>
        {children}
      </div>
    </div>
  </div>
);

export const Bubble: React.FC<{ side: "in" | "out"; children: React.ReactNode; style?: React.CSSProperties }> = ({
  side,
  children,
  style,
}) => (
  <div
    style={{
      alignSelf: side === "out" ? "flex-end" : "flex-start",
      maxWidth: "84%",
      background: side === "out" ? theme.whatsappOut : theme.white,
      borderRadius: 26,
      borderTopRightRadius: side === "out" ? 6 : 26,
      borderTopLeftRadius: side === "in" ? 6 : 26,
      padding: "20px 26px",
      fontSize: 31,
      lineHeight: 1.35,
      color: "#111b21",
      boxShadow: "0 2px 2px rgba(0,0,0,0.08)",
      ...style,
    }}
  >
    {children}
  </div>
);
