import { test, expect } from '@playwright/test';
import {
    authenticateTestUser,
    createTestPMO,
    setActivePMO,
    cleanupTestData,
    loginViaBrowser,
    openNovoRegistro,
    supabase,
} from '../helpers/supabase-setup';

test.describe('ManualRecordDialog - Compras', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Compras E2E');
        pmoId = Number(pmo.id);
        await setActivePMO(pmoId);
    });

    test.afterAll(async () => {
        if (pmoId) await cleanupTestData(pmoId);
    });

    test('deve preencher e salvar um registro de COMPRAS com sucesso', async ({ page }) => {
        await loginViaBrowser(page);
        const produto = `Fertilizante E2E ${Date.now()}`;
        const form = await openNovoRegistro(page, 'Compras');

        await form.getByLabel('Produto Adquirido').fill(produto);
        await form.getByLabel('Fornecedor / Loja').fill('Agropecuária São João');
        await form.getByLabel('NF / Recibo (Opcional)').fill('NF 123456');
        await form.getByLabel('Quantidade Adquirida').fill('50');
        await form.getByLabel('Unidade').selectOption('kg');

        await form.getByRole('button', { name: 'Salvar Registro' }).click();
        await expect(page.getByText('Registro salvo com sucesso')).toBeVisible();

        const { data, error } = await supabase
            .from('caderno_campo')
            .select('tipo_atividade, quantidade_valor, quantidade_unidade, fornecedor, nota_fiscal')
            .eq('pmo_id', pmoId)
            .eq('produto', produto)
            .single();
        expect(error).toBeNull();
        expect(data).toMatchObject({
            tipo_atividade: 'Insumo',
            quantidade_unidade: 'kg',
            fornecedor: 'Agropecuária São João',
            nota_fiscal: 'NF 123456',
        });
        expect(Number(data!.quantidade_valor)).toBe(50);
    });
});
