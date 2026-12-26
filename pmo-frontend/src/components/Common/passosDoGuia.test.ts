import { describe, it, expect } from 'vitest';
import { ALVO_BOTAO_MENU, PASSOS, passosDaTela } from './passosDoGuia';

describe('guia do painel', () => {
    it('no celular mostra o botão do menu antes dos itens de dentro dele', () => {
        const passos = passosDaTela(() => true);
        const botao = passos.findIndex(p => p.alvo === ALVO_BOTAO_MENU);
        expect(botao).toBeGreaterThan(-1);
        expect(passos.findIndex(p => p.noMenu)).toBe(botao + 1);
    });

    it('deixa de fora o item que a pessoa não tem no menu', () => {
        const alvos = passosDaTela(alvo => alvo !== 'menu-mapa').map(p => p.alvo);
        expect(alvos).not.toContain('menu-mapa');
        expect(alvos).toHaveLength(PASSOS.length - 1);
    });

    it('não cria passo sem alvo na tela', () => {
        expect(passosDaTela()).toEqual([]);
    });
});
