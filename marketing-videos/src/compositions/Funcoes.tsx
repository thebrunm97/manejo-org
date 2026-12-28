import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import { Linha } from "../components/Linha";
import { MarcaCentro } from "../components/MarcaCentro";
import qr from "../generated/qr-site.json";
import { theme } from "../theme";
import { Beterraba, Cenoura, contorno, COR, type Cor, Couve, Folha, Forma, Imagem, oval, Quadro, Tomate } from "./Granulado";
import { FiltrosPapel, Lapis, Papel, TELA } from "./Papel";

// Uma chamada por função do aplicativo: papel amassado, sombra em pontinhos,
// marca no centro e todo o resto alinhado à esquerda. Cada uma tem cor, cena e
// composição próprias. `f` é o quadro: as cenas entram animadas e seguem vivas.
type Arte = React.FC<{ f: number }>;
type Fundo = { papel: string; borda: Cor; forca?: number; fibra?: number };
// entra com um pequeno pulo a partir do quadro `em`
const salto = (f: number, em: number, dura = 16) => rampa(f, em, em + dura, Easing.out(Easing.back(1.4)));

const Tela: React.FC<Fundo> = ({ papel, borda, forca = 0.8, fibra = 0.35 }) => (
  <Quadro>
    <FiltrosPapel />
    <Papel d={TELA} cor={papel} fibra={fibra} />
    <path d={TELA} fill="url(#borda)" filter={`url(#g-${borda})`} opacity={forca} />
  </Quadro>
);

