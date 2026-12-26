import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DebouncedTextField from './DebouncedTextField';

describe('DebouncedTextField', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    const montar = (value = '') => {
        const mudou = vi.fn();
        const tela = render(<DebouncedTextField value={value} onChange={mudou} label="Nome" name="nome" />);
        return { mudou, tela, campo: screen.getByLabelText('Nome') };
    };
    const digitar = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } });

    it('junta a digitação e avisa uma vez, depois da pausa', () => {
        const { mudou, campo } = montar();
        digitar(campo, 'A');
        digitar(campo, 'An');
        expect(mudou).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(500); });
        expect(mudou.mock.calls).toEqual([['An']]);
    });

    it('entrega na hora ao sair do campo ou da tela', () => {
        const { mudou, campo, tela } = montar();
        digitar(campo, 'Ana');
        fireEvent.blur(campo);
        expect(mudou).toHaveBeenLastCalledWith('Ana');

        digitar(campo, 'Ana Maria');
        tela.unmount();
        expect(mudou).toHaveBeenLastCalledWith('Ana Maria');
        expect(mudou).toHaveBeenCalledTimes(2);
    });

    it('mudança vinda de fora não apaga o que está sendo digitado', () => {
        const { mudou, campo, tela } = montar('v1');
        digitar(campo, 'digitando');
        tela.rerender(<DebouncedTextField value="v2" onChange={mudou} label="Nome" name="nome" />);
        expect(campo).toHaveValue('digitando');
    });
});
