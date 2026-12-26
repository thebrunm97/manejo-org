/**
 * Aplica a máscara (99) 99999-9999 a uma string de telefone.
 * Aceita e formata corretamente se houver código de país "55" copiado/digitado.
 * @param value - String de entrada (pode conter caracteres não numéricos)
 * @returns String formatada
 */
export const formatPhoneBR = (value: string): string => {
    if (!value) return '';

    // Remove tudo que não é número
    let numbers = value.replace(/\D/g, '');

    // Se começa com 55 e tem 12 ou mais dígitos, trata o 55 como DDI
    let prefix = '';
    if (numbers.startsWith('55') && numbers.length >= 12) {
        prefix = '+55 ';
        numbers = numbers.substring(2);
    }

    // Limita o resto a 11 dígitos
    const limitedDigits = numbers.slice(0, 11);

    if (limitedDigits.length === 0) return prefix.trim();

    // Aplica a máscara progressivamente
    if (limitedDigits.length <= 2) {
        return prefix + `(${limitedDigits}`;
    }
    if (limitedDigits.length <= 6) {
        return prefix + `(${limitedDigits.slice(0, 2)}) ${limitedDigits.slice(2)}`;
    }
    if (limitedDigits.length <= 10) {
        return prefix + `(${limitedDigits.slice(0, 2)}) ${limitedDigits.slice(2, 6)}-${limitedDigits.slice(6)}`;
    }
    return prefix + `(${limitedDigits.slice(0, 2)}) ${limitedDigits.slice(2, 7)}-${limitedDigits.slice(7)}`;
};

/**
 * Telefone para exibir e editar, de qualquer país atendido. Nunca corta
 * dígitos: é por este número que o bot reconhece a pessoa.
 */
export const formatarTelefone = (valor: string): string => {
    const numeros = (valor || '').replace(/\D/g, '');
    // Moçambique: 258 + 9 dígitos (celular começa com 8)
    if (/^2588\d{0,8}$/.test(numeros)) {
        const local = numeros.slice(3);
        return ['+258', local.slice(0, 2), local.slice(2, 5), local.slice(5)].filter(Boolean).join(' ');
    }
    const comPais = numeros.startsWith('55') && numeros.length >= 12;
    const cabeNaMascaraBR = numeros.length <= (comPais ? 13 : 11);
    return cabeNaMascaraBR ? formatPhoneBR(numeros) : `+${numeros.slice(0, 15)}`;
};
