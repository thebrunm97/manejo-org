import { describe, expect, it, vi } from 'vitest';
import { ehErroDeModuloAntigo, tentarRecarregarPorModuloAntigo } from '../recarregarModuloAntigo';

function criarStorageMemoria() {
    const dados = new Map<string, string>();
    return {
        getItem: (k: string) => dados.get(k) ?? null,
        setItem: (k: string, v: string) => {
            dados.set(k, v);
        },
    };
}

describe('recarregarModuloAntigo', () => {
    it('reconhece erros de módulo dinâmico antigo nos principais navegadores', () => {
        expect(ehErroDeModuloAntigo(new TypeError('Failed to fetch dynamically imported module: https://manejo.fyto.io/assets/LiveChatMonitor-abc.js'))).toBe(true);
        expect(ehErroDeModuloAntigo(new Error('Importing a module script failed.'))).toBe(true);
        expect(ehErroDeModuloAntigo(new Error('error loading dynamically imported module'))).toBe(true);
        expect(ehErroDeModuloAntigo(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true);
    });

    it('ignora erros comuns da aplicação', () => {
        expect(ehErroDeModuloAntigo(new Error('Cannot read properties of undefined'))).toBe(false);
        expect(ehErroDeModuloAntigo(null)).toBe(false);
    });

    it('recarrega uma vez e bloqueia repetição dentro da janela de 30s', () => {
        const storage = criarStorageMemoria();
        const recarregar = vi.fn();
        let relogio = 100_000;

        expect(tentarRecarregarPorModuloAntigo({ storage, recarregar, online: true, agora: () => relogio })).toBe(true);
        expect(recarregar).toHaveBeenCalledTimes(1);

        relogio += 5_000;
        expect(tentarRecarregarPorModuloAntigo({ storage, recarregar, online: true, agora: () => relogio })).toBe(false);
        expect(recarregar).toHaveBeenCalledTimes(1);

        relogio += 30_000;
        expect(tentarRecarregarPorModuloAntigo({ storage, recarregar, online: true, agora: () => relogio })).toBe(true);
        expect(recarregar).toHaveBeenCalledTimes(2);
    });

    it('não recarrega quando está sem internet', () => {
        const storage = criarStorageMemoria();
        const recarregar = vi.fn();

        expect(tentarRecarregarPorModuloAntigo({ storage, recarregar, online: false })).toBe(false);
        expect(recarregar).not.toHaveBeenCalled();
    });

    it('não recarrega se sessionStorage estiver bloqueado', () => {
        const storageBloqueado = {
            getItem: () => {
                throw new Error('SecurityError');
            },
            setItem: () => {
                throw new Error('SecurityError');
            },
        };
        const recarregar = vi.fn();

        expect(tentarRecarregarPorModuloAntigo({ storage: storageBloqueado, recarregar, online: true })).toBe(false);
        expect(recarregar).not.toHaveBeenCalled();
    });
});
