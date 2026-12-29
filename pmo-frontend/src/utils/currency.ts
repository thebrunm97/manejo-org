/**
 * Símbolo de moeda usado na UI. Configurável via VITE_CURRENCY_SYMBOL, com
 * "R$" como padrão — zero mudança de comportamento até a env ser setada.
 *
 * Existe para internacionalização (ex.: expansão para Moçambique, Metical
 * "MT"): antes disto, o símbolo estava hardcoded em ~9 componentes
 * diferentes. Trocar de moeda hoje é só essa env var. Quando o produto
 * precisar de moeda por propriedade/conta (decisão de produto ainda
 * pendente), este é o único ponto que muda para ler de lá em vez do
 * ambiente — os componentes que usam CURRENCY_SYMBOL/formatCurrency
 * continuam iguais.
 */
export const CURRENCY_SYMBOL: string =
    (import.meta.env.VITE_CURRENCY_SYMBOL as string | undefined)?.trim() || 'R$';

/** Formata um valor monetário com o símbolo configurado, ex.: "R$ 1.234,56". */
export function formatCurrency(value: number | null | undefined, decimals = 2): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '---';
    return `${CURRENCY_SYMBOL} ${value.toFixed(decimals)}`;
}

/** Valor no jeito que se escreve aqui: "R$ 1.234,56" ou "-R$ 40,00". */
export const dinheiro = (valor: number): string => {
    const texto = Math.abs(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${valor <= -0.005 ? '-' : ''}${CURRENCY_SYMBOL} ${texto}`;
};
