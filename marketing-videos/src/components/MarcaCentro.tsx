import { Easing, useCurrentFrame } from "remotion";
import { theme } from "../theme";
import { rampa } from "./Conversa";
import { LogoIcon } from "./Logo";

// A marca é o único elemento centralizado da tela; todo o resto fica alinhado à esquerda.
// No quadro `fim` ela cresce e a folha se redesenha, para fechar o vídeo.
export const MarcaCentro: React.FC<{ cor: string; top?: number; fim?: number }> = ({ cor, top = 226, fim }) => {
  const f = useCurrentFrame();
  const cresce = fim === undefined ? 0 : rampa(f, fim, fim + 14, Easing.out(Easing.back(1.8)));
  return (
    <div style={{ position: "absolute", left: 0, width: 1080, top, display: "flex", justifyContent: "center", alignItems: "center", gap: 22, color: cor, fontFamily: theme.font, fontWeight: 800, fontSize: 60, letterSpacing: "-0.03em", transform: `scale(${1 + 0.22 * cresce})` }}>
      <LogoIcon size={100} color={cor} draw={fim !== undefined && f >= fim} delay={fim} />ManejoORG
    </div>
  );
};
