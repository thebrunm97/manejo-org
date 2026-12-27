import { AbsoluteFill, Easing, useCurrentFrame } from "remotion";
import { Conversa, rampa, type Dados } from "../components/Conversa";
import { LogoLockup } from "../components/Logo";
import { MarcaCentro } from "../components/MarcaCentro";
import meta from "../generated/tutorial-meta.json";
import { theme } from "../theme";
import tutoriais from "../tutoriais.json";
import { CHAMADAS, ESQ, FundoHorta, FundoPlaca, LARG } from "./Chamadas";
import { ArteCena, CENAS, type CenaId, ChamadaCena, FundoCena, MarcaCena, Texto, TextoCena } from "./Funcoes";
import { FundoGranulado } from "./Granulado";
import { FundoPapel } from "./Papel";
import { ASSINATURA } from "./ReelCurto";
import { Som, Sons, tempos, Titulo } from "./Tutorial";

// Reel completo: chamada animada, conversa real no WhatsApp e assinatura.
// Voz e tempos: scripts/gen_audio_tutorial.py --voice pm_santa --only chamada-...
export type ChamadaId = "chamada-cartaz" | "chamada-couve" | "chamada-caderno" | "chamada-placa" | "chamada-colheita" | AvesId;
type AvesId = "chamada-ovos" | "chamada-pintinhos" | "chamada-vacina" | "chamada-ovos-mz" | "chamada-pintinhos-mz" | "chamada-vacina-mz" | "chamada-peso" | "chamada-abate" | "chamada-peso-mz" | "chamada-abate-mz";

type Modelo = { fundo: React.FC; cor: string; logo?: string; compacta?: boolean; sons: [number, string, number][] };
const MODELOS: Record<Exclude<ChamadaId, AvesId>, Modelo> = {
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
    fundo: FundoPapel,
    cor: "#0a3b2a",
    logo: "#0a3b2a",
    compacta: true,
    sons: [[0, "whoosh", 0.3], [20, "click", 0.4], [88, "lapis", 0.45]],
  },
};

// Reels feitos com uma cena de Funcoes.tsx: a mesma cena abre e fecha o vídeo.
const daCena = (id: CenaId): Modelo => ({ fundo: () => <FundoCena id={id} />, cor: CENAS[id].cor, sons: [[0, "whoosh", 0.3], [16, "pop", 0.3], [30, "pop", 0.3]] });

const CONVERSA = 1330; // altura da conversa

export const ReelChamada: React.FC<{ video: ChamadaId }> = ({ video }) => {
  const f = useCurrentFrame();
  const v = tutoriais[video];
  const m = meta[video];
  const t = tempos(video);
  const cena = "cena" in v ? (v.cena as CenaId) : undefined;
  const { fundo: Fundo, cor, logo, compacta, sons } = cena ? daCena(cena) : MODELOS[video as keyof typeof MODELOS];
  const Abertura = CHAMADAS[("chamada" in v ? v.chamada : "01-foto") as keyof typeof CHAMADAS];
  const [abre, , , pronto, fim] = m.cenas;
  const legendas = m.cenas.slice(1, 4).flatMap((c) => c.falas);
  const de = (i: number) => (legendas[i] === pronto.falas[0] ? t.sucesso : legendas[i].de - 4);
  const chega = rampa(f, t.entra, t.entra + 16);
  const sai = rampa(f, fim.de - 6, fim.de + 10, Easing.inOut(Easing.cubic));
  const some = rampa(f, t.entra - 7, t.entra, Easing.linear);
  return (
    <AbsoluteFill>
      <Fundo />
      {some < 1 && <AbsoluteFill style={{ opacity: 1 - some }}>{cena ? <ChamadaCena id={cena} subEm={abre.falas[1].de - 4} /> : <Abertura />}</AbsoluteFill>}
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
      {/* fecho: só a marca fica no centro */}
      {cena && f >= fim.de - 4 && (
        <AbsoluteFill style={{ opacity: rampa(f, fim.de - 4, fim.de + 6) }}>
          <ArteCena id={cena} f={f - fim.de + 14} />
          <MarcaCena id={cena} fim={fim.de + 4} />
          <TextoCena id={cena} linhas={v.idioma === "pt" ? ["O caderno", "de campo da", "sua machamba."] : ASSINATURA} sub={["manejo.fyto.io"]} size={118} em={fim.de + 6} subEm={fim.de + 40} />
        </AbsoluteFill>
      )}
      {video === "chamada-caderno" && f >= fim.de && (
        <>
          <MarcaCentro cor="#0a3b2a" fim={fim.de + 4} />
          <Texto linhas={ASSINATURA} sub={["manejo.fyto.io"]} cor="#0a3b2a" size={118} em={fim.de + 6} subEm={fim.de + 40} />
        </>
      )}
      {!cena && video !== "chamada-caderno" && f >= fim.de && (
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
