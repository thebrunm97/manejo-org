import { test, expect } from '@playwright/test';
import {
    authenticateTestUser,
    signOutTestUser,
    createTestPMO,
    setActivePMO,
    cleanupTestData,
    loginViaBrowser,
    openNovoRegistro,
} from '../helpers/supabase-setup';

test.describe('ManualRecordDialog - Validações', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Teste - Validações');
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

    test('PLANTIO: não salva sem cultura e sem local', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Plantio');
        await form.getByLabel('Cultura/Produto').fill('');
        await form.getByRole('button', { name: 'Salvar Registro' }).click();

        await expect(page.getByText('Verifique os campos obrigatórios.')).toBeVisible();
        await expect(form.getByText('Local é obrigatório')).toBeVisible();
        // O diálogo continua aberto
        await expect(form).toBeVisible();
    });

    test('MANEJO: campos da operação mudam com o tipo de operação', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Manejo');
        const tipo = form.getByLabel('Tipo de Operação');
        await expect(tipo).toBeVisible();
        await expect(form.getByLabel('Atividade Realizada')).toBeVisible();

        await tipo.selectOption({ label: 'Aplicação de Insumos' });
        await expect(form.getByLabel('Insumo Utilizado')).toBeVisible();
        await expect(form.getByLabel('Dosagem')).toBeVisible();
    });

    test('COLHEITA: lote é gerado automaticamente', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Colheita');
        await expect(form.getByLabel(/LOTE/)).toHaveValue(/^LOTE-\d+/);
    });

    test('OUTRO: mostra a descrição da atividade geral', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Outro');
        await expect(form.getByRole('heading', { name: 'Atividade Geral de Manejo' })).toBeVisible();
        await expect(form.getByPlaceholder('Ex: Manutenção de cercas, Limpeza de canais...')).toBeVisible();
    });
});
