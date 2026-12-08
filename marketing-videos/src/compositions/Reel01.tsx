import {
  AbsoluteFill,
  Easing,
  interpolate,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { KineticText } from "../components/KineticText";
import { Leaf, Wordmark } from "../components/Logo";
import { Bubble, Phone } from "../components/Phone";
import { theme } from "../theme";

// ---------------------------------------------------------------------------
// Roteiro (30fps, 21s): Gancho → Dor → Solução no WhatsApp → Benefício → CTA
// Todos os textos vêm das props, então o mesmo template gera variações.
// ---------------------------------------------------------------------------
export type Reel01Props = {
  hook: string;
  hookHighlight: string[];
  problems: string[];
  userMessage: string;
  botReply: string;
  record: { label: string; value: string }[];
  benefitTitle: string;
  checklist: string[];
  ctaTagline: string;
  ctaAction: string;
};

export const reel01Default: Reel01Props = {
  hook: "Auditoria chegando e o caderno de campo ainda no papel?",
  hookHighlight: ["caderno", "papel"],
  problems: ["Qual era o talhão?", "Faltou a data", "Que dose foi essa?", "Cadê a nota do insumo?"],
  userMessage: "Apliquei calda bordalesa no talhão 3 hoje, 20 litros 🌱",
  botReply: "✅ Registrado no seu caderno de campo!",
  record: [
    { label: "Data", value: "08/12/2026" },
    { label: "Talhão", value: "Talhão 3" },
    { label: "Operação", value: "Aplicação" },
    { label: "Insumo", value: "Calda bordalesa" },
    { label: "Volume", value: "20 L" },
  ],
  benefitTitle: "Pronto pra auditoria",
  checklist: ["Caderno de campo em dia", "Plano de Manejo Orgânico", "Rastreabilidade por talhão"],
  ctaTagline: "Seu caderno de campo orgânico pelo WhatsApp",
  ctaAction: "Teste grátis • link na bio",
};

const S = {
  hook: { from: 0, dur: 110 },
  problem: { from: 110, dur: 80 },
  chat: { from: 190, dur: 240 },
  benefit: { from: 430, dur: 100 },
  cta: { from: 530, dur: 100 },
};
export const REEL01_DURATION = S.cta.from + S.cta.dur;

// Fade de entrada/saída de cada cena
const useSceneFade = (dur: number, inF = 8, outF = 8) => {
  const f = useCurrentFrame();
  return interpolate(f, [0, inF, dur - outF, dur], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
};

const DarkBg: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% ${30 + Math.sin(f / 40) * 6}%, ${theme.primaryDark} 0%, ${theme.slate900} 55%, #020617 100%)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

// 1. Gancho -----------------------------------------------------------------
const Hook: React.FC<Reel01Props> = (p) => {
  const opacity = useSceneFade(S.hook.dur, 1);
  const f = useCurrentFrame();
  const strike = interpolate(f, [55, 75], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  return (
    <DarkBg>
      <AbsoluteFill style={{ opacity, justifyContent: "center", alignItems: "center", padding: 90 }}>
        <KineticText text={p.hook} size={112} highlight={p.hookHighlight} stagger={5} />
        <div style={{ marginTop: 70, position: "relative", fontSize: 180 }}>
          <span style={{ opacity: interpolate(f, [30, 45], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>📒</span>
          <div
            style={{
              position: "absolute",
              left: -20,
              top: "50%",
              height: 18,
              width: `${strike * 120}%`,
              background: theme.danger,
              borderRadius: 9,
              transform: "rotate(-18deg)",
            }}
          />
        </div>
      </AbsoluteFill>
    </DarkBg>
  );
};

// 2. Dor: anotações soltas --------------------------------------------------
const Problem: React.FC<Reel01Props> = (p) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = useSceneFade(S.problem.dur);
  const spots = [
    { x: 90, y: 420, r: -8 },
    { x: 400, y: 720, r: 6 },
    { x: 120, y: 1060, r: 4 },
    { x: 300, y: 1360, r: -6 },
  ];
  return (
    <DarkBg>
      <AbsoluteFill style={{ opacity }}>
        {p.problems.map((t, i) => {
          const s = spring({ frame: f - i * 10, fps, config: { damping: 12 } });
          const sp = spots[i % spots.length];
          return (
            <div
              key={t}
              style={{
                position: "absolute",
                left: sp.x,
                top: sp.y,
                transform: `rotate(${sp.r}deg) scale(${s})`,
                background: "#fef9c3",
                color: theme.slate900,
                fontFamily: theme.font,
                fontWeight: 700,
                fontSize: 50,
                padding: "34px 40px",
                borderRadius: 8,
                boxShadow: "0 30px 60px -20px rgba(0,0,0,0.6)",
              }}
            >
              <span style={{ color: theme.danger }}>?</span> {t}
            </div>
          );
        })}
      </AbsoluteFill>
    </DarkBg>
  );
};

// 3. Solução: WhatsApp → registro estruturado -------------------------------
const Typing: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <div style={{ display: "flex", gap: 10, padding: "6px 4px" }}>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            width: 16,
            height: 16,
            borderRadius: 8,
            background: theme.slate500,
            opacity: 0.4 + 0.6 * Math.abs(Math.sin((f - i * 5) / 6)),
          }}
        />
      ))}
    </div>
  );
};

