import { AbsoluteFill, Easing, Html5Audio as Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { rampa } from "../components/Conversa";
import { Linha } from "../components/Linha";
import { LogoIcon } from "../components/Logo";
import { MarcaCentro } from "../components/MarcaCentro";
import meta from "../generated/tutorial-meta.json";
import { theme } from "../theme";
import { FundoCena } from "./Funcoes";
import { COR, Folha, Forma, oval, Quadro } from "./Granulado";
import { FiltrosPapel, Papel } from "./Papel";
import { Som } from "./Tutorial";

// Reel educativo (~27 s) com loop perfeito:
// 0) Gancho: pilha enorme em corte + vergalhão entrando
// 1) Resposta: miolo aceso (~65 °C) + ferro esquentando
// 2) Por quê: forcado revirando a beirada fria pro meio + ar entrando
// 3) Água: mão experiente apertando um punhado (úmido sem escorrer)
// 4) Pronto: corte macro pro chão com húmus escuro + tatuzinho gigante em onda metácrona
// 5) App: áudio real no WhatsApp + confirmação SIM + ferro voltando a entrar (emenda no quadro 0)

const ESQ = 96;
const LARG = 888; // 1080 - 96*2: garante margem igual dos dois lados
const EMOJI = `'Plus Jakarta Sans', 'Noto Color Emoji', sans-serif`;

// Ponto exato do mergulho do ferro no quadro 0 e no último quadro (loop sem salto, sempre abaixo do título)
const MERGULHO_LOOP = 0.5;

// Pilha monumental em corte transversal saindo pelas laterais e por baixo
const topoGrande = (x: number) => 1078 + 225 * Math.pow((x - 540) / 620, 2) + 8 * Math.sin(x / 84);
const camadaGrande = (desl: number, base = 1920) =>
  `M-60 ${base}L${Array.from({ length: 64 }, (_, i) => {
    const x = -60 + (1200 * i) / 63;
    return `${x.toFixed(1)} ${(topoGrande(x) + desl).toFixed(1)}`;
  }).join("L")}L1140 ${base}Z`;

const BrotoFresco: React.FC<{ x: number; y: number; k?: number }> = ({ x, y, k = 1 }) => (
  <g transform={`translate(${x} ${y}) scale(${k})`}>
    <path d="M0 0Q-6 -50 0 -92" stroke={COR.broto} strokeWidth={13} strokeLinecap="round" fill="none" />
    <Folha x={0} y={-84} giro={-58} alt={120} larg={36} nervos={3} />
    <Folha x={0} y={-84} giro={52} alt={128} larg={38} nervos={3} cor="mata" />
  </g>
);

const BlocoTexto: React.FC<{
  linhas: string[];
  sub?: string[];
  size?: number;
  em: number;
  subEm?: number;
  opacidade?: number;
}> = ({ linhas, sub, size = 118, em, subEm = em + 26, opacidade = 1 }) => (
  <div
    style={{
      position: "absolute",
      left: ESQ,
      top: 368,
      width: LARG,
      fontFamily: theme.font,
      color: COR.noite,
      opacity: opacidade,
    }}
  >
    <div style={{ fontWeight: 800, fontSize: size, lineHeight: 1.03, letterSpacing: "-0.042em", wordSpacing: "0.05em", filter: "url(#tinta)" }}>
      {linhas.map((l, i) => (
        <Linha key={l} em={em + i * 7}>
          {l}
        </Linha>
      ))}
    </div>
    {sub && (
      <div style={{ marginTop: 28, fontWeight: 700, fontSize: 56, lineHeight: 1.15, letterSpacing: "-0.025em", color: COR.noite }}>
        {sub.map((l, i) => (
          <Linha key={l} em={subEm + i * 7}>
            {l}
          </Linha>
        ))}
      </div>
    )}
  </div>
);

/** Vergalhão de ferro estriado que entra no centro da pilha e esquenta de baixo para cima. */
const Vergalhao: React.FC<{ mergulho: number; calor: number; f: number; opacidade?: number }> = ({ mergulho, calor, f, opacidade = 1 }) => {
  // mergulho 0 = ponta tocando o topo; 0.5 = entrando abaixo do título (frame 0 e loop); 1 = fundo no miolo
  const yPonta = interpolate(mergulho, [0, 0.5, 1], [1075, 1285, 1520]);
  const altura = 585;
  const yTopo = yPonta - altura;
  const xBarra = 540;
  // quanto da barra já ficou em brasa subindo do miolo para cima
  const corteQuente = Math.max(0, Math.min(1, calor));
  return (
    <g transform={`rotate(-6 ${xBarra} 1120)`} opacity={opacidade}>
      <defs>
        <linearGradient id="ferro-quente" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor={COR.sol} />
          <stop offset={`${Math.max(12, corteQuente * 42)}%`} stopColor={COR.brasa} />
          <stop offset={`${Math.max(24, corteQuente * 72)}%`} stopColor={COR.telha} />
          <stop offset={`${Math.max(30, corteQuente * 84)}%`} stopColor="#5c7384" />
          <stop offset="100%" stopColor="#5c7384" />
        </linearGradient>
      </defs>

      {/* sombra suave da barra */}
      <rect x={xBarra - 6} y={yTopo + 6} width={28} height={altura} rx={12} fill={COR.noite} opacity={0.22} />

      {/* corpo do vergalhão */}
      <path
        d={`M${xBarra - 13} ${yTopo}H${xBarra + 13}V${yPonta - 18}L${xBarra} ${yPonta}L${xBarra - 13} ${yPonta - 18}Z`}
        fill={calor > 0.02 ? "url(#ferro-quente)" : "#5c7384"}
      />
      {/* lado sombreado granulado */}
      <path
        d={`M${xBarra} ${yTopo}H${xBarra + 13}V${yPonta - 18}L${xBarra} ${yPonta}Z`}
        opacity={0.55}
        filter="url(#g-marinho)"
      />
      {/* brilho metálico esquerdo */}
      <rect x={xBarra - 10} y={yTopo + 10} width={5} height={altura - 40} rx={2.5} fill={COR.ceu} opacity={0.55 * (1 - corteQuente * 0.4)} />
      {/* estrias diagonais características de vergalhão */}
      <g stroke={calor > 0.4 ? COR.terra : COR.marinho} strokeWidth={3.2} strokeLinecap="round" opacity={0.62}>
        {Array.from({ length: 21 }, (_, i) => {
          const y = yTopo + 26 + i * 25;
          return <path key={i} d={`M${xBarra - 11} ${y + 6}L${xBarra + 11} ${y - 4}`} />;
        })}
      </g>

      {/* ondas sutis de calor subindo dos dois lados da ponta exposta quando o ferro está quente */}
      {calor > 0.25 &&
        [
          { dx: -38, off: 0.0, h: 110 },
          { dx: 36, off: 0.48, h: 118 },
          { dx: -22, off: 0.28, h: 92 },
          { dx: 24, off: 0.74, h: 98 },
        ].map((w, i) => {
          const t = (w.off + f / 48) % 1;
          const wy = yTopo + 165 - t * 145;
          const op = Math.sin(Math.PI * t) * Math.min(1, (calor - 0.25) * 1.6);
          return (
            <path
              key={i}
              d={`M${xBarra + w.dx} ${wy + 52}C${xBarra + w.dx - 11} ${wy + 34} ${xBarra + w.dx + 11} ${wy + 16} ${xBarra + w.dx - 3} ${wy}`}
              stroke={i % 2 === 0 ? COR.brasa : COR.telha}
              strokeWidth={i < 2 ? 6.5 : 5}
              strokeLinecap="round"
              fill="none"
              opacity={0.56 * op}
            />
          );
        })}
    </g>
  );
};

/** Pilha enorme em corte transversal — base das Cenas 0, 1, 2 e do retorno em loop da Cena 5. */
const PilhaGrande: React.FC<{
  f: number;
  calor: number;
  mergulhoFerro?: number;
  opacidadeFerro?: number;
  mostraFerro?: boolean;
  mostraSelo65?: number;
  revirando?: number;
}> = ({ f, calor, mergulhoFerro = 1, opacidadeFerro = 1, mostraFerro = true, mostraSelo65 = 0, revirando = 0 }) => {
  const respira = 0.92 + 0.08 * Math.sin(f / 14);
  const dMiolo = camadaGrande(286);
  return (
    <g>
      <defs>
        <clipPath id="clip-miolo-pilha">
          <path d={dMiolo} />
        </clipPath>
        {/* calor interno difuso acompanhando o formato do miolo da pilha (sem borda dura nem círculo chapado) */}
        <radialGradient id="calor-miolo" cx="51%" cy="38%" r="48%" fx="52%" fy="36%">
          <stop offset="0%" stopColor={COR.brasa} stopOpacity={0.92} />
          <stop offset="34%" stopColor={COR.telha} stopOpacity={0.72} />
          <stop offset="68%" stopColor={COR.telha} stopOpacity={0.26} />
          <stop offset="100%" stopColor={COR.telha} stopOpacity={0} />
        </radialGradient>
        {/* máscara suave para o granulado quente no coração do miolo */}
        <radialGradient id="calor-grao-brasa" cx="51%" cy="36%" r="44%">
          <stop offset="0%" stopColor="#000" stopOpacity={1} />
          <stop offset="55%" stopColor="#000" stopOpacity={0.5} />
          <stop offset="100%" stopColor="#000" stopOpacity={0} />
        </radialGradient>
        <radialGradient id="calor-grao-sol" cx="52%" cy="32%" r="28%">
          <stop offset="0%" stopColor="#000" stopOpacity={0.95} />
          <stop offset="60%" stopColor="#000" stopOpacity={0.35} />
          <stop offset="100%" stopColor="#000" stopOpacity={0} />
        </radialGradient>
        {/* calor concentrado envolvendo a ponta enterrada do ferro */}
        <radialGradient id="calor-ao-redor-ferro" cx="50%" cy="54%" r="50%">
          <stop offset="0%" stopColor={COR.sol} stopOpacity={0.9} />
          <stop offset="45%" stopColor={COR.brasa} stopOpacity={0.52} />
          <stop offset="100%" stopColor={COR.telha} stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* vapor quente subindo continuamente apenas quando há calor no miolo */}
      {calor > 0.08 &&
        [
          { x: 350, off: 0.05, amp: 18 },
          { x: 465, off: 0.34, amp: 22 },
          { x: 615, off: 0.68, amp: 18 },
          { x: 725, off: 0.22, amp: 16 },
        ].map((v, i) => {
          const t = (v.off + f / 88) % 1;
          const yBase = topoGrande(v.x) - 10;
          const y = yBase - t * 195;
          const op = Math.sin(Math.PI * t) * Math.min(1, calor * 1.2);
          const d = `M${v.x} ${y + 64}C${v.x - v.amp} ${y + 42} ${v.x + v.amp} ${y + 18} ${v.x - 4} ${y}`;
          return (
            <g key={i}>
              <path d={d} stroke={COR.madeira} strokeWidth={18} strokeLinecap="round" fill="none" opacity={0.14 * op} />
              <path d={d} stroke={COR.creme} strokeWidth={11} strokeLinecap="round" fill="none" opacity={0.78 * op} />
            </g>
          );
        })}

      {/* camada externa (cobertura marrom/fria) */}
      <g>
        <path d={camadaGrande(0)} fill={COR.terra} />
        <path d={camadaGrande(0)} fill="url(#pe)" filter="url(#g-noite)" />
        <path d={camadaGrande(0)} fill="url(#topo)" filter="url(#g-tronco)" opacity={0.5} />
        <path d={camadaGrande(0)} filter="url(#amassado)" opacity={0.5} style={{ mixBlendMode: "multiply" }} />
      </g>
      {/* camada de palha seca */}
      <g>
        <path d={camadaGrande(96)} fill={COR.palha} />
        <path d={camadaGrande(96)} fill="url(#pe)" filter="url(#g-madeira)" />
        <path d={camadaGrande(96)} filter="url(#amassado)" opacity={0.45} style={{ mixBlendMode: "multiply" }} />
      </g>
      {/* camada verde (restos vegetais e folhas) */}
      <g>
        <path d={camadaGrande(186)} fill={COR.mata} />
        <path d={camadaGrande(186)} fill="url(#pe)" filter="url(#g-noite)" />
        <path d={camadaGrande(186)} filter="url(#amassado)" opacity={0.45} style={{ mixBlendMode: "multiply" }} />
      </g>
      {/* núcleo interno de composto — aquece por dentro acompanhando o contorno da própria pilha */}
      <g>
        <path d={dMiolo} fill={COR.tronco} />
        <path d={dMiolo} fill="url(#pe)" filter="url(#g-terra)" />
        {calor > 0.01 && (
          <g clipPath="url(#clip-miolo-pilha)" opacity={calor * respira}>
            {/* aquecimento orgânico difuso da própria massa interna do composto */}
            <path d={dMiolo} fill="url(#calor-miolo)" />
            <path d={dMiolo} fill="url(#calor-grao-brasa)" filter="url(#g-brasa)" opacity={0.85} />
            <path d={dMiolo} fill="url(#calor-grao-sol)" filter="url(#g-sol)" opacity={0.78} />
            {/* calor concentrado envolvendo a barra de ferro enterrada no miolo */}
            {mostraFerro && opacidadeFerro > 0.01 && (
              <g transform="rotate(-6 540 1120)" opacity={0.9 * opacidadeFerro}>
                <ellipse cx={540} cy={1465} rx={128} ry={210} fill="url(#calor-ao-redor-ferro)" />
              </g>
            )}
            {/* ondas internas de calor subindo de dentro do composto em direção ao topo */}
            {[
              { x: 430, off: 0.15 },
              { x: 515, off: 0.55 },
              { x: 605, off: 0.82 },
              { x: 675, off: 0.35 },
            ].map((w, i) => {
              const t = (w.off + f / 64) % 1;
              const y = 1660 - t * 235;
              const op = Math.sin(Math.PI * t);
              return (
                <path
                  key={i}
                  d={`M${w.x} ${y + 72}C${w.x - 18} ${y + 46} ${w.x + 18} ${y + 20} ${w.x - 4} ${y}`}
                  stroke={COR.sol}
                  strokeWidth={8}
                  strokeLinecap="round"
                  fill="none"
                  opacity={0.34 * op}
                />
              );
            })}
          </g>
        )}
        {/* textura orgânica sutil de fibras e torrões dentro do composto aquecido */}
        <g clipPath="url(#clip-miolo-pilha)" opacity={0.32}>
          {[
            [295, 1545, 18, 7, -14],
            [432, 1468, 12, 6, 8],
            [648, 1502, 16, 6, -9],
            [772, 1595, 20, 8, 12],
            [385, 1665, 15, 6, -5],
            [612, 1692, 14, 6, 15],
          ].map(([x, y, rx, ry, g], i) => (
            <ellipse key={i} cx={x} cy={y} rx={rx} ry={ry} fill={COR.terra} transform={`rotate(${g} ${x} ${y})`} />
          ))}
          <path d="M352 1568l42 -11M582 1538l46 11M462 1626l38 -7M688 1632l34 -9" stroke={COR.terra} strokeWidth={4.5} strokeLinecap="round" />
        </g>
        <path d={dMiolo} filter="url(#amassado)" opacity={0.5} style={{ mixBlendMode: "multiply" }} />
      </g>

      {/* fiapos de palha e folhinhas no corte transversal */}
      <g stroke={COR.madeira} strokeWidth={5.5} strokeLinecap="round" opacity={0.7}>
        {[
          [110, 1295, 62, -16],
          [265, 1245, 72, -10],
          [445, 1212, 74, -2],
          [645, 1222, 68, 8],
          [835, 1272, 64, 16],
        ].map(([x, y, w, g], i) => (
          <path key={i} d={`M${x} ${y}l${w} ${g}`} />
        ))}
      </g>

      {/* em corte transversal, mostramos a porção enterrada do vergalhão atravessando o corte */}
      {mostraFerro && opacidadeFerro > 0.01 && (
        <g opacity={0.96 * opacidadeFerro}>
          <Vergalhao mergulho={mergulhoFerro} calor={calor} f={f} />
          {/* pequena abertura/terra mexida no ponto onde o ferro perfura o topo */}
          {mergulhoFerro > 0.1 && (
            <g transform="translate(542 1086)">
              <ellipse cx={0} cy={0} rx={30} ry={10} fill={COR.terra} />
              <circle cx={-34} cy={-6} r={7} fill={COR.terra} />
              <circle cx={32} cy={-4} r={6} fill={COR.tronco} />
            </g>
          )}
        </g>
      )}

      {/* selo de papel ~65 °C na cena 1 (dado Embrapa) */}
      {mostraSelo65 > 0.01 && (
        <g transform={`translate(825 1135) rotate(3) scale(${mostraSelo65.toFixed(3)})`}>
          <path d="M-112 -44H112V44H-112Z" fill="#000" filter="url(#g-terra)" opacity={0.48} transform="translate(8 9)" />
          <Papel d="M-112 -44H112V44H-112Z" cor="#fff6dd" relevo={0.4} fibra={0.14} />
          <circle cx={-74} cy={0} r={14} fill={COR.telha} />
          <text x={14} y={16} textAnchor="middle" fontFamily={theme.font} fontWeight={800} fontSize={48} letterSpacing="-1" fill={COR.noite}>
            ~65°C
          </text>
        </g>
      )}

      {/* cena 2: fluxo de ar fresco entrando + forcado virando beirada fria pro meio quente */}
      {revirando > 0 && <AnimacaoRevirada f={f} />}
    </g>
  );
};

