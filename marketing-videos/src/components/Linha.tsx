import { Easing, useCurrentFrame } from "remotion";
import { rampa } from "./Conversa";

// Linha de título que sobe de trás de uma máscara, no ritmo da fala.
export const Linha: React.FC<{ em: number; children: React.ReactNode }> = ({ em, children }) => {
  const p = rampa(useCurrentFrame(), em, em + 13, Easing.out(Easing.cubic));
  return (
    <div style={{ overflow: "hidden", whiteSpace: "nowrap", padding: "0 0.1em 0.16em 0", marginBottom: "-0.16em" }}>
      <div style={{ transform: `translateY(${(1 - p) * 120}%)` }}>{children}</div>
    </div>
  );
};
