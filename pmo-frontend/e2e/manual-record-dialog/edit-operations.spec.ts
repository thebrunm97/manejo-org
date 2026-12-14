import { test, expect, Page } from '@playwright/test';
import {
    authenticateTestUser,
    signOutTestUser,
    createTestPMO,
    setActivePMO,
    cleanupTestData,
    loginViaBrowser,
    createRecord,
    supabase
} from '../helpers/supabase-setup';

test.describe('ManualRecordDialog - Operações de Edição', () => {
    let pmoId: number;

    /** Abre o caderno do PMO e clica em Editar na linha do produto. */
    const editarRegistro = async (page: Page, produto: string) => {
        await page.goto(`/caderno?pmoId=${pmoId}`);
        const row = page.getByRole('row').filter({ hasText: produto });
        await expect(row).toBeVisible();
        await row.getByRole('button', { name: 'Editar' }).click();
        const dialog = page.getByRole('dialog', { name: 'Editar Registro' });
        await expect(dialog).toBeVisible();
        return dialog;
    };

    const salvarComJustificativa = async (page: Page, justificativa = 'Edição automatizada E2E') => {
        await page.getByRole('button', { name: 'Salvar Edição' }).click();
        await expect(page.getByRole('heading', { name: 'Motivo da Edição' })).toBeVisible();
        await page.getByPlaceholder('Ex: Erro de digitação na quantidade...').fill(justificativa);
        await page.getByRole('button', { name: 'Confirmar Edição' }).click();
        await expect(page.getByText('Registro salvo com sucesso')).toBeVisible();
    };

    const lerRegistro = async (produto: string) => {
        const { data, error } = await supabase
            .from('caderno_campo')
            .select('*')
            .eq('pmo_id', pmoId)
            .eq('produto', produto)
            .single();
        expect(error).toBeNull();
        return data!;
    };

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO(`PMO Edit Tests ${Date.now()}`);
        pmoId = pmo.id;
        await setActivePMO(pmoId);
    });

    test.afterAll(async () => {
        await cleanupTestData(pmoId);
        await signOutTestUser();
    });

    test.beforeEach(async ({ page }) => {
        await loginViaBrowser(page);
    });

    test('1. Editar registro de PLANTIO existente', async ({ page }) => {
        const produto = `Alface Americana ${Date.now()}`;
        await createRecord(pmoId, {
            tipo_atividade: 'Plantio',
            produto,
            quantidade_valor: 100,
            quantidade_unidade: 'unid',
            detalhes_tecnicos: { metodo_propagacao: 'Semente', qtd_utilizada: 100, unidade_medida: 'unid' }
        });

        const dialog = await editarRegistro(page, produto);
        const quantidade = dialog.getByLabel('Quantidade');
        await expect(quantidade).toHaveValue('100');
        await expect(dialog.getByLabel('Método')).toHaveValue('Semente');

        await quantidade.fill('150');
        await dialog.getByLabel('Observações Adicionais').fill('Editado via E2E');
        await salvarComJustificativa(page);

        const registro = await lerRegistro(produto);
        expect(Number(registro.quantidade_valor)).toBe(150);
        expect(registro.detalhes_tecnicos).toMatchObject({ metodo_propagacao: 'Semente' });
        expect(registro.observacao_original).toContain('Editado via E2E');
        expect(registro.observacao_original).toContain('Motivo: Edição automatizada E2E');
    });

    test('2. Editar registro de MANEJO com subtipo', async ({ page }) => {
        const produto = `Manejo do Solo ${Date.now()}`;
        const insumoInicial = `Calcario ${Date.now()}`;
        await createRecord(pmoId, {
            tipo_atividade: 'Manejo',
            produto,
            detalhes_tecnicos: {
                tipo_manejo: 'Adubação',
                subtipo: 'APLICACAO_INSUMO',
                insumo: insumoInicial,
                dosagem: '2',
                unidade_dosagem: 'ton'
            }
        });

        const dialog = await editarRegistro(page, produto);
        const insumo = dialog.getByLabel('Insumo Utilizado');
        await expect(insumo).toHaveValue(insumoInicial);

        const novoInsumo = `Gesso ${Date.now()}`;
        await insumo.fill(novoInsumo);
        await salvarComJustificativa(page);

        // No manejo de insumo, o produto do registro passa a ser o insumo
        const { data, error } = await supabase
            .from('caderno_campo')
            .select('detalhes_tecnicos')
            .eq('pmo_id', pmoId)
            .contains('detalhes_tecnicos', { insumo: novoInsumo })
            .single();
        expect(error).toBeNull();
        expect(data!.detalhes_tecnicos.subtipo).toBe('APLICACAO_INSUMO');
    });

    test('3. Editar registro de COLHEITA', async ({ page }) => {
        const produto = `Morango ${Date.now()}`;
        await createRecord(pmoId, {
            tipo_atividade: 'Colheita',
            produto,
            quantidade_valor: 10,
            quantidade_unidade: 'kg',
            detalhes_tecnicos: { lote: 'Lote A', qtd: 10, unidade: 'kg' }
        });

        const dialog = await editarRegistro(page, produto);
        await dialog.getByLabel('Quantidade Colhida').fill('20');
        await salvarComJustificativa(page);

        const registro = await lerRegistro(produto);
        expect(Number(registro.quantidade_valor)).toBe(20);
    });

    test('4. Cancelar edição sem salvar', async ({ page }) => {
        const produto = `Rúcula ${Date.now()}`;
        await createRecord(pmoId, { tipo_atividade: 'Plantio', produto, quantidade_valor: 50 });

        const dialog = await editarRegistro(page, produto);
        await dialog.getByLabel('Cultura/Produto').fill('Agrião Alterado');
        await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
        await expect(dialog).toBeHidden();

        const registro = await lerRegistro(produto);
        expect(registro.produto).toBe(produto);
    });

    test('5. Validações em modo de edição', async ({ page }) => {
        const produto = `Cenoura ${Date.now()}`;
        await createRecord(pmoId, { tipo_atividade: 'Plantio', produto, quantidade_valor: 200 });

        const dialog = await editarRegistro(page, produto);
        await dialog.getByLabel('Cultura/Produto').fill('');
        await page.getByRole('button', { name: 'Salvar Edição' }).click();

        // Com campo obrigatório vazio, não pede justificativa e não fecha
        await expect(page.getByRole('heading', { name: 'Motivo da Edição' })).toBeHidden();
        await expect(dialog).toBeVisible();
    });
});