/** Cena 2: forcado virando a beirada fria para dentro do miolo quente + filetes de ar fresco entrando. */
const AnimacaoRevirada: React.FC<{ f: number }> = ({ f }) => {
  // 2 garfadas naturais de 68 quadros cada
  const ciclo = 68;
  const u = (f % ciclo) / ciclo;

  // trajetória real de alavanca: finca na beirada esquerda → levanta com composto → vira pro centro → retorna
  let fx: number;
  let fy: number;
  let rot: number;
  let carrega = 0; // 1 enquanto leva a garfada da borda fria pro centro
  let solta = 0; // 0..1 enquanto o torrão cai no centro quente

  if (u < 0.24) {
    const p = Easing.out(Easing.cubic)(u / 0.24);
    fx = interpolate(p, [0, 1], [150, 225]);
    fy = interpolate(p, [0, 1], [1040, 1265]);
    rot = interpolate(p, [0, 1], [-38, -26]);
  } else if (u < 0.56) {
    const p = Easing.inOut(Easing.cubic)((u - 0.24) / 0.32);
    fx = interpolate(p, [0, 1], [225, 455]);
    fy = interpolate(p, [0, 0.5, 1], [1265, 1075, 1185]);
    rot = interpolate(p, [0, 1], [-26, 28]);
    carrega = 1;
  } else if (u < 0.78) {
    const p = Easing.out(Easing.cubic)((u - 0.56) / 0.22);
    fx = interpolate(p, [0, 1], [455, 485]);
    fy = interpolate(p, [0, 1], [1185, 1145]);
    rot = interpolate(p, [0, 1], [28, 56]);
    solta = p;
  } else {
    const p = Easing.inOut(Easing.cubic)((u - 0.78) / 0.22);
    fx = interpolate(p, [0, 1], [485, 150]);
    fy = interpolate(p, [0, 1], [1145, 1040]);
    rot = interpolate(p, [0, 1], [56, -38]);
  }

  return (
    <g>
      {/* filetes suaves de ar fresco entrando de cima/laterais direto no miolo */}
      {[
        { sx: 210, sy: 920, cx: 340, cy: 1120, ex: 455, ey: 1410, off: 0.0 },
        { sx: 540, sy: 875, cx: 530, cy: 1120, ex: 540, ey: 1410, off: 0.33 },
        { sx: 880, sy: 920, cx: 745, cy: 1120, ex: 625, ey: 1410, off: 0.66 },
      ].map((a, i) => {
        const t = (a.off + f / 52) % 1;
        // ponto ao longo da curva quadrática para uma seta deslizante de ar
        const t1 = Math.max(0, t - 0.22);
        const t2 = t;
        const pt = (k: number) => ({
          x: (1 - k) * (1 - k) * a.sx + 2 * (1 - k) * k * a.cx + k * k * a.ex,
          y: (1 - k) * (1 - k) * a.sy + 2 * (1 - k) * k * a.cy + k * k * a.ey,
        });
        const p1 = pt(t1);
        const pm = pt((t1 + t2) / 2);
        const p2 = pt(t2);
        const ang = (Math.atan2(p2.y - pm.y, p2.x - pm.x) * 180) / Math.PI;
        const op = Math.sin(Math.PI * t);
        return (
          <g key={i} opacity={0.9 * op}>
            <path
              d={`M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}Q${pm.x.toFixed(1)} ${pm.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`}
              stroke={COR.ceu}
              strokeWidth={14}
              strokeLinecap="round"
              fill="none"
            />
            <path
              d={`M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}Q${pm.x.toFixed(1)} ${pm.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`}
              stroke={COR.creme}
              strokeWidth={6}
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M-16 -12L6 0L-16 12"
              transform={`translate(${p2.x.toFixed(1)} ${p2.y.toFixed(1)}) rotate(${ang.toFixed(1)})`}
              stroke={COR.ceu}
              strokeWidth={9}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
        );
      })}

      {/* porção da beirada direita fria também girando em arco para o centro */}
      {[0, 0.45].map((off, i) => {
        const t = (off + f / 64) % 1;
        const x = interpolate(t, [0, 0.5, 1], [910, 745, 575]);
        const y = interpolate(t, [0, 0.5, 1], [1310, 1185, 1465]);
        const op = Math.sin(Math.PI * t);
        return (
          <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(t * 140).toFixed(1)})`} opacity={0.92 * op}>
            <path d={oval(0, 0, 34, 22)} fill={COR.mata} />
            <path d={oval(14, -8, 22, 13)} fill={COR.palha} />
            <path d="M-24 6l38 -8" stroke={COR.madeira} strokeWidth={5} strokeLinecap="round" />
          </g>
        );
      })}

      {/* torrão solto caindo no miolo quente na fase de despejo do forcado */}
      {solta > 0 && (
        <g
          transform={`translate(${interpolate(solta, [0, 1], [500, 545]).toFixed(1)} ${interpolate(solta, [0, 1], [1265, 1485]).toFixed(1)}) rotate(${(solta * 95).toFixed(1)})`}
          opacity={1 - solta * 0.85}
        >
          <path d={oval(0, 0, 56, 36)} fill={COR.terra} />
          <path d={oval(-18, -10, 34, 20)} fill={COR.palha} />
          <path d={oval(20, 4, 30, 18)} fill={COR.mata} />
        </g>
      )}

      {/* forcado de 4 dentes articulado */}
      <g transform={`translate(${fx.toFixed(1)} ${fy.toFixed(1)}) rotate(${rot.toFixed(1)})`}>
        {/* cabo de madeira subindo para cima-esquerda */}
        <Forma d="M-16 -460H16V-110H-16Z" cor="madeira" escura="tronco" clara="palha" sombra="lado" />
        {/* luva metálica */}
        <Forma d="M-22 -118H22V-58H-22Z" cor="azul" escura="marinho" clara="ceu" sombra="lado" />
        {/* travessa dos dentes */}
        <Forma d="M-92 -62H92V-38H-92Z" cor="azul" escura="marinho" clara="ceu" sombra="pe" />
        {/* 4 dentes curvos de aço */}
        {[-76, -26, 26, 76].map((dx, i) => (
          <path
            key={i}
            d={`M${dx} -42C${dx} 42 ${dx + (i - 1.5) * 3} 105 ${dx + (i - 1.5) * 4} 162`}
            stroke={COR.marinho}
            strokeWidth={13}
            strokeLinecap="round"
            fill="none"
          />
        ))}
        {[-76, -26, 26, 76].map((dx, i) => (
          <path
            key={`l-${i}`}
            d={`M${dx - 3} -40C${dx - 3} 40 ${dx + (i - 1.5) * 3 - 3} 100 ${dx + (i - 1.5) * 4 - 2} 154`}
            stroke={COR.ceu}
            strokeWidth={3.5}
            strokeLinecap="round"
            fill="none"
            opacity={0.55}
          />
        ))}
        {/* garfada de palha + folhas frias apoiada nos dentes durante a levantada */}
        {carrega > 0 && (
          <g transform="translate(0 78)">
            <path d={oval(0, 0, 108, 56)} fill={COR.terra} />
            <path d={oval(-34, -14, 58, 32)} fill={COR.palha} />
            <path d={oval(38, -8, 54, 30)} fill={COR.mata} />
            <path d="M-66 10l44 -12M12 -18l48 10" stroke={COR.madeira} strokeWidth={6} strokeLinecap="round" />
          </g>
        )}
      </g>
    </g>
  );
};

/** Cena 3: close expressivo na mão da avó apertando um punhado de composto — úmido na mão, sem escorrer. */
const CenaMaoComposto: React.FC<{ f: number }> = ({ f }) => {
  // entra aberta → aperta firme em punho (f = 16..52) → mostra úmido sem escorrer → reabre suave (f = 78..108)
  const entra = rampa(f, 0, 16);
  const fecha = rampa(f, 16, 52, Easing.inOut(Easing.cubic));
  const abre = rampa(f, 78, 108, Easing.inOut(Easing.cubic));
  const aperta = Math.max(0, fecha - 0.85 * abre);
  const brilhoAgua = rampa(f, 38, 56);
  // transição limpa sem nunca mostrar dedos estendidos e dobrados ao mesmo tempo
  const opAbertos = 1 - rampa(aperta, 0.42, 0.52);
  const opDobrados = rampa(aperta, 0.48, 0.58);
  const pele = "#dfa377";
  const peleEscura = "#c98558";

  return (
    <g transform={`translate(${((1 - entra) * -210).toFixed(1)} ${((1 - entra) * 160).toFixed(1)})`}>
      {/* sombra macia da mão sobre o papel */}
      <ellipse cx={565} cy={1735} rx={360} ry={54} fill={COR.terra} opacity={0.2} />

      {/* antebraço e manga da roça entrando pela esquerda inferior */}
      <g>
        <path d="M-80 1665L335 1375L470 1585L135 1940H-80Z" fill={pele} />
        <path d="M-80 1665L335 1375L470 1585L135 1940H-80Z" fill="url(#pe)" filter="url(#g-tronco)" opacity={0.34} />
        {/* manga azul dobrada no punho com detalhe de barra clara */}
        <path d="M-80 1645L195 1455L345 1678L75 1940H-80Z" fill={COR.azul} />
        <path d="M-80 1645L195 1455L345 1678L75 1940H-80Z" fill="url(#pe)" filter="url(#g-marinho)" opacity={0.62} />
        <path d="M174 1442L364 1664L324 1698L138 1476Z" fill={COR.ceu} />
        <path d="M174 1442L364 1664L324 1698L138 1476Z" fill="url(#lado)" filter="url(#g-azul)" opacity={0.5} />
      </g>

      {/* mão em concha (visão 3/4 natural, grande e expressiva) */}
      <g transform="translate(560 1350) scale(1.08)">
        {/* dedos ao fundo estendidos quando a mão está aberta (encolhem em perspectiva antes de dobrar) */}
        {opAbertos > 0.01 && (
          <g opacity={opAbertos}>
            {[
              { x: -124, y: -118, w: 66, h: 205, ang: -16 },
              { x: -46, y: -140, w: 68, h: 230, ang: -6 },
              { x: 34, y: -136, w: 66, h: 218, ang: 4 },
              { x: 112, y: -112, w: 62, h: 186, ang: 14 },
            ].map((d, i) => {
              const encurta = 1 - 0.65 * Math.min(0.55, aperta) / 0.55;
              const h = d.h * Math.max(0.35, encurta);
              return (
                <g key={i} transform={`translate(${d.x} ${(d.y + aperta * 42).toFixed(1)}) rotate(${d.ang})`}>
                  <path
                    d={`M${-d.w / 2} 14V${(-h + d.w / 2).toFixed(1)}A${d.w / 2} ${d.w / 2} 0 0 1 ${d.w / 2} ${(-h + d.w / 2).toFixed(1)}V14Z`}
                    fill={peleEscura}
                  />
                  <path
                    d={`M${-d.w / 2} 14V${(-h + d.w / 2).toFixed(1)}A${d.w / 2} ${d.w / 2} 0 0 1 ${d.w / 2} ${(-h + d.w / 2).toFixed(1)}V14Z`}
                    fill="url(#lado)"
                    filter="url(#g-tronco)"
                    opacity={0.32}
                  />
                  {/* juntas delicadas */}
                  <path d={`M${-d.w * 0.3} ${(-h * 0.48).toFixed(1)}Q0 ${(-h * 0.43).toFixed(1)} ${d.w * 0.3} ${(-h * 0.48).toFixed(1)}`} stroke={COR.tronco} strokeWidth={3} fill="none" opacity={0.35} strokeLinecap="round" />
                  <ellipse cx={0} cy={-h + 22} rx={d.w * 0.32} ry={12} fill="#edd0b8" opacity={0.65} />
                </g>
              );
            })}
          </g>
        )}

        {/* palma anatômica em concha (conectada ao punho, com base do polegar marcada) */}
        <path
          d="M-212 96C-228 -25 -158 -128 -20 -138C118 -148 214 -72 222 46C228 148 146 218 12 222C-126 226 -198 178 -212 96Z"
          fill={pele}
        />
        <path
          d="M-212 96C-228 -25 -158 -128 -20 -138C118 -148 214 -72 222 46C228 148 146 218 12 222C-126 226 -198 178 -212 96Z"
          fill="url(#pe)"
          filter="url(#g-tronco)"
          opacity={0.35}
        />
        {/* dobra da base do polegar e linhas de vida/mão experiente */}
        <g stroke={COR.tronco} strokeWidth={3.6} strokeLinecap="round" fill="none" opacity={0.3}>
          <path d="M-136 58Q-10 112 132 76" />
          <path d="M-86 126Q22 168 144 132" />
          <path d="M120 185C102 108 128 52 192 26" />
        </g>

        {/* brilho suave de umidade na palma (aparece quando o punhado é apertado) */}
        {brilhoAgua > 0.01 && <ellipse cx={8} cy={46} rx={118} ry={68} fill={COR.ceu} opacity={0.28 * brilhoAgua} />}

        {/* punhado generoso de composto escuro na palma — comprime em bolo firme ao apertar */}
        <g transform={`translate(4 -28) scale(${(1 - 0.14 * Math.max(aperta, 0.35 * abre)).toFixed(3)} ${(1 - 0.18 * Math.max(aperta, 0.35 * abre)).toFixed(3)})`}>
          <path d="M-172 34C-188 -54 -112 -130 0 -134C116 -138 188 -66 178 24C168 106 92 134 -8 130C-118 126 -160 98 -172 34Z" fill={COR.terra} />
          <path d="M-172 34C-188 -54 -112 -130 0 -134C116 -138 188 -66 178 24C168 106 92 134 -8 130C-118 126 -160 98 -172 34Z" fill="url(#pe)" filter="url(#g-noite)" opacity={0.82} />
          <path d="M-134 -12C-120 -82 -42 -118 46 -108C120 -98 154 -42 138 14Q0 -8 -134 -12Z" fill={COR.tronco} opacity={0.72} filter="url(#g-terra)" />
          <g opacity={0.86}>
            <circle cx={-82} cy={-24} r={16} fill={COR.tronco} />
            <circle cx={58} cy={-44} r={18} fill={COR.noite} opacity={0.5} />
            <circle cx={96} cy={22} r={15} fill={COR.tronco} />
            <circle cx={-28} cy={48} r={17} fill={COR.noite} opacity={0.45} />
            <path d="M-98 16l42 -14M18 -68l46 12M-22 -18l48 8M44 48l38 -12" stroke={COR.palha} strokeWidth={6} strokeLinecap="round" />
            <ellipse cx={-35} cy={-62} rx={20} ry={9} fill={COR.mata} transform="rotate(-18 -35 -62)" />
            <ellipse cx={72} cy={-6} rx={18} ry={8} fill={COR.mata} transform="rotate(24 72 -6)" />
          </g>
        </g>

        {/* dedos dobrados abraçando o composto por cima durante o aperto (silhueta de punho real!) */}
        {opDobrados > 0.01 && (
          <g opacity={opDobrados} transform={`translate(0 ${interpolate(aperta, [0.48, 1], [-45, 6], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }).toFixed(1)})`}>
            {[
              { x: -110, y: -56, w: 66, h: 122, rot: -10 },
              { x: -42, y: -68, w: 68, h: 132, rot: -3 },
              { x: 26, y: -64, w: 66, h: 128, rot: 4 },
              { x: 92, y: -52, w: 62, h: 112, rot: 12 },
            ].map((d, i) => (
              <g key={i} transform={`translate(${d.x} ${d.y}) rotate(${d.rot})`}>
                <rect x={-d.w / 2 + 5} y={8} width={d.w} height={d.h} rx={32} fill={COR.terra} opacity={0.34} />
                <rect x={-d.w / 2} y={0} width={d.w} height={d.h} rx={32} fill={pele} stroke={COR.tronco} strokeWidth={2.5} strokeOpacity={0.28} />
                <rect x={-d.w / 2} y={0} width={d.w} height={d.h} rx={32} fill="url(#pe)" filter="url(#g-tronco)" opacity={0.32} />
                {/* dobra da junta nos dedos dobrados */}
                <path d={`M${-d.w * 0.28} 44Q0 50 ${d.w * 0.28} 44`} stroke={COR.tronco} strokeWidth={3.2} fill="none" opacity={0.34} strokeLinecap="round" />
                <path d={`M${-d.w * 0.24} 54Q0 59 ${d.w * 0.24} 54`} stroke={COR.tronco} strokeWidth={2.4} fill="none" opacity={0.26} strokeLinecap="round" />
              </g>
            ))}
          </g>
        )}

        {/* polegar natural abraçando pela frente à direita */}
        <g
          transform={`translate(${interpolate(aperta, [0, 1], [218, 134]).toFixed(1)} ${interpolate(aperta, [0, 1], [96, 62]).toFixed(1)}) rotate(${interpolate(aperta, [0, 1], [28, -42]).toFixed(1)})`}
        >
          <path d="M-36 16V-126A36 36 0 0 1 36 -126V16A36 36 0 0 1 -36 16Z" fill={pele} stroke={COR.tronco} strokeWidth={2.5} strokeOpacity={0.25} />
          <path d="M-36 16V-126A36 36 0 0 1 36 -126V16A36 36 0 0 1 -36 16Z" fill="url(#lado)" filter="url(#g-tronco)" opacity={0.34} />
          <path d="M-18 -64Q0 -58 18 -64" stroke={COR.tronco} strokeWidth={3.2} fill="none" opacity={0.36} strokeLinecap="round" />
          <ellipse cx={0} cy={-124} rx={22} ry={13} fill="#edd0b8" opacity={0.7} />
        </g>

        {/* 3 gotinhas brilhantes de umidade presas na beirada do bolo — brilham SEM escorrer! */}
        {brilhoAgua > 0.02 &&
          [
            { x: -78, y: 42, r: 15 },
            { x: 4, y: 58, r: 17 },
            { x: 84, y: 40, r: 14 },
          ].map((g, i) => {
            const sc = rampa(f, 38 + i * 5, 52 + i * 5, Easing.out(Easing.back(1.6))) * (0.94 + 0.06 * Math.sin(f / 7 + i));
            return (
              <g key={i} transform={`translate(${g.x} ${g.y}) scale(${sc.toFixed(3)})`}>
                <path
                  d={`M0 ${-g.r * 1.45}C${g.r} ${-g.r * 0.2} ${g.r * 1.05} ${g.r * 0.85} 0 ${g.r}C${-g.r * 1.05} ${g.r * 0.85} ${-g.r} ${-g.r * 0.2} 0 ${-g.r * 1.45}Z`}
                  fill={COR.azul}
                />
                <path
                  d={`M0 ${-g.r * 1.25}C${g.r * 0.78} ${-g.r * 0.15} ${g.r * 0.82} ${g.r * 0.7} 0 ${g.r * 0.82}C${-g.r * 0.82} ${g.r * 0.7} ${-g.r * 0.78} ${-g.r * 0.15} 0 ${-g.r * 1.25}Z`}
                  fill={COR.ceu}
                />
                <circle cx={-g.r * 0.3} cy={g.r * 0.1} r={g.r * 0.24} fill="#fff" opacity={0.9} />
              </g>
            );
          })}
      </g>
    </g>
  );
};

// Perfil liso e abaulado da carapaça do tatuzinho em plano macro
const chaoMacro = (x: number) => 1495 - 18 * Math.sin((x - 80) / 340) + 7 * Math.cos(x / 120);
const faixaMacro = (desl = 0, ondaExtra = 0, base = 1920) =>
  `M-40 ${base}L${Array.from({ length: 60 }, (_, i) => {
    const x = -40 + (1160 * i) / 59;
    const varY = ondaExtra * Math.sin(x / 135 + 0.6) + ondaExtra * 0.4 * Math.cos(x / 62);
    return `${x.toFixed(1)} ${(chaoMacro(x) + desl + varY).toFixed(1)}`;
  }).join("L")}L1120 ${base}Z`;

const dorsoMacro = (x: number) => -142 * Math.sqrt(Math.max(0.03, 1 - Math.pow((x + 8) / 206, 2)));
const PLACAS_MACRO = [
  { xA: -158, xB: -108, legX: -130 },
  { xA: -118, xB: -67, legX: -89 },
  { xA: -77, xB: -24, legX: -47 },
  { xA: -34, xB: 19, legX: -5 },
  { xA: 10, xB: 62, legX: 37 },
  { xA: 53, xB: 103, legX: 78 },
  { xA: 94, xB: 142, legX: 118 },
];

/** Cena 4: corte de câmera macro para o chão — composto escuro e pronto, com o tatuzinho enorme em escala real de macro! */
const CenaMacroPronto: React.FC<{ f: number }> = ({ f }) => {
  const x0 = 335;
  const vel = 2.05; // caminha firme pelo plano macro em ~3,8s
  const ciclo = 26;
  const passo = vel * ciclo;
  const apoio = 0.58;
  const bx = x0 + vel * f;
  const byChao = chaoMacro(bx);
  const decl = (chaoMacro(bx + 3) - chaoMacro(bx - 3)) / 6;
  const ang = Math.atan(decl);
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const nx = sin;
  const ny = -cos;
  const altCorpo = 60;
  const cx = bx + nx * altCorpo;
  const cy = byChao + ny * altCorpo;

  const perna = (i: number, offX: number, fundo: boolean) => {
    const phi = i * 0.24 + (fundo ? 0.5 : 0);
    const u = f / ciclo - phi;
    const k = Math.floor(u);
    const t = u - k;
    let xPe: number;
    let levanta = 0;
    if (t < apoio) {
      xPe = x0 + (k + apoio / 2 + phi) * passo + offX;
    } else {
      const p = (t - apoio) / (1 - apoio);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * p);
      xPe = x0 + (k + apoio / 2 + phi + e) * passo + offX;
      levanta = 28 * Math.sin(Math.PI * p);
    }
    const yChao = chaoMacro(xPe);
    const dPe = (chaoMacro(xPe + 2) - chaoMacro(xPe - 2)) / 4;
    const aPe = Math.atan(dPe);
    const px = xPe + Math.sin(aPe) * levanta;
    const py = yChao - Math.cos(aPe) * levanta;
    const qx = cx + cos * offX - nx * 5;
    const qy = cy + sin * offX - ny * 5;
    const dir = i >= 4 ? 13 : i <= 1 ? -12 : 4;
    const mx = (qx + px) / 2 + nx * 15 + cos * dir;
    const my = (qy + py) / 2 + ny * 15 + sin * dir;
    return (
      <path
        key={`${i}-${fundo ? "b" : "f"}`}
        d={`M${qx.toFixed(1)} ${qy.toFixed(1)}L${mx.toFixed(1)} ${my.toFixed(1)}L${px.toFixed(1)} ${py.toFixed(1)}`}
        stroke={fundo ? COR.noite : COR.marinho}
        strokeWidth={fundo ? 6.5 : 8.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={fundo ? 0.44 : 0.96}
      />
    );
  };

  const ant1 = 12 * Math.sin(f / 8.5);
  const ant2 = 10 * Math.sin(f / 8.5 + 1.9);

  return (
    <g>
      {/* aroma suave de "terra de mato" (fresco, esverdeado, bem distinto do vapor quente) */}
      {[
        { x: 245, off: 0.1 },
        { x: 540, off: 0.45 },
        { x: 825, off: 0.78 },
      ].map((v, i) => {
        const t = (v.off + f / 86) % 1;
        const y = 1190 - t * 185;
        const op = Math.sin(Math.PI * t);
        return (
          <path
            key={i}
            d={`M${v.x} ${y + 72}C${v.x - 20} ${y + 44} ${v.x + 22} ${y + 20} ${v.x - 4} ${y}`}
            stroke={COR.folha}
            strokeWidth={9}
            strokeLinecap="round"
            fill="none"
            opacity={0.32 * op}
          />
        );
      })}

      {/* monte de fundo desfocado/suave de húmus pronto (escala macro de terra fofa, sem pilha inteira) */}
      <g>
        <path d={faixaMacro(-325, 28)} fill={COR.tronco} opacity={0.4} />
        <path d={faixaMacro(-245, 22)} fill={COR.terra} />
        <path d={faixaMacro(-245, 22)} fill="url(#pe)" filter="url(#g-noite)" opacity={0.85} />
        <path d={faixaMacro(-245, 22)} filter="url(#amassado)" opacity={0.55} style={{ mixBlendMode: "multiply" }} />
      </g>

      {/* brotinhos verdes saudáveis nascendo do composto pronto */}
      <g transform={`rotate(${1.6 * Math.sin(f / 17)} 108 1280)`}>
        <BrotoFresco x={108} y={1280} k={1.55} />
      </g>
      <g transform={`rotate(${1.5 * Math.sin(f / 19 + 1.1)} 955 1290)`}>
        <BrotoFresco x={955} y={1290} k={1.7} />
      </g>
      <g transform={`rotate(${1.3 * Math.sin(f / 21 + 2.1)} 1045 1355)`}>
        <BrotoFresco x={1045} y={1355} k={1.15} />
      </g>

      {/* chão macro de húmus solto e cobertura orgânica (palco contrastado sob o tatuzinho) */}
      <g>
        <path d={faixaMacro(0, 6)} fill="#c29258" />
        <path d={faixaMacro(0, 6)} fill="url(#pe)" filter="url(#g-tronco)" opacity={0.78} />
        <path d={faixaMacro(0, 6)} filter="url(#amassado)" opacity={0.4} style={{ mixBlendMode: "multiply" }} />
      </g>
      <g>
        <path d={faixaMacro(48, 18)} fill={COR.terra} />
        <path d={faixaMacro(48, 18)} fill="url(#pe)" filter="url(#g-noite)" />
        <path d={faixaMacro(48, 18)} filter="url(#amassado)" opacity={0.55} style={{ mixBlendMode: "multiply" }} />
      </g>

      {/* torrões macro de húmus escuro e folhinhas decompostas */}
      <g opacity={0.82}>
        {[
          [145, 1522, 22, 11],
          [320, 1544, 18, 9],
          [690, 1538, 24, 12],
          [855, 1524, 20, 10],
          [490, 1615, 28, 13],
          [235, 1665, 32, 14],
          [785, 1650, 26, 12],
        ].map(([x, y, rx, ry], i) => (
          <ellipse key={i} cx={x} cy={y} rx={rx} ry={ry} fill={i % 2 ? COR.noite : COR.tronco} opacity={i % 2 ? 0.45 : 0.9} />
        ))}
        <path d="M180 1535l58 -6M740 1545l64 8" stroke={COR.madeira} strokeWidth={5.5} strokeLinecap="round" opacity={0.7} />
      </g>

      {/* TATUZINHO GIGANTE EM PLANO MACRO */}
      <g>
        <g transform={`translate(${bx.toFixed(1)} ${(byChao + 6).toFixed(1)}) rotate(${((ang * 180) / Math.PI).toFixed(2)})`}>
          <ellipse cx={-4} cy={0} rx={206} ry={19} fill={COR.noite} opacity={0.42} />
        </g>

        {PLACAS_MACRO.map((pl, i) => perna(i, pl.legX, true))}
        {PLACAS_MACRO.map((pl, i) => perna(i, pl.legX, false))}

        <g transform={`translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${((ang * 180) / Math.PI).toFixed(2)})`}>
          <path d="M-188 12Q0 28 172 14Q0 2 -188 12Z" fill={COR.marinho} />

          {/* antena de trás */}
          <path
            d={`M180 -24L${(224 + ant2 * 0.35).toFixed(1)} ${(-50 + ant2 * 0.5).toFixed(1)}L${(266 + ant2 * 0.4).toFixed(1)} ${(-16 + ant2).toFixed(1)}`}
            stroke={COR.marinho}
            strokeWidth={7}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity={0.6}
          />

          {/* cauda (pleotélson) */}
          <g>
            <path d={`M-208 16C-208 -38 -182 ${dorsoMacro(-158).toFixed(1)} -148 ${dorsoMacro(-148).toFixed(1)}L-140 16Q-176 26 -208 16Z`} fill="#618296" />
            <path d="M-208 16C-190 4 -165 6 -140 16Q-176 26 -208 16Z" opacity={0.58} filter="url(#g-marinho)" />
            <path d={`M-196 -18C-184 -52 -166 ${(dorsoMacro(-158) + 10).toFixed(1)} -148 ${(dorsoMacro(-148) + 8).toFixed(1)}C-160 -40 -178 -28 -196 -18Z`} opacity={0.72} filter="url(#g-ceu)" />
            <path d={`M-208 16C-208 -38 -182 ${dorsoMacro(-158).toFixed(1)} -148 ${dorsoMacro(-148).toFixed(1)}`} stroke={COR.marinho} strokeWidth={4.5} fill="none" strokeLinecap="round" />
          </g>

          {/* 7 placas dorsais lisas sobrepostas */}
          {PLACAS_MACRO.map((pl, i) => {
            const dy = 2 * Math.sin(2 * Math.PI * (f / ciclo - i * 0.24));
            const xM = (pl.xA + pl.xB) / 2;
            const yA = dorsoMacro(pl.xA) + dy;
            const yM = dorsoMacro(xM) + dy;
            const yB = dorsoMacro(pl.xB) + dy;
            const botA = 16 + dy;
            const botB = 14 + dy;
            const dPlaca = `M${(pl.xA - 7).toFixed(1)} ${botA.toFixed(1)}C${(pl.xA - 14).toFixed(1)} ${(yA * 0.45).toFixed(1)} ${(pl.xA - 5).toFixed(1)} ${(yA + 7).toFixed(1)} ${pl.xA.toFixed(1)} ${yA.toFixed(1)}Q${xM.toFixed(1)} ${(yM - 5).toFixed(1)} ${pl.xB.toFixed(1)} ${yB.toFixed(1)}C${(pl.xB + 2).toFixed(1)} ${(yB * 0.45).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${(-10 + dy).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${botB.toFixed(1)}Q${xM.toFixed(1)} ${(22 + dy).toFixed(1)} ${(pl.xA - 7).toFixed(1)} ${botA.toFixed(1)}Z`;
            const dSombra = `M${(pl.xA - 7).toFixed(1)} ${botA.toFixed(1)}C${(pl.xA - 12).toFixed(1)} ${(yA * 0.35).toFixed(1)} ${(pl.xA + 2).toFixed(1)} ${(yA * 0.5).toFixed(1)} ${(pl.xA + 10).toFixed(1)} ${(yA * 0.12).toFixed(1)}Q${xM.toFixed(1)} ${(2 + dy).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${botB.toFixed(1)}Q${xM.toFixed(1)} ${(22 + dy).toFixed(1)} ${(pl.xA - 7).toFixed(1)} ${botA.toFixed(1)}Z`;
            const dLuz = `M${(pl.xA - 1).toFixed(1)} ${(yA * 0.72).toFixed(1)}Q${xM.toFixed(1)} ${(yM - 1).toFixed(1)} ${(pl.xB - 1).toFixed(1)} ${(yB * 0.85).toFixed(1)}L${(pl.xB - 2).toFixed(1)} ${(yB * 0.52).toFixed(1)}Q${xM.toFixed(1)} ${(yM * 0.56).toFixed(1)} ${(pl.xA - 5).toFixed(1)} ${(yA * 0.48).toFixed(1)}Z`;
            return (
              <g key={i}>
                <path d={dPlaca} fill={i % 2 === 0 ? "#7094a8" : "#66899d"} />
                <path d={dSombra} opacity={0.62} filter="url(#g-marinho)" />
                <path d={dLuz} opacity={0.78} filter="url(#g-ceu)" />
                <path d={dLuz} fill={COR.creme} opacity={0.22} />
                <path
                  d={`M${pl.xB.toFixed(1)} ${yB.toFixed(1)}Q${xM.toFixed(1)} ${(yM - 5).toFixed(1)} ${pl.xA.toFixed(1)} ${yA.toFixed(1)}C${(pl.xA - 5).toFixed(1)} ${(yA + 7).toFixed(1)} ${(pl.xA - 14).toFixed(1)} ${(yA * 0.45).toFixed(1)} ${(pl.xA - 7).toFixed(1)} ${botA.toFixed(1)}Q${xM.toFixed(1)} ${(22 + dy).toFixed(1)} ${(pl.xB - 2).toFixed(1)} ${botB.toFixed(1)}`}
                  stroke={COR.marinho}
                  strokeWidth={4.4}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* cabeça */}
          <g>
            <path d={`M136 14C138 ${(dorsoMacro(136) * 0.55).toFixed(1)} 136 ${dorsoMacro(142).toFixed(1)} 146 ${dorsoMacro(146).toFixed(1)}C178 ${(dorsoMacro(146) + 10).toFixed(1)} 200 -38 196 12Q168 24 136 14Z`} fill="#58798d" />
            <path d="M136 14Q168 0 196 12Q168 24 136 14Z" opacity={0.6} filter="url(#g-marinho)" />
            <path d="M150 -64C172 -56 186 -40 192 -20Q170 -26 150 -46Z" opacity={0.75} filter="url(#g-ceu)" />
            <path d={`M136 14C138 ${(dorsoMacro(136) * 0.55).toFixed(1)} 136 ${dorsoMacro(142).toFixed(1)} 146 ${dorsoMacro(146).toFixed(1)}C178 ${(dorsoMacro(146) + 10).toFixed(1)} 200 -38 196 12Q168 24 136 14Z`} stroke={COR.marinho} strokeWidth={4.4} fill="none" />
            <circle cx={178} cy={-24} r={10} fill={COR.noite} />
            <circle cx={182} cy={-28} r={3.5} fill={COR.creme} />
          </g>

          {/* antena da frente em cotovelo */}
          <path
            d={`M188 -14L${(235 + ant1 * 0.4).toFixed(1)} ${(-44 + ant1 * 0.5).toFixed(1)}L${(278 + ant1 * 0.45).toFixed(1)} ${(-5 + ant1).toFixed(1)}`}
            stroke={COR.marinho}
            strokeWidth={8.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <circle cx={235 + ant1 * 0.4} cy={-44 + ant1 * 0.5} r={5.4} fill={COR.marinho} />
          <circle cx={278 + ant1 * 0.45} cy={-5 + ant1} r={5} fill={COR.marinho} />
        </g>
      </g>
    </g>
  );
};

const ONDA_AUDIO = [14, 28, 46, 30, 56, 62, 36, 22, 50, 64, 48, 28, 18, 42, 58, 44, 26, 52, 60, 34, 20, 40, 52, 26];

/** Cartão compacto e legível do WhatsApp real (hitl.go: Ação: Revirada, Pilha: Pilha 01 + SIM). */
const CartaoBotComposto: React.FC<{ fLocal: number; dur: number }> = ({ fLocal, dur }) => {
  const entra = rampa(fLocal, 0, 14);
  const sai = rampa(fLocal, dur - 30, dur - 14, Easing.in(Easing.cubic));
  const y = (1 - entra + sai) * 1120;

  const tAudio = 8;
  const tBot = 36;
  const tSim = 74;
  const tOk = 96;
  const tocando = rampa(fLocal, tAudio + 4, tBot - 2, Easing.linear) * ONDA_AUDIO.length;

  const bolha = (em: number, meu?: boolean) => ({
    opacity: rampa(fLocal, em, em + 6),
    transform: `scale(${0.92 + 0.08 * rampa(fLocal, em, em + 9, Easing.out(Easing.back(1.5)))})`,
    transformOrigin: meu ? "100% 100%" : "0% 100%",
  });

  if (sai >= 1) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: ESQ,
        top: 786,
        width: LARG,
        borderRadius: 42,
        overflow: "hidden",
        background: theme.whatsappBg,
        boxShadow: "0 28px 64px -18px rgba(5,46,22,0.5)",
        fontFamily: theme.font,
        transform: `translateY(${y.toFixed(1)}px)`,
      }}
    >
      {/* cabeçalho ManejoORG */}
      <div style={{ background: "#075e54", padding: "20px 30px", display: "flex", alignItems: "center", gap: 20, color: "white" }}>
        <div style={{ width: 74, height: 74, borderRadius: 37, background: "white", display: "grid", placeItems: "center" }}>
          <LogoIcon size={60} />
        </div>
        <div>
          <div style={{ fontSize: 38, fontWeight: 700, lineHeight: 1.12 }}>ManejoORG</div>
          <div style={{ fontSize: 25, opacity: 0.85 }}>{fLocal >= tAudio + 18 && fLocal < tBot ? "digitando…" : "online"}</div>
        </div>
      </div>

      {/* mensagens */}
      <div style={{ padding: "26px 28px 30px", display: "flex", flexDirection: "column", gap: 18 }}>
        {/* 1) Áudio enviado pela produtora */}
        {fLocal >= tAudio && (
          <div
            style={{
              alignSelf: "flex-end",
              width: 710,
              background: theme.whatsappOut,
              borderRadius: 26,
              borderTopRightRadius: 6,
              padding: "20px 26px 14px",
              color: "#111b21",
              boxShadow: "0 2px 3px rgba(0,0,0,0.12)",
              ...bolha(tAudio, true),
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <svg width={44} height={50} viewBox="0 0 56 64">
                <path d="M8 6v52l44-26z" fill="#54656f" stroke="#54656f" strokeWidth={6} strokeLinejoin="round" />
              </svg>
              <div style={{ flex: 1, height: 56, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                {ONDA_AUDIO.map((h, i) => (
                  <div key={i} style={{ width: 8, height: h * 0.8, borderRadius: 4, background: i < tocando ? theme.primary : "#9db8a0" }} />
                ))}
              </div>
            </div>
            <div style={{ marginTop: 12, fontSize: 38, fontWeight: 700, lineHeight: 1.25 }}>“Virei a pilha 01 hoje”</div>
          </div>
        )}

        {/* 2) Confirmação real do bot (rótulos exatos do hitl.go) */}
        {fLocal >= tBot && (
          <div
            style={{
              alignSelf: "flex-start",
              width: 750,
              background: theme.white,
              borderRadius: 26,
              borderTopLeftRadius: 6,
              padding: "22px 26px 16px",
              fontSize: 38,
              lineHeight: 1.32,
              color: "#111b21",
              boxShadow: "0 2px 3px rgba(0,0,0,0.12)",
              ...bolha(tBot),
            }}
          >
            <div style={{ fontFamily: EMOJI, fontWeight: 800 }}>📝 Confirmar compostagem?</div>
            <div style={{ margin: "12px 0" }}>
              <div>• <b>Ação:</b> Revirada</div>
              <div>• <b>Pilha:</b> Pilha 01</div>
            </div>
            <div>Responda <b>SIM</b> para salvar.</div>
          </div>
        )}

        {/* 3) Resposta SIM */}
        {fLocal >= tSim && (
          <div
            style={{
              alignSelf: "flex-end",
              background: theme.whatsappOut,
              borderRadius: 26,
              borderTopRightRadius: 6,
              padding: "16px 32px",
              fontSize: 40,
              fontWeight: 800,
              color: "#111b21",
              boxShadow: "0 2px 3px rgba(0,0,0,0.12)",
              ...bolha(tSim, true),
            }}
          >
            SIM
          </div>
        )}

        {/* 4) Registro salvo */}
        {fLocal >= tOk && (
          <div
            style={{
              alignSelf: "flex-start",
              width: 740,
              background: theme.white,
              borderRadius: 26,
              borderTopLeftRadius: 6,
              padding: "18px 26px",
              fontSize: 38,
              fontWeight: 700,
              color: "#111b21",
              boxShadow: "0 2px 3px rgba(0,0,0,0.12)",
              ...bolha(tOk),
            }}
          >
            <span style={{ fontFamily: EMOJI }}>✅</span> Revirada da Pilha 01 registrada!
          </div>
        )}
      </div>
    </div>
  );
};

export const ReelEducaCompostagem: React.FC = () => {
  const f = useCurrentFrame();
  const m = meta["educa-compostagem"];
  const [c0, c1, c2, c3, c4, c5] = m.cenas;
  const total = m.total;
  const falas = m.cenas.flatMap((c) => c.falas);

  // trilha baixa sob a voz e emenda suave no fim para loop limpo
  const trilha = (q: number) =>
    falas.reduce(
      (v, x) =>
        Math.min(
          v,
          0.22 -
            0.13 *
              interpolate(q, [x.de - 6, x.de, x.de + x.dur, x.de + x.dur + 8], [0, 1, 1, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              }),
        ),
      0.22,
    ) * interpolate(q, [0, 8, total - 18, total], [0.55, 1, 1, 0.55], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const naPilhaInicial = f < c3.de;
  const naMao = f >= c3.de && f < c4.de;
  const noMacro = f >= c4.de && f < c5.de;
  const noApp = f >= c5.de;

  // Mergulho do vergalhão (nunca sobe sobre o título nem sobre a marca):
  // - Cena 0 (f=0..64): parte de MERGULHO_LOOP (0.50) até 1.0 (fundo no miolo)
  // - Cena 1 (c1.de..c2.de): cravado em 1.0 enquanto o miolo esquenta
  // - Cena 2 (c2.de..c2.de+14): levanta suavemente até 0.55 sumindo por opacidade antes do forcado
  // - Cena 5 final (total-24..total): reaparece deslizando de 0.12 até MERGULHO_LOOP (0.50) -> loop exato com f=0!
  const mergulhoCena01 =
    f < c2.de
      ? interpolate(rampa(f, 0, 64, Easing.out(Easing.cubic)), [0, 1], [MERGULHO_LOOP, 1])
      : interpolate(rampa(f, c2.de, c2.de + 14, Easing.in(Easing.cubic)), [0, 1], [1, 0.52]);
  const opacidadeFerro01 = f < c2.de ? 1 : 1 - rampa(f, c2.de + 2, c2.de + 14);

  const mergulhoLoopFinal = interpolate(rampa(f, total - 24, total, Easing.in(Easing.quad)), [0, 1], [0.08, MERGULHO_LOOP]);
  const opacidadeFerroFinal = rampa(f, total - 24, total - 12);

  const calor =
    f < c1.de
      ? 0
      : f < c2.de
        ? rampa(f, c1.de, c1.de + 52)
        : 0.72 * (1 - 0.25 * rampa(f, c2.de, c3.de));

  const selo65 =
    f >= c1.de + 22 && f < c2.de
      ? rampa(f, c1.de + 22, c1.de + 38, Easing.out(Easing.back(1.4))) * (1 - rampa(f, c2.de - 8, c2.de))
      : 0;

  // crossfade do texto no fechamento do loop (últimos 16 quadros voltam pro título da abertura)
  const voltaTitulo = rampa(f, total - 18, total - 2);

  return (
    <AbsoluteFill>
      <FundoCena id="compostagem" />

      <Quadro>
        <FiltrosPapel />
        {/* Cenas 0, 1 e 2: pilha enorme em corte */}
        {naPilhaInicial && (
          <PilhaGrande
            f={f}
            calor={calor}
            mergulhoFerro={mergulhoCena01}
            opacidadeFerro={opacidadeFerro01}
            mostraFerro={f < c2.de + 14}
            mostraSelo65={selo65}
            revirando={f >= c2.de ? 1 : 0}
          />
        )}

        {/* Cena 3: close na mão apertando o punhado */}
        {naMao && <CenaMaoComposto f={f - c3.de} />}

        {/* Cena 4: corte macro pro chão com composto maduro e tatuzinho gigante */}
        {noMacro && <CenaMacroPronto f={f - c4.de} />}

        {/* Cena 5: pilha de volta ao fundo; nos últimos 24 quadros o ferro entra de novo emendando no frame 0 */}
        {noApp && (
          <PilhaGrande
            f={f}
            calor={0}
            mergulhoFerro={mergulhoLoopFinal}
            opacidadeFerro={opacidadeFerroFinal}
            mostraFerro={f >= total - 24}
            mostraSelo65={0}
            revirando={0}
          />
        )}
      </Quadro>

      {/* Marca centralizada no topo */}
      <MarcaCentro cor={COR.noite} fim={c5.de + 4} />

      {/* Textos de cada cena (esquerda 96 px, margem dupla garantida) */}
      {f < c1.de && (
        <BlocoTexto
          linhas={["Enfie um ferro", "na pilha."]}
          sub={["Dá pra segurar?"]}
          size={122}
          em={-22}
          subEm={c0.falas[0].de + Math.round(c0.falas[0].dur * 0.56)}
          opacidade={1 - rampa(f, c1.de - 6, c1.de)}
        />
      )}

      {f >= c1.de && f < c2.de && (
        <BlocoTexto
          linhas={["Quente demais?"]}
          sub={["Ótimo — hora de revirar."]}
          size={118}
          em={c1.de}
          subEm={c1.de + 44}
          opacidade={1 - rampa(f, c2.de - 6, c2.de)}
        />
      )}

      {f >= c2.de && f < c3.de && (
        <BlocoTexto
          linhas={["Revirar põe ar", "lá dentro."]}
          sub={["Beirada fria pro meio quente."]}
          size={116}
          em={c2.de}
          subEm={c2.de + 46}
          opacidade={1 - rampa(f, c3.de - 6, c3.de)}
        />
      )}

      {f >= c3.de && f < c4.de && (
        <BlocoTexto
          linhas={["Aperte um", "punhado:"]}
          sub={["úmido na mão, sem escorrer."]}
          size={118}
          em={c3.de}
          subEm={c3.de + 32}
          opacidade={1 - rampa(f, c4.de - 6, c4.de)}
        />
      )}

      {f >= c4.de && f < c5.de && (
        <BlocoTexto
          linhas={["Escuro e cheiro", "de terra de mato?"]}
          sub={["Está pronto."]}
          size={98}
          em={c4.de}
          subEm={c4.de + 58}
          opacidade={1 - rampa(f, c5.de - 6, c5.de)}
        />
      )}

      {f >= c5.de && (
        <>
          <BlocoTexto
            linhas={["Revirou?", "Mande um áudio."]}
            sub={["manejo.fyto.io"]}
            size={104}
            em={c5.de}
            subEm={c5.de + 44}
            opacidade={1 - voltaTitulo}
          />
          {voltaTitulo > 0.01 && (
            <BlocoTexto linhas={["Enfie um ferro", "na pilha."]} size={122} em={-22} opacidade={voltaTitulo} />
          )}
          <CartaoBotComposto fLocal={f - c5.de} dur={c5.dur} />
        </>
      )}

      {/* Áudio: trilha, falas e efeitos sonoros */}
      <Audio src={staticFile("audio/tutorial-educa-compostagem/music.mp3")} volume={trilha} />
      {falas.map((x) => (
        <Sequence key={x.arquivo} from={x.de} layout="none">
          <Audio src={staticFile(x.arquivo)} />
        </Sequence>
      ))}
      <Som em={0} nome="whoosh" volume={0.28} />
      <Som em={c1.de + 22} nome="pop" volume={0.32} />
      <Som em={c2.de + 6} nome="whoosh" volume={0.28} />
      <Som em={c3.de} nome="whoosh" volume={0.24} />
      <Som em={c4.de} nome="pop" volume={0.28} />
      <Som em={c5.de} nome="whoosh" volume={0.28} />
      <Som em={c5.de + 8} nome="send" volume={0.35} />
      <Som em={c5.de + 36} nome="receive" volume={0.3} />
      <Som em={c5.de + 74} nome="send" volume={0.35} />
      <Som em={c5.de + 96} nome="receive" volume={0.3} />
      <Som em={c5.de + 102} nome="chime" volume={0.22} />
    </AbsoluteFill>
  );
};
