import { describe, it, expect } from 'vitest';
import { destinoSeguro } from './AuthCallback';

describe('destinoSeguro', () => {
    it('aceita só destinos da lista', () => {
        expect(destinoSeguro('/caderno')).toBe('/caderno');
        expect(destinoSeguro('/mapa')).toBe('/mapa');
        // "/" abre a página de divulgação: nenhum link pode terminar nela.
        expect(destinoSeguro(null)).toBe('/mapa');
        expect(destinoSeguro('//evil.com')).toBe('/dashboard');
        expect(destinoSeguro('https://evil.com')).toBe('/dashboard');
        expect(destinoSeguro('/admin')).toBe('/dashboard');
    });
});
