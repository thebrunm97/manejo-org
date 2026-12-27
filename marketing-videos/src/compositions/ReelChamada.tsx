import { AbsoluteFill, Easing, useCurrentFrame } from "remotion";
import { Conversa, rampa, type Dados } from "../components/Conversa";
import { LogoLockup } from "../components/Logo";
import meta from "../generated/tutorial-meta.json";
import { theme } from "../theme";
import tutoriais from "../tutoriais.json";
import { CHAMADAS, ESQ, FundoCaderno, FundoHorta, FundoPlaca, LARG } from "./Chamadas";
import { FundoGranulado } from "./Granulado";
import { Som, Sons, tempos, Titulo } from "./Tutorial";

// Reel completo: chamada animada, conversa real no WhatsApp e assinatura.
// Voz e tempos: scripts/gen_audio_tutorial.py --voice pm_santa --only chamada-...
export type ChamadaId = "chamada-cartaz" | "chamada-couve" | "chamada-caderno" | "chamada-placa" | "chamada-colheita";

type Modelo = { fundo: React.FC; cor: string; logo?: string; compacta?: boolean; sons: [number, string, number][] };
const MODELOS: Record<ChamadaId, Modelo> = {
  "chamada-cartaz": {
    fundo: () => <AbsoluteFill style={{ background: "#f7c948" }} />,
    cor: "#17301f",
    logo: "#17301f",
    sons: [[0, "batida", 0.5], [18, "batida", 0.8], [34, "whoosh", 0.25]],
  },
  "chamada-couve": {
    fundo: FundoHorta,
    cor: theme.white,
    logo: theme.white,
    sons: [[0, "whoosh", 0.3], [46, "tick", 0.5], [60, "pop", 0.35]],
  },
  "chamada-colheita": {
    fundo: FundoGranulado,
    cor: theme.white,
    logo: "#0a3b2a",
    compacta: true, // a caixa de colheita ocupa a parte de baixo
    sons: [[4, "pop", 0.35], [9, "pop", 0.3], [16, "pop", 0.3], [22, "pop", 0.3], [27, "pop", 0.35], [35, "pop", 0.35]],
  },
  "chamada-placa": {
    fundo: FundoPlaca,
    cor: theme.white,
    logo: theme.white,
    sons: [[0, "whoosh", 0.35], [66, "pop", 0.35]],
  },
  "chamada-caderno": {
    fundo: FundoCaderno,
    cor: theme.primaryDark,
    sons: [[0, "whoosh", 0.3], [92, "tick", 0.5], [102, "tick", 0.5]],
  },
};

const CONVERSA = 1330; // altura da conversa

export const ReelChamada: React.FC<{ video: ChamadaId }> = ({ video }) => {
  const f = useCurrentFrame();
  const v = tutoriais[video];
  const m = meta[video];
  const t = tempos(video);
  const { fundo: Fundo, cor, logo, compacta, sons } = MODELOS[video];
  const Abertura = CHAMADAS[v.chamada as keyof typeof CHAMADAS];
  const [, , , pronto, fim] = m.cenas;
  const legendas = m.cenas.slice(1, 4).flatMap((c) => c.falas);
  const de = (i: number) => (legendas[i] === pronto.falas[0] ? t.sucesso : legendas[i].de - 4);
  const chega = rampa(f, t.entra, t.entra + 16);
  const sai = rampa(f, fim.de - 6, fim.de + 10, Easing.inOut(Easing.cubic));
  const some = rampa(f, t.entra - 7, t.entra, Easing.linear);
  return (
    <AbsoluteFill>
      <Fundo />
      {some < 1 && <AbsoluteFill style={{ opacity: 1 - some }}><Abertura /></AbsoluteFill>}
      {/* título em cima; a conversa ocupa o resto da tela, e só o teclado fica sob a legenda do Instagram */}
      <div style={{ position: "absolute", top: 232, left: ESQ, width: LARG }}>
        {legendas.map((x, i) => (
          <Titulo key={x.arquivo} texto={x.tela} de={de(i)} ate={i + 1 < legendas.length ? de(i + 1) : fim.de} estilo="desenho" cor={cor} tamanho={88} />
        ))}
      </div>
      {f >= t.entra && f < fim.de + 10 && (
        <div style={{ position: "absolute", top: 1920 - ESQ - CONVERSA, left: ESQ, transform: `translateY(${((1 - chega) + sai) * (CONVERSA + ESQ + 80)}px)` }}>
          <Conversa d={v as unknown as Dados} t={t} largura={LARG} altura={CONVERSA} />
        </div>
      )}
      {f >= fim.de && (
        <div style={{ position: "absolute", top: 330, left: 90, width: 900, display: "flex", flexDirection: "column", alignItems: "center", gap: compacta ? 40 : 60 }}>
          <LogoLockup size={compacta ? 330 : 440} draw delay={fim.de + 2} {...(logo ? { iconColor: logo, textColor: logo } : {})} />
          <Titulo texto={fim.falas[0].tela} de={fim.de + 26} ate={m.total + 99} estilo="desenho" cor={logo ?? theme.primaryDark} tamanho={compacta ? 66 : 78} centro />
          <div style={{ fontFamily: theme.font, fontWeight: 600, fontSize: 48, color: logo ?? theme.primaryDark, opacity: rampa(f, fim.de + 40, fim.de + 52) }}>manejo.fyto.io</div>
        </div>
      )}
      <Sons video={video} t={t} />
      {sons.map(([em, nome, volume]) => <Som key={`${em}-${nome}`} em={em} nome={nome} volume={volume} />)}
    </AbsoluteFill>
  );
};
