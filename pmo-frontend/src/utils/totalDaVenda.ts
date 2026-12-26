/** Quantidade x preço por unidade, em centavos certos. Sem um dos dois, não há conta. */
export function totalDaVenda(venda: { quantidade?: string; valorUnitario?: string }): number | undefined {
    const total = parseFloat(venda.quantidade ?? '') * parseFloat(venda.valorUnitario ?? '');
    return total > 0 ? Math.round((total + Number.EPSILON) * 100) / 100 : undefined;
}
