import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const politica = (arquivo: string) => readFileSync(arquivo, 'utf8').match(/default-src 'self'[^"]*/)?.[0];

describe('política de segurança (CSP)', () => {
    it('libera o worker do MapLibre: sem ele o mapa abre, mas sem o contorno dos talhões', () => {
        expect(politica('Caddyfile')).toMatch(/worker-src [^;]*blob:/);
    });

    it('é a mesma em produção (Caddy) e na prévia (Vercel)', () => {
        expect(politica('vercel.json')).toBe(politica('Caddyfile'));
    });
});