export const Texto: React.FC<{ linhas: string[]; sub: string[]; cor: string; corSub?: string; top?: number; size?: number; vao?: number; em?: number; subEm?: number }> = ({ linhas, sub, cor, corSub, top = 380, size = 140, vao = 34, em = -14, subEm = 34 }) => (
  <div style={{ position: "absolute", left: 96, top, width: 960, fontFamily: theme.font, color: cor }}>
    <div style={{ fontWeight: 800, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.045em", wordSpacing: "0.06em", filter: "url(#tinta)" }}>
      {linhas.map((l, i) => <Linha key={l} em={em + i * 9}>{l}</Linha>)}
    </div>
    <div style={{ marginTop: vao, fontWeight: 700, fontSize: 58, lineHeight: 1.16, letterSpacing: "-0.025em", color: corSub ?? cor }}>
      {sub.map((l, i) => <Linha key={l} em={subEm + i * 8}>{l}</Linha>)}
    </div>
  </div>
);

const onda = (y: number, alto: number, fase: number, base = 1920) =>
  `M0 ${base}L${Array.from({ length: 55 }, (_, i) => `${i * 20} ${(y + alto * Math.sin(i / 7 + fase) + alto * 0.4 * Math.sin(i / 2.7 + fase * 2)).toFixed(1)}`).join("L")}L1080 ${base}Z`;
const Rotulo: React.FC<{ x: number; y: number; w: number; texto: string; giro?: number; size?: number; f?: number; em?: number }> = ({ x, y, w, texto, giro = 0, size = 42, f = 999, em = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${salto(f, em)})`}>
    <path d={`M${-w / 2} -40H${w / 2}V40H${-w / 2}Z`} fill="#000" filter="url(#g-terra)" opacity={0.6} transform="translate(8 9)" />
    <Papel d={`M${-w / 2} -40H${w / 2}V40H${-w / 2}Z`} cor="#fff6dd" relevo={0.4} fibra={0.16} />
    <text textAnchor="middle" y={size * 0.35} fontFamily={theme.font} fontWeight={800} fontSize={size} letterSpacing="-1" fill={COR.noite}>{texto}</text>
  </g>
);
const Tabuas: React.FC<{ x: number; y: number; w: number; ate?: number }> = ({ x, y, w, ate = 1920 }) => (
  <>
    {Array.from({ length: Math.ceil((ate - y) / 96) }, (_, i) => (
      <g key={i} transform={`translate(${x} ${y + i * 96})`}>
        <Forma d={`M0 0H${w}V92H0Z`} cor="madeira" escura="tronco" clara="sol" sombra="pe" luz="topo" />
        <path d={`M20 ${34 + (i % 3) * 6}q${w * 0.3} ${12 - i * 5} ${w * 0.55} 2t${w * 0.32} -4`} stroke={COR.tronco} strokeWidth={4} fill="none" opacity={0.5} />
      </g>
    ))}
  </>
);
const Broto: React.FC<{ x: number; y: number; k?: number }> = ({ x, y, k = 1 }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`}>
    <path d="M0 0Q-6 -50 0 -92" stroke={COR.broto} strokeWidth={13} strokeLinecap="round" fill="none" />
    <Folha x={0} y={-84} giro={-58} alt={120} larg={36} nervos={3} />
    <Folha x={0} y={-84} giro={52} alt={128} larg={38} nervos={3} cor="mata" />
  </g>
);
// tomateiro estaqueado, com `alt` de altura
const Tomateiro: React.FC<{ x: number; y: number; alt: number; frutos?: number }> = ({ x, y, alt, frutos = 4 }) => (
  <g transform={`translate(${x} ${y})`}>
    <path d={`M0 0C-26 ${-alt * 0.35} 24 ${-alt * 0.6} 0 ${-alt}`} stroke={COR.mata} strokeWidth={16} strokeLinecap="round" fill="none" />
    {Array.from({ length: Math.round(alt / 58) }, (_, i) => {
      const y0 = -alt * 0.2 - (i / Math.round(alt / 58)) * alt * 0.8;
      const l = i % 2 ? 1 : -1;
      return <Folha key={i} x={0} y={y0} giro={l * (66 - i * 4)} alt={150 - i * 5} larg={44} onda={0.16} cor={i % 3 ? "folha" : "mata"} nervos={4} />;
    })}
    <Folha x={0} y={-alt + 6} giro={-6} alt={120} larg={36} onda={0.16} nervos={3} />
    {Array.from({ length: frutos }, (_, i) => <Tomate key={i} x={(i % 2 ? 1 : -1) * (54 + (i % 3) * 14)} y={-alt * 0.2 - (i / frutos) * alt * 0.62} r={44 - i * 2} />)}
  </g>
);

// Lembretes: o regador é um despertador
const Lembrete: Arte = ({ f }) => (
  <>
      <path d={onda(1700, 12, 1)} fill={COR.terra} />
      <path d={onda(1700, 12, 1)} fill="url(#topo)" filter="url(#g-madeira)" />
      {[70, 210].map((x, i) => <Broto key={x} x={x} y={1716} k={1.25 - i * 0.2} />)}
      {Array.from({ length: 24 }, (_, i) => {
        const t = (((i * 37) % 100) / 100 + f / 46) % 1;
        return <path key={i} d="M0 -26C16 -4 18 8 0 16C-18 8 -16 -4 0 -26Z" fill={COR.azul} transform={`translate(${48 + (i % 6) * 34 - t * 20} ${1170 + t * 390}) scale(${0.75 + (i % 3) * 0.2})`} />;
      })}
      {/* alça */}
      <path d="M850 1210C1050 1190 1060 1540 868 1590" stroke={COR.marinho} strokeWidth={50} fill="none" />
      <path d="M850 1206C1042 1186 1052 1536 868 1582" stroke={COR.azul} strokeWidth={34} fill="none" />
      {/* bico */}
      <Forma d="M440 1560L206 1130L262 1096L470 1400Z" cor="azul" escura="marinho" clara="ceu" sombra="pe" />
      <Forma d="M96 1146L292 1026L306 1062L124 1176Z" cor="azul" escura="marinho" clara="ceu" sombra="lado" />
      {/* corpo */}
      <Forma d="M440 1150H860L888 1690Q650 1744 412 1690Z" cor="azul" escura="marinho" clara="ceu" sombra="lado" />
      <Forma d={oval(650, 1150, 212, 44)} cor="marinho" escura="noite" />
      {/* campainhas do despertador */}
      {[-1, 1].map((l) => (
        <g key={l} transform={`translate(${650 + l * 104} 1106) rotate(${l * 24 + (f % 54 < 26 ? 7 * Math.sin(f * 1.9 + l) : 0)})`}>
          <path d="M0 0V66" stroke={COR.terra} strokeWidth={16} />
          <Forma d="M-84 14C-84 -84 84 -84 84 14Z" cor="brasa" escura="telha" clara="sol" sombra="lado" />
        </g>
      ))}
      <Forma d={oval(650, 1424, 196)} cor="brasa" escura="telha" clara="sol" />
      <Papel d={oval(650, 1424, 162)} cor="#fff6dd" relevo={0.35} />
      {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M0 -146V${i % 3 ? -128 : -112}`} transform={`translate(650 1424) rotate(${i * 30})`} stroke={COR.noite} strokeWidth={i % 3 ? 7 : 12} strokeLinecap="round" />)}
      <path d="M650 1424L612 1490" stroke={COR.noite} strokeWidth={18} strokeLinecap="round" />
      <path d="M650 1424V1320" stroke={COR.noite} strokeWidth={13} strokeLinecap="round" />
      <circle cx={650} cy={1424} r={15} fill={COR.telha} />
  </>
);

// Rastreabilidade: etiqueta com QR de verdade
const MOD = 380 / qr.length;
const Etiqueta: Arte = ({ f }) => (
  <>
      <g transform={`translate(540 1010) scale(${salto(f, -10)})`}>
        {[[-80, 500, 140], [80, 500, 140], [-52, 560, 150], [52, 560, 150], [-26, 580, 150], [26, 580, 150]].map(([g, a, l], i) => (
          <Folha key={i} x={0} y={0} giro={g} alt={a} larg={l} onda={0.07} cor={i % 2 ? "folha" : "mata"} nervos={7} />
        ))}
      </g>
      <g transform={`translate(540 ${800 - (1 - salto(f, -6)) * 900}) rotate(${-5 + 3.2 * Math.sin(f / 15)} 0 -300)`}>
        <path d="M-240 -250L-160 -330H160L240 -250V310H-240Z" fill="#000" filter="url(#g-noite)" opacity={0.7} transform="translate(18 20)" />
        <Papel d="M-240 -250L-160 -330H160L240 -250V310H-240Z" cor="#fff3d6" relevo={0.45} fibra={0.14} />
        <path d="M0 -286C-70 -330 -96 -400 -40 -412C10 -420 40 -350 0 -286" stroke={COR.tronco} strokeWidth={9} fill="none" strokeLinecap="round" />
        <circle cy={-280} r={24} fill={COR.brasa} /><circle cy={-280} r={13} fill={COR.noite} />
        <g transform="translate(-190 -226)" shapeRendering="crispEdges">
          {qr.flatMap((l, y) => [...l].map((b, x) => (b === "1" ? <rect key={`${x}-${y}`} x={x * MOD} y={y * MOD} width={MOD + 0.3} height={MOD + 0.3} fill={COR.noite} /> : null)))}
        </g>
        <text x={-190} y={214} fontFamily={theme.font} fontWeight={800} fontSize={52} letterSpacing="-1.5" fill={COR.noite}>Couve</text>
        <text x={-190} y={266} fontFamily={theme.font} fontWeight={600} fontSize={36} fill={COR.tronco}>Colhida em 26/12/2026</text>
      </g>
  </>
);

// Lucro por canteiro: os canteiros são as barras
const Lucro: Arte = ({ f }) => (
  <>
      <g transform={`translate(0 ${(1 - salto(f, -14)) * 1000})`}>{[-20, 14, -4].map((g, i) => <Cenoura key={g} x={150 + i * 84} y={1530 + (i % 2) * 14} giro={g} k={0.62} />)}
      <Tabuas x={96} y={1560} w={280} /></g>
      <g transform={`translate(0 ${(1 - salto(f, 2)) * 1000})`}><Couve x={540} y={1370} k={0.72} />
      <Tabuas x={400} y={1350} w={280} /></g>
      <g transform={`translate(0 ${(1 - salto(f, 18)) * 1000})`}><Tomateiro x={776} y={1120} alt={330} /><Tomateiro x={914} y={1120} alt={360} frutos={3} />
      <Tabuas x={704} y={1100} w={280} /></g>
      {([[236, 1680, "R$ 180"], [540, 1470, "R$ 320"], [844, 1220, "R$ 610"]] as const).map(([x, y, v], i) => (
        <g key={v} opacity={rampa(f, 40 + i * 12, 46 + i * 12)}>
          <Rotulo x={x} y={y} w={220} texto={v} giro={i % 2 ? 2 : -3} size={46} />
          <text x={x} y={y + 112} textAnchor="middle" fontFamily={theme.font} fontWeight={800} fontSize={38} fill={COR.terra}>Canteiro {i + 1}</text>
        </g>
      ))}
  </>
);

// Sem internet: noite na roça
const SemSinal: Arte = ({ f }) => (
  <>
      {Array.from({ length: 34 }, (_, i) => ({ i, x: (i * 313) % 1080, y: 40 + ((i * 197) % 1050) })).filter((e) => e.y < 210 || e.x > 990 || e.y > 950).map(({ i }) => <circle key={i} cx={(i * 313) % 1080} cy={40 + ((i * 197) % 1050)} r={3 + (i % 3) * 1.6} fill={COR.creme} opacity={0.75} />)}
      <Forma d={oval(930, 742, 82)} cor="creme" escura="sol" clara="creme" />
      <path d={onda(1230, 46, 0.4)} fill={COR.azul} /><path d={onda(1230, 46, 0.4)} fill="url(#pe)" filter="url(#g-marinho)" />
      <path d={onda(1390, 54, 2.6)} fill={COR.mata} /><path d={onda(1390, 54, 2.6)} fill="url(#pe)" filter="url(#g-noite)" />
      {/* casa */}
      <Forma d="M110 1290H330V1450H110Z" cor="creme" escura="madeira" sombra="lado" />
      <Forma d="M80 1300L220 1190L360 1300Z" cor="telha" escura="vinho" clara="brasa" sombra="lado" />
      <Forma d="M150 1336H214V1396H150Z" cor="sol" escura="brasa" />
      <path d="M248 1340H300V1450H248Z" fill={COR.tronco} />
      <path d={onda(1580, 30, 4.4)} fill={COR.noite} />
      {Array.from({ length: 7 }, (_, i) => <Couve key={i} x={40 + i * 96} y={1700 + (i % 2) * 70} k={0.42} />)}
      {/* celular */}
      <g transform={`translate(748 ${1420 + (1 - salto(f, -8)) * 900}) rotate(${7 + 1.2 * Math.sin(f / 17)})`}>
        <path d="M-206 -330Q-206 -376 -160 -376H160Q206 -376 206 -330V420Q206 466 160 466H-160Q-206 466 -206 420Z" fill="#000" filter="url(#g-noite)" transform="translate(20 24)" />
        <Forma d="M-206 -330Q-206 -376 -160 -376H160Q206 -376 206 -330V420Q206 466 160 466H-160Q-206 466 -206 420Z" cor="marinho" escura="noite" sombra="lado" />
        <Papel d="M-180 -320Q-180 -350 -150 -350H150Q180 -350 180 -320V410Q180 440 150 440H-150Q-180 440 -180 410Z" cor="#fff6dd" relevo={0.35} />
        {/* antena cortada */}
        <g transform="translate(0 -200)" stroke={COR.telha} strokeWidth={20} fill="none" strokeLinecap="round">
          <path d="M-88 -30Q0 -106 88 -30M-52 14Q0 -30 52 14" /><circle cy={48} r={8} fill={COR.telha} />
          <path d="M-78 -84L78 62" stroke="#fff6dd" strokeWidth={42} /><path d="M-78 -84L78 62" />
        </g>
        <Forma d="M-150 -76H150V300H-150Z" cor="broto" escura="folha" sombra="pe" />
        <g transform={`translate(0 30) scale(${salto(f, 46)})`}><circle r={62} fill={COR.mata} /><path d="M-28 2L-6 24L32 -22" stroke={COR.creme} strokeWidth={15} fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>
        {["Guardado", "neste aparelho"].map((t, i) => <text key={t} y={168 + i * 52} textAnchor="middle" fontFamily={theme.font} fontWeight={800} fontSize={i ? 38 : 48} letterSpacing="-1" fill={COR.noite}>{t}</text>)}
      </g>
  </>
);

// Solo em corte
// Minhoca de verdade não serpenteia: segue a galeria e avança por peristaltismo. Uma onda corre da cabeça
// para a cauda; onde o corpo encurta ele engrossa e fica parado, onde estica ele afina e avança. Nunca volta.
const galeria = (x: number) => 1308 + 22 * Math.sin(x / 58) + 7 * Math.sin(x / 27 + 1);
const Minhoca: React.FC<{ f: number }> = ({ f }) => {
  const passo = 0.92; // px por quadro: em 10 s, a cabeça vai da borda até uns 100 px antes da beterraba
  const ciclo = 54; // quadros por onda
  const recuo = (passo * ciclo) / (2 * Math.PI); // com este valor, a parte apoiada fica exatamente parada
  const fase = (s: number) => (2 * Math.PI * f) / ciclo + 2 * Math.PI * 1.6 * s;
  const ponto = (s: number) => {
    const x = -122 + passo * f + 262 * s + recuo * Math.sin(fase(s));
    const incl = Math.atan2(galeria(x + 2) - galeria(x - 2), 4);
    const ponta = Math.min(1, Math.sqrt(s / 0.09)) * Math.min(1, Math.sqrt((1 - s) / 0.13));
    const cinta = 2.2 * Math.exp(-Math.pow((s - 0.72) / 0.055, 2));
    const r = (15 - 3.2 * Math.cos(fase(s)) + cinta) * ponta;
    return { x, y: galeria(x), nx: -Math.sin(incl), ny: Math.cos(incl), r };
  };
  const lado = (k: number) => Array.from({ length: 81 }, (_, i) => { const q = ponto(i / 80); return `${(q.x + k * q.r * q.nx).toFixed(1)} ${(q.y + k * q.r * q.ny).toFixed(1)}`; });
  const faixa = (de: number, ate: number) => `M${[...lado(de), ...lado(ate).reverse()].join("L")}Z`;
  const anel = (s: number) => { const q = ponto(s), r = q.r * 0.86; return `M${q.x - r * q.nx} ${q.y - r * q.ny}Q${q.x + 5} ${q.y} ${q.x + r * q.nx} ${q.y + r * q.ny}`; };
  const frente = ponto(1).x;
  const tunel = `M${Array.from({ length: 60 }, (_, i) => { const x = -60 + ((frente + 66) * i) / 59; return `${x.toFixed(1)} ${galeria(x).toFixed(1)}`; }).join("L")}`;
  return (
    <>
      <path d={tunel} stroke="#2a110a" strokeWidth={44} fill="none" strokeLinecap="round" opacity={0.75} />
      <path d={faixa(-1, 1)} fill={COR.rosa} />
      {/* sombra na barriga e luz no dorso acompanham o corpo, não a caixa do desenho */}
      <path d={faixa(0.1, 1)} opacity={0.22} filter="url(#g-vinho)" />
      <path d={faixa(0.5, 1)} opacity={0.4} filter="url(#g-vinho)" />
      <path d={faixa(-0.86, -0.3)} opacity={0.4} filter="url(#g-creme)" />
      <g stroke={COR.vinho} strokeWidth={2.4} fill="none" strokeLinecap="round" opacity={0.42}>
        {Array.from({ length: 23 }, (_, i) => 0.06 + i * 0.038).filter((s) => s < 0.65 || s > 0.79).map((s) => <path key={s} d={anel(s)} />)}
      </g>
    </>
  );
};
const Solo: Arte = ({ f }) => (
  <>
      <g transform={`rotate(${1.4 * Math.sin(f / 18)} 880 1200)`}><Tomateiro x={890} y={1200} alt={330} frutos={4} /></g>
      {([[1176, "terra", "noite"], [1390, "tronco", "terra"], [1640, "madeira", "tronco"]] as [number, Cor, Cor][]).map(([y, c, e], i) => (
        <g key={y}><path d={onda(y, 12 + i * 8, i * 2)} fill={COR[c]} /><path d={onda(y, 12 + i * 8, i * 2)} fill="url(#pe)" filter={`url(#g-${e})`} /><path d={onda(y, 12 + i * 8, i * 2)} filter="url(#amassado)" opacity={0.6} style={{ mixBlendMode: "multiply" }} /></g>
      ))}
      {/* capim */}
      {Array.from({ length: 30 }, (_, i) => <Folha key={i} x={i * 38 - 10} y={1192} giro={-24 + ((i * 29) % 48)} alt={50 + ((i * 17) % 34)} larg={9} nervos={0} cor={i % 2 ? "folha" : "mata"} />)}
      {/* raízes */}
      <g stroke={COR.creme} fill="none" strokeLinecap="round">
        <path d="M880 1196C880 1330 836 1440 858 1600" strokeWidth={17} />
        {["M850 1240C780 1290 740 1300 700 1390", "M852 1290C930 1330 950 1380 1000 1410", "M846 1380C790 1430 780 1470 730 1500", "M848 1450C900 1490 920 1540 960 1560", "M858 1590C850 1640 830 1660 820 1700"].map((d) => <path key={d} d={d} strokeWidth={9} />)}
      </g>
      {[[90, 1480, 46], [420, 1560, 34], [610, 1740, 62], [980, 1760, 52], [250, 1800, 40]].map(([x, y, r]) => <Forma key={x} d={oval(x, y, r * 1.25, r)} cor="palha" escura="tronco" clara="creme" />)}
      <Minhoca f={f} />
      <Beterraba x={560} y={1236} r={74} />
      <Rotulo x={212} y={1424} w={232} texto="pH 6,0" em={36} f={f} giro={-3} size={48} />
      <Rotulo x={330} y={1660} w={300} texto="Fósforo" em={48} f={f} giro={2} size={48} />
      <Rotulo x={700} y={1600} w={170} texto="V%" em={60} f={f} giro={-4} size={48} />
  </>
);

// Ajudantes: chapéus no cabide, botas na porta
const Chapeu: React.FC<{ x: number; y: number; fita: Cor; giro: number }> = ({ x, y, fita, giro }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`}>
    <path d={oval(0, 0, 148, 156)} fill="#000" filter="url(#g-vinho)" opacity={0.75} transform="translate(18 24)" />
    <Forma d={oval(0, 0, 148, 156)} cor="palha" escura="madeira" clara="creme" />
    <g stroke={COR.madeira} strokeWidth={3.5} fill="none" opacity={0.75}>
      {[134, 118, 102].map((r) => <path key={r} d={oval(0, 0, r, r * 1.05)} />)}
      {Array.from({ length: 36 }, (_, i) => <path key={i} d="M0 -90V-150" transform={`rotate(${i * 10})`} />)}
    </g>
    <Forma d={oval(0, 0, 88, 94)} cor={fita} escura="noite" sombra="lado" />
    <Forma d={oval(-3, -6, 71, 76)} cor="palha" escura="madeira" clara="creme" />
    <path d="M-30 -30Q0 -4 26 -36" stroke={COR.tronco} strokeWidth={8} fill="none" strokeLinecap="round" opacity={0.8} />
  </g>
);
const Bota: React.FC<{ x: number; y: number; k?: number; cor: Cor; escura: Cor }> = ({ x, y, k = 1, cor, escura }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`}>
    <Forma d="M-58 -300H46V-96C62 -70 130 -66 140 -22V0H-62Z" cor={cor} escura={escura} clara="creme" sombra="lado" />
    <path d="M-64 -4H144V18H-64Z" fill={COR.terra} /><path d="M-62 -300H50V-268H-62Z" fill={COR.terra} opacity={0.55} />
  </g>
);
const Ajudantes: Arte = ({ f }) => (
  <>
      <Forma d="M60 404H1020V460H60Z" cor="madeira" escura="tronco" clara="sol" sombra="pe" luz="topo" />
      {([[222, "beterraba", -5], [540, "azul", 4], [858, "folha", -3]] as [number, Cor, number][]).map(([x, c, g], i) => (
        <g key={x}><g transform={`translate(0 ${(salto(f, -14 + i * 12) - 1) * 900}) rotate(${2.6 * Math.sin(f / 13 + i)} ${x} 432)`}><Chapeu x={x} y={606} fita={c} giro={g} /></g><circle cx={x} cy={432} r={17} fill={COR.terra} /></g>
      ))}
      <path d="M0 1800H1080V1920H0Z" fill={COR.terra} />
      <path d="M0 1800H1080V1920H0Z" fill="url(#topo)" filter="url(#g-tronco)" />
      <Bota x={160} y={1806} cor="noite" escura="marinho" /><Bota x={258} y={1826} cor="mata" escura="noite" />
      <Bota x={500} y={1806} k={0.82} cor="sol" escura="brasa" /><Bota x={584} y={1826} k={0.82} cor="sol" escura="brasa" />
      <Bota x={800} y={1806} k={0.94} cor="azul" escura="marinho" /><Bota x={894} y={1826} k={0.94} cor="azul" escura="marinho" />
  </>
);

