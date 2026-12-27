import { Easing, interpolate, useCurrentFrame } from "remotion";
import { theme } from "../theme";
import { LogoIcon } from "./Logo";

const TEXTO = 45; // em 1080 px de largura: ~15 px num celular de 360
const emoji = `'Plus Jakarta Sans', 'Noto Color Emoji', sans-serif`;
export const rampa = (f: number, a: number, b: number, easing = Easing.out(Easing.cubic)) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });

const Mic: React.FC<{ cor: string; altura?: number }> = ({ cor, altura = 66 }) => (
  <svg width={(altura * 52) / 66} height={altura} viewBox="0 0 52 66" fill="none" stroke={cor} strokeWidth={6} strokeLinecap="round">
    <rect x={16} y={4} width={20} height={34} rx={10} fill={cor} />
    <path d="M6 30a20 20 0 0 0 40 0M26 50v11" />
  </svg>
);

const Hora: React.FC<{ h: string; lida?: boolean }> = ({ h, lida }) => (
  <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, fontSize: 27, color: "#667781", marginTop: 6 }}>
    {h}
    {lida && (
      <svg width={38} height={24} viewBox="0 0 38 24" fill="none" stroke="#53bdeb" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 13l6 7L23 4M16 18l2 2L33 4" />
      </svg>
    )}
  </div>
);

