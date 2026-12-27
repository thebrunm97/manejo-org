import { AbsoluteFill, Easing, Html5Audio as Audio, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Canteiro, plantasInteiras } from "../components/Canteiro";
import { Conversa, rampa, type Dados, type Tempos } from "../components/Conversa";
import { LogoLockup } from "../components/Logo";
import meta from "../generated/tutorial-meta.json";
import { theme } from "../theme";
import tutoriais from "../tutoriais.json";

export type VideoId = keyof typeof tutoriais;
export type Estilo = "foto" | "desenho";
export type TutorialProps = { video: VideoId; estilo: Estilo };

const suave = Easing.inOut(Easing.cubic);

// Os tempos vêm da narração (scripts/gen_audio_tutorial.py): trocar a voz
// reposiciona a animação sozinha.
export const tempos = (video: VideoId): Tempos => {
  const [, audio, confere, pronto] = meta[video].cenas as (typeof meta)["plantio"]["cenas"];
  const [manda, diga] = audio.falas;
  const fimConfere = confere.de + confere.dur;
  // nas duas frases, "o que", "quanto" e "onde" caem nestes pontos da fala
  const marcas = [0.32, 0.62, 0.85].map((p) => Math.round(diga.de + diga.dur * p));
  return {
    entra: audio.de - 6,
    grava: manda.de + Math.round(manda.dur * 0.55),
    audio: manda.de + manda.dur + 4,
    marcas,
    digita: confere.de - 14,
    confirma: confere.de + 12,
    escreveSim: fimConfere - ("consulta" in tutoriais[video] ? 46 : 22),
    sim: pronto.de,
    sucesso: pronto.de + 26,
  };
};

export const Titulo: React.FC<{ texto: string; de: number; ate: number; estilo: Estilo; tamanho: number; centro?: boolean; cor?: string }> = ({ texto, de, ate, estilo, tamanho, centro, cor }) => {
  const f = useCurrentFrame();
  if (f < de || f >= ate) return null;
  return (
    <div
      style={{
        fontFamily: theme.font,
        fontWeight: 800,
        fontSize: tamanho,
        lineHeight: 1.1,
        letterSpacing: "-0.02em",
        textWrap: "balance",
        textAlign: centro ? "center" : "left",
        color: cor ?? (estilo === "foto" ? "white" : theme.primaryDark),
        textShadow: estilo === "foto" ? "0 4px 30px rgba(0,0,0,0.55)" : undefined,
        opacity: 1 - rampa(f, ate - 5, ate, Easing.linear),
      }}
    >
      {texto.split(" ").map((p, i) => {
        const s = de === 0 ? 1 : rampa(f, de + i * 1.6, de + i * 1.6 + 9);
        return (
          <span key={i} style={{ display: "inline-block", marginRight: "0.24em", opacity: s, transform: `translateY(${(1 - s) * 30}px)` }}>
            {p}
          </span>
        );
      })}
    </div>
  );
};

