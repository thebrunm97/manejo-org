import { describe, expect, it } from 'vitest';
import { buildDraftTalhaoGeoJSON } from './draftTalhaoGeojson';

const POLIGONO = {
    type: 'Polygon' as const,
    coordinates: [[[-48.27, -18.91], [-48.26, -18.91], [-48.26, -18.92], [-48.27, -18.91]]],
};

describe('buildDraftTalhaoGeoJSON', () => {
    it('devolve coleção vazia quando não há rascunho', () => {
        expect(buildDraftTalhaoGeoJSON(null).features).toHaveLength(0);
        expect(buildDraftTalhaoGeoJSON(undefined).features).toHaveLength(0);
    });

    it('aceita geometria em string JSON e aplica as cores escolhidas', () => {
        const fc = buildDraftTalhaoGeoJSON({
            geometry: JSON.stringify(POLIGONO),
            fillColor: '#f59e0b',
            borderColor: '#b45309',
        });
        expect(fc.features).toHaveLength(1);
        expect(fc.features[0].geometry).toEqual(POLIGONO);
        expect(fc.features[0].properties).toEqual({
            fillColor: '#f59e0b',
            borderColor: '#b45309',
        });
    });

    it('ignora JSON inválido sem quebrar o mapa', () => {
        expect(buildDraftTalhaoGeoJSON({ geometry: '{invalido' }).features).toHaveLength(0);
    });
});