// Mapa dos talhões: o lápis risca o contorno
const Mapa: Arte = ({ f }) => {
  const campos: [string, Cor, Cor, number][] = [
    ["M0 0H330L300 250L0 300Z", "folha", "mata", 10], ["M330 0H640L600 210L300 250Z", "sol", "brasa", 78], ["M640 0H920V240L600 210Z", "mata", "noite", 40],
    ["M0 300L300 250L330 560L0 600Z", "palha", "madeira", 95], ["M300 250L600 210L680 520L330 560Z", "broto", "folha", 20], ["M600 210L920 240V500L680 520Z", "madeira", "tronco", 0],
    ["M0 600L330 560L300 860H0Z", "mata", "noite", 60], ["M330 560L680 520L700 860H300Z", "madeira", "tronco", 14], ["M680 520L920 500V860H700Z", "folha", "mata", 100],
  ];
  const alvo = [[300, 250], [600, 210], [680, 520], [330, 560]];
  // o contorno cresce de um ponto ao outro, com o lápis na ponta
  const volta = [...alvo, alvo[0]];
  const passo = Math.min(4, Math.max(0, f / 16));
  const n = Math.min(3, Math.floor(passo));
  const ponta = [0, 1].map((k) => interpolate(passo - n, [0, 1], [volta[n][k], volta[n + 1][k]], { extrapolateRight: "clamp" }));
  const riscado = [...volta.slice(0, n + 1), ponta];
  const larga = rampa(f, 66, 80); // terminou: o lápis sai de cima do nome
  return (
    <>
        <g transform="translate(80 965) rotate(-3)">
          <path d="M-20 -14L300 -40L610 -10L940 -36V876L610 900L300 872L-20 896Z" fill="#000" filter="url(#g-marinho)" transform="translate(22 28)" />
          <path d="M-20 -14L300 -40L610 -10L940 -36V876L610 900L300 872L-20 896Z" fill="#fff6dd" />
          <svg x={0} y={0} width={920} height={860} viewBox="0 0 920 860">
            {campos.map(([d, c, e, g], i) => (
              <g key={d}>
                <defs><clipPath id={`campo-${i}`}><path d={d} /></clipPath></defs>
                <Forma d={d} cor={c} escura={e} sombra={i % 2 ? "lado" : "sombra"} />
                <g clipPath={`url(#campo-${i})`} stroke={COR[e]} strokeWidth={5} opacity={0.42}>
                  {Array.from({ length: 60 }, (_, k) => <path key={k} d={`M-900 ${-900 + k * 32}H1900`} transform={`rotate(${g} 460 430)`} />)}
                </g>
              </g>
            ))}
            <path d="M770 -10C700 160 880 300 790 480S880 760 800 880" stroke={COR.azul} strokeWidth={48} fill="none" /><path d="M766 -10C696 160 876 300 786 480S876 760 796 880" stroke={COR.ceu} strokeWidth={26} fill="none" />
            <path d="M-10 602L330 562L302 870" stroke={COR.creme} strokeWidth={15} fill="none" />
          </svg>
          {/* dobras */}
          <path d="M-20 -14L300 -40V872L-20 896Z" fill="url(#lado)" filter="url(#g-noite)" opacity={0.4} />
          <path d="M610 -10L940 -36V876L610 900Z" fill="url(#lado)" filter="url(#g-noite)" opacity={0.4} />
          <path d="M-20 -14L300 -40L610 -10L940 -36V876L610 900L300 872L-20 896Z" filter="url(#amassado)" opacity={0.6} style={{ mixBlendMode: "multiply" }} />
          <path d={`M${alvo.map((p) => p.join(" ")).join("L")}Z`} fill={COR.creme} fillOpacity={0.24 * rampa(f, 62, 72)} />
          <path d={`M${riscado.map((p) => p.join(" ")).join("L")}`} fill="none" stroke="#fff" strokeWidth={12} strokeDasharray="30 20" strokeLinejoin="round" />
          {alvo.map(([x, y], i) => <g key={x} opacity={f >= i * 16 ? 1 : 0}><circle cx={x} cy={y} r={24} fill="#fff" /><circle cx={x} cy={y} r={14} fill={COR.brasa} /></g>)}
          <Rotulo x={478} y={360} w={250} texto="Talhão 3" size={50} em={66} f={f} /><Rotulo x={478} y={442} w={180} texto="1,2 ha" size={42} em={76} f={f} />
        </g>
        <g transform={`translate(${ponta[0] - 330 + 160 * larga} ${ponta[1] - 560 - 60 * larga})`}><Lapis x={734} y={1072} giro={36} /></g>
    </>
  );
};

// Chuva: a marca dentro da nuvem
const NUVEM = "M150 430C40 430 30 290 140 276C130 150 300 110 366 190C430 70 660 70 716 180C800 110 940 160 934 280C1050 290 1040 430 930 430Z";
const Chuva: Arte = ({ f }) => (
  <>
      {Array.from({ length: 84 }, (_, i) => {
        const y = 440 + ((i * 131 + f * (24 + (i % 4) * 3)) % 1330);
        const x = ((i * 173) % 1200) - (y - 440) * 0.1;
        const atras = y > 520 && y < 1000 && x < 990; // fraca atrás do texto
        return <path key={i} d={`M${x} ${y}l-14 ${54 + (i % 3) * 16}`} stroke={i % 4 ? COR.azul : COR.creme} strokeWidth={8} strokeLinecap="round" opacity={atras ? 0.16 : 0.85} />;
      })}
      <path d={NUVEM} fill="#000" filter="url(#g-marinho)" opacity={0.55} transform="translate(16 26)" />
      <Papel d={NUVEM} cor="#fff6dd" relevo={0.55} />
      <path d={NUVEM} fill="url(#pe)" filter="url(#g-ceu)" opacity={0.8} />
      <path d={onda(1730, 14, 2)} fill={COR.terra} /><path d={onda(1730, 14, 2)} fill="url(#topo)" filter="url(#g-madeira)" />
      <Couve x={330} y={1764} k={0.95} /><Couve x={760} y={1764} k={0.95} /><Couve x={550} y={1790} k={1.1} />
      <g transform={`translate(0 ${(1 - salto(f, 4)) * 700 + 7 * Math.sin(f / 13)})`}>
      <path d="M600 1090V1600Q600 1664 654 1660" stroke={COR.tronco} strokeWidth={20} fill="none" strokeLinecap="round" />
      <Forma d="M150 1380C170 1010 1030 1010 1050 1380C1000 1330 940 1330 900 1380C850 1326 770 1326 720 1380C670 1326 530 1326 480 1380C430 1326 350 1326 300 1380C260 1330 200 1330 150 1380Z" cor="telha" escura="vinho" clara="brasa" />
      <path d="M600 1104C520 1150 480 1260 480 1376M600 1104C680 1150 720 1260 720 1376M600 1104C420 1130 320 1240 300 1376M600 1104C780 1130 880 1240 900 1376" stroke={COR.vinho} strokeWidth={6} fill="none" opacity={0.7} />
      <path d="M600 1110V1070" stroke={COR.tronco} strokeWidth={20} strokeLinecap="round" /></g>
  </>
);

