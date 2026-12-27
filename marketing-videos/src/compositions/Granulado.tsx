import { AbsoluteFill } from "remotion";
import { LogoIcon } from "../components/Logo";
import { theme } from "../theme";

// Ilustração com sombra granulada: cada forma tem uma cor chapada e, por cima,
// um degradê que vira pontinhos (o ruído decide quais pontos aparecem).
const COR = { noite: "#0a3b2a", mata: "#12603c", folha: "#2f9e4f", broto: "#8fd14f", sol: "#ffd23f", creme: "#fff3c4", brasa: "#f0642f", telha: "#c23b22", beterraba: "#a3195b", vinho: "#4d0f3a", madeira: "#d98a3d", tronco: "#7a3b1a" };
type Cor = keyof typeof COR;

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

const Forma: React.FC<{ d: string; cor: Cor; escura: Cor; clara?: Cor; sombra?: string; luz?: string }> = ({ d, cor, escura, clara, sombra = "sombra", luz = "luz" }) => (
  <>
    <path d={d} fill={COR[cor]} />
    <path d={d} fill={`url(#${sombra})`} filter={`url(#g-${escura})`} />
    {clara && <path d={d} fill={`url(#${luz})`} filter={`url(#g-${clara})`} />}
  </>
);

const oval = (cx: number, cy: number, rx: number, ry = rx) => `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`;
// folha apontando para cima a partir de 0,0; `onda` deixa a borda crespa
const contorno = (alt: number, larg: number, onda = 0, voltas = 9) => {
  const lado = (s: number) => Array.from({ length: 61 }, (_, i) => {
    const t = i / 60;
    const w = larg * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 + onda * Math.sin(t * Math.PI * 2 * voltas));
    return `${(s * w).toFixed(1)} ${(-alt * t).toFixed(1)}`;
  });
  return `M${[...lado(1), ...lado(-1).reverse()].join("L")}Z`;
};
const Folha: React.FC<{ x: number; y: number; giro: number; alt: number; larg: number; cor?: Cor; escura?: Cor; clara?: Cor; nervo?: Cor; onda?: number; nervos?: number }> = ({ x, y, giro, alt, larg, cor = "folha", escura = "noite", clara = "broto", nervo = "broto", onda = 0, nervos = 5 }) => (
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

const Couve: React.FC<{ x: number; y: number; k?: number }> = ({ x, y, k = 1 }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`}>
    {[[-62, 330, 96], [62, 330, 96], [-38, 390, 110], [40, 380, 108], [-14, 430, 112], [18, 410, 108], [2, 330, 92]].map(([g, a, l], i) => (
      <Folha key={i} x={0} y={0} giro={g} alt={a} larg={l} onda={0.07} cor={i % 2 ? "folha" : "mata"} escura="noite" />
    ))}
  </g>
);

const Cenoura: React.FC<{ x: number; y: number; giro: number; k?: number }> = ({ x, y, giro, k = 1 }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${k})`}>
    {[-26, -9, 10, 27].map((g) => <Folha key={g} x={0} y={8} giro={g} alt={210} larg={24} onda={0.3} cor="folha" nervos={3} />)}
    <Forma d="M-64 26C-62 -14 62 -14 64 26C66 110 26 300 0 380C-26 300 -66 110 -64 26Z" cor="brasa" escura="telha" clara="sol" sombra="lado" />
    {[[-58, 70, 34], [54, 118, -36], [-44, 170, 30], [36, 220, -26]].map(([a, b, c]) => <path key={b} d={`M${a} ${b}q${c / 2} 8 ${c} 2`} stroke={COR.telha} strokeWidth={6} strokeLinecap="round" fill="none" />)}
  </g>
);