const Foto: React.FC<{ nome: string; veu: string; zoom: number; desfoque?: number }> = ({ nome, veu, zoom, desfoque = 0 }) => (
  <AbsoluteFill style={{ background: theme.primary950 }}>
    <Img
      src={staticFile(`horta/${nome}.jpg`)}
      style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${zoom})`, filter: desfoque > 0.1 ? `blur(${desfoque}px)` : undefined }}
    />
    <AbsoluteFill style={{ background: veu }} />
  </AbsoluteFill>
);

export const Som: React.FC<{ em: number; nome: string; volume: number }> = ({ em, nome, volume }) => (
  <Sequence from={em} layout="none">
    <Audio src={staticFile(`audio/sfx-${nome}.wav`)} volume={volume} />
  </Sequence>
);

export const Sons: React.FC<{ video: VideoId; t: Tempos }> = ({ video, t }) => {
  const m = meta[video];
  const falas = m.cenas.flatMap((c) => c.falas);
  // a trilha fica baixa o tempo todo e baixa mais enquanto a voz fala
  const trilha = (f: number) =>
    falas.reduce((v, x) => Math.min(v, 0.2 - 0.12 * interpolate(f, [x.de - 6, x.de, x.de + x.dur, x.de + x.dur + 8], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0.2) *
    interpolate(f, [0, 10, m.total - 30, m.total], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <>
      <Audio src={staticFile(`audio/tutorial-${video}/music.mp3`)} volume={trilha} />
      {falas.map((x) => (
        <Sequence key={x.arquivo} from={x.de} layout="none">
          <Audio src={staticFile(x.arquivo)} />
        </Sequence>
      ))}
      <Som em={t.entra} nome="whoosh" volume={0.35} />
      <Som em={t.grava} nome="pop" volume={0.45} />
      <Som em={t.audio} nome="send" volume={0.4} />
      <Som em={t.confirma} nome="receive" volume={0.3} />
      {[0, 5, 10].map((d) => <Som key={d} em={t.escreveSim + d} nome="click" volume={0.35} />)}
      <Som em={t.sim} nome="send" volume={0.4} />
      <Som em={t.sucesso} nome="receive" volume={0.3} />
      <Som em={m.cenas[4].de + 6} nome="chime" volume={0.25} />
    </>
  );
};

export const Tutorial: React.FC<TutorialProps> = ({ video, estilo }) => {
  const f = useCurrentFrame();
  const v = tutoriais[video] as unknown as (typeof tutoriais)["plantio"];
  const m = meta[video];
  const t = tempos(video);
  const foto = estilo === "foto";
  const [gancho, , , pronto, fim] = m.cenas;
  const legendas = m.cenas.slice(1, 4).flatMap((c) => c.falas);

  const chega = rampa(f, t.entra, t.entra + 16);
  const sai = rampa(f, fim.de - 6, fim.de + 10, suave);
  const nivel = v.canteiro.map(plantasInteiras);
  const marcos = [0, t.audio, t.confirma, t.sucesso, t.sucesso + 30];
  // cada nível do canteiro é alcançado 26 quadros depois do marco da cena
  const cheio = marcos.reduce((atual, q, i) => (i === 0 ? nivel[0] : interpolate(f, [q, q + 26], [atual, nivel[i]], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0);

  return (
    <AbsoluteFill style={{ background: theme.primary950 }}>
      {foto ? (
        <>
          <Foto
            nome={v.fotos.abertura}
            zoom={1.02 + 0.1 * (f / m.total)}
            desfoque={7 * chega}
            veu="linear-gradient(180deg, rgba(3,20,10,0.76) 0%, rgba(3,20,10,0.48) 32%, rgba(3,20,10,0.04) 62%)"
          />
          {f > fim.de - 8 && (
            <AbsoluteFill style={{ opacity: sai }}>
              <Foto nome={v.fotos.fim} zoom={1.08 - 0.05 * rampa(f, fim.de, m.total, Easing.linear)} veu="linear-gradient(180deg, rgba(5,46,22,0.94) 0%, rgba(5,46,22,0.84) 48%, rgba(5,46,22,0) 82%)" />
            </AbsoluteFill>
          )}
        </>
      ) : (
        <Canteiro planta={v.planta as "couve" | "alface"} cheio={cheio} sol={f / m.total} />
      )}

      {/* Livre dos botões do Instagram e do TikTok: 110 px nas laterais, nada
          importante acima de 220 nem abaixo de 1510. */}
      <div style={{ position: "absolute", top: foto ? 260 : 420, left: 110, width: 900 }}>
        <Titulo texto={gancho.falas[0].tela} de={0} ate={t.entra + 1} estilo={estilo} tamanho={106} />
      </div>
      <div style={{ position: "absolute", top: 236, left: 110, width: 860 }}>
        {legendas.map((x, i) => (
          <Titulo key={x.arquivo} texto={x.tela} de={x === pronto.falas[0] ? t.sucesso : x.de - 4} ate={i + 1 < legendas.length ? (legendas[i + 1] === pronto.falas[0] ? t.sucesso : legendas[i + 1].de - 4) : fim.de} estilo={estilo} tamanho={86} />
        ))}
      </div>
      {f >= t.entra && f < fim.de + 10 && (
        <div style={{ position: "absolute", top: 470, left: 110, opacity: chega * (1 - sai), transform: `translateY(${(1 - chega) * 260 + sai * 160}px)` }}>
          <Conversa d={v as unknown as Dados} t={t} />
        </div>
      )}
      {f >= fim.de && (
        <div style={{ position: "absolute", top: foto ? 300 : 240, left: 90, width: 900, display: "flex", flexDirection: "column", alignItems: "center", gap: 44 }}>
          <LogoLockup size={360} draw delay={fim.de + 2} {...(foto ? { iconColor: "white", textColor: "white" } : {})} />
          <Titulo texto={fim.falas[0].tela} de={fim.de + 26} ate={m.total + 99} estilo={estilo} tamanho={72} centro />
        </div>
      )}
      <Sons video={video} t={t} />
    </AbsoluteFill>
  );
};
