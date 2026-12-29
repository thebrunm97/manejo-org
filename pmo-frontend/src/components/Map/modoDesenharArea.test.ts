import { describe, it, expect, vi } from 'vitest';
import { modoDesenharArea } from './modoDesenharArea';

const A = [-48.1, -18.1], B = [-48.2, -18.1], C = [-48.2, -18.2];
const desenho = (...pontos: number[][]) => ({
    polygon: { coordinates: [[...pontos, pontos[pontos.length - 1]]], changed: vi.fn() },
    currentVertexPosition: pontos.length,
});

describe('desenho da área do talhão', () => {
    it('desfazer tira só o último ponto', () => {
        const estado = desenho(A, B, C);
        modoDesenharArea.onTrash(estado);
        expect(estado.currentVertexPosition).toBe(2);
        expect(estado.polygon.coordinates).toEqual([[A, B, B]]);
    });

    it('desfazer até o fim deixa pronto para recomeçar', () => {
        const estado = desenho(A);
        modoDesenharArea.onTrash(estado);
        modoDesenharArea.onTrash(estado);
        expect(estado.currentVertexPosition).toBe(0);
        expect(estado.polygon.coordinates).toEqual([[]]);
    });

    it('tocar de novo no mesmo canto não encerra um desenho incompleto', () => {
        const contexto = { ...modoDesenharArea, changeMode: vi.fn(), updateUIClasses: vi.fn() };
        const estado = desenho(A, B);
        contexto.clickAnywhere(estado, { lngLat: { lng: B[0], lat: B[1] } });
        contexto.clickOnVertex(estado);
        expect(contexto.changeMode).not.toHaveBeenCalled();
        expect(estado.currentVertexPosition).toBe(2);
    });
});
