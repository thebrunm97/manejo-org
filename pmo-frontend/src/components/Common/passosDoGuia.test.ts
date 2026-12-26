import { describe, it, expect } from 'vitest';
import { montarPassos } from './passosDoGuia';

const alvos = (escondido: string) =>
    montarPassos(id => id !== escondido).map(p => p.element);

describe('guia do painel', () => {
    it('no celular aponta para o botão do menu, não para o menu lateral escondido', () => {
        const passos = alvos('tour-sidebar-map');
        expect(passos).toContain('#tour-menu-button');
        expect(passos).not.toContain('#tour-sidebar-map');
    });

    it('no computador aponta para o mapa no menu lateral', () => {
        const passos = alvos('tour-menu-button');
        expect(passos).toContain('#tour-sidebar-map');
        expect(passos).not.toContain('#tour-menu-button');
    });

    it('não cria passo sem alvo na tela', () => {
        expect(montarPassos()).toEqual([]);
    });
});
