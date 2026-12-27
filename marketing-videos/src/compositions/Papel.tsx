import { AbsoluteFill, Easing, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import { Linha } from "../components/Linha";
import { MarcaCentro } from "../components/MarcaCentro";
import meta from "../generated/tutorial-meta.json";
import { theme } from "../theme";
import { COR, Couve, Forma, Galho, Imagem, Quadro, Tomate } from "./Granulado";

// Caderno em papel: a mesma sombra em pontinhos do Granulado, sobre papel amassado.
export const FiltrosPapel = () => (
  <defs>
    {/* amassado: o ruído vira relevo e recebe luz de lado */}
    <filter id="amassado" x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.007 0.009" numOctaves={5} seed={11} />
      <feDiffuseLighting lightingColor="#ffffff" surfaceScale={13} diffuseConstant={1.13}><feDistantLight azimuth={235} elevation={62} /></feDiffuseLighting>
      <feComposite in2="SourceAlpha" operator="in" />
    </filter>
    {/* fibras compridas e ciscos, como em papel reciclado */}
    <filter id="fibras" x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.018 0.55" numOctaves={3} seed={5} />
      <feColorMatrix values="0 0 0 0 .48  0 0 0 0 .32  0 0 0 0 .16  5 0 0 0 -2.75" />
      <feComposite in2="SourceAlpha" operator="in" />
    </filter>
    <filter id="ciscos" x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.16 0.22" numOctaves={2} seed={21} />
      <feColorMatrix values="0 0 0 0 .42  0 0 0 0 .26  0 0 0 0 .12  14 0 0 0 -9.4" />
      <feComposite in2="SourceAlpha" operator="in" />
    </filter>
    {/* tinta impressa: falha em pontinhos */}
    <filter id="tinta" x="-.02" y="-.02" width="1.04" height="1.04" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves={2} seed={3} />
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  9 0 0 0 -1.5" result="furos" />
      <feComposite in="SourceGraphic" in2="furos" operator="in" />
    </filter>
    <radialGradient id="borda" cx=".5" cy=".5" r=".72"><stop offset=".5" stopOpacity={0} /><stop offset="1" stopOpacity={0.95} /></radialGradient>
    <linearGradient id="canto" x1=".35" y1=".35" x2="1" y2="1"><stop offset=".3" stopOpacity={0} /><stop offset="1" stopOpacity={0.75} /></linearGradient>
  </defs>
);

export const Papel: React.FC<{ d: string; cor: string; relevo?: number; fibra?: number }> = ({ d, cor, relevo = 0.75, fibra = 0.4 }) => (
  <>
    <path d={d} fill={cor} />
    <path d={d} filter="url(#fibras)" opacity={fibra} />
    <path d={d} filter="url(#ciscos)" opacity={fibra * 1.9} />
    <path d={d} filter="url(#amassado)" opacity={relevo} style={{ mixBlendMode: "multiply" }} />
  </>
);

export const TELA = "M0 0H1080V1920H0Z";
const Mesa = () => (
  <>
    <Papel d={TELA} cor="#f3d48c" />
    <path d={TELA} fill="url(#borda)" filter="url(#g-brasa)" opacity={0.85} />
  </>
);

const Galhos: React.FC<{ f: number }> = ({ f }) => (
  <>
    <Galho x={-20} y={-130} giro={-46 + 1.6 * Math.sin(f / 19)} n={4} k={0.9} />
    <Galho x={1100} y={-120} giro={48 + 1.6 * Math.sin(f / 19 + 1.4)} n={4} k={0.9} />
    <Galho x={420} y={-190} giro={-14 + 1.6 * Math.sin(f / 19 + 0.7)} n={3} k={0.7} cor="broto" />
    <Galho x={720} y={-190} giro={12 + 1.6 * Math.sin(f / 19 + 2)} n={3} k={0.7} cor="broto" />
  </>
);

export const Lapis: React.FC<{ x: number; y: number; giro: number }> = ({ x, y, giro }) => (
  <g transform={`translate(${x} ${y}) rotate(${giro})`}>
    <path d="M-20 14H58V470L22 540L-20 470Z" fill="url(#pe)" filter="url(#g-tronco)" opacity={0.5} transform="translate(16 14)" />
    <Forma d="M-34 0H34V44H-34Z" cor="beterraba" escura="vinho" clara="brasa" sombra="lado" />
    <Forma d="M-36 40H36V84H-36Z" cor="madeira" escura="tronco" clara="creme" sombra="lado" />
    <Forma d="M-34 82H34V430H-34Z" cor="sol" escura="brasa" clara="creme" sombra="lado" />
    <path d="M-11 84V430M12 84V430" stroke={COR.brasa} strokeWidth={4} opacity={0.7} />
    <Forma d="M-34 428Q-22 444 -11 430Q0 446 12 430Q24 444 34 428L0 530Z" cor="creme" escura="madeira" sombra="lado" />
    <path d="M-10 499L10 499L0 530Z" fill={COR.noite} />
  </g>
);

const Mancha: React.FC<{ x: number; y: number; r: number }> = ({ x, y, r }) => (
  <g transform={`translate(${x} ${y})`} style={{ mixBlendMode: "multiply" }}>
    <circle r={r} fill="none" stroke="#000" strokeOpacity={0.55} strokeWidth={r * 0.13} filter="url(#g-tronco)" strokeDasharray={`${r * 4.6} ${r * 0.5} ${r * 0.9} ${r * 0.28}`} />
    <circle r={r * 0.92} fill="#000" fillOpacity={0.13} filter="url(#g-madeira)" />
  </g>
);

const CAMPOS: [string, string, boolean][] = [["Produto", "Calda bordalesa", true], ["Data", "Não anotada", false], ["Talhão", "3", true], ["Dose", "Não anotada", false], ["Cultura", "Tomate", true], ["Motivo", "Requeima", true], ["Nota fiscal", "Não guardada", false]];
const X = 96;
const Y = 838;
const L = 888;
const A = 986;
const LIN = 116;
const TOPO = Y + 156;
// folha arrancada: a borda de baixo é irregular
const FOLHA = `M${X} ${Y}H${X + L}V${Y + A - 8}${Array.from({ length: 38 }, (_, i) => `L${(X + L - ((i + 1) * L) / 38).toFixed(1)} ${Y + A - 8 + ((i * 47) % 13) - 6}`).join("")}Z`;

const Ficha: React.FC<{ f: number }> = ({ f }) => {
  let faltas = 0;
  return (
    <g>
      <path d={FOLHA} fill="#000" filter="url(#g-tronco)" opacity={0.45} transform="translate(18 20)" />
      <Papel d={FOLHA} cor="#fffaf0" relevo={0.55} fibra={0.15} />
      <path d={FOLHA} fill="url(#canto)" filter="url(#g-madeira)" opacity={0.28} />
      <Mancha x={866} y={Y + 612} r={92} />
      <text x={X + 44} y={Y + 124} fontFamily={theme.font} fontWeight={800} fontSize={48} letterSpacing="-1" fill={COR.noite}>Aplicação de insumo</text>
      {CAMPOS.map(([nome, valor, ok], i) => {
        const em = 88 + (ok ? 0 : faltas++) * 7;
        const p = ok ? 0 : rampa(f, em, em + 10, Easing.inOut(Easing.quad));
        const y = TOPO + i * LIN;
        return (
          <g key={nome}>
            <path d={`M${X + 28} ${y}H${X + L - 28}`} stroke={COR.tronco} strokeOpacity={0.35} strokeWidth={3} />
            {/* marca-texto vermelho em pontinhos */}
            {p > 0 && <rect x={X + 316} y={y + 18} width={(L - 316 - 200) * p} height={LIN - 36} rx={8} fill="#000" fillOpacity={0.27} filter="url(#g-brasa)" />}
            <text x={X + 44} y={y + 75} fontFamily={theme.font} fontWeight={600} fontSize={44} fill="#6d5a44">{nome}</text>
            <text x={X + 336} y={y + 75} fontFamily={theme.font} fontWeight={800} fontSize={46} fill={ok ? COR.noite : "#8f1d10"} opacity={ok ? 1 : p}>{valor}</text>
          </g>
        );
      })}
      {/* espiral */}
      {Array.from({ length: 15 }, (_, i) => {
        const x = X + 44 + i * ((L - 88) / 14);
        return (
          <g key={i}>
            <circle cx={x} cy={Y + 34} r={13} fill={COR.tronco} />
            <path d={`M${x} ${Y + 34}C${x + 26} ${Y + 6} ${x + 18} ${Y - 40} ${x - 4} ${Y - 36}C${x - 22} ${Y - 32} ${x - 20} ${Y - 4} ${x - 8} ${Y + 10}`} fill="none" stroke={COR.noite} strokeWidth={9} strokeLinecap="round" />
            <path d={`M${x + 14} ${Y - 6}C${x + 14} ${Y - 28} ${x + 4} ${Y - 34} ${x - 4} ${Y - 34}`} fill="none" stroke={COR.broto} strokeWidth={3} strokeLinecap="round" />
          </g>
        );
      })}
    </g>
  );
};

// caderno fechado da assinatura
const Fechado = () => (
  <g transform="translate(540 1660) rotate(-5)">
    <path d="M-280 -210H290V330H-280Z" fill="#000" filter="url(#g-tronco)" opacity={0.6} transform="translate(22 22)" />
    <path d="M-268 -196H296V330H-268Z" fill="#fffaf0" />
    <path d="M-268 -196H296V330H-268Z" fill="url(#lado)" filter="url(#g-madeira)" />
    <Forma d="M-290 -214H270V330H-290Z" cor="mata" escura="noite" clara="folha" />
    <Papel d="M-170 -130H200V40H-170Z" cor="#fffaf0" relevo={0.5} />
    <text x={-140} y={-56} fontFamily={theme.font} fontWeight={800} fontSize={46} fill={COR.noite} filter="url(#tinta)">Caderno</text>
    <text x={-140} y={0} fontFamily={theme.font} fontWeight={800} fontSize={46} fill={COR.noite} filter="url(#tinta)">de campo</text>
    {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M-262 ${-180 + i * 58}C-300 ${-196 + i * 58} -326 ${-176 + i * 58} -306 ${-162 + i * 58}`} fill="none" stroke={COR.madeira} strokeWidth={10} strokeLinecap="round" />)}
  </g>
);

// Fundos parados viram imagem (public/ilustra):
// npx remotion still src/index.ts Chamada-papel-fundo public/ilustra/papel.jpg --image-format=jpeg
// npx remotion still src/index.ts Chamada-papel-cena public/ilustra/papel-cena.jpg --image-format=jpeg
export const PapelFundo: React.FC = () => <Quadro><FiltrosPapel /><Mesa /></Quadro>;
export const PapelCena: React.FC = () => (
  <Quadro>
    <FiltrosPapel />
    <Mesa />
    <Galhos f={0} />
    <g transform="translate(150 1800) scale(.8)"><Couve x={0} y={0} /></g>
    <g transform="translate(930 1800) scale(.8)"><Couve x={0} y={0} /></g>
    <Fechado />
    <Lapis x={880} y={1440} giro={24} />
    <Tomate x={186} y={1770} r={100} />
    <Tomate x={318} y={1826} r={76} />
  </Quadro>
);

export const FundoPapel: React.FC = () => {
  const f = useCurrentFrame();
  const fim = meta["chamada-caderno"].cenas[4].de;
  return (
    <AbsoluteFill>
      <Imagem nome="papel" />
      {f > fim - 8 && <Imagem nome="papel-cena" opacidade={rampa(f, fim - 6, fim + 8)} />}
    </AbsoluteFill>
  );
};

export const CadernoPapel: React.FC = () => {
  const f = useCurrentFrame();
  const cai = rampa(f, 14, 26, Easing.out(Easing.back(1.4)));
  return (
    <AbsoluteFill>
      <Imagem nome="papel" />
      <Quadro>
        <FiltrosPapel />
        <Galhos f={f} />
        <Ficha f={f} />
        <g transform={`translate(${(1 - cai) * 420} ${(1 - cai) * 260})`}><Lapis x={1000} y={1370} giro={22} /></g>
      </Quadro>
      <MarcaCentro cor={COR.noite} />
      <div style={{ position: "absolute", left: 96, top: 372, width: 908, fontFamily: theme.font, fontWeight: 800, fontSize: 96, lineHeight: 1.04, letterSpacing: "-0.035em", wordSpacing: "0.03em", color: COR.noite, filter: "url(#tinta)" }}>
        <Linha em={-14}>Auditoria</Linha>
        <Linha em={25}>chegando e o</Linha>
        <Linha em={50}>caderno de campo</Linha>
        <Linha em={78}>ainda no papel?</Linha>
      </div>
    </AbsoluteFill>
  );
};
