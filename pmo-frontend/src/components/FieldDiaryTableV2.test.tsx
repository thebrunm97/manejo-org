import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import FieldDiaryTableV2 from './FieldDiaryTableV2';
import type { CadernoCampoRecord } from '../types/CadernoTypes';

beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

const registro = (r: object) => ({ id: '1', data_registro: '2026-07-19', tipo_atividade: 'Colheita', produto: 'Repolho', talhao_canteiro: 'Talhão 2', detalhes_tecnicos: {}, ...r }) as unknown as CadernoCampoRecord;
const nada = () => undefined;

const abrir = (registros: CadernoCampoRecord[], onChangeFiltros = nada as (f: object) => void) => render(
    <FieldDiaryTableV2
        registros={registros} totalCount={registros.length} loading={false}
        filtrosAtivos={{ dataInicio: '', dataFim: '', tipo_atividade: 'Todos', produto: '', local: '', incluirCancelados: false } as never}
        onChangeFiltros={onChangeFiltros} page={0} rowsPerPage={10} onPageChange={nada} onRowsPerPageChange={nada}
        onVisualizar={nada} onEditar={nada} onExcluir={nada} onAtualizar={nada} onNovoRegistro={nada}
    />,
);

test('no celular, o cartão mostra produto, quantidade com sigla e local', () => {
    abrir([registro({ quantidade_valor: 50, quantidade_unidade: 'caixas' })]);
    const cartao = within(screen.getByRole('article'));
    expect(cartao.getByRole('heading')).toHaveTextContent('Repolho · 50 cx');
    expect(cartao.getByText('Talhão 2')).toBeInTheDocument();
});

test('registro vazio diz que falta o produto e não mostra bloco em branco', () => {
    abrir([registro({ produto: '', quantidade_valor: 0, quantidade_unidade: '', talhao_canteiro: '1' })]);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/^Produto não informado$/);
    expect(screen.queryByText(/observações/i)).toBeNull();
});

test('no celular dá para filtrar por atividade', () => {
    const mudou = vi.fn();
    abrir([registro({})], mudou);
    fireEvent.change(screen.getByLabelText('Filtrar por atividade'), { target: { value: 'Plantio' } });
    expect(mudou).toHaveBeenCalledWith(expect.objectContaining({ tipo_atividade: 'Plantio' }));
});
