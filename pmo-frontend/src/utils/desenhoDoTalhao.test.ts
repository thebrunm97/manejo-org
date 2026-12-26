import { describe, expect, it } from 'vitest';
import { culturaDoTalhao, desenhoDoTalhao } from './desenhoDoTalhao';

const quadrado = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };

describe('desenhoDoTalhao', () => {
    it('desenha igual nos formatos gravados no banco', () => {
        const d = desenhoDoTalhao(quadrado, 40, 4);
        expect(d).toBe('M4.0 36.0L36.0 36.0L36.0 4.0L4.0 4.0L4.0 36.0Z');
        expect(desenhoDoTalhao(JSON.stringify(quadrado), 40, 4)).toBe(d);
        expect(desenhoDoTalhao({ type: 'Feature', geometry: quadrado }, 40, 4)).toBe(d);
        expect(desenhoDoTalhao({ type: 'MultiPolygon', coordinates: [quadrado.coordinates] }, 40, 4)).toBe(d);
    });

    it('sem desenho válido devolve null', () => {
        for (const g of [null, undefined, '', 'lixo', {}, { type: 'Polygon', coordinates: [] }, { type: 'Polygon', coordinates: [[[1, 1], [1, 1], [1, 1]]] }]) {
            expect(desenhoDoTalhao(g, 40)).toBeNull();
        }
    });
});

describe('culturaDoTalhao', () => {
    it('separa o consórcio e trata a falta de cultura', () => {
        expect(culturaDoTalhao('Café+Banana + Pupunha')).toBe('Café + Banana + Pupunha');
        expect(culturaDoTalhao('Não informada')).toBe('Sem cultura definida');
        expect(culturaDoTalhao(null)).toBe('Sem cultura definida');
    });
});
