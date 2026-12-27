import { AbsoluteFill, Easing, Img, staticFile, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import { Linha } from "../components/Linha";
import { LogoIcon } from "../components/Logo";
import meta from "../generated/tutorial-meta.json";
import { theme } from "../theme";

// Ilustração com sombra granulada: cada forma tem uma cor chapada e, por cima,
// um degradê que vira pontinhos (o ruído decide quais pontos aparecem).
export const COR = { noite: "#0a3b2a", mata: "#12603c", folha: "#2f9e4f", broto: "#8fd14f", sol: "#ffd23f", creme: "#fff3c4", brasa: "#f0642f", telha: "#c23b22", beterraba: "#a3195b", vinho: "#4d0f3a", madeira: "#d98a3d", tronco: "#7a3b1a", terra: "#4a2413", palha: "#f0c56a", rosa: "#f4a48e", ceu: "#a8d5dc", azul: "#1f6f9c", marinho: "#14284d" };
export type Cor = keyof typeof COR;

const Filtros = () => (
  <defs>
    {(Object.keys(COR) as Cor[]).map((c) => (
      <filter key={c} id={`g-${c}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.62" numOctaves={2} seed={7} />
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.6 0 0 0 -0.8" result="ruido" />
        <feComposite in="SourceAlpha" in2="ruido" operator="arithmetic" k2={1} k3={1} k4={-1} />
        <feComponentTransfer result="pontos"><feFuncA type="linear" slope={7} /></feComponentTransfer>
        <feFlood floodColor={COR[c]} />
        <feComposite in2="pontos" operator="in" />
      </filter>
    ))}
    {/* sombra: cresce para longe da luz, que vem do sol lá em cima */}
    <radialGradient id="sombra" cx=".36" cy=".26" r=".85"><stop offset=".3" stopOpacity={0} /><stop offset="1" stopOpacity={1} /></radialGradient>
    <radialGradient id="luz" cx=".34" cy=".22" r=".5"><stop offset="0" stopOpacity={0.85} /><stop offset="1" stopOpacity={0} /></radialGradient>
    <linearGradient id="pe" x1="0" y1="0" x2="0" y2="1"><stop offset=".15" stopOpacity={0} /><stop offset="1" stopOpacity={1} /></linearGradient>
    <linearGradient id="topo" x1="0" y1="1" x2="0" y2="0"><stop offset=".45" stopOpacity={0} /><stop offset="1" stopOpacity={0.8} /></linearGradient>
    <linearGradient id="lado"><stop offset=".3" stopOpacity={0} /><stop offset="1" stopOpacity={0.95} /></linearGradient>
    <radialGradient id="brilho"><stop offset=".55" stopOpacity={1} /><stop offset="1" stopOpacity={0} /></radialGradient>
  </defs>
);

export const Forma: React.FC<{ d: string; cor: Cor; escura: Cor; clara?: Cor; sombra?: string; luz?: string }> = ({ d, cor, escura, clara, sombra = "sombra", luz = "luz" }) => (
  <>
    <path d={d} fill={COR[cor]} />
    <path d={d} fill={`url(#${sombra})`} filter={`url(#g-${escura})`} />
    {clara && <path d={d} fill={`url(#${luz})`} filter={`url(#g-${clara})`} />}
  </>
);

export const oval = (cx: number, cy: number, rx: number, ry = rx) => `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`;
// folha apontando para cima a partir de 0,0; `onda` deixa a borda crespa
export const contorno = (alt: number, larg: number, onda = 0, voltas = 9) => {
  const lado = (s: number) => Array.from({ length: 61 }, (_, i) => {
    const t = i / 60;
    const w = larg * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 + onda * Math.sin(t * Math.PI * 2 * voltas));
    return `${(s * w).toFixed(1)} ${(-alt * t).toFixed(1)}`;
  });
  return `M${[...lado(1), ...lado(-1).reverse()].join("L")}Z`;
};
export const Folha: React.FC<{ x: number; y: number; giro: number; alt: number; larg: number; cor?: Cor; escura?: Cor; clara?: Cor; nervo?: Cor; onda?: number; nervos?: number }> = ({ x, y, giro, alt, larg, cor = "folha", escura = "noite", clara = "broto", nervo = "broto", onda = 0, nervos = 5 }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`}>
    <Forma d={contorno(alt, larg, onda)} cor={cor} escura={escura} clara={clara} sombra="lado" />
    <g stroke={COR[nervo]} fill="none" strokeLinecap="round">
      <path d={`M0 0V${-alt * 0.9}`} strokeWidth={Math.max(3, larg * 0.07)} />
      {Array.from({ length: nervos }, (_, i) => {
        const t = 0.2 + (i / nervos) * 0.62;
        const w = larg * Math.sin(Math.PI * Math.pow(t, 0.72)) * 0.74;
        return <path key={i} d={`M${-w} ${-alt * (t + 0.09)}Q${-w * 0.4} ${-alt * (t + 0.02)} 0 ${-alt * t}Q${w * 0.4} ${-alt * (t + 0.02)} ${w} ${-alt * (t + 0.09)}`} strokeWidth={Math.max(2, larg * 0.035)} />;
      })}
    </g>
  </g>
);

export const Couve: React.FC<{ x: number; y: number; k?: number }> = ({ x, y, k = 1 }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`}>
    {[[-62, 330, 96], [62, 330, 96], [-38, 390, 110], [40, 380, 108], [-14, 430, 112], [18, 410, 108], [2, 330, 92]].map(([g, a, l], i) => (
      <Folha key={i} x={0} y={0} giro={g} alt={a} larg={l} onda={0.07} cor={i % 2 ? "folha" : "mata"} escura="noite" />
    ))}
  </g>
);

export const Cenoura: React.FC<{ x: number; y: number; giro: number; k?: number }> = ({ x, y, giro, k = 1 }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${k})`}>
    {[-26, -9, 10, 27].map((g) => <Folha key={g} x={0} y={8} giro={g} alt={210} larg={24} onda={0.3} cor="folha" nervos={3} />)}
    <Forma d="M-64 26C-62 -14 62 -14 64 26C66 110 26 300 0 380C-26 300 -66 110 -64 26Z" cor="brasa" escura="telha" clara="sol" sombra="lado" />
    {[[-58, 70, 34], [54, 118, -36], [-44, 170, 30], [36, 220, -26]].map(([a, b, c]) => <path key={b} d={`M${a} ${b}q${c / 2} 8 ${c} 2`} stroke={COR.telha} strokeWidth={6} strokeLinecap="round" fill="none" />)}
  </g>
);

export const Beterraba: React.FC<{ x: number; y: number; r: number; giro?: number }> = ({ x, y, r, giro = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`}>
    {[-30, 26, -4].map((g) => <Folha key={g} x={0} y={-r * 0.75} giro={g} alt={r * 2.3} larg={r * 0.52} onda={0.06} cor="folha" nervo="beterraba" />)}
    <Forma d={`M0 ${-r}C${r * 0.75} ${-r * 1.02} ${r * 1.12} ${-r * 0.35} ${r} ${r * 0.2}C${r * 0.85} ${r * 0.8} ${r * 0.2} ${r} 0 ${r * 1.55}C${-r * 0.2} ${r} ${-r * 0.85} ${r * 0.8} ${-r} ${r * 0.2}C${-r * 1.12} ${-r * 0.35} ${-r * 0.75} ${-r * 1.02} 0 ${-r}Z`} cor="beterraba" escura="vinho" clara="brasa" />
  </g>
);

export const Tomate: React.FC<{ x: number; y: number; r: number }> = ({ x, y, r }) => (
  <g transform={`translate(${x} ${y})`}>
    <Forma d={`M0 ${-r * 0.82}C${r * 0.5} ${-r * 1.1} ${r * 1.1} ${-r * 0.6} ${r} ${r * 0.1}C${r * 0.95} ${r * 0.75} ${r * 0.4} ${r * 0.9} 0 ${r * 0.88}C${-r * 0.4} ${r * 0.9} ${-r * 0.95} ${r * 0.75} ${-r} ${r * 0.1}C${-r * 1.1} ${-r * 0.6} ${-r * 0.5} ${-r * 1.1} 0 ${-r * 0.82}Z`} cor="telha" escura="vinho" clara="brasa" />
    {[-100, -52, 0, 52, 100].map((g) => <Folha key={g} x={0} y={-r * 0.78} giro={g} alt={r * 0.62} larg={r * 0.11} nervos={0} cor="folha" />)}
  </g>
);

const Abobora: React.FC<{ x: number; y: number; k?: number }> = ({ x, y, k = 1 }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`}>
    <Forma d="M-22 -150C-20 -205 -48 -226 -30 -246L18 -240C6 -214 20 -190 28 -150Z" cor="folha" escura="noite" sombra="lado" />
    {[[-150, 96], [150, 96], [-84, 108], [84, 108], [0, 104]].map(([cx, rx]) => <Forma key={cx} d={oval(cx, 0, rx, 166 - Math.abs(cx) * 0.16)} cor="brasa" escura="telha" clara="sol" />)}
  </g>
);

const Milho: React.FC<{ x: number; y: number; giro: number }> = ({ x, y, giro }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`}>
    <Forma d={contorno(400, 74)} cor="sol" escura="brasa" clara="creme" sombra="lado" />
    <g stroke={COR.brasa} strokeWidth={4} fill="none" opacity={0.75}>
      {[-40, -14, 14, 40].map((a) => <path key={a} d={`M${a * 0.9} -70Q${a * 1.35} -210 ${a * 0.12} -376`} />)}
      {Array.from({ length: 13 }, (_, i) => {
        const y = 88 + i * 22;
        const w = 74 * Math.sin(Math.PI * Math.pow(y / 400, 0.72)) * 0.97;
        return <path key={i} d={`M${-w} ${-y}q${w} 14 ${2 * w} 0`} />;
      })}
    </g>
    <Folha x={-6} y={10} giro={-17} alt={330} larg={62} cor="broto" escura="mata" clara="creme" nervo="folha" nervos={0} />
    <Folha x={6} y={10} giro={18} alt={300} larg={62} cor="folha" nervo="broto" nervos={0} />
  </g>
);

// galho pendurado no alto, como moldura
export const Galho: React.FC<{ x: number; y: number; giro: number; n: number; k?: number; cor?: Cor }> = ({ x, y, giro, n, k = 1, cor = "folha" }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${k})`}>
    <path d={`M0 0Q40 ${n * 34} 0 ${n * 74}`} stroke={COR.tronco} strokeWidth={13} fill="none" strokeLinecap="round" />
    {Array.from({ length: n }, (_, i) => {
      const t = (i + 0.6) / n;
      const px = 2 * (1 - t) * t * 40;
      const py = 2 * (1 - t) * t * n * 34 + t * t * n * 74;
      return [-1, 1].map((l) => <Folha key={`${i}${l}`} x={px} y={py} giro={180 - l * 58} alt={196 - i * 8} larg={42} cor={(i + (l > 0 ? 1 : 0)) % 2 ? cor : "mata"} nervos={4} />);
    })}
    <Folha x={0} y={n * 72} giro={180} alt={170} larg={40} cor={cor} nervos={4} />
  </g>
);

const Ceu = () => (
  <>
    <rect width={1080} height={1920} fill={COR.mata} />
    <rect width={1080} height={1000} fill="url(#topo)" filter="url(#g-noite)" />
    {/* clarão do sol, em anéis que se desmancham em pontinhos */}
    <ellipse cx={540} cy={1130} rx={1130} ry={1010} fill="url(#brilho)" filter="url(#g-folha)" />
    <ellipse cx={540} cy={1160} rx={1010} ry={890} fill="url(#brilho)" filter="url(#g-broto)" />
    <ellipse cx={540} cy={1190} rx={930} ry={800} fill="url(#brilho)" filter="url(#g-sol)" />
    <ellipse cx={540} cy={1210} rx={560} ry={420} fill="url(#brilho)" filter="url(#g-creme)" opacity={0.55} />
  </>
);

const Galhos: React.FC<{ f: number }> = ({ f }) => {
  const vento = (fase: number) => 1.8 * Math.sin(f / 19 + fase);
  return (
    <>
      <Galho x={40} y={-90} giro={-24 + vento(0)} n={5} k={1.05} />
      <Galho x={1050} y={-60} giro={30 + vento(1.4)} n={5} k={1} />
      <Galho x={300} y={-150} giro={-8 + vento(0.7)} n={3} k={0.85} cor="broto" />
      <Galho x={800} y={-160} giro={10 + vento(2.2)} n={3} k={0.8} cor="broto" />
    </>
  );
};

// cada legume sobe de dentro da caixa no quadro `em`
const Sobe: React.FC<{ f: number; em: number; children: React.ReactNode }> = ({ f, em, children }) => {
  const p = rampa(f, em, em + 16, Easing.out(Easing.back(1.5)));
  return p > 0 ? <g transform={`translate(0 ${(1 - p) * 560})`}>{children}</g> : null;
};

const Colheita: React.FC<{ f: number }> = ({ f }) => (
  <g transform="translate(540 1940) scale(.87) translate(-540 -1940)">
    <Couve x={200} y={1610} k={1.05} />
    <Sobe f={f} em={12}><Milho x={480} y={1600} giro={-10} /></Sobe>
    <Sobe f={f} em={16}><Milho x={610} y={1610} giro={9} /></Sobe>
    <Couve x={900} y={1610} k={0.95} />
    <Sobe f={f} em={4}><Beterraba x={360} y={1540} r={104} giro={-8} /></Sobe>
    <Sobe f={f} em={9}><Abobora x={770} y={1560} k={0.92} /></Sobe>
    <Sobe f={f} em={22}><Cenoura x={545} y={1450} giro={12} k={0.8} /></Sobe>
    <Sobe f={f} em={27}><Tomate x={150} y={1590} r={98} /></Sobe>
    <Sobe f={f} em={31}><Tomate x={945} y={1610} r={88} /></Sobe>
    <Sobe f={f} em={35}><Tomate x={520} y={1620} r={84} /></Sobe>
    {/* caixa de madeira */}
    <rect x={40} y={1650} width={1000} height={290} fill={COR.noite} />
    {[1630, 1738, 1846].map((y, i) => (
      <g key={y}>
        <Forma d={`M30 ${y}H1050V${y + 94}H30Z`} cor="madeira" escura="tronco" clara="sol" sombra="pe" luz="topo" />
        <path d={`M60 ${y + 30}q240 ${14 - i * 9} 470 4t480 ${-6 + i * 5}M90 ${y + 62}q300 ${-12 + i * 8} 520 2t380 6`} stroke={COR.tronco} strokeWidth={4} fill="none" opacity={0.55} />
      </g>
    ))}
    {[70, 940].map((x) => (
      <g key={x}>
        <Forma d={`M${x} 1606H${x + 72}V1940H${x}Z`} cor="madeira" escura="tronco" sombra="lado" />
        {[1677, 1785, 1893].map((y) => <circle key={y} cx={x + 36} cy={y} r={9} fill={COR.tronco} />)}
      </g>
    ))}
  </g>
);

export const Quadro: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg width={1080} height={1920} style={{ position: "absolute" }}><Filtros />{children}</svg>
);
export const Imagem: React.FC<{ nome: string; opacidade?: number }> = ({ nome, opacidade = 1 }) => (
  <Img src={staticFile(`ilustra/${nome}.jpg`)} style={{ position: "absolute", inset: 0, width: 1080, height: 1920, opacity: opacidade }} />
);

// Os dois fundos parados viram imagem (public/ilustra) para o vídeo não refazer o ruído a cada quadro:
// npx remotion still src/index.ts Chamada-granulado-ceu public/ilustra/ceu.jpg --image-format=jpeg
// npx remotion still src/index.ts Chamada-granulado-cena public/ilustra/cena.jpg --image-format=jpeg
export const GranuladoCeu: React.FC = () => <Quadro><Ceu /></Quadro>;
export const GranuladoCena: React.FC = () => <Quadro><Ceu /><Galhos f={0} /><Colheita f={999} /></Quadro>;

// Fundo da conversa: só o céu. Na assinatura, a cena completa volta.
export const FundoGranulado: React.FC = () => {
  const f = useCurrentFrame();
  const fim = meta["chamada-colheita"].cenas[4].de;
  return (
    <AbsoluteFill>
      <Imagem nome="ceu" />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(6,40,28,.75) 0%, rgba(6,40,28,.45) 30%, rgba(6,40,28,0) 60%)", opacity: 1 - rampa(f, fim - 6, fim + 8) }} />
      {f > fim - 8 && <Imagem nome="cena" opacidade={rampa(f, fim - 6, fim + 8)} />}
    </AbsoluteFill>
  );
};

export const Granulado: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: COR.mata }}>
      <Imagem nome="ceu" />
      <Quadro><Galhos f={f} /><Colheita f={f} /></Quadro>
      <div style={{ position: "absolute", left: 96, top: 520, display: "flex", alignItems: "center", gap: 16, color: COR.noite, fontFamily: theme.font, fontWeight: 700, fontSize: 40 }}>
        <LogoIcon size={66} color={COR.noite} />ManejoORG
      </div>
      <div style={{ position: "absolute", top: 616, left: 96, width: 908, fontFamily: theme.font, color: COR.noite }}>
        <div style={{ fontWeight: 800, fontSize: 184, lineHeight: 1, letterSpacing: "-0.045em" }}>
          <Linha em={-14}>Colheu</Linha>
          <Linha em={10}>hoje?</Linha>
        </div>
        <div style={{ marginTop: 40, fontWeight: 700, fontSize: 66, lineHeight: 1.16, letterSpacing: "-0.025em" }}>
          <Linha em={REGISTRE}>Registre antes</Linha>
          <Linha em={REGISTRE + 10}>de vender.</Linha>
        </div>
      </div>
    </AbsoluteFill>
  );
};
const REGISTRE = meta["chamada-colheita"].cenas[0].falas[1].de - 4;