/** Balão que abre espaço na conversa ao chegar no quadro `em`, empurrando os de cima. */
const Balao: React.FC<{ em: number; meu?: boolean; children: React.ReactNode; largura?: number; maximo?: number }> = ({ em, meu, children, largura, maximo = 760 }) => {
  const f = useCurrentFrame();
  if (f < em) return null;
  return (
    <div style={{ display: "grid", gridTemplateRows: `${rampa(f, em, em + 9)}fr`, flexShrink: 0 }}>
      <div style={{ minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: "0 30px" }}>
        <div
          style={{
            flexShrink: 0,
            alignSelf: meu ? "flex-end" : "flex-start",
            width: largura,
            maxWidth: maximo,
            marginBottom: 24,
            background: meu ? theme.whatsappOut : theme.white,
            borderRadius: 30,
            [meu ? "borderTopRightRadius" : "borderTopLeftRadius"]: 6,
            padding: "24px 30px 16px",
            fontSize: TEXTO,
            lineHeight: 1.34,
            color: "#111b21",
            boxShadow: "0 2px 3px rgba(0,0,0,0.12)",
            opacity: rampa(f, em, em + 6),
            transform: `scale(${0.9 + 0.1 * rampa(f, em, em + 10, Easing.out(Easing.back(1.6)))})`,
            transformOrigin: meu ? "100% 100%" : "0% 100%",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

const ONDA = [14, 26, 44, 30, 52, 62, 38, 22, 48, 66, 54, 30, 18, 40, 58, 46, 26, 50, 64, 36, 20, 42, 56, 28, 16, 34, 22, 12];

export type Tempos = {
  entra: number; // a conversa aparece
  grava: number; // aperta o microfone
  audio: number; // o áudio é enviado
  marcas: number[]; // quando acendem: o que, quanto, onde
  digita: number; // o bot começa a digitar
  confirma: number;
  escreveSim: number;
  sim: number;
  sucesso: number;
};
export type Dados = {
  audio: [string, number][];
  sucesso: string;
  // registro que pede confirmação: o cartão e o SIM
  pergunta?: string;
  campos?: [string, string][];
  salvar?: string[];
  // registro que entra direto: `sucesso` responde ao áudio, depois vem a consulta
  consulta?: string;
  lote?: { titulo: string; linhas: string[] };
  ontem?: [string, string]; // mensagem da pessoa e resposta do bot no dia anterior
};

const Dia: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ alignSelf: "center", flexShrink: 0, marginBottom: 24, padding: "10px 26px", borderRadius: 16, background: "white", fontSize: 28, fontWeight: 600, color: "#54656f", boxShadow: "0 1px 2px rgba(0,0,0,0.1)" }}>{children}</div>
);

// Teclado do celular: as letras do SIM acendem quando são escritas.
const Teclado: React.FC<{ apertada: string }> = ({ apertada }) => (
  <div style={{ height: 338, background: "#d5d9dd", padding: "20px 18px 0", display: "flex", flexDirection: "column", gap: 12 }}>
    {["QWERTYUIOP", "ASDFGHJKLÇ", "ZXCVBNM"].map((fila, i) => (
      <div key={fila} style={{ display: "flex", justifyContent: "center", gap: 9, padding: i === 2 ? "0 124px" : 0 }}>
        {fila.split("").map((k) => (
          <div key={k} style={{ flex: 1, height: 86, borderRadius: 12, background: k === apertada ? "#9fd8c4" : "white", display: "grid", placeItems: "center", fontSize: 38, fontWeight: 500, color: "#1b2327", boxShadow: "0 2px 0 rgba(0,0,0,0.18)" }}>{k}</div>
        ))}
      </div>
    ))}
  </div>
);

/** A conversa em tamanho grande, sem moldura de celular: legível em tela pequena.
 *  Com `altura`, tem tamanho fixo e mostra o teclado. */
export const Conversa: React.FC<{ d: Dados; t: Tempos; altura?: number; largura?: number }> = ({ d, t, altura, largura = 860 }) => {
  const maximo = altura ? 780 : 760;
  const f = useCurrentFrame();
  const gravando = f >= t.grava && f < t.audio;
  const digitando = (f >= t.digita && f < t.confirma) || (f >= t.sim + 8 && f < t.sucesso);
  const digitada = d.consulta ?? "SIM";
  const porQuadro = digitada.length / Math.max(15, t.sim - t.escreveSim - 6);
  const simEscrito = f >= t.escreveSim && f < t.sim ? digitada.slice(0, 1 + Math.floor((f - t.escreveSim) * porQuadro)) : "";
  const [ontemEu, ontemBot] = d.ontem ?? ["SIM", "Colheita de 30 pés de alface registrada com sucesso (Lote: COL-20261225-ALF-482)."];
  const aperto = gravando ? 1 + 0.22 * rampa(f, t.grava, t.grava + 6) + 0.04 * Math.sin(f / 3) : 1;
  const tocando = rampa(f, t.audio + 6, t.digita, Easing.linear) * ONDA.length;
  return (
    <div style={{ width: largura, height: altura, display: "flex", flexDirection: "column", overflow: altura ? "hidden" : undefined, borderRadius: 44, background: theme.whatsappBg, boxShadow: "0 30px 70px -20px rgba(5,46,22,0.55)", fontFamily: theme.font }}>
      <div style={{ background: "#075e54", borderRadius: "44px 44px 0 0", padding: "22px 34px", display: "flex", alignItems: "center", gap: 24, color: "white" }}>
        <div style={{ width: 84, height: 84, borderRadius: 42, background: "white", display: "grid", placeItems: "center" }}>
          <LogoIcon size={70} />
        </div>
        <div>
          <div style={{ fontSize: 42, fontWeight: 700, lineHeight: 1.15 }}>ManejoORG</div>
          <div style={{ fontSize: 28, opacity: 0.85 }}>{digitando ? "digitando…" : "online"}</div>
        </div>
      </div>
      {/* as mensagens antigas sobem e somem atrás do cabeçalho, como na conversa real */}
      <div style={{ ...(altura ? { flex: 1, minHeight: 0 } : { minHeight: 250, maxHeight: 772 }), paddingTop: 30, overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
        {altura && (
          <>
            <Dia>Ontem</Dia>
            <Balao em={-20} meu>
              {d.ontem ? ontemEu : <b>{ontemEu}</b>}
              <Hora h="16:08" lida />
            </Balao>
            <Balao em={-20} maximo={maximo}>
              <span style={{ fontFamily: emoji }}>✅</span> {ontemBot}
              <Hora h="16:08" />
            </Balao>
            <Dia>Hoje</Dia>
          </>
        )}
        <Balao em={t.audio} meu largura={740}>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <svg width={56} height={64} viewBox="0 0 56 64">
              <path d="M8 6v52l44-26z" fill="#54656f" stroke="#54656f" strokeWidth={6} strokeLinejoin="round" />
            </svg>
            <div style={{ flex: 1, height: 72, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              {ONDA.map((h, i) => (
                <div key={i} style={{ width: 9, height: h, borderRadius: 5, background: i < tocando ? theme.primary : "#9db8a0" }} />
              ))}
            </div>
            <Mic cor={theme.primary} />
          </div>
          <div style={{ marginTop: 18, fontWeight: 700 }}>
            “
            {d.audio.map(([parte, marca], i) => {
              const aceso = marca ? rampa(f, t.marcas[marca - 1], t.marcas[marca - 1] + 8) : 0;
              return (
                <span key={i} style={{ whiteSpace: "pre-wrap", borderRadius: 10, background: `linear-gradient(#ffd84d, #ffd84d) 0 0 / ${aceso * 100}% 100% no-repeat` }}>
                  {parte}
                </span>
              );
            })}
            ”
          </div>
          <Hora h="17:42" lida />
        </Balao>
        {d.consulta && (
          <Balao em={t.confirma} maximo={maximo}>
            <span style={{ fontFamily: emoji }}>✅</span> {d.sucesso}
            <Hora h="17:42" />
          </Balao>
        )}
        {d.pergunta && d.campos && d.salvar && (
          <Balao em={t.confirma} largura={maximo} maximo={maximo}>
            <div style={{ fontFamily: emoji, fontWeight: 800 }}>📝 {d.pergunta}</div>
            <div style={{ margin: "18px 0" }}>
              {d.campos.map(([k, v]) => (
                <div key={k}>
                  • <b>{k}:</b> {v}
                </div>
              ))}
            </div>
            {d.salvar[0]}
            <b>{d.salvar[1]}</b>
            {d.salvar[2]}
            <Hora h="17:42" />
          </Balao>
        )}
        <Balao em={t.sim} meu>
          {d.consulta ?? <b>SIM</b>}
          <Hora h="17:43" lida />
        </Balao>
        <Balao em={t.sucesso} maximo={maximo}>
          {d.lote ? (
            <>
              <div style={{ fontFamily: emoji }}>🐔 {d.lote.titulo}</div>
              {d.lote.linhas.map((l) => <div key={l}>• {l}</div>)}
            </>
          ) : (
            <><span style={{ fontFamily: emoji }}>✅</span> {d.sucesso}</>
          )}
          <Hora h="17:43" />
        </Balao>
      </div>
      {/* barra de escrever: mostra onde apertar para gravar */}
      <div style={{ display: "flex", alignItems: "center", gap: 20, padding: "0 26px 26px" }}>
        <div style={{ flex: 1, height: 96, borderRadius: 48, background: "white", display: "flex", alignItems: "center", gap: 20, padding: "0 36px", fontSize: 40, color: gravando || simEscrito ? "#111b21" : "#8696a0" }}>
          {gravando ? (
            <>
              <div style={{ width: 26, height: 26, borderRadius: 13, background: "#e02f44", opacity: Math.floor(f / 10) % 2 ? 0.35 : 1 }} />
              0:0{Math.min(9, 1 + Math.floor((f - t.grava) / 15))}
              <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 9, height: 60 }}>
                {ONDA.slice(0, Math.min(28, Math.floor((f - t.grava) / 1.6))).map((h, i) => (
                  <div key={i} style={{ width: 8, height: h * 0.75, borderRadius: 4, background: theme.primary }} />
                ))}
              </div>
            </>
          ) : simEscrito ? (
            <span style={{ fontWeight: d.consulta ? 500 : 700, whiteSpace: "pre" }}>{simEscrito}</span>
          ) : (
            "Mensagem"
          )}
        </div>
        <div style={{ position: "relative", width: 96, height: 96 }}>
          {gravando && [0, 1].map((i) => {
            const p = (((f - t.grava) / 26 + i / 2) % 1);
            return <div key={i} style={{ position: "absolute", inset: -70 * p, borderRadius: 999, background: "#00a884", opacity: 0.35 * (1 - p) }} />;
          })}
          <div style={{ position: "absolute", inset: 0, borderRadius: 48, background: "#00a884", display: "grid", placeItems: "center", transform: `scale(${aperto})` }}>
            {simEscrito ? (
              <svg width={52} height={46} viewBox="0 0 52 46" fill="white"><path d="M2 44L50 23L2 2V18L34 23L2 28Z" /></svg>
            ) : (
              <Mic cor="white" altura={54} />
            )}
          </div>
        </div>
      </div>
      {altura && <Teclado apertada={simEscrito.slice(-1).toUpperCase()} />}
    </div>
  );
};
