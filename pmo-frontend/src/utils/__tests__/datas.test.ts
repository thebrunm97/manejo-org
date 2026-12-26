import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { campoDaData, diaDoCampo, diaLocal } from '../datas';

describe('datas no fuso do Brasil', () => {
    const fuso = process.env.TZ;
    beforeAll(() => { process.env.TZ = 'America/Sao_Paulo'; });
    afterAll(() => {
        if (fuso === undefined) delete process.env.TZ;
        else process.env.TZ = fuso;
    });

    it('às 21h30 do dia 26 ainda é dia 26', () => {
        const noite = new Date('2026-12-27T00:30:00Z');
        expect(noite.toISOString().slice(0, 10)).toBe('2026-12-27'); // o erro antigo
        expect(diaLocal(noite)).toBe('2026-12-26');
        expect(diaDoCampo('2026-12-26T21:30')).toBe('2026-12-26');
    });

    it('editar um registro não muda o dia', () => {
        expect(campoDaData('2026-12-26')).toBe('2026-12-26T12:00');
        expect(diaDoCampo(campoDaData('2026-12-26'))).toBe('2026-12-26');
        expect(campoDaData('2026-12-27T00:30:00Z')).toBe('2026-12-26T21:30');
    });
});
