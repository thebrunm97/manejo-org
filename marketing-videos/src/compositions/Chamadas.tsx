import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import { LogoIcon } from "../components/Logo";
import { theme } from "../theme";
import { Granulado } from "./Granulado";

// Os modelos 2, 4 e 5 são animados no tempo da voz (src/compositions/ReelChamada.tsx).
// Dez modelos de tela de abertura ("chamada"). Os textos vêm dos reels e dos
// tutoriais já escritos. Texto e marca ficam na área que o Instagram não cobre:
// 96 px dos lados, 230 px em cima e 400 px embaixo.
const MAO = "'Caveat', cursive";
const CARTAZ = "'Anton', sans-serif";
export const ESQ = 96; // margem única, igual dos dois lados e embaixo
export const LARG = 1080 - 2 * ESQ;

const Marca: React.FC<{ cor?: string; top?: number; left?: number }> = ({ cor = theme.white, top = 1424, left = ESQ }) => (
  <div style={{ position: "absolute", left, top, display: "flex", alignItems: "center", gap: 18, color: cor, fontFamily: theme.font, fontWeight: 700, fontSize: 38 }}>
    <LogoIcon size={64} color={cor} />
    ManejoORG
  </div>
);

const Titulo: React.FC<{ children: React.ReactNode; top: number; size?: number; cor?: string; style?: React.CSSProperties }> = ({ children, top, size = 116, cor = theme.white, style }) => (
  <div style={{ position: "absolute", left: ESQ, top, width: LARG, fontFamily: theme.font, fontWeight: 800, fontSize: size, lineHeight: 1.06, letterSpacing: "-0.035em", color: cor, textWrap: "balance", ...style }}>
    {children}
  </div>
);

const Foto: React.FC<{ nome: string; pos?: string }> = ({ nome, pos = "center" }) => (
  <Img src={staticFile(`horta/${nome}.jpg`)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: pos }} />
);

// 1. Foto da horta, com a pergunta por cima ------------------------------------
const FotoCheia = () => (
  <AbsoluteFill>
    <Foto nome="alface-ponto" pos="55% 100%" />
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(5,30,15,.82) 0%, rgba(5,30,15,.62) 34%, rgba(5,30,15,0) 56%, rgba(5,30,15,0) 62%, rgba(5,30,15,.72) 76%)" }} />
    <Titulo top={250} size={142}>De onde veio essa alface?</Titulo>
    <Marca />
  </AbsoluteFill>
);

// Linha de título que sobe de trás de uma máscara, no ritmo da fala.
const Linha: React.FC<{ em: number; children: React.ReactNode }> = ({ em, children }) => {
  const p = rampa(useCurrentFrame(), em, em + 13, Easing.out(Easing.cubic));
  return (
    <div style={{ overflow: "hidden", whiteSpace: "nowrap", padding: "0 0.1em 0.16em 0", marginBottom: "-0.16em" }}>
      <div style={{ transform: `translateY(${(1 - p) * 120}%)` }}>{children}</div>
    </div>
  );
};

// 2. Ficha de aplicação com campos em branco -------------------------------------
export const FundoCaderno: React.FC = () => <AbsoluteFill style={{ background: "#f4f5f0" }} />;