// Plano de manejo: cinco degraus, da semente ao fruto
const Plano: Arte = ({ f }) => (
  <>
      {Array.from({ length: 5 }, (_, i) => {
        const x = i * 216;
        const y = 1660 - i * 84;
        const d = `M${x} ${y}H${x + 216}V1920H${x}Z`;
        return (
          <g key={i}>
            <g transform={`translate(${x + 108} ${y + 6}) scale(${salto(f, i * 14 - 8)}) rotate(${1.5 * Math.sin(f / 15 + i)}) translate(${-x - 108} ${-y - 6})`}>
            {i === 0 && <Forma d={oval(x + 122, y - 20, 30, 40)} cor="palha" escura="tronco" clara="creme" />}
            {i === 1 && <Broto x={x + 108} y={y + 6} k={0.85} />}
            {i === 2 && <><Broto x={x + 108} y={y - 80} k={1.05} /><path d={`M${x + 108} ${y + 6}V${y - 90}`} stroke={COR.broto} strokeWidth={14} /><Folha x={x + 108} y={y - 40} giro={-72} alt={110} larg={34} nervos={3} /><Folha x={x + 108} y={y - 40} giro={70} alt={110} larg={34} nervos={3} /></>}
            {i === 3 && <Tomateiro x={x + 104} y={y + 6} alt={330} frutos={0} />}
            {i === 4 && <Tomateiro x={x + 92} y={y + 6} alt={440} frutos={5} />}
            </g>
            <Forma d={d} cor="tronco" escura="terra" sombra="pe" />
            <path d={d} filter="url(#amassado)" opacity={0.6} style={{ mixBlendMode: "multiply" }} />
            <path d={`M${x} ${y}H${x + 216}V${y + 26}Q${x + 160} ${y + 42} ${x + 108} ${y + 26}T${x} ${y + 30}Z`} fill={COR.terra} />
            <text x={x + 108} y={y + 156} textAnchor="middle" fontFamily={theme.font} fontWeight={800} fontSize={108} letterSpacing="-3" fill={COR.sol}>{i + 1}</text>
          </g>
        );
      })}
  </>
);

// Aves: galinha no ninho
const Pena: React.FC<{ x: number; y: number; giro: number; alt: number; larg: number; cor: Cor; escura: Cor }> = (p) => (
  <g transform={`translate(${p.x} ${p.y}) rotate(${p.giro})`}><Forma d={contorno(p.alt, p.larg)} cor={p.cor} escura={p.escura} clara="palha" sombra="lado" /></g>
);
type Plumagem = { corpo: Cor; sombra: Cor; luz: Cor; rabo: Cor };
const RUIVA: Plumagem = { corpo: "telha", sombra: "vinho", luz: "brasa", rabo: "vinho" };
const Galinha: React.FC<{ f: number; c?: Plumagem }> = ({ f, c = RUIVA }) => (
  <g transform={`translate(0 ${5 * Math.sin(f / 14)})`}>
      {/* cauda */}
      {[-74, -60, -46, -32, -18].map((g, i) => <Pena key={g} x={300} y={1460} giro={g} alt={330 - Math.abs(i - 2) * 24} larg={52} cor={i % 2 ? c.rabo : "noite"} escura={i % 2 ? "noite" : "marinho"} />)}
      {/* corpo e pescoço */}
      <Forma d="M210 1400C300 1500 480 1440 580 1300C640 1210 650 1110 700 1050C750 990 850 1000 872 1080C890 1150 870 1230 890 1330C920 1500 850 1720 600 1740C360 1756 200 1620 210 1400Z" cor={c.corpo} escura={c.sombra} clara={c.luz} />
      {/* penas do pescoço */}
      {Array.from({ length: 13 }, (_, i) => <Pena key={i} x={676 + (i % 5) * 44} y={1150 + Math.floor(i / 5) * 62} giro={186 - (i % 5) * 6} alt={112} larg={26} cor={c.luz} escura={c.corpo} />)}
      {/* asa */}
      {[0, 1, 2, 3].map((i) => <Pena key={i} x={690 - i * 22} y={1450 + i * 40} giro={-104 + i * 5} alt={390 - i * 46} larg={62} cor={i % 2 ? c.luz : c.corpo} escura={c.sombra} />)}
      <Forma d={oval(660, 1480, 96, 106)} cor={c.corpo} escura={c.sombra} clara={c.luz} />
      <g transform={`rotate(${3.5 * Math.sin(f / 11)} 760 1130)`}>
      {/* cabeça */}
      <Forma d="M716 1010C690 960 716 920 748 948C750 896 800 890 808 938C842 904 882 938 856 1000Z" cor="beterraba" escura="vinho" clara="brasa" />
      <Forma d={oval(792, 1056, 92, 88)} cor={c.corpo} escura={c.sombra} clara={c.luz} />
      <Forma d="M868 1030L962 1066L870 1096Z" cor="sol" escura="brasa" sombra="pe" />
      <Forma d="M850 1096C890 1100 896 1172 862 1180C830 1172 832 1110 850 1096Z" cor="beterraba" escura="vinho" clara="brasa" />
      <circle cx={818} cy={1040} r={17} fill={COR.creme} /><circle cx={822} cy={1040} r={10} fill={COR.noite} />
      </g>
  </g>
);
const Aves: Arte = ({ f }) => (
  <>
      <path d={onda(1740, 12, 3)} fill={COR.mata} /><path d={onda(1740, 12, 3)} fill="url(#pe)" filter="url(#g-noite)" />
      <Galinha f={f} />
      {/* ninho e ovos */}
      {[[250, -12], [390, 6], [800, 10]].map(([x, g]) => <g key={x} transform={`translate(${x} 1700) rotate(${g}) scale(${salto(f, 30 + x / 14)})`}><Forma d="M0 -96C52 -96 76 -20 66 26C54 76 -54 76 -66 26C-76 -20 -52 -96 0 -96Z" cor="creme" escura="madeira" clara="creme" /></g>)}
      <Forma d="M110 1720C300 1790 800 1790 970 1720C960 1860 860 1920 540 1920S130 1860 110 1720Z" cor="palha" escura="tronco" clara="creme" sombra="pe" />
      {Array.from({ length: 70 }, (_, i) => {
        const x = 120 + ((i * 131) % 830);
        const y = 1752 + ((i * 53) % 130);
        return <path key={i} d={`M${x} ${y}q${30 + (i % 4) * 14} ${-26 + (i % 5) * 12} ${84 + (i % 3) * 26} ${-12 + (i % 7) * 5}`} stroke={[COR.tronco, COR.creme, COR.madeira][i % 3]} strokeWidth={6} fill="none" strokeLinecap="round" />;
      })}
  </>
);

