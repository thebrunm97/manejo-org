import { describe, it, expect } from 'vitest';
import { areaDoTalhao, formatArea } from '../areaDoTalhao';
import { baseDaApi } from '../../services/goApiClient';

const quadrado = { type: 'Polygon', coordinates: [[[-48.271, -18.901], [-48.27, -18.901], [-48.27, -18.9], [-48.271, -18.9], [-48.271, -18.901]]] };

describe('areaDoTalhao', () => {
    it('acha a área em qualquer um dos campos', () => {
        expect(formatArea(areaDoTalhao({ area_ha: 1.365444659815029, area_total_m2: null }))).toBe('1,37 ha');
        expect(formatArea(areaDoTalhao({ area_ha: null, area_total_m2: 11510.23 }))).toBe('1,15 ha');
        expect(formatArea(areaDoTalhao({ area_ha: 0.71, area_total_m2: 7062.62 }))).toBe('7.063 m²');
    });
    it('sem área gravada, mede o desenho, em objeto ou texto', () => {
        const m2 = areaDoTalhao({ geometry: quadrado });
        expect(m2).toBeGreaterThan(11000);
        expect(m2).toBeLessThan(12500);
        expect(areaDoTalhao({ geometry: JSON.stringify(quadrado) })).toBe(m2);
    });
    it('sem área e sem desenho, não inventa zero', () => expect(formatArea(areaDoTalhao({ area_ha: 0 }))).toBe('— m²'));
});

it('na prévia a API usa o próprio endereço; em produção, o do backend', () => {
    expect(baseDaApi('manejo-org-x.vercel.app')).toBe('');
    expect(baseDaApi('manejo.fyto.io')).not.toBe('');
});