const CAMPOS: [string, string, boolean][] = [["Produto", "Calda bordalesa", true], ["Data", "Não anotada", false], ["Talhão", "3", true], ["Dose", "Não anotada", false], ["Cultura", "Tomate", true], ["Motivo", "Requeima", true], ["Nota fiscal", "Não guardada", false]];
const Caderno = () => {
  const f = useCurrentFrame();
  let faltas = 0;
  return (
    <AbsoluteFill>
      <FundoCaderno />
      <Marca cor={theme.primaryDark} top={226} />
      <div style={{ position: "absolute", left: ESQ, top: 340, width: LARG + 20, fontFamily: theme.font, fontWeight: 800, fontSize: 98, lineHeight: 1.06, letterSpacing: "-0.035em", wordSpacing: "0.03em", color: theme.primaryDark }}>
        <Linha em={-14}>Auditoria</Linha>
        <Linha em={25}>chegando e o</Linha>
        <Linha em={50}>caderno de campo</Linha>
        <Linha em={78}>ainda no papel?</Linha>
      </div>
      {/* as últimas linhas ficam sob a legenda do Instagram */}
      <div style={{ position: "absolute", left: ESQ, top: 850, width: LARG, height: 1920 - ESQ - 850, boxSizing: "border-box", background: theme.white, border: "2px solid #dfe3da", borderRadius: 24, fontFamily: theme.font, color: theme.slate900, overflow: "hidden" }}>
        <div style={{ padding: "34px 44px", fontSize: 46, fontWeight: 800, letterSpacing: "-0.02em", borderBottom: "2px solid #dfe3da" }}>Aplicação de insumo</div>
        {CAMPOS.map(([nome, valor, ok], i) => {
          const em = 88 + (ok ? 0 : faltas++) * 7;
          const falta = ok ? 0 : rampa(f, em, em + 10);
          return (
            <div key={nome} style={{ display: "flex", alignItems: "center", height: 121, padding: "0 44px", fontSize: 46, borderTop: i ? "2px solid #edf0e9" : undefined, background: `rgba(253,236,234,${falta})` }}>
              <span style={{ width: 300, color: theme.slate500, fontWeight: 500 }}>{nome}</span>
              <span style={{ fontWeight: 700, color: ok ? undefined : "#b42318", opacity: ok ? 1 : falta }}>{valor}</span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 3. Áudio do WhatsApp em tamanho grande ----------------------------------------
const Audio = () => {
  const barras = [18, 34, 60, 42, 88, 120, 74, 50, 96, 132, 104, 62, 38, 80, 116, 70, 44, 90, 58, 30, 66, 48, 24, 40];
  return (
    <AbsoluteFill style={{ background: theme.whatsappBg }}>
      <Titulo top={250} size={150} cor="#0b3d2e">Fala, que ele anota.</Titulo>
      <div style={{ position: "absolute", left: ESQ, top: 760, width: LARG, background: theme.whatsappOut, borderRadius: "44px 10px 44px 44px", padding: "56px 48px 44px", boxSizing: "border-box", boxShadow: "0 3px 4px rgba(0,0,0,.14)", fontFamily: theme.font }}>
        <div style={{ display: "flex", alignItems: "center", gap: 34 }}>
          <svg width={74} height={86}><path d="M8 6L70 43L8 80Z" fill="#54656f" stroke="#54656f" strokeWidth={8} strokeLinejoin="round" /></svg>
          <div style={{ display: "flex", alignItems: "center", gap: 9, height: 140, flex: 1 }}>
            {barras.map((h, i) => <div key={i} style={{ width: 14, height: h, borderRadius: 7, background: i < 9 ? theme.primary : "#9fb3a6" }} />)}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, fontSize: 34, color: "#667781" }}><span>0:07</span><span>06:42</span></div>
      </div>
      <div style={{ position: "absolute", left: ESQ, top: 1120, width: LARG, fontFamily: theme.font, fontWeight: 500, fontSize: 52, lineHeight: 1.3, color: "#33483f", textWrap: "balance" }}>
        “Plantei feijão-de-porco no canteiro 4 pra adubo verde”
      </div>
      <Marca cor={theme.primaryDark} />
    </AbsoluteFill>
  );
};

// 4. Cartaz só de letras --------------------------------------------------------
// cada palavra bate na tela junto com a voz
const bate = (f: number, em: number): React.CSSProperties => {
  const p = rampa(f, em, em + 7, Easing.out(Easing.exp));
  return { transform: `scale(${1.5 - 0.5 * p})`, transformOrigin: "0% 60%", opacity: rampa(f, em, em + 3, Easing.linear) };
};

const Cartaz = () => {
  const f = useCurrentFrame();
  // o cartaz treme um pouco quando "HOJE?" bate
  const tremor = f >= 21 && f < 31 ? Math.sin(f * 2.6) * 9 * (1 - (f - 21) / 10) : 0;
  return (
    <AbsoluteFill style={{ background: "#f7c948" }}>
      <AbsoluteFill style={{ transform: `translateY(${tremor}px)` }}>
        <div style={{ position: "absolute", left: ESQ, top: 1190, width: LARG, height: 1920 - ESQ - 1190, borderRadius: 24, overflow: "hidden" }}><Foto nome="alface-nova" /><AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(8,20,10,0) 45%, rgba(8,20,10,.7) 100%)" }} /></div>
        <div style={{ position: "absolute", left: ESQ - 6, top: 216, fontFamily: CARTAZ, fontSize: 330, lineHeight: 1.12, color: "#17301f", letterSpacing: "-0.01em" }}>
          <div style={{ fontSize: 276, ...bate(f, -3) }}>PLANTOU</div>
          <div style={{ fontSize: 368, marginTop: -34, ...bate(f, 17) }}>HOJE?</div>
        </div>
        <div style={{ position: "absolute", left: ESQ, top: 956, width: 900, fontFamily: theme.font, fontWeight: 800, fontSize: 84, lineHeight: 1.08, letterSpacing: "-0.02em", color: "#17301f" }}>
          {[["Anote antes de", 44], ["lavar as mãos.", 72]].map(([linha, em]) => {
            const p = rampa(f, em as number, (em as number) + 10);
            return <div key={linha} style={{ overflow: "hidden", paddingBottom: 8 }}><div style={{ transform: `translateY(${(1 - p) * 115}%)` }}>{linha}</div></div>;
          })}
        </div>
      </AbsoluteFill>
      <Marca left={ESQ + 44} top={1700} />
    </AbsoluteFill>
  );
};

// 5. Horta de couve, com a etiqueta de um pé sem data de plantio -------------------
export const FundoHorta: React.FC = () => (
  <AbsoluteFill>
    <Foto nome="couve-fundo" />
    <AbsoluteFill style={{ background: "rgba(6,28,16,.62)" }} />
  </AbsoluteFill>
);

const PE = { x: 612, y: 1092 };
const ETIQUETA = 1282;
const Couve = () => {
  const f = useCurrentFrame();
  const ponto = rampa(f, 44, 54);
  const fio = rampa(f, 48, 58);
  const falta = rampa(f, 60, 70);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `scale(${1 + f * 0.0005})`, transformOrigin: `${PE.x}px ${PE.y}px` }}><Foto nome="couve" /></AbsoluteFill>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(6,28,16,.8) 0%, rgba(6,28,16,.68) 38%, rgba(6,28,16,0) 54%, rgba(6,28,16,0) 66%, rgba(6,28,16,.5) 82%)" }} />
      <div style={{ position: "absolute", left: ESQ, top: 236, width: 900, fontFamily: theme.font, fontWeight: 800, fontSize: 200, lineHeight: 1, letterSpacing: "-0.035em", color: theme.white }}>
        <Linha em={-14}>Quando</Linha>
        <Linha em={20}>plantei</Linha>
        <Linha em={34}>a couve?</Linha>
      </div>
      <svg width={1080} height={1920} style={{ position: "absolute" }}>
        <circle cx={PE.x} cy={PE.y} r={34 * ponto} fill="rgba(255,255,255,.25)" stroke={theme.white} strokeWidth={4} opacity={ponto} />
        <circle cx={PE.x} cy={PE.y} r={11 * ponto} fill={theme.white} />
        <line x1={PE.x} x2={PE.x} y1={PE.y + 34} y2={PE.y + 34 + (ETIQUETA - PE.y - 34) * fio} stroke={theme.white} strokeWidth={4} opacity={fio > 0 ? 1 : 0} />
      </svg>
      <div style={{ position: "absolute", left: ESQ, top: ETIQUETA, width: LARG, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 32, padding: "34px 40px", background: theme.white, borderRadius: 20, fontFamily: theme.font }}>
        <LogoIcon size={92} color={theme.primary} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 50, fontWeight: 800, letterSpacing: "-0.02em", color: theme.slate900 }}>Couve</div>
          <div style={{ fontSize: 38, fontWeight: 500, color: theme.slate500 }}>Data do plantio</div>
        </div>
        <div style={{ fontSize: 42, fontWeight: 700, color: "#b42318", opacity: falta, transform: `translateX(${(1 - falta) * 20}px)` }}>Não anotada</div>
      </div>
    </AbsoluteFill>
  );
};