// Bandeja de ovos vista de cima
const Ovo: React.FC<{ x: number; y: number; k?: number; giro?: number; cor?: Cor; escura?: Cor }> = ({ x, y, k = 1, giro = 0, cor = "creme", escura = "madeira" }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro}) scale(${k})`}>
    <Forma d="M0 -70C40 -70 58 -14 50 20C42 58 -42 58 -50 20C-58 -14 -40 -70 0 -70Z" cor={cor} escura={escura} clara="creme" />
  </g>
);
const Bandeja: Arte = ({ f }) => (
  <g transform="translate(540 1440) rotate(-6)">
    <path d="M-470 -400H470V400H-470Z" fill="#000" filter="url(#g-marinho)" opacity={0.7} transform="translate(22 28)" />
    <Papel d="M-440 -410H440Q470 -410 470 -380V380Q470 410 440 410H-440Q-470 410 -470 380V-380Q-470 -410 -440 -410Z" cor="#b98a5e" relevo={0.7} />
    {Array.from({ length: 30 }, (_, i) => {
      const x = -375 + (i % 6) * 150;
      const y = -308 + Math.floor(i / 6) * 154;
      return (
        <g key={i}>
          <Forma d={oval(x, y, 64)} cor="tronco" escura="terra" />
          {i < 28 && <g transform={`translate(${x} ${y}) scale(${salto(f, -16 + i * 2.6, 12)})`}><Ovo x={0} y={0} giro={((i * 37) % 50) - 25} cor={i % 5 === 2 ? "rosa" : i % 3 === 1 ? "palha" : "creme"} escura={i % 5 === 2 ? "telha" : "madeira"} /></g>}
        </g>
      );
    })}
  </g>
);

// Faixa inspirada na capulana, moldura das versões de Moçambique
const Capulana: React.FC<{ y: number; cores: [Cor, Cor, Cor] }> = ({ y, cores: [a, b, c] }) => (
  <g transform={`translate(0 ${y})`}>
    <path d="M0 0H1080V150H0Z" fill={COR[a]} />
    {Array.from({ length: 8 }, (_, i) => (
      <g key={i} transform={`translate(${i * 154} 75)`}>
        <path d="M0 -62L62 0L0 62L-62 0Z" fill={COR[b]} stroke={COR.noite} strokeWidth={6} />
        <circle r={31} fill={COR[c]} stroke={COR.noite} strokeWidth={6} /><circle r={11} fill={COR.noite} />
        {[-34, 34].map((k) => <path key={k} d={`M77 ${k - 17}L94 ${k}L77 ${k + 17}L60 ${k}Z`} fill={COR[c]} />)}
      </g>
    ))}
    <path d="M0 0H1080V150H0Z" fill="url(#pe)" filter="url(#g-noite)" opacity={0.45} />
    <path d="M0 3H1080M0 147H1080" stroke={COR.noite} strokeWidth={9} />
  </g>
);

// Cesto de palha com ovos
const Cesto: Arte = ({ f }) => (
  <>
    <Capulana y={0} cores={["sol", "telha", "creme"]} />
    <path d="M250 1380C250 960 830 960 830 1380" stroke={COR.tronco} strokeWidth={44} fill="none" /><path d="M250 1380C250 960 830 960 830 1380" stroke={COR.madeira} strokeWidth={26} strokeDasharray="30 12" fill="none" />
    {[[250, 1392, -20], [370, 1350, 12], [490, 1330, -8], [610, 1336, 16], [730, 1352, -12], [840, 1396, 22], [310, 1424, 6], [430, 1408, -14], [550, 1400, 10], [670, 1410, -6], [780, 1430, 14]].map(([x, y, g], i) => (
      <g key={x} transform={`translate(${x} ${y - (1 - salto(f, -14 + i * 5)) * 700}) `} opacity={f >= -14 + i * 5 ? 1 : 0}><Ovo x={0} y={0} giro={g} k={1.25} cor={i % 3 === 1 ? "palha" : i % 4 === 2 ? "rosa" : "creme"} escura={i % 4 === 2 ? "telha" : "madeira"} /></g>
    ))}
    <Forma d="M150 1430H930C940 1600 880 1740 790 1790H290C200 1740 140 1600 150 1430Z" cor="palha" escura="tronco" clara="creme" />
    {Array.from({ length: 6 }, (_, l) => Array.from({ length: 13 }, (_, i) => {
      const y = 1458 + l * 56;
      const aperto = 1 - Math.pow(l / 7, 2) * 0.36;
      return <path key={`${l}-${i}`} d={`M${540 + (-372 + i * 62 - 24) * aperto} ${y + (l + i) % 2 * 10}q${24 * aperto} ${(l + i) % 2 ? -22 : 22} ${50 * aperto} 0`} stroke={(l + i) % 2 ? COR.tronco : COR[l % 3 === 1 ? "telha" : "madeira"]} strokeWidth={17} fill="none" strokeLinecap="round" />;
    }))}
    <Forma d="M124 1410Q540 1470 956 1410V1462Q540 1522 124 1462Z" cor="madeira" escura="tronco" clara="sol" sombra="pe" luz="topo" />
    <Capulana y={1770} cores={["sol", "telha", "creme"]} />
  </>
);

// Pintinhos
const Pintinho: React.FC<{ x: number; y: number; k?: number; vira?: boolean; pulo?: number }> = ({ x, y, k = 1, vira, pulo = 0 }) => (
  <g transform={`translate(${x} ${y - pulo}) scale(${vira ? -k : k} ${k})`}>
    <path d="M-20 96V150M-20 150L-46 160M-20 150L4 162M34 94V150M34 150L10 160M34 150L58 162" stroke={COR.brasa} strokeWidth={10} strokeLinecap="round" fill="none" />
    <Forma d="M-150 -20C-120 20 -96 -34 -40 -50C30 -66 120 -40 116 30C112 100 30 124 -34 108C-104 92 -140 40 -150 -20Z" cor="sol" escura="brasa" clara="creme" />
    <Forma d={oval(70, -84, 74)} cor="sol" escura="brasa" clara="creme" />
    <Forma d="M-72 10C-40 -20 30 -14 40 24C20 70 -50 72 -72 10Z" cor="palha" escura="brasa" clara="creme" sombra="pe" />
    <Forma d="M136 -100L184 -78L134 -58Z" cor="brasa" escura="telha" sombra="pe" />
    <circle cx={92} cy={-96} r={11} fill={COR.noite} /><circle cx={96} cy={-100} r={4} fill="#fff" />
    <path d="M56 -154Q50 -184 30 -186M66 -156Q70 -186 88 -188" stroke={COR.brasa} strokeWidth={7} fill="none" strokeLinecap="round" />
  </g>
);
const pulinho = (f: number, fase: number) => 34 * Math.max(0, Math.sin(f / 5 + fase)) * (f % 60 < 32 ? 1 : 0);
const Pintinhos: Arte = ({ f }) => (
  <>
    <path d={onda(1640, 16, 1)} fill={COR.madeira} /><path d={onda(1640, 16, 1)} fill="url(#pe)" filter="url(#g-tronco)" />
    {Array.from({ length: 60 }, (_, i) => <path key={i} d={`M${(i * 131) % 1080} ${1670 + ((i * 53) % 230)}q40 ${-20 + (i % 5) * 10} 90 -6`} stroke={[COR.palha, COR.tronco, COR.creme][i % 3]} strokeWidth={6} fill="none" strokeLinecap="round" />)}
    {/* casca aberta */}
    <Forma d="M640 1560L690 1600L736 1552L786 1604L836 1550L884 1596L930 1556C950 1690 880 1760 786 1760S620 1690 640 1560Z" cor="creme" escura="madeira" clara="creme" />
    <Pintinho x={250} y={1500 + (1 - salto(f, -12)) * 700} k={1.25} pulo={pulinho(f, 0)} />
    <Pintinho x={474} y={1716 + (1 - salto(f, 2)) * 700} k={0.88} pulo={pulinho(f, 2)} />
    <g transform={`translate(0 ${(1 - salto(f, 16)) * 260})`}><Forma d="M700 1560C690 1430 730 1350 800 1350S900 1430 880 1560Q790 1600 700 1560Z" cor="sol" escura="brasa" clara="creme" /><circle cx={820} cy={1420} r={12} fill={COR.noite} /><Forma d="M862 1420L914 1446L858 1464Z" cor="brasa" escura="telha" sombra="pe" /><path d="M700 1400L742 1362L776 1384L806 1330L842 1376L876 1366L886 1410C850 1330 740 1330 700 1400Z" fill={COR.creme} stroke={COR.madeira} strokeWidth={4} /></g>
    <Forma d="M640 1560L690 1600L736 1552L786 1604L836 1550L884 1596L930 1556C950 1690 880 1760 786 1760S620 1690 640 1560Z" cor="creme" escura="madeira" clara="creme" />
  </>
);
const Pintos: Arte = ({ f }) => (
  <>
    <Capulana y={0} cores={["telha", "sol", "folha"]} />
    <path d={onda(1380, 14, 2)} fill={COR.tronco} /><path d={onda(1380, 14, 2)} fill="url(#pe)" filter="url(#g-terra)" />
    {[[200, 1290, 0.86, 0], [540, 1270, 0.9, 0], [880, 1300, 0.86, 1], [330, 1560, 1.15, 0], [760, 1570, 1.15, 1]].map(([x, y, k, v], i) => <Pintinho key={x} x={x + (1 - salto(f, -14 + i * 9)) * (v ? 900 : -900)} y={y} k={k} vira={!!v} pulo={pulinho(f, i * 1.7)} />)}
    <Capulana y={1770} cores={["telha", "sol", "folha"]} />
  </>
);

// Vacina: conta-gotas no olho da galinha
const ContaGotas: React.FC<{ f: number }> = ({ f }) => {
  const gota = (f % 40) / 40;
  return (
    <>
      <path d="M0 -20C13 -2 15 8 0 15C-15 8 -13 -2 0 -20Z" fill={COR.azul} transform={`translate(804 ${1204 + gota * gota * 62}) scale(1.4)`} opacity={gota < 0.95 ? 1 : 0} />
      <g transform={`translate(806 1180) rotate(${25 + 1.5 * Math.sin(f / 12)}) scale(.9) translate(0 ${(salto(f, 4) - 1) * 700})`}>
        <Forma d="M-9 0L-26 -70V-250H26V-70L9 0Z" cor="ceu" escura="azul" clara="creme" sombra="lado" />
        <path d="M-19 -72V-160H19V-72L7 -6H-7Z" fill={COR.azul} opacity={0.75} />
        <Forma d="M-42 -250H42V-286H-42Z" cor="creme" escura="madeira" sombra="lado" />
        <Forma d="M-34 -286C-60 -350 -50 -440 0 -444C50 -440 60 -350 34 -286Z" cor="telha" escura="vinho" clara="brasa" />
      </g>
    </>
  );
};
const Frasco: React.FC<{ x: number; y: number; nome: string }> = ({ x, y, nome }) => (
  <g transform={`translate(${x} ${y})`}>
    <Forma d="M-96 -150Q-96 -190 -52 -196V-232H52V-196Q96 -190 96 -150V110H-96Z" cor="ceu" escura="azul" clara="creme" sombra="lado" />
    <Forma d="M-62 -290H62V-228H-62Z" cor="beterraba" escura="vinho" clara="brasa" sombra="lado" />
    <Papel d="M-96 -120H96V60H-96Z" cor="#fff6dd" relevo={0.35} fibra={0.14} />
    <text textAnchor="middle" y={-44} fontFamily={theme.font} fontWeight={600} fontSize={30} fill={COR.tronco}>vacina</text>
    <text textAnchor="middle" y={4} fontFamily={theme.font} fontWeight={800} fontSize={36} letterSpacing="-1.5" fill={COR.noite}>{nome}</text>
  </g>
);
const LANDIM: Plumagem = { corpo: "tronco", sombra: "noite", luz: "palha", rabo: "terra" };
const Vacina: Arte = ({ f }) => (
  <>
    <g transform="translate(-76 220)"><Galinha f={f} /></g>
    <ContaGotas f={f} />
    <g transform={`translate(0 ${(1 - salto(f, 10)) * 500})`}><Frasco x={176} y={1790} nome="Newcastle" /></g>
  </>
);
const VacinaMz: Arte = ({ f }) => (
  <>
    <Capulana y={0} cores={["azul", "sol", "brasa"]} />
    <g transform="translate(-76 220)"><Galinha f={f} c={LANDIM} /></g>
    <ContaGotas f={f} />
    <g transform={`translate(0 ${(1 - salto(f, 10)) * 500})`}><Frasco x={176} y={1690} nome="Newcastle" /></g>
    <Capulana y={1770} cores={["azul", "sol", "brasa"]} />
  </>
);

// Peso: frango na balança, com o ponteiro parando em 2,3 kg
const BRANCA: Plumagem = { corpo: "creme", sombra: "madeira", luz: "creme", rabo: "madeira" };
const Balanca: React.FC<{ f: number; c: Plumagem; cor: Cor; escura: Cor }> = ({ f, c, cor, escura }) => {
  const kg = 2.3 * rampa(f, 14, 40, Easing.out(Easing.back(2.2))) + (f > 40 ? 0.02 * Math.sin(f / 9) : 0);
  const desce = (1 - salto(f, -8)) * -700;
  return (
    <>
      <g transform={`translate(196 ${572 + desce}) scale(.6)`}><Galinha f={f} c={c} /></g>
      <path d="M470 1590H610V1680H470Z" fill={COR[escura]} />
      <Forma d="M130 1560H950L910 1626H170Z" cor="ceu" escura="azul" clara="creme" sombra="lado" />
      <Forma d="M300 1660H780L850 1920H230Z" cor={cor} escura={escura} clara="creme" sombra="lado" />
      <Papel d={oval(540, 1786, 122)} cor="#fff6dd" relevo={0.3} fibra={0.14} />
      <path d={oval(540, 1786, 122)} fill="none" stroke={COR.noite} strokeWidth={10} />
      {Array.from({ length: 21 }, (_, i) => <path key={i} d={`M0 -108V${i % 4 ? -96 : -86}`} transform={`translate(540 1786) rotate(${-140 + i * 14})`} stroke={COR.noite} strokeWidth={i % 4 ? 4 : 7} strokeLinecap="round" />)}
      <path d="M0 18L-8 0L0 -88L8 0Z" fill={COR.telha} transform={`translate(540 1786) rotate(${-140 + (kg / 5) * 280})`} /><circle cx={540} cy={1786} r={13} fill={COR.noite} />
      <Rotulo x={846} y={1480} w={236} texto="2,3 kg" giro={-5} size={62} em={44} f={f} />
    </>
  );
};
const Peso: Arte = ({ f }) => <Balanca f={f} c={BRANCA} cor="beterraba" escura="vinho" />;
const PesoMz: Arte = ({ f }) => (
  <>
    <Capulana y={0} cores={["folha", "sol", "telha"]} />
    <g transform="translate(0 -150)"><Balanca f={f} c={BRANCA} cor="mata" escura="noite" /></g>
    <Capulana y={1770} cores={["folha", "sol", "telha"]} />
  </>
);

// Abate: o engradado cheio, com a ficha do lote. Só as aves vivas, sem cena de abate.
const Engradado: React.FC<{ f: number; aves: Plumagem[]; base: number }> = ({ f, aves, base }) => (
  <g transform={`translate(0 ${base})`}>
    <path d="M110 -420H970V0H110Z" fill={COR.terra} />
    <defs><clipPath id="engradado"><path d="M110 -1400H970V-10H110Z" /></clipPath></defs>
    <g clipPath="url(#engradado)">{aves.map((c, i) => <g key={i} transform={`translate(${-153 + i * 262} ${-1190 + (i % 2) * 40 + (1 - salto(f, -14 + i * 12)) * 420}) scale(.56)`}><Galinha f={f + i * 23} c={c} /></g>)}</g>
    {[-420, -280, -140].map((y) => <g key={y}><Forma d={`M84 ${y}H996V${y + 92}H84Z`} cor="madeira" escura="tronco" clara="sol" sombra="pe" luz="topo" /><path d={`M120 ${y + 40}q240 14 460 0t360 6`} stroke={COR.tronco} strokeWidth={4} fill="none" opacity={0.5} /></g>)}
    {[100, 504, 908].map((x) => <g key={x}><Forma d={`M${x} -446H${x + 72}V0H${x}Z`} cor="madeira" escura="tronco" sombra="lado" />{[-374, -234, -94].map((y) => <circle key={y} cx={x + 36} cy={y} r={9} fill={COR.tronco} />)}</g>)}
    <Rotulo x={336} y={-214} w={270} texto="30 aves" giro={-4} size={58} em={40} f={f} />
    <Rotulo x={740} y={-190} w={250} texto="2,5 kg" giro={3} size={58} em={52} f={f} />
  </g>
);
const Abate: Arte = ({ f }) => (
  <>
    <path d={onda(1760, 12, 2)} fill={COR.terra} /><path d={onda(1760, 12, 2)} fill="url(#topo)" filter="url(#g-tronco)" />
    <Engradado f={f} aves={[BRANCA, BRANCA, BRANCA]} base={1810} />
  </>
);
const AbateMz: Arte = ({ f }) => (
  <>
    <Capulana y={0} cores={["sol", "azul", "telha"]} />
    <Engradado f={f} aves={[LANDIM, BRANCA, RUIVA]} base={1772} />
    <Capulana y={1770} cores={["sol", "azul", "telha"]} />
  </>
);

// Compostagem: pilha quente em camadas com termômetro ao fundo e, na base fria e úmida em primeiro plano,
// um tatuzinho-de-jardim em destaque andando com onda metácrona real (7 pares de pernas).
// Cada perna apoiada fica travada no mesmo ponto do chão enquanto o corpo desliza por cima;
// depois levanta em arco e avança em onda da cauda para a cabeça. Nada escorrega nem volta.
const topoPilha = (x: number) => 1140 + 360 * Math.pow((x - 560) / 680, 2) + 8 * Math.sin(x / 74);
const arcoPilha = (desl: number, base = 1640) =>
  `M-40 ${base}L${Array.from({ length: 60 }, (_, i) => {
    const x = -40 + (1160 * i) / 59;
    return `${x.toFixed(1)} ${(topoPilha(x) + desl).toFixed(1)}`;
  }).join("L")}L1120 ${base}Z`;

const chaoFrio = (x: number) => 1552 - 20 * Math.sin((x - 100) / 310) + 6 * Math.cos(x / 115);
const faixaChao = (desl = 0, ondaExtra = 0, base = 1920) =>
  `M-40 ${base}L${Array.from({ length: 60 }, (_, i) => {
    const x = -40 + (1160 * i) / 59;
    const varY = ondaExtra * Math.sin(x / 145 + 0.8) + (ondaExtra * 0.45) * Math.cos(x / 68);
    return `${x.toFixed(1)} ${(chaoFrio(x) + desl + varY).toFixed(1)}`;
  }).join("L")}L1120 ${base}Z`;

// Perfil liso e abaulado da carapaça do tatuzinho (sem serrilhado no dorso)
const dorsoTatu = (x: number) => -118 * Math.sqrt(Math.max(0.03, 1 - Math.pow((x + 6) / 172, 2)));
// 7 pereonitos sobrepostos da cauda para a cabeça, em destaque
const PLACAS_TATU = [
  { xA: -132, xB: -90, legX: -108 },
  { xA: -98, xB: -56, legX: -74 },
  { xA: -64, xB: -20, legX: -39 },
  { xA: -28, xB: 16, legX: -4 },
  { xA: 8, xB: 52, legX: 31 },
  { xA: 44, xB: 86, legX: 65 },
  { xA: 78, xB: 118, legX: 98 },
];

const Tatuzinho: React.FC<{ f: number }> = ({ f }) => {
  const x0 = 248;
  const vel = 1.4; // px/quadro: atravessa a base fria até encostar perto do broto à direita
  const ciclo = 28; // quadros por passo completo de cada perna
  const passo = vel * ciclo;
  const apoio = 0.58; // 58% do ciclo apoiado no solo, 42% no ar
  const bx = x0 + vel * f;
  const byChao = chaoFrio(bx);
  const decl = (chaoFrio(bx + 3) - chaoFrio(bx - 3)) / 6;
  const ang = Math.atan(decl);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  // normal apontando para cima da superfície do chão frio
  const nx = sin;
  const ny = -cos;
  // corpo suspenso com folga clara para ler as 7 fileiras de pernas em onda
  const altCorpo = 50;
  const cx = bx + nx * altCorpo;
  const cy = byChao + ny * altCorpo;

  const perna = (i: number, offX: number, fundo: boolean) => {
    // onda metácrona direta: a perna traseira levanta primeiro e a onda corre para a cabeça
    const phi = i * 0.24 + (fundo ? 0.5 : 0);
    const u = f / ciclo - phi;
    const k = Math.floor(u);
    const t = u - k;
    let xPe: number;
    let levanta = 0;
    if (t < apoio) {
      // fase de apoio: pé travado no mesmo ponto do solo (zero deslize)
      xPe = x0 + (k + apoio / 2 + phi) * passo + offX;
    } else {
      // fase de balanço: levanta em arco suave e avança até o próximo apoio
      const p = (t - apoio) / (1 - apoio);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * p);
      xPe = x0 + (k + apoio / 2 + phi + e) * passo + offX;
      levanta = 24 * Math.sin(Math.PI * p);
    }
    const yChao = chaoFrio(xPe);
    const dPe = (chaoFrio(xPe + 2) - chaoFrio(xPe - 2)) / 4;
    const aPe = Math.atan(dPe);
    const px = xPe + Math.sin(aPe) * levanta;
    const py = yChao - Math.cos(aPe) * levanta;
    // quadril escondido sob a saia da carapaça
    const qx = cx + cos * offX - nx * 4;
    const qy = cy + sin * offX - ny * 4;
    // joelho articulado logo abaixo da aba da carapaça
    const dir = i >= 4 ? 11 : i <= 1 ? -10 : 3;
    const mx = (qx + px) / 2 + nx * 12 + cos * dir;
    const my = (qy + py) / 2 + ny * 12 + sin * dir;
    return (
      <path
        key={`${i}-${fundo ? "b" : "f"}`}
        d={`M${qx.toFixed(1)} ${qy.toFixed(1)}L${mx.toFixed(1)} ${my.toFixed(1)}L${px.toFixed(1)} ${py.toFixed(1)}`}
        stroke={fundo ? COR.noite : COR.marinho}
        strokeWidth={fundo ? 5.5 : 7.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={fundo ? 0.44 : 0.96}
      />
    );
  };

  // antenas articuladas (cotovelo típico do tatuzinho) tateando o caminho à frente
  const ant1 = 10 * Math.sin(f / 9.5);
  const ant2 = 9 * Math.sin(f / 9.5 + 1.9);

  return (
    <g>
      {/* sombra projetada rente ao chão frio, acompanhando o relevo */}
      <g transform={`translate(${bx.toFixed(1)} ${(byChao + 5).toFixed(1)}) rotate(${((ang * 180) / Math.PI).toFixed(2)})`}>
        <ellipse cx={-2} cy={0} rx={172} ry={16} fill={COR.noite} opacity={0.4} />
      </g>

      {/* pernas do lado oposto (profundidade, metade da fase deslocada) */}
      {PLACAS_TATU.map((pl, i) => perna(i, pl.legX, true))}

      {/* pernas do lado da frente saindo por baixo das placas articuladas */}
      {PLACAS_TATU.map((pl, i) => perna(i, pl.legX, false))}

      {/* corpo articulado em destaque, alinhado ao relevo do chão */}
      <g transform={`translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${((ang * 180) / Math.PI).toFixed(2)})`}>
        {/* ventre escuro sob a carapaça */}
        <path d="M-158 10Q0 25 144 12Q0 2 -158 10Z" fill={COR.marinho} />

        {/* antena de trás (cotovelo dobrado tateando) */}
        <path
          d={`M150 -20L${(186 + ant2 * 0.35).toFixed(1)} ${(-42 + ant2 * 0.5).toFixed(1)}L${(222 + ant2 * 0.4).toFixed(1)} ${(-14 + ant2).toFixed(1)}`}
          stroke={COR.marinho}
          strokeWidth={6}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          opacity={0.62}
        />

        {/* placa traseira (pleotélson / cauda lisa e arredondada seguindo o arco do dorso) */}
        <g>
          <path d={`M-174 14C-174 -32 -152 ${dorsoTatu(-132).toFixed(1)} -124 ${dorsoTatu(-124).toFixed(1)}L-118 14Q-148 22 -174 14Z`} fill="#618296" />
          <path d="M-174 14C-158 4 -138 6 -118 14Q-148 22 -174 14Z" opacity={0.58} filter="url(#g-marinho)" />
          <path d={`M-164 -16C-154 -44 -140 ${(dorsoTatu(-132) + 8).toFixed(1)} -124 ${(dorsoTatu(-124) + 6).toFixed(1)}C-134 -34 -148 -24 -164 -16Z`} opacity={0.72} filter="url(#g-ceu)" />
          <path d={`M-174 14C-174 -32 -152 ${dorsoTatu(-132).toFixed(1)} -124 ${dorsoTatu(-124).toFixed(1)}`} stroke={COR.marinho} strokeWidth={3.8} fill="none" strokeLinecap="round" />
        </g>

        {/* 7 placas dorsais sobrepostas formando dorso liso e contínuo de tatuzinho */}
        {PLACAS_TATU.map((pl, i) => {
          const dy = 1.6 * Math.sin(2 * Math.PI * (f / ciclo - i * 0.24));
          const xM = (pl.xA + pl.xB) / 2;
          const yA = dorsoTatu(pl.xA) + dy;
          const yM = dorsoTatu(xM) + dy;
          const yB = dorsoTatu(pl.xB) + dy;
          const botA = 14 + dy;
          const botB = 12 + dy;
          // borda traseira curva para trás (encaixe em telha); topo acompanha a curva lisa da cúpula
          const dPlaca = `M${(pl.xA - 6).toFixed(1)} ${botA.toFixed(1)}C${(pl.xA - 12).toFixed(1)} ${(yA * 0.45).toFixed(1)} ${(pl.xA - 4).toFixed(1)} ${(yA + 6).toFixed(1)} ${pl.xA.toFixed(1)} ${yA.toFixed(1)}Q${xM.toFixed(1)} ${(yM - 4).toFixed(1)} ${pl.xB.toFixed(1)} ${yB.toFixed(1)}C${(pl.xB + 2).toFixed(1)} ${(yB * 0.45).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${(-8 + dy).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${botB.toFixed(1)}Q${xM.toFixed(1)} ${(19 + dy).toFixed(1)} ${(pl.xA - 6).toFixed(1)} ${botA.toFixed(1)}Z`;
          // sombra granulada na aba inferior e na borda de sobreposição traseira
          const dSombra = `M${(pl.xA - 6).toFixed(1)} ${botA.toFixed(1)}C${(pl.xA - 10).toFixed(1)} ${(yA * 0.35).toFixed(1)} ${(pl.xA + 2).toFixed(1)} ${(yA * 0.5).toFixed(1)} ${(pl.xA + 8).toFixed(1)} ${(yA * 0.12).toFixed(1)}Q${xM.toFixed(1)} ${(2 + dy).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${botB.toFixed(1)}Q${xM.toFixed(1)} ${(19 + dy).toFixed(1)} ${(pl.xA - 6).toFixed(1)} ${botA.toFixed(1)}Z`;
          // brilho granulado contínuo no terço superior da carapaça
          const dLuz = `M${(pl.xA - 1).toFixed(1)} ${(yA * 0.72).toFixed(1)}Q${xM.toFixed(1)} ${(yM - 1).toFixed(1)} ${(pl.xB - 1).toFixed(1)} ${(yB * 0.85).toFixed(1)}L${(pl.xB - 2).toFixed(1)} ${(yB * 0.52).toFixed(1)}Q${xM.toFixed(1)} ${(yM * 0.56).toFixed(1)} ${(pl.xA - 4).toFixed(1)} ${(yA * 0.48).toFixed(1)}Z`;
          return (
            <g key={i}>
              <path d={dPlaca} fill={i % 2 === 0 ? "#7094a8" : "#66899d"} />
              <path d={dSombra} opacity={0.62} filter="url(#g-marinho)" />
              <path d={dLuz} opacity={0.78} filter="url(#g-ceu)" />
              <path d={dLuz} fill={COR.creme} opacity={0.2} />
              {/* borda inferior e costura traseira da placa (encaixe de armadura) */}
              <path
                d={`M${pl.xB.toFixed(1)} ${yB.toFixed(1)}Q${xM.toFixed(1)} ${(yM - 4).toFixed(1)} ${pl.xA.toFixed(1)} ${yA.toFixed(1)}C${(pl.xA - 4).toFixed(1)} ${(yA + 6).toFixed(1)} ${(pl.xA - 12).toFixed(1)} ${(yA * 0.45).toFixed(1)} ${(pl.xA - 6).toFixed(1)} ${botA.toFixed(1)}Q${xM.toFixed(1)} ${(19 + dy).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${botB.toFixed(1)}`}
                stroke={COR.marinho}
                strokeWidth={3.8}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {/* cabeça arredondada (céfalo) acompanhando a curva da carapaça */}
        <g>
          <path d={`M114 12C116 ${(dorsoTatu(114) * 0.55).toFixed(1)} 114 ${dorsoTatu(118).toFixed(1)} 122 ${dorsoTatu(122).toFixed(1)}C148 ${(dorsoTatu(122) + 8).toFixed(1)} 166 -32 164 10Q140 20 114 12Z`} fill="#58798d" />
          <path d="M114 12Q140 0 164 10Q140 20 114 12Z" opacity={0.6} filter="url(#g-marinho)" />
          <path d="M126 -54C144 -48 156 -34 160 -18Q142 -22 126 -38Z" opacity={0.75} filter="url(#g-ceu)" />
          <path d={`M114 12C116 ${(dorsoTatu(114) * 0.55).toFixed(1)} 114 ${dorsoTatu(118).toFixed(1)} 122 ${dorsoTatu(122).toFixed(1)}C148 ${(dorsoTatu(122) + 8).toFixed(1)} 166 -32 164 10Q140 20 114 12Z`} stroke={COR.marinho} strokeWidth={3.8} fill="none" />
          {/* olho composto escuro com pontinho de luz */}
          <circle cx={148} cy={-20} r={8.5} fill={COR.noite} />
          <circle cx={151} cy={-23} r={3} fill={COR.creme} />
        </g>

        {/* antena da frente articulada em cotovelo (marca registrada do tatuzinho) */}
        <path
          d={`M158 -12L${(196 + ant1 * 0.4).toFixed(1)} ${(-36 + ant1 * 0.5).toFixed(1)}L${(232 + ant1 * 0.45).toFixed(1)} ${(-4 + ant1).toFixed(1)}`}
          stroke={COR.marinho}
          strokeWidth={7}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <circle cx={196 + ant1 * 0.4} cy={-36 + ant1 * 0.5} r={4.6} fill={COR.marinho} />
        <circle cx={232 + ant1 * 0.45} cy={-4 + ant1} r={4.2} fill={COR.marinho} />
      </g>
    </g>
  );
};

const Compostagem: Arte = ({ f }) => (
  <>
    {/* vapor morno subindo apenas do topo quente da pilha (longe do tatuzinho na base) */}
    {[
      { x: 375, off: 0.05, amp: 16 },
      { x: 475, off: 0.38, amp: 20 },
      { x: 575, off: 0.72, amp: 15 },
      { x: 660, off: 0.24, amp: 18 },
    ].map((v, i) => {
      const t = (v.off + f / 108) % 1;
      const yBase = topoPilha(v.x) - 16;
      const y = yBase - t * 185;
      const op = Math.sin(Math.PI * t);
      const d = `M${v.x} ${y + 62}C${v.x - v.amp} ${y + 42} ${v.x + v.amp} ${y + 20} ${v.x - 4} ${y}`;
      return (
        <g key={i}>
          <path d={d} stroke={COR.madeira} strokeWidth={18} strokeLinecap="round" fill="none" opacity={0.14 * op} />
          <path d={d} stroke={COR.creme} strokeWidth={10.5} strokeLinecap="round" fill="none" opacity={0.78 * op} />
        </g>
      );
    })}

    {/* folhas laterais saindo da pilha ao fundo */}
    <g transform={`rotate(${1.4 * Math.sin(f / 18)} 115 1390)`}>
      <Folha x={115} y={1390} giro={-54} alt={165} larg={48} cor="folha" escura="noite" nervos={4} />
    </g>
    <g transform={`rotate(${1.3 * Math.sin(f / 20 + 1)} 975 1375)`}>
      <Folha x={975} y={1375} giro={50} alt={175} larg={52} cor="mata" escura="noite" nervos={4} />
    </g>

    {/* termômetro de compostagem cravado no núcleo quente (55°C) */}
    <g transform={`translate(812 1202) rotate(17) scale(${0.88 * salto(f, -8)})`}>
      {/* haste */}
      <Forma d="M-12 -140H12V240H-12Z" cor="ceu" escura="azul" clara="creme" sombra="lado" />
      {/* mostrador */}
      <path d={oval(10, -210, 128)} fill="#000" filter="url(#g-terra)" opacity={0.42} />
      <Forma d={oval(0, -220, 126)} cor="brasa" escura="telha" clara="sol" />
      <Papel d={oval(0, -220, 102)} cor="#fff6dd" relevo={0.35} fibra={0.14} />
      {/* arco de zona quente (50–65°C) */}
      <path d="M22 -306A86 86 0 0 1 84 -216" stroke={COR.telha} strokeWidth={13} strokeLinecap="round" fill="none" opacity={0.85} />
      {/* marcas do mostrador */}
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          d="M0 -88V-74"
          transform={`translate(0 -220) rotate(${-120 + i * 30})`}
          stroke={COR.noite}
          strokeWidth={i % 2 === 0 ? 7 : 4.5}
          strokeLinecap="round"
        />
      ))}
      {/* ponteiro marcando 55°C */}
      <g transform={`translate(0 -220) rotate(${48 + 3 * Math.sin(f / 28)})`}>
        <path d="M0 12V-66" stroke={COR.telha} strokeWidth={9} strokeLinecap="round" />
      </g>
      <circle cx={0} cy={-220} r={11} fill={COR.noite} />
      <text x={0} y={-158} textAnchor="middle" fontFamily={theme.font} fontWeight={800} fontSize={36} letterSpacing="-1" fill={COR.noite}>
        55°C
      </text>
    </g>

    {/* pilha de composto em camadas visíveis ao fundo */}
    <g>
      <path d={arcoPilha(0)} fill={COR.terra} />
      <path d={arcoPilha(0)} fill="url(#pe)" filter="url(#g-noite)" />
      <path d={arcoPilha(0)} fill="url(#topo)" filter="url(#g-tronco)" opacity={0.5} />
      <path d={arcoPilha(0)} filter="url(#amassado)" opacity={0.5} style={{ mixBlendMode: "multiply" }} />
    </g>
    {/* faixa de palha seca */}
    <g>
      <path d={arcoPilha(88)} fill={COR.palha} />
      <path d={arcoPilha(88)} fill="url(#pe)" filter="url(#g-madeira)" />
      <path d={arcoPilha(88)} filter="url(#amassado)" opacity={0.45} style={{ mixBlendMode: "multiply" }} />
    </g>
    {/* faixa de folhas e matéria verde */}
    <g>
      <path d={arcoPilha(166)} fill={COR.mata} />
      <path d={arcoPilha(166)} fill="url(#pe)" filter="url(#g-noite)" />
      <path d={arcoPilha(166)} filter="url(#amassado)" opacity={0.45} style={{ mixBlendMode: "multiply" }} />
    </g>
    {/* base de húmus maduro */}
    <g>
      <path d={arcoPilha(246)} fill={COR.tronco} />
      <path d={arcoPilha(246)} fill="url(#pe)" filter="url(#g-terra)" />
      <path d={arcoPilha(246)} filter="url(#amassado)" opacity={0.5} style={{ mixBlendMode: "multiply" }} />
    </g>

    {/* fiapos de palha na faixa dourada */}
    <g stroke={COR.madeira} strokeWidth={5} strokeLinecap="round" opacity={0.65}>
      {[[165, 1348, 52, -12], [335, 1280, 62, -9], [520, 1255, 68, 1], [705, 1282, 58, 10], [855, 1338, 52, 15]].map(([x, y, w, g], i) => (
        <path key={i} d={`M${x} ${y}l${w} ${g}`} />
      ))}
    </g>

    {/* faixa de solo frio e cobertura morta no pé da pilha (palco claro que destaca as pernas do tatuzinho) */}
    <g>
      <path d={faixaChao(0, 0)} fill="#cfa162" />
      <path d={faixaChao(0, 0)} fill="url(#pe)" filter="url(#g-madeira)" opacity={0.85} />
      <path d={faixaChao(0, 0)} filter="url(#amassado)" opacity={0.35} style={{ mixBlendMode: "multiply" }} />
    </g>
    {/* terra escura e úmida abaixo da cobertura de palha, com borda irregular orgânica */}
    <g>
      <path d={faixaChao(36, 15)} fill={COR.terra} />
      <path d={faixaChao(36, 15)} fill="url(#topo)" filter="url(#g-tronco)" opacity={0.45} />
      <path d={faixaChao(36, 15)} fill="url(#pe)" filter="url(#g-noite)" />
      <path d={faixaChao(36, 15)} filter="url(#amassado)" opacity={0.5} style={{ mixBlendMode: "multiply" }} />
    </g>

    {/* pequenos gravetos, pedrinhas e folhas secas caídas no solo frio */}
    <g opacity={0.75}>
      <path d="M125 1572l48 -5" stroke={COR.tronco} strokeWidth={5} strokeLinecap="round" />
      <path d="M492 1554l58 6" stroke={COR.tronco} strokeWidth={4.5} strokeLinecap="round" />
      <path d="M768 1568l46 -6" stroke={COR.tronco} strokeWidth={5} strokeLinecap="round" />
      <ellipse cx={395} cy={1576} rx={14} ry={6.5} fill={COR.tronco} />
      <ellipse cx={645} cy={1579} rx={11} ry={5.5} fill={COR.tronco} />
      <ellipse cx={835} cy={1582} rx={15} ry={6} fill={COR.mata} opacity={0.7} transform="rotate(-12 835 1582)" />
    </g>

    {/* brotos frescos nascendo na beira fria (destino do tatuzinho à direita) */}
    <g transform={`rotate(${1.6 * Math.sin(f / 18)} 958 1580)`}>
      <Broto x={958} y={1580} k={1.38} />
    </g>
    <g transform={`rotate(${1.3 * Math.sin(f / 21 + 1.2)} 1036 1618)`}>
      <Broto x={1036} y={1618} k={1.02} />
    </g>
    <g transform={`rotate(${1.4 * Math.sin(f / 19 + 0.7)} 72 1598)`}>
      <Broto x={72} y={1598} k={0.95} />
    </g>

    {/* tatuzinho-de-jardim em destaque na base fria e úmida da pilha */}
    <Tatuzinho f={f} />

    {/* rótulo da pilha (entra depois da abertura, no canto inferior esquerdo) */}
    <Rotulo x={250} y={1705} w={240} texto="Pilha 01" em={40} f={f} giro={-2} size={44} />
  </>
);

type Cena = Fundo & { Arte: Arte; cor: string; corSub?: string; linhas: string[]; sub: string[]; top?: number; size?: number; vao?: number; marca?: number };
const { noite, creme, sol } = COR;
export const CENAS = {
  "lembrete": { Arte: Lembrete, papel: "#ffd253", borda: "brasa", cor: noite, linhas: ["Esqueceu", "de irrigar?"], sub: ["Peça um lembrete", "no WhatsApp."], size: 156 },
  "qrcode": { Arte: Etiqueta, papel: "#f7b19c", borda: "telha", cor: noite, linhas: ["De onde veio", "essa couve?"], sub: ["O QR code da etiqueta conta."], size: 134, top: 1176, vao: 24 },
  "lucro": { Arte: Lucro, papel: "#1c7a4a", borda: "noite", forca: 0.95, cor: creme, corSub: sol, linhas: ["Qual canteiro", "dá mais", "lucro?"], sub: ["O app separa", "por área."], size: 134 },
  "sem-sinal": { Arte: SemSinal, papel: "#24497e", borda: "marinho", forca: 0.95, fibra: 0.2, cor: creme, corSub: sol, linhas: ["A roça", "não tem", "sinal?"], sub: ["Anote no app assim mesmo.", "Ele envia quando o sinal volta."], size: 140 },
  "solo": { Arte: Solo, papel: "#b9dfe2", borda: "azul", forca: 0.55, cor: noite, linhas: ["Seu solo", "está bom", "para tomate?"], sub: ["Pergunte", "no WhatsApp."], size: 118 },
  "ajudantes": { Arte: Ajudantes, papel: "#cf4a2c", borda: "vinho", forca: 0.9, cor: creme, corSub: sol, linhas: ["Quem ajuda", "no sítio", "também anota."], sub: ["Convide pelo WhatsApp."], size: 126, top: 850 },
  "mapa": { Arte: Mapa, papel: "#1f7fae", borda: "marinho", forca: 0.85, fibra: 0.2, cor: creme, corSub: sol, linhas: ["Desenhe seus", "talhões no", "mapa."], sub: ["Veja a área na hora."], size: 126, vao: 20 },
  "chuva": { Arte: Chuva, papel: "#7fb4c4", borda: "azul", forca: 0.9, fibra: 0.2, cor: noite, linhas: ["Vai chover", "na sua roça?"], sub: ["Pergunte no WhatsApp."], size: 140, top: 580, marca: 262 },
  "plano": { Arte: Plano, papel: "#8c1f56", borda: "vinho", forca: 0.95, fibra: 0.2, cor: creme, corSub: sol, linhas: ["Plano de", "manejo, uma", "pergunta", "por vez."], sub: ["Responda por", "texto ou áudio."], size: 130 },
  "aves": { Arte: Aves, papel: "#a9d36a", borda: "folha", forca: 0.95, cor: noite, linhas: ["Galinha", "também entra", "no caderno."], sub: ["Ovos, vacinas,", "peso e abate."], size: 132 },
  "ovos": { Arte: Bandeja, papel: "#4fa3b5", borda: "azul", forca: 0.9, fibra: 0.2, cor: creme, corSub: sol, linhas: ["Quantos", "ovos hoje?"], sub: ["Anote antes de ir", "para a cozinha."], size: 156 },
  "pintinhos": { Arte: Pintinhos, papel: "#f4a48e", borda: "telha", cor: noite, linhas: ["Chegaram", "pintinhos?"], sub: ["Abra o lote", "pelo WhatsApp."], size: 156 },
  "vacina": { Arte: Vacina, papel: "#f3c64f", borda: "brasa", cor: noite, linhas: ["Vacinou as", "galinhas?"], sub: ["Anote o dia", "da vacina."], size: 156 },
  "ovos-mz": { Arte: Cesto, papel: "#e8693a", borda: "telha", forca: 0.9, cor: creme, linhas: ["Quantos", "ovos hoje?"], sub: ["Registe antes de ir", "ao mercado."], size: 156 },
  "pintinhos-mz": { Arte: Pintos, papel: "#2f8f5b", borda: "noite", forca: 0.9, cor: creme, corSub: sol, linhas: ["Chegaram", "os pintos?"], sub: ["Abra o lote", "pelo WhatsApp."], size: 156 },
  "vacina-mz": { Arte: VacinaMz, papel: "#e9b98a", borda: "brasa", cor: noite, linhas: ["Vacinou contra", "a Newcastle?"], sub: ["Registe o dia", "da vacina."], size: 122 },
  "peso": { Arte: Peso, papel: "#9ad8bb", borda: "folha", forca: 0.85, fibra: 0.2, cor: noite, linhas: ["Frango", "no ponto?"], sub: ["Anote o", "peso médio."], size: 156 },
  "abate": { Arte: Abate, papel: "#2c5d8f", borda: "marinho", forca: 0.95, fibra: 0.2, cor: creme, corSub: sol, linhas: ["Dia de", "abate?"], sub: ["Registre as aves e o peso."], size: 164 },
  "peso-mz": { Arte: PesoMz, papel: "#f0c04c", borda: "brasa", cor: noite, linhas: ["Frango", "no ponto?"], sub: ["Registe o", "peso médio."], size: 156 },
  "abate-mz": { Arte: AbateMz, papel: "#b8432c", borda: "vinho", forca: 0.9, cor: creme, corSub: sol, linhas: ["Dia de", "abate?"], sub: ["Registe as aves e o peso."], size: 164 },
  "compostagem": { Arte: Compostagem, papel: "#dfd6b4", borda: "madeira", forca: 0.72, cor: noite, linhas: ["Virou a pilha", "de composto?"], sub: ["Registre a virada", "no WhatsApp."], size: 124 },
} satisfies Record<string, Cena>;
export type CenaId = keyof typeof CENAS;

// O papel do fundo é parado: vira imagem (scripts/fundos.sh) para o vídeo não
// refazer o ruído a cada quadro.
export const FundoCena: React.FC<{ id: CenaId }> = ({ id }) => <Imagem nome={`fundo-${id}`} />;
const PapelDaCena = (id: CenaId): React.FC => () => <Tela {...(CENAS[id] as Cena)} />;

export const ArteCena: React.FC<{ id: CenaId; f: number }> = ({ id, f }) => {
  const { Arte } = CENAS[id];
  return <Quadro><FiltrosPapel /><Arte f={f} /></Quadro>;
};
export const TextoCena: React.FC<{ id: CenaId; linhas?: string[]; sub?: string[]; size?: number; em?: number; subEm?: number }> = ({ id, ...troca }) => {
  const c = CENAS[id] as Cena;
  return <Texto {...c} {...Object.fromEntries(Object.entries(troca).filter(([, v]) => v !== undefined))} />;
};
export const MarcaCena: React.FC<{ id: CenaId; fim?: number }> = ({ id, fim }) => <MarcaCentro cor={CENAS[id].cor} top={(CENAS[id] as Cena).marca} fim={fim} />;

export const ChamadaCena: React.FC<{ id: CenaId; subEm?: number }> = ({ id, subEm }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <FundoCena id={id} />
      <ArteCena id={id} f={f} />
      <MarcaCena id={id} />
      <TextoCena id={id} subEm={subEm} />
    </AbsoluteFill>
  );
};

const ids = Object.keys(CENAS) as CenaId[];
export const FUNCOES = Object.fromEntries(ids.flatMap((id) => [[`cena-${id}`, () => <ChamadaCena id={id} />], [`fundo-${id}`, PapelDaCena(id)]])) as Record<string, React.FC>;
