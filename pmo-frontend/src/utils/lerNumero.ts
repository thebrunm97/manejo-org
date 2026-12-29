/** "1.200,5" e "1200.5" → 1200.5; "1.200" → 1200 (milhar, como se escreve no Brasil). */
export const lerNumero = (texto: string): number => {
    const limpo = texto.trim();
    const normal = limpo.includes(',')
        ? limpo.replace(/\./g, '').replace(',', '.')
        : /^[1-9]\d{0,2}(\.\d{3})+$/.test(limpo) ? limpo.replace(/\./g, '') : limpo;
    const numero = Number(normal);
    return Number.isFinite(numero) && numero > 0 ? numero : 0;
};
