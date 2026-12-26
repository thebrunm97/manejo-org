/**
 * Datas de calendário ("em que dia foi feito"), sempre no fuso de quem usa.
 *
 * `toISOString()` converte para UTC: no Brasil, depois das 21h, ela já devolve
 * o dia seguinte. E `new Date('2026-12-26')` é meia-noite em UTC, que no Brasil
 * ainda é dia 25. Para mostrar uma data, use `formatDateBR`.
 */

/** AAAA-MM-DD de um instante, no fuso local. */
export const diaLocal = (data: Date = new Date()): string => {
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const dia = String(data.getDate()).padStart(2, '0');
    return `${data.getFullYear()}-${mes}-${dia}`;
};

/** O dia escrito num campo `datetime-local` ("2026-12-26T21:30"), sem converter fuso. */
export const diaDoCampo = (dataHora: string): string => dataHora.slice(0, 10);

/** Valor de `datetime-local` para uma data que veio do banco. */
export const campoDaData = (data: string): string =>
    /^\d{4}-\d{2}-\d{2}$/.test(data)
        ? `${data}T12:00` // coluna `date`: não há hora guardada
        : new Date(data).toLocaleString('sv').slice(0, 16).replace(' ', 'T');
