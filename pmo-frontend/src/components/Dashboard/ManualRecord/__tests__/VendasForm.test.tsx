import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import VendasForm from '../Forms/VendasForm';
import { initialVendasDraft } from '../../../../hooks/manual-record';

const abrirLocais = vi.fn();
const Tela = ({ inicial = {} }: { inicial?: object }) => {
    const [draft, setDraft] = useState<any>({ ...initialVendasDraft, ...inicial });
    return <VendasForm formData={draft} errors={{}} onOpenLocation={abrirLocais}
        updateForm={(campo, valor) => setDraft((d: any) => ({ ...d, [campo]: valor }))} />;
};
const campo = (nome: RegExp) => screen.getByLabelText(nome) as HTMLInputElement;
const digitar = (nome: RegExp, valor: string) => fireEvent.change(campo(nome), { target: { value: valor } });
const QTD = /^Quantidade/, PRECO = /^Preço por unidade/, TOTAL = /^Total da venda/;

describe('VendasForm', () => {
    it('calcula o total e acompanha a quantidade e o preço', () => {
        render(<Tela />);
        digitar(QTD, '10');
        expect(campo(TOTAL).value).toBe('');
        digitar(PRECO, '4.35');
        expect(campo(TOTAL).value).toBe('43.5');
        digitar(QTD, '3');
        expect(campo(TOTAL).value).toBe('13.05');
        digitar(QTD, '');
        expect(campo(TOTAL).value).toBe('');
    });

    it('quem só sabe o total digita direto; o preço que não bate sai', () => {
        render(<Tela inicial={{ quantidade: '10', valorUnitario: '5', valor_total: 50 }} />);
        digitar(TOTAL, '45');
        expect(campo(PRECO).value).toBe('');
        digitar(QTD, '9');
        expect(campo(TOTAL).value).toBe('45');
    });

    it('mostra o local escolhido e deixa tirar', () => {
        render(<Tela inicial={{ locais: ['Talhão 1 > Canteiro 3'] }} />);
        fireEvent.click(screen.getByRole('button', { name: 'Mudar' }));
        expect(abrirLocais).toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Remover Talhão 1 > Canteiro 3' }));
        expect(screen.getByRole('button', { name: 'Escolher talhão ou canteiro' })).toBeTruthy();
    });
});