const Chat: React.FC<Reel01Props> = (p) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = useSceneFade(S.chat.dur);

  const phoneIn = spring({ frame: f, fps, config: { damping: 16 } });
  // texto do usuário "sendo digitado" e depois enviado
  const typedChars = Math.floor(interpolate(f, [20, 70], [0, p.userMessage.length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const sent = f >= 75;
  const sentPop = spring({ frame: f - 75, fps, config: { damping: 14 } });
  const showTyping = f >= 85 && f < 115;
  const replyPop = spring({ frame: f - 115, fps, config: { damping: 14 } });

  // telefone desliza para cima e o card do registro aparece
  const shift = spring({ frame: f - 140, fps, config: { damping: 18 } });
  const cardIn = spring({ frame: f - 150, fps, config: { damping: 15 } });

  return (
    <AbsoluteFill style={{ background: theme.canvas, opacity }}>
      <AbsoluteFill style={{ alignItems: "center", paddingTop: 120 }}>
        <div style={{ fontFamily: theme.font, fontWeight: 800, fontSize: 64, color: theme.slate900, letterSpacing: "-0.03em", opacity: phoneIn }}>
          É só mandar um <span style={{ color: theme.primary }}>zap</span>.
        </div>
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          transform: `translateY(${interpolate(phoneIn, [0, 1], [1400, 140]) - shift * 330}px) scale(${1 - shift * 0.18})`,
        }}
      >
        <Phone title="ManejoORG" subtitle="online">
          {sent && (
            <Bubble side="out" style={{ transform: `scale(${sentPop})`, transformOrigin: "right top" }}>
              {p.userMessage}
            </Bubble>
          )}
          {showTyping && (
            <Bubble side="in">
              <Typing />
            </Bubble>
          )}
          {f >= 115 && (
            <Bubble side="in" style={{ transform: `scale(${replyPop})`, transformOrigin: "left top", fontWeight: 600 }}>
              {p.botReply}
            </Bubble>
          )}
          <div style={{ flex: 1 }} />
          {/* barra de digitação */}
          <div
            style={{
              background: "white",
              borderRadius: 40,
              padding: "22px 30px",
              fontSize: 29,
              color: sent || typedChars === 0 ? "#8696a0" : "#111b21",
              minHeight: 40,
            }}
          >
            {sent || typedChars === 0 ? "Mensagem" : p.userMessage.slice(0, typedChars)}
          </div>
        </Phone>
      </AbsoluteFill>

      {/* Card do registro gerado */}
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 110 }}>
        <div
          style={{
            width: 900,
            background: theme.white,
            borderRadius: 32,
            border: `2px solid ${theme.slate200}`,
            boxShadow: "0 40px 80px -20px rgba(15,23,42,0.35)",
            padding: "40px 48px",
            fontFamily: theme.font,
            transform: `translateY(${interpolate(cardIn, [0, 1], [700, 0])}px)`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 26 }}>
            <div style={{ background: theme.accentSoft, borderRadius: 14, padding: 10, display: "flex" }}>
              <Leaf size={40} color={theme.primary} />
            </div>
            <div style={{ fontSize: 38, fontWeight: 800, color: theme.slate900 }}>Caderno de campo</div>
            <div
              style={{
                marginLeft: "auto",
                fontSize: 24,
                fontWeight: 700,
                color: theme.primary,
                background: theme.accentSoft,
                borderRadius: 999,
                padding: "8px 20px",
              }}
            >
              NOVO
            </div>
          </div>
          {p.record.map((r, i) => {
            const rowIn = interpolate(f, [165 + i * 7, 175 + i * 7], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return (
              <div
                key={r.label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "16px 0",
                  borderTop: i ? `1px solid ${theme.slate200}` : "none",
                  fontSize: 34,
                  opacity: rowIn,
                  transform: `translateX(${(1 - rowIn) * 40}px)`,
                }}
              >
                <span style={{ color: theme.slate500, fontWeight: 500 }}>{r.label}</span>
                <span style={{ color: theme.slate900, fontWeight: 700 }}>{r.value}</span>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// 4. Benefício ----------------------------------------------------------------
const Benefit: React.FC<Reel01Props> = (p) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = useSceneFade(S.benefit.dur);
  return (
    <DarkBg>
      <AbsoluteFill style={{ opacity, justifyContent: "center", alignItems: "center", padding: 90, gap: 80 }}>
        <KineticText text={p.benefitTitle} size={120} highlight={["auditoria"]} />
        <div style={{ display: "flex", flexDirection: "column", gap: 34, width: "100%" }}>
          {p.checklist.map((item, i) => {
            const s = spring({ frame: f - 20 - i * 12, fps, config: { damping: 13 } });
            const check = spring({ frame: f - 28 - i * 12, fps, config: { damping: 10 } });
            return (
              <div
                key={item}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 30,
                  background: "rgba(255,255,255,0.06)",
                  border: "2px solid rgba(255,255,255,0.12)",
                  borderRadius: 28,
                  padding: "34px 40px",
                  opacity: s,
                  transform: `translateX(${(1 - s) * -120}px)`,
                  fontFamily: theme.font,
                }}
              >
                <div
                  style={{
                    width: 70,
                    height: 70,
                    borderRadius: 35,
                    background: theme.primary,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transform: `scale(${check})`,
                    color: "white",
                    fontSize: 44,
                    fontWeight: 800,
                  }}
                >
                  ✓
                </div>
                <span style={{ color: theme.white, fontSize: 50, fontWeight: 700 }}>{item}</span>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </DarkBg>
  );
};

// 5. CTA ----------------------------------------------------------------------
const Cta: React.FC<Reel01Props> = (p) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = useSceneFade(S.cta.dur, 8, 1);
  const logo = spring({ frame: f, fps, config: { damping: 12 } });
  const btn = spring({ frame: f - 30, fps, config: { damping: 12 } });
  const pulse = 1 + Math.max(0, Math.sin((f - 45) / 7)) * 0.03 * (f > 45 ? 1 : 0);
  return (
    <DarkBg>
      <AbsoluteFill style={{ opacity, justifyContent: "center", alignItems: "center", gap: 70, padding: 90 }}>
        <div style={{ transform: `scale(${logo})` }}>
          <Wordmark size={110} />
        </div>
        <KineticText text={p.ctaTagline} size={64} weight={700} delay={12} stagger={3} highlight={["WhatsApp"]} />
        <div
          style={{
            transform: `scale(${btn * pulse})`,
            background: theme.primaryLight,
            color: theme.primary950,
            fontFamily: theme.font,
            fontWeight: 800,
            fontSize: 50,
            borderRadius: 999,
            padding: "34px 70px",
            boxShadow: `0 20px 60px -10px ${theme.primaryLight}88`,
          }}
        >
          {p.ctaAction}
        </div>
      </AbsoluteFill>
    </DarkBg>
  );
};

// Composição ------------------------------------------------------------------
export const Reel01: React.FC<Reel01Props> = (props) => (
  <AbsoluteFill style={{ background: theme.slate900 }}>
    <Sequence from={S.hook.from} durationInFrames={S.hook.dur}><Hook {...props} /></Sequence>
    <Sequence from={S.problem.from} durationInFrames={S.problem.dur}><Problem {...props} /></Sequence>
    <Sequence from={S.chat.from} durationInFrames={S.chat.dur}><Chat {...props} /></Sequence>
    <Sequence from={S.benefit.from} durationInFrames={S.benefit.dur}><Benefit {...props} /></Sequence>
    <Sequence from={S.cta.from} durationInFrames={S.cta.dur}><Cta {...props} /></Sequence>
  </AbsoluteFill>
);