// 6. Tela dividida: papel em cima, zap embaixo ----------------------------------
const Dividida = () => (
  <AbsoluteFill style={{ background: "#0b6b45" }}>
    <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: 860, background: "#efe9da" }} />
    <div style={{ position: "absolute", left: ESQ, top: 250, fontFamily: theme.font, fontWeight: 700, fontSize: 44, color: "#7a705a" }}>No papel</div>
    <div style={{ position: "absolute", left: ESQ, top: 330, width: LARG, fontFamily: MAO, fontWeight: 700, fontSize: 176, lineHeight: 0.95, color: "#3c3a33" }}>
      Qual era <br />o talhão?
    </div>
    <svg width={700} height={60} style={{ position: "absolute", left: ESQ, top: 690 }}><path d="M4 30C120 6 260 52 400 24S600 20 660 34" stroke="#c2352b" strokeWidth={9} fill="none" strokeLinecap="round" /></svg>
    <div style={{ position: "absolute", left: ESQ, top: 930, fontFamily: theme.font, fontWeight: 700, fontSize: 44, color: "#a9dcc0" }}>No WhatsApp</div>
    <div style={{ position: "absolute", left: ESQ, top: 1010, background: theme.white, borderRadius: "10px 36px 36px 36px", padding: "38px 46px", fontFamily: theme.font, color: "#111b21", width: 700, boxSizing: "border-box" }}>
      <div style={{ fontSize: 40, color: "#5d6b73", fontWeight: 500 }}>Aplicação de calda bordalesa</div>
      <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.15 }}>Talhão 3</div>
      <div style={{ fontSize: 48, fontWeight: 600 }}>08/12/2026, 20 litros</div>
    </div>
    <Marca />
  </AbsoluteFill>
);

