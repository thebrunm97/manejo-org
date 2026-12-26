/**
 * @file useManualRecordSave.test.ts
 * @description O payload do Plantio tem de levar o que o formulário preencheu.
 * Regressão: o hook lia d.quantidade/d.unidade, chaves que o PlantioDraft não
 * tem, e todo plantio era gravado com quantidade 0, sem unidade e sem método.
 */
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useManualRecordSave } from '../useManualRecordSave';
import { initialPlantioDraft, initialVendasDraft } from '../useRecordFormState';
import { UnitType } from '../../../types/CadernoTypes';

vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

function setup() {
    const saveRecord = vi.fn().mockResolvedValue({ success: true });
    const { result } = renderHook(() => useManualRecordSave({
        saveRecord,
        onRecordSaved: vi.fn(),
        onClose: vi.fn(),
        clearDraft: vi.fn(),
        clearAllErrors: vi.fn(),
        setLoading: vi.fn(),
        setOpenJustification: vi.fn(),
    }));
    return { saveRecord, executeSave: result.current.executeSave };
}

describe('useManualRecordSave - Plantio', () => {
    it('grava quantidade, unidade e método do formulário', async () => {
        const { saveRecord, executeSave } = setup();
        const draft = {
            ...initialPlantioDraft,
            produto: 'Alface',
            metodoPropagacao: 'Semente',
            qtdPlantio: '10',
            unidadePlantio: UnitType.KG,
        };

        await act(() => executeSave('plantio', draft, { pmo_id: 1 }, false, null, ''));

        const payload = saveRecord.mock.calls[0][0];
        expect(payload.quantidade_valor).toBe(10);
        expect(payload.quantidade_unidade).toBe(UnitType.KG);
        expect(payload.detalhes_tecnicos).toEqual({
            metodo_propagacao: 'Semente',
            qtd_utilizada: 10,
            unidade_medida: UnitType.KG,
        });
        expect(payload.houve_descartes).toBe(false);
        expect(payload.qtd_descartes).toBeUndefined();
    });

    it('grava os descartes quando houve', async () => {
        const { saveRecord, executeSave } = setup();
        const draft = {
            ...initialPlantioDraft,
            produto: 'Alface',
            qtdPlantio: '100',
            houveDescartes: true,
            qtdDescartes: '5',
            unidadeDescartes: UnitType.UNID,
        };

        await act(() => executeSave('plantio', draft, { pmo_id: 1 }, false, null, ''));

        const payload = saveRecord.mock.calls[0][0];
        expect(payload.houve_descartes).toBe(true);
        expect(payload.qtd_descartes).toBe(5);
        expect(payload.unidade_descartes).toBe(UnitType.UNID);
    });
});

describe('useManualRecordSave - Vendas', () => {
    const venda = { ...initialVendasDraft, produto: 'Alface', quantidade: '10', valorUnitario: '5', cliente: 'Feira', valor_total: 50 };
    const salvar = async (draft: object, editar = false) => {
        const { saveRecord, executeSave } = setup();
        await act(() => executeSave('vendas', draft, { pmo_id: 1 }, editar, editar ? ({ id: 'x' } as any) : null, 'motivo'));
        return saveRecord.mock.calls[0][0];
    };

    it('manda o total, que é o que o financeiro usa', async () => {
        expect((await salvar(venda)).valor_total).toBe(50);
    });

    it('doação não leva valor, mesmo com um total que sobrou na tela', async () => {
        expect((await salvar({ ...venda, destinacao: 'doacao' })).valor_total).toBeUndefined();
        expect((await salvar({ ...venda, destinacao: 'doacao' }, true)).valor_total).toBeNull();
    });

    it('apagar o valor na edição manda null; ausente, o banco manteria o antigo', async () => {
        expect((await salvar({ ...venda, valor_total: undefined }, true)).valor_total).toBeNull();
    });
});