const Beterraba: React.FC<{ x: number; y: number; r: number; giro?: number }> = ({ x, y, r, giro = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`}>
    {[-30, 26, -4].map((g) => <Folha key={g} x={0} y={-r * 0.75} giro={g} alt={r * 2.3} larg={r * 0.52} onda={0.06} cor="folha" nervo="beterraba" />)}
    <Forma d={`M0 ${-r}C${r * 0.75} ${-r * 1.02} ${r * 1.12} ${-r * 0.35} ${r} ${r * 0.2}C${r * 0.85} ${r * 0.8} ${r * 0.2} ${r} 0 ${r * 1.55}C${-r * 0.2} ${r} ${-r * 0.85} ${r * 0.8} ${-r} ${r * 0.2}C${-r * 1.12} ${-r * 0.35} ${-r * 0.75} ${-r * 1.02} 0 ${-r}Z`} cor="beterraba" escura="vinho" clara="brasa" />
  </g>
);

const Tomate: React.FC<{ x: number; y: number; r: number }> = ({ x, y, r }) => (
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
const Galho: React.FC<{ x: number; y: number; giro: number; n: number; k?: number; cor?: Cor }> = ({ x, y, giro, n, k = 1, cor = "folha" }) => (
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

export const Granulado: React.FC = () => (
  <AbsoluteFill style={{ background: COR.mata }}>
    <svg width={1080} height={1920} style={{ position: "absolute" }}>
      <Filtros />
      <rect width={1080} height={1920} fill={COR.mata} />
      <rect width={1080} height={1000} fill="url(#topo)" filter="url(#g-noite)" />
      {/* clarão do sol, em anéis que se desmancham em pontinhos */}
      <ellipse cx={540} cy={1130} rx={1130} ry={1010} fill="url(#brilho)" filter="url(#g-folha)" />
      <ellipse cx={540} cy={1160} rx={1010} ry={890} fill="url(#brilho)" filter="url(#g-broto)" />
      <ellipse cx={540} cy={1190} rx={930} ry={800} fill="url(#brilho)" filter="url(#g-sol)" />
      <ellipse cx={540} cy={1210} rx={560} ry={420} fill="url(#brilho)" filter="url(#g-creme)" opacity={0.55} />
      <Galho x={40} y={-90} giro={-24} n={5} k={1.05} />
      <Galho x={1050} y={-60} giro={30} n={5} k={1} />
      <Galho x={300} y={-150} giro={-8} n={3} k={0.85} cor="broto" />
      <Galho x={800} y={-160} giro={10} n={3} k={0.8} cor="broto" />

      {/* a colheita, dentro da mesma margem do texto */}
      <g transform="translate(540 1940) scale(.87) translate(-540 -1940)">
      <Couve x={200} y={1610} k={1.05} />
      <Milho x={480} y={1600} giro={-10} />
      <Milho x={610} y={1610} giro={9} />
      <Couve x={900} y={1610} k={0.95} />
      <Beterraba x={360} y={1540} r={104} giro={-8} />
      <Abobora x={770} y={1560} k={0.92} />
      <Cenoura x={545} y={1450} giro={12} k={0.8} />
      <Tomate x={150} y={1590} r={98} />
      <Tomate x={945} y={1610} r={88} />
      <Tomate x={520} y={1620} r={84} />
      {/* caixa de madeira */}
      <rect x={40} y={1650} width={1000} height={270} fill={COR.noite} />
      {[1630, 1738, 1846].map((y, i) => (
        <g key={y}>
          <Forma d={`M30 ${y}H1050V${y + 94}H30Z`} cor="madeira" escura="tronco" clara="sol" sombra="pe" luz="topo" />
          <path d={`M60 ${y + 30}q240 ${14 - i * 9} 470 4t480 ${-6 + i * 5}M90 ${y + 62}q300 ${-12 + i * 8} 520 2t380 6`} stroke={COR.tronco} strokeWidth={4} fill="none" opacity={0.55} />
        </g>
      ))}
      {[70, 940].map((x) => (
        <g key={x}>
          <Forma d={`M${x} 1606H${x + 72}V1930H${x}Z`} cor="madeira" escura="tronco" sombra="lado" />
          {[1677, 1785, 1893].map((y) => <circle key={y} cx={x + 36} cy={y} r={9} fill={COR.tronco} />)}
        </g>
      ))}
      </g>
    </svg>
    <div style={{ position: "absolute", top: 640, left: 96, width: 888, fontFamily: theme.font, color: COR.noite }}>
      <div style={{ fontWeight: 800, fontSize: 176, lineHeight: 0.98, letterSpacing: "-0.045em" }}>Colheu<br />hoje?</div>
      <div style={{ marginTop: 34, fontWeight: 700, fontSize: 56, lineHeight: 1.18, letterSpacing: "-0.02em" }}>Mande um áudio e anote<br />no caderno de campo.</div>
    </div>
    <div style={{ position: "absolute", left: 96, top: 540, display: "flex", alignItems: "center", gap: 16, color: COR.noite, fontFamily: theme.font, fontWeight: 700, fontSize: 40 }}>
      <LogoIcon size={66} color={COR.noite} />ManejoORG
    </div>
  </AbsoluteFill>
);
