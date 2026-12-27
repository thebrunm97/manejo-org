import { AbsoluteFill, Html5Audio as Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import meta from "../generated/tutorial-meta.json";
import tutoriais from "../tutoriais.json";
import { ArteCena, CENAS, type CenaId, FundoCena, MarcaCena, TextoCena } from "./Funcoes";
import { Som } from "./Tutorial";

// Vídeo curto (cerca de 10 s): a chamada animada de uma função e a assinatura.
// O desenho continua vivo do começo ao fim; só o texto troca.
type CurtaId = Extract<keyof typeof tutoriais, `curta-${string}`>;

export const ASSINATURA = ["Seu caderno", "de campo, pelo", "WhatsApp."];
export const ReelCurto: React.FC<{ video: CurtaId }> = ({ video }) => {
  const f = useCurrentFrame();
  const id = tutoriais[video].cena as CenaId;
  const { total, cenas: [abre, fim] } = meta[video];
  const [pergunta, resposta] = abre.falas;
  const falas = [...abre.falas, ...fim.falas];
  const sai = rampa(f, fim.de - 6, fim.de + 2);
  const trilha = (q: number) =>
    falas.reduce((v, x) => Math.min(v, 0.22 - 0.13 * interpolate(q, [x.de - 6, x.de, x.de + x.dur, x.de + x.dur + 8], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0.22) *
    interpolate(q, [0, 8, total - 26, total], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <FundoCena id={id} />
      <ArteCena id={id} f={f} />
      <MarcaCena id={id} fim={fim.de + 2} />
      {sai < 1 && <AbsoluteFill style={{ opacity: 1 - sai }}><TextoCena id={id} em={pergunta.de - 20} subEm={resposta.de - 4} /></AbsoluteFill>}
      {f >= fim.de && <TextoCena id={id} linhas={ASSINATURA} sub={["manejo.fyto.io"]} size={Math.min(118, (CENAS[id] as { size: number }).size)} em={fim.de + 2} subEm={fim.de + 34} />}
      <Audio src={staticFile(`audio/tutorial-${video}/music.mp3`)} volume={trilha} />
      {falas.map((x) => <Sequence key={x.arquivo} from={x.de} layout="none"><Audio src={staticFile(x.arquivo)} /></Sequence>)}
      <Som em={0} nome="whoosh" volume={0.3} />
      <Som em={resposta.de - 4} nome="pop" volume={0.35} />
      <Som em={fim.de + 4} nome="chime" volume={0.25} />
    </AbsoluteFill>
  );
};
