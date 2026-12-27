import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import { LogoIcon } from "../components/Logo";
import { theme } from "../theme";

// Os modelos 2, 4 e 5 são animados no tempo da voz (src/compositions/ReelChamada.tsx).
// Dez modelos de tela de abertura ("chamada"). Os textos vêm dos reels e dos
// tutoriais já escritos. Texto e marca ficam na área que o Instagram não cobre:
// 90 px à esquerda, 150 px à direita, 230 px em cima e 400 px embaixo.
const MAO = "'Caveat', cursive";
const CARTAZ = "'Anton', sans-serif";
const ESQ = 90;
const LARG = 1080 - ESQ - 150;

const Marca: React.FC<{ cor?: string }> = ({ cor = theme.white }) => (
  <div style={{ position: "absolute", left: ESQ, top: 1424, display: "flex", alignItems: "center", gap: 18, color: cor, fontFamily: theme.font, fontWeight: 700, fontSize: 38 }}>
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

// Escrita à mão: a linha aparece da esquerda para a direita, no ritmo da fala.
const Escrita: React.FC<{ de: number; ate: number; children: React.ReactNode }> = ({ de, ate, children }) => {
  const p = rampa(useCurrentFrame(), de, ate, Easing.inOut(Easing.quad));
  return <span style={{ display: "inline-block", whiteSpace: "nowrap", clipPath: `inset(-30% ${(1 - p) * 104 - 4}% -40% -6%)` }}>{children}</span>;
};

// 2. Folha de caderno -----------------------------------------------------------
export const FundoCaderno: React.FC = () => (
  <AbsoluteFill style={{ background: "#fbf8ef" }}>
    <svg width={1080} height={1920} style={{ position: "absolute" }}>
      {Array.from({ length: 21 }, (_, i) => <line key={i} x1={0} x2={1080} y1={214 + i * 88} y2={214 + i * 88} stroke="#b9cfe4" strokeWidth={3} />)}
      <line x1={64} x2={64} y1={0} y2={1920} stroke="#e59a9a" strokeWidth={4} />
    </svg>
  </AbsoluteFill>
);

const Caderno = () => {
  const f = useCurrentFrame();
  const risco = rampa(f, 100, 114, Easing.inOut(Easing.quad));
  return (
    <AbsoluteFill>
      <FundoCaderno />
      <div style={{ position: "absolute", left: ESQ + 6, top: 207, fontFamily: MAO, fontWeight: 700, fontSize: 126, lineHeight: "88px", color: "#1f3a68", width: 860 }}>
        <div style={{ height: 176 }}><Escrita de={-12} ate={22}>Auditoria</Escrita></div>
        <div style={{ height: 176 }}><Escrita de={25} ate={52}>chegando e o</Escrita></div>
        <div style={{ height: 176 }}><Escrita de={53} ate={80}>caderno de campo</Escrita></div>
        <div style={{ height: 176, position: "relative" }}>
          <Escrita de={81} ate={100}>ainda no <span style={{ color: "#c2352b" }}>papel?</span></Escrita>
          <svg width={300} height={40} style={{ position: "absolute", left: 402, top: 104 }}>
            <path d="M6 20C70 6 150 30 284 10C200 14 90 18 20 32C110 18 190 36 262 24" stroke="#c2352b" strokeWidth={6} fill="none" strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - risco} opacity={risco > 0 ? 1 : 0} />
          </svg>
        </div>
      </div>
      {/* anotações antigas: já estão na folha quando o vídeo começa */}
      <div style={{ position: "absolute", left: ESQ + 6, top: 1005, fontFamily: MAO, fontWeight: 500, fontSize: 72, lineHeight: "88px", color: "#5b6472" }}>
        <div><s>12/10</s> 14/10 (?) calda, talhão 3</div>
        <div>dose: ???</div>
        <div>nota do insumo: ver na caixa</div>
      </div>
      <Marca cor={theme.primaryDark} />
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
        <div style={{ position: "absolute", left: ESQ - 6, top: 240, fontFamily: CARTAZ, fontSize: 330, lineHeight: 1.12, color: "#17301f", letterSpacing: "-0.01em" }}>
          <div style={{ fontSize: 280, ...bate(f, -3) }}>PLANTOU</div>
          <div style={{ fontSize: 368, marginTop: -34, ...bate(f, 17) }}>HOJE?</div>
        </div>
        <div style={{ position: "absolute", left: ESQ, top: 1040, width: LARG * rampa(f, 34, 46), height: 10, background: "#17301f" }} />
        <div style={{ position: "absolute", left: ESQ, top: 1090, width: LARG, fontFamily: theme.font, fontWeight: 700, fontSize: 74, lineHeight: 1.14, letterSpacing: "-0.02em", color: "#17301f" }}>
          {[["Anote antes de", 44], ["lavar as mãos.", 72]].map(([linha, em]) => {
            const p = rampa(f, em as number, (em as number) + 10);
            return <div key={linha} style={{ overflow: "hidden", paddingBottom: 8 }}><div style={{ transform: `translateY(${(1 - p) * 115}%)` }}>{linha}</div></div>;
          })}
        </div>
      </AbsoluteFill>
      <Marca cor="#17301f" />
    </AbsoluteFill>
  );
};

