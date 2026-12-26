import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import GroupedVegetalList from './GroupedVegetalList';
import { lerNumero } from '../../utils/lerNumero';
import type { VegetalItem } from '../../domain/pmo/pmoTypes';

vi.mock('./SeletorLocalizacaoSaf', () => ({ default: () => null }));
vi.mock('./VegetalImportDialog', () => ({ default: () => null }));

const item = (dados: Partial<VegetalItem>) => ({ id: Math.random(), talhoes_canteiros: '', area_plantada_unidade: 'ha', ...dados }) as VegetalItem;

let atual: VegetalItem[] = [];
const Lista = ({ itens }: { itens: VegetalItem[] }) => {
    const [data, setData] = useState(itens);
    atual = data;
    return <GroupedVegetalList data={data} onDataChange={setData} pmoId="1" />;
};

describe('GroupedVegetalList', () => {
    it('resume a cultura numa linha, sem somar caixa com quilo nem mostrar área zerada', () => {
        render(<Lista itens={[
            item({ produto: 'ALFACE CRESPA', area_plantada: 0.02, producao_esperada_ano: 60, producao_unidade: 'cx' }),
            item({ produto: 'Alface crespa', area_plantada: 0, producao_esperada_ano: 5, producao_unidade: 'kg' }),
            item({ produto: 'ALFACE ROXA', area_plantada: 0, producao_esperada_ano: 80, producao_unidade: 'unidade' })
        ]} />);
        expect(screen.getByText('60 cx por ano · 5 kg por ano · 200 m² · 2 locais')).toBeInTheDocument();
        expect(screen.getByText('80 unid por ano · 1 local')).toBeInTheDocument();
    });

    it('aceita vírgula na área e mantém a unidade que não está na lista', () => {
        render(<Lista itens={[item({ produto: 'MILHO', producao_esperada_ano: 3, producao_unidade: 'arroba' })]} />);
        fireEvent.click(screen.getByRole('button', { name: /Milho/ }));

        const area = screen.getByLabelText('Área plantada');
        fireEvent.focus(area);
        for (const texto of ['0', '0,', '0,5']) fireEvent.change(area, { target: { value: texto } });
        expect(area).toHaveValue('0,5');
        expect(atual[0].area_plantada).toBe(0.5);
        expect(screen.getByLabelText('Unidade da produção')).toHaveDisplayValue('arroba');
    });

    it('entende número escrito à brasileira', () => {
        expect(['1.200', '1.200,5', '0.125', '12,5', ''].map(lerNumero)).toEqual([1200, 1200.5, 0.125, 12.5, 0]);
    });
});
