import { describe, it, expect } from 'vitest';
import { ALVO_BOTAO_MENU, GUIAS, passosDaTela, temGuia, type TelaComGuia } from './passosDoGuia';

describe('guia do painel', () => {
    it('no celular mostra o botão do menu antes dos itens de dentro dele', () => {
        const passos = passosDaTela('painel', () => true);
        const botao = passos.findIndex(p => p.alvo === ALVO_BOTAO_MENU);
        expect(botao).toBeGreaterThan(-1);
        expect(passos.findIndex(p => p.noMenu)).toBe(botao + 1);
    });

    it('deixa de fora o item que a pessoa não tem no menu', () => {
        const alvos = passosDaTela('painel', alvo => alvo !== 'menu-mapa').map(p => p.alvo);
        expect(alvos).not.toContain('menu-mapa');
        expect(alvos).toHaveLength(GUIAS.painel.passos.length - 1);
    });

    it('não cria passo sem alvo na tela', () => {
        for (const tela of Object.keys(GUIAS) as TelaComGuia[]) expect(passosDaTela(tela)).toEqual([]);
    });

    it('cada tela guarda sozinha se o tutorial já foi visto', () => {
        const chaves = Object.values(GUIAS).map(g => g.chave);
        expect(new Set(chaves).size).toBe(chaves.length);
        expect(GUIAS.painel.chave).toBe('hasSeenTour');
    });

    it('o botão "?" só aparece onde há tutorial', () => {
        expect(temGuia('/mapa/')).toBe(true);
        expect(temGuia('/coop/organizacoes')).toBe(true);
        expect(temGuia('/coop/organizacao/minha')).toBe(true);
        expect(temGuia('/coop/organizacao/minha/demandas')).toBe(true);
        expect(temGuia('/coop/organizacao/minha/outra')).toBe(false);
        expect(temGuia('/changelog')).toBe(false);
    });
});