// 7. Aviso na tela bloqueada ----------------------------------------------------
const Aviso = () => (
  <AbsoluteFill>
    <Foto nome="consorcio-novo" pos="50% 40%" />
    <AbsoluteFill style={{ background: "rgba(8,20,24,.5)" }} />
    <div style={{ position: "absolute", left: ESQ, top: 236, fontFamily: theme.font, color: theme.white }}>
      <div style={{ fontSize: 44, fontWeight: 600 }}>quinta-feira</div>
      <div style={{ fontSize: 230, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.05em" }}>05:48</div>
    </div>
    <div style={{ position: "absolute", left: ESQ - 24, top: 620, width: LARG + 48, boxSizing: "border-box", background: "#f5f6f4", borderRadius: 44, padding: "44px 48px", fontFamily: theme.font, color: "#14201a" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 34, fontWeight: 600, color: "#5c6962" }}>
        <svg width={48} height={48}><rect x={3} y={7} width={42} height={38} rx={8} fill="#c2352b" /><rect x={3} y={18} width={42} height={27} rx={6} fill="#fff" stroke="#c2352b" strokeWidth={3} /></svg>
        Agenda<span style={{ marginLeft: "auto", fontWeight: 500 }}>agora</span>
      </div>
      <div style={{ fontSize: 96, fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.08, marginTop: 24 }}>Auditoria chegando</div>
    </div>
    <Titulo top={1010} size={92}>E o caderno de campo ainda no papel?</Titulo>
    <Marca />
  </AbsoluteFill>
);

// 8. Calendário com buracos na memória ------------------------------------------
const Calendario = () => {
  const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const sabe: Record<number, string> = { 2: "couve", 8: "milho" };
  return (
    <AbsoluteFill style={{ background: "#f4f6f1" }}>
      <Titulo top={240} size={96} cor="#15291c">Você lembra o que plantou em cada canteiro no ano passado?</Titulo>
      <div style={{ position: "absolute", left: ESQ, top: 800, width: LARG, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 14, fontFamily: theme.font }}>
        {meses.map((m, i) => (
          <div key={m} style={{ height: 180, borderRadius: 14, boxSizing: "border-box", padding: "16px 20px", background: sabe[i] ? "#1f7a43" : "#e0e6da", color: sabe[i] ? "#fff" : "#7d8a7c" }}>
            <div style={{ fontSize: 34, fontWeight: 600 }}>{m}</div>
            <div style={{ fontSize: sabe[i] ? 48 : 84, fontWeight: 800, marginTop: sabe[i] ? 34 : 4, color: sabe[i] ? "#fff" : "#a9b5a5", letterSpacing: "-0.03em" }}>{sabe[i] ?? "?"}</div>
          </div>
        ))}
      </div>
      <Marca cor={theme.primaryDark} />
    </AbsoluteFill>
  );
};

// 9. Ficha com campos vazios ----------------------------------------------------
const Ficha = () => (
  <AbsoluteFill style={{ background: "#b8372c" }}>
    <Titulo top={240} size={132}>Que dose foi essa?</Titulo>
    <div style={{ position: "absolute", left: ESQ, top: 600, width: LARG, boxSizing: "border-box", background: "#fffdf7", padding: "42px 52px 52px", fontFamily: theme.font, color: "#27231f" }}>
      <div style={{ fontSize: 40, fontWeight: 800, paddingBottom: 26, borderBottom: "5px solid #27231f" }}>Caderno de campo</div>
      {[["Insumo", "calda bordalesa"], ["Data", ""], ["Talhão", "3?"], ["Dose", ""], ["Nota do insumo", ""]].map(([r, v]) => (
        <div key={r} style={{ display: "flex", alignItems: "flex-end", gap: 22, height: 112 }}>
          <span style={{ fontSize: 42, fontWeight: 600, lineHeight: 1.1 }}>{r}</span>
          <span style={{ flex: 1, height: 74, borderBottom: `4px ${v ? "solid #8e877c" : "dashed #b8372c"}`, fontFamily: MAO, fontWeight: 700, fontSize: 68, lineHeight: "76px", color: "#1f3a68", paddingLeft: 10 }}>{v}</span>
        </div>
      ))}
    </div>
    <Marca />
  </AbsoluteFill>
);

// contorno ondulado de um pé de folhas, visto de cima
const folhudo = (raio: number, giro: number) =>
  `${Array.from({ length: 73 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    const d = raio * (1 + 0.1 * Math.sin(a * 9 + giro) + 0.05 * Math.sin(a * 5));
    return `${i ? "L" : "M"}${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d).toFixed(1)}`;
  }).join("")}Z`;

// 10. Mapa dos canteiros visto de cima ------------------------------------------
const Mapa = () => (
  <AbsoluteFill style={{ background: "#8a4a2b" }}>
    <Titulo top={240} size={132}>Qual canteiro deu praga?</Titulo>
    <svg width={1080} height={1920} style={{ position: "absolute" }}>
      {Array.from({ length: 5 }, (_, l) => {
        const y = 640 + l * 150;
        const cores = ["#7fb83b", "#3f7f63", "#a9cf5a", "#5c9e4a", "#7fb83b"];
        const praga = l === 2;
        return (
          <g key={l}>
            <rect x={ESQ} y={y} width={LARG} height={116} rx={20} fill={praga ? "#d9b13b" : "#5e2f1a"} />
            {Array.from({ length: 9 }, (_, i) => (
              <g key={i} transform={`translate(${ESQ + 142 + i * 80} ${y + 58})`}>
                {praga && [2, 5, 6].includes(i) ? (
                  <circle r={9} fill="#a8842a" />
                ) : (
                  <g transform={`rotate(${i * 23}) scale(${praga ? 0.78 : 1})`}>
                    {[[36, 0.72], [24, 0.9], [12, 1.12]].map(([raio, luz], k) => (
                      <path key={k} d={folhudo(raio, k)} fill={praga ? "#7d6c26" : cores[l]} style={{ filter: `brightness(${luz})` }} />
                    ))}
                  </g>
                )}
              </g>
            ))}
            <text x={ESQ + 30} y={y + 78} fontFamily="Plus Jakarta Sans" fontWeight={800} fontSize={56} fill={praga ? "#3a2c08" : "#e9cdb8"}>{l + 1}</text>
          </g>
        );
      })}
    </svg>
    <Marca />
  </AbsoluteFill>
);

// 12. Plaquinha de verdade: a chuva apaga a tinta --------------------------------
export const FundoPlaca: React.FC = () => (
  <AbsoluteFill>
    <Foto nome="placa-fundo" />
    <AbsoluteFill style={{ background: "rgba(8,22,30,.6)" }} />
  </AbsoluteFill>
);

const Placa = () => {
  const f = useCurrentFrame();
  const zoom = 1.55 + 0.16 * interpolate(f, [0, 130], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  const chuva = rampa(f, 0, 14) * (1 - rampa(f, 62, 84));
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `translateY(170px) scale(${zoom})`, transformOrigin: "542px 1086px" }}>
        <Foto nome="placa" />
        {/* a mesma placa, já sem a tinta; cobre só a madeira */}
        <Img src={staticFile("horta/placa-apagada.jpg")} style={{ position: "absolute", left: 360, top: 990, width: 360, height: 190, clipPath: "polygon(7% 14%, 93% 12%, 93% 78%, 7% 82%)", opacity: rampa(f, 26, 62, Easing.inOut(Easing.quad)) }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(8,22,30,.86) 0%, rgba(8,22,30,.72) 34%, rgba(8,22,30,0) 52%, rgba(8,22,30,0) 72%, rgba(8,22,30,.6) 84%)" }} />
      <svg width={1080} height={1920} style={{ position: "absolute", opacity: chuva * 0.6 }}>
        {Array.from({ length: 110 }, (_, i) => {
          const y = ((i * 397 + f * (58 + (i % 5) * 9)) % 2160) - 180;
          const x = ((i * 211) % 1240) - y * 0.12;
          const c = 70 + (i % 4) * 26;
          return <line key={i} x1={x} y1={y} x2={x - c * 0.12} y2={y + c} stroke="#dcebf2" strokeWidth={2 + (i % 3)} strokeLinecap="round" opacity={0.35 + (i % 4) * 0.15} />;
        })}
      </svg>
      <div style={{ position: "absolute", left: ESQ, top: 236, width: LARG + 20, fontFamily: theme.font, fontWeight: 800, fontSize: 116, lineHeight: 1.06, letterSpacing: "-0.035em", color: theme.white }}>
        <Linha em={-14}>A chuva apaga</Linha>
        <Linha em={28}>a plaquinha.</Linha>
        <div style={{ height: 26 }} />
        <Linha em={66}><span style={{ color: "#ffd84d" }}>O caderno, não.</span></Linha>
      </div>
      <Marca top={1450} />
    </AbsoluteFill>
  );
};

export const CHAMADAS = { "01-foto": FotoCheia, "02-caderno": Caderno, "03-audio": Audio, "04-cartaz": Cartaz, "05-couve": Couve, "06-dividida": Dividida, "07-aviso": Aviso, "08-calendario": Calendario, "09-ficha": Ficha, "10-mapa": Mapa, "11-granulado": Granulado, "12-placa": Placa };