// 5. Plaquinha de canteiro ------------------------------------------------------
export const FundoHorta: React.FC<{ escuro?: number }> = ({ escuro = 0 }) => (
  <AbsoluteFill>
    <Foto nome="consorcio-crescido" pos="50% 100%" />
    <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(20,14,8,.3) 0%, rgba(20,14,8,.3) 62%, rgba(20,14,8,.72) 76%)" }} />
    <AbsoluteFill style={{ background: `rgba(12,20,10,${escuro})` }} />
  </AbsoluteFill>
);

const CHAO = 1396;
const Plaquinha = () => {
  const f = useCurrentFrame();
  const BATE = 9;
  // cai, crava na terra e balança até parar
  const cai = interpolate(f, [0, BATE], [-620, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.in(Easing.quad) });
  const depois = Math.max(0, f - BATE);
  const balanco = f < BATE ? -5 : 5.5 * Math.exp(-depois / 7) * Math.cos(depois / 2.1) * -1;
  return (
    <AbsoluteFill>
      <FundoHorta />
      <AbsoluteFill style={{ clipPath: `inset(0 0 ${1920 - CHAO}px 0)` }}>
        <AbsoluteFill style={{ transform: `translateY(${cai}px) rotate(${balanco}deg)`, transformOrigin: `528px ${CHAO}px` }}>
          <svg width={1080} height={1920} style={{ position: "absolute" }}>
            <path d="M470 820L590 820L582 1500L478 1500Z" fill="#a9773f" />
            <path d="M470 820L500 820L504 1500L478 1500Z" fill="#8f6231" />
            <g transform="rotate(-2 510 590)">
              <rect x={ESQ} y={300} width={LARG} height={600} rx={16} fill="#7d5427" />
              <rect x={ESQ} y={300} width={LARG} height={586} rx={16} fill="#d9ab6c" />
              {[372, 448, 540, 655, 742, 826].map((y, i) => <path key={y} d={`M${ESQ + 14} ${y}C${300 + i * 20} ${y - 16} ${600 - i * 30} ${y + 18} ${ESQ + LARG - 14} ${y - 4}`} stroke="#c49350" strokeWidth={5} fill="none" />)}
              {[[42, 342], [LARG - 42, 342], [42, 844], [LARG - 42, 844]].map(([x, y]) => <circle key={`${x}-${y}`} cx={ESQ + x} cy={y} r={13} fill="#5f4020" />)}
            </g>
          </svg>
          <div style={{ position: "absolute", left: ESQ + 70, top: 368, transform: "rotate(-2deg)", fontFamily: MAO, fontWeight: 700, fontSize: 184, lineHeight: 0.86, color: "#33210f" }}>
            <div><Escrita de={15} ate={23}>Quando</Escrita></div>
            <div><Escrita de={22} ate={43}>plantei a</Escrita></div>
            <div><Escrita de={42} ate={57}>couve?</Escrita></div>
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
      {/* terra que sobe em volta da estaca */}
      <svg width={1080} height={1920} style={{ position: "absolute", opacity: rampa(f, BATE, BATE + 2, Easing.linear) }}>
        <path d={`M418 ${CHAO + 20}C440 ${CHAO - 18} 480 ${CHAO - 30} 530 ${CHAO - 26}C585 ${CHAO - 30} 622 ${CHAO - 14} 644 ${CHAO + 20}C590 ${CHAO + 38} 470 ${CHAO + 38} 418 ${CHAO + 20}Z`} fill="#3d2617" />
        <path d={`M446 ${CHAO + 12}C470 ${CHAO - 10} 500 ${CHAO - 16} 532 ${CHAO - 14}C572 ${CHAO - 16} 600 ${CHAO - 4} 618 ${CHAO + 12}`} stroke="#5a3a22" strokeWidth={8} fill="none" strokeLinecap="round" />
        {Array.from({ length: 14 }, (_, i) => {
          const lado = i % 2 ? 1 : -1;
          const vx = lado * (4 + ((i * 37) % 11));
          const vy = -(13 + ((i * 53) % 14));
          const t = Math.min(depois, 22);
          return <circle key={i} cx={530 + lado * 40 + vx * t} cy={CHAO + vy * t + 0.95 * t * t} r={6 + (i % 4) * 3} fill={i % 3 ? "#4a2e1b" : "#6b4527"} opacity={depois < 22 ? 1 : 0} />;
        })}
      </svg>
      <Marca />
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

export const CHAMADAS = { "01-foto": FotoCheia, "02-caderno": Caderno, "03-audio": Audio, "04-cartaz": Cartaz, "05-plaquinha": Plaquinha, "06-dividida": Dividida, "07-aviso": Aviso, "08-calendario": Calendario, "09-ficha": Ficha, "10-mapa": Mapa };
