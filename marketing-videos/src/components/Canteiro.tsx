import { Easing, interpolate, useCurrentFrame } from "remotion";

// Canteiro desenhado: a mesma cena acompanha o vídeo inteiro, enchendo no
// plantio e esvaziando na colheita, enquanto o sol se põe.
const Couve: React.FC = () => (
  <g>
    {([[-62, 0.82, "#3f7f63"], [62, 0.82, "#3f7f63"], [-30, 1, "#4f9a78"], [32, 1, "#4f9a78"], [0, 1.08, "#67b38d"]] as const).map(([r, s, c], i) => (
      <g key={i} transform={`rotate(${r}) scale(${s})`}>
        <path d="M0 0C-4-30-3-60 0-92" stroke="#d5ecd9" strokeWidth={7} strokeLinecap="round" fill="none" />
        <path d="M0-34C-20-36-34-50-30-68C-44-80-40-102-26-108C-22-126-8-134 0-130C8-134 22-126 26-108C40-102 44-80 30-68C34-50 20-36 0-34Z" fill={c} />
        <path d="M0-30V-112M0-60L-17-76M0-60L17-76M0-84L-13-98M0-84L13-98" stroke="#d5ecd9" strokeWidth={4} strokeLinecap="round" fill="none" />
      </g>
    ))}
  </g>
);

const Alface: React.FC = () => (
  <g>
    <path d="M-84-14C-100-34-92-54-78-58C-82-80-62-96-46-90C-40-112-14-120 0-108C14-120 40-112 46-90C62-96 82-80 78-58C92-54 100-34 84-14C60 6-60 6-84-14Z" fill="#6fae2e" />
    <path d="M-62-12C-76-30-66-46-54-48C-56-66-38-76-26-70C-18-88 18-88 26-70C38-76 56-66 54-48C66-46 76-30 62-12C40 2-40 2-62-12Z" fill="#92cc45" />
    <path d="M-34-12C-42-28-34-38-24-38C-20-54 20-54 24-38C34-38 42-28 34-12C20-4-20-4-34-12Z" fill="#bfe573" />
  </g>
);

const FILAS = [
  { y: 1500, s: 0.62, n: 8 },
  { y: 1660, s: 0.95, n: 6 },
  { y: 1870, s: 1.4, n: 4 },
];
const TOTAL = FILAS.reduce((a, f) => a + f.n, 0);

/** Arredonda para plantas inteiras: sem isso sobra uma muda pela metade. */
export const plantasInteiras = (parte: number) => Math.round(parte * TOTAL) / TOTAL;

export const Canteiro: React.FC<{ planta: "couve" | "alface"; cheio: number; sol: number }> = ({ planta, cheio, sol }) => {
  const f = useCurrentFrame();
  const Planta = planta === "couve" ? Couve : Alface;
  let k = 0;
  return (
    <svg width={1080} height={1920} style={{ position: "absolute", inset: 0 }}>
      <rect width={1080} height={1920} fill="#dff0e4" />
      <circle cx={800} cy={1160 + sol * 130} r={120} fill="#f7c948" />
      <path d="M0 1300C160 1210 320 1220 500 1275C700 1335 900 1240 1080 1265V1920H0Z" fill="#8fc49a" />
      <path d="M0 1370C260 1300 520 1390 760 1340C900 1312 1000 1330 1080 1350V1920H0Z" fill="#4f9a5f" />
      <path d="M0 1450C300 1425 780 1425 1080 1450V1920H0Z" fill="#7c3a22" />
      {FILAS.map((r, i) => (
        <path key={i} d={`M-20 ${r.y + 34 * r.s}C300 ${r.y - 34 * r.s} 780 ${r.y - 34 * r.s} 1100 ${r.y + 34 * r.s}V${r.y + 110 * r.s}H-20Z`} fill={["#8d4629", "#99502f", "#a65a37"][i]} />
      ))}
      {FILAS.map((r) =>
        Array.from({ length: r.n }, (_, i) => {
          const x = ((i + 0.5) * 1080) / r.n;
          const y = r.y - 8 * r.s + 34 * r.s * Math.pow((x - 540) / 540, 2);
          const p = interpolate(cheio * TOTAL - k++, [0, 1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.back(1.7)) });
          const balanco = Math.sin(f / 22 + i * 1.3 + r.y) * 1.6;
          return (
            <g key={`${r.y}-${i}`}>
              <ellipse cx={x} cy={y + 2} rx={34 * r.s} ry={10 * r.s} fill="#5c2816" />
              {p > 0 && (
                <g transform={`translate(${x} ${y}) rotate(${balanco}) scale(${r.s * p})`}>
                  <Planta />
                </g>
              )}
            </g>
          );
        }),
      )}
    </svg>
  );
};
