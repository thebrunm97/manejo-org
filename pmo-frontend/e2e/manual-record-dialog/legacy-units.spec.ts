import { test, expect } from '@playwright/test';
import {
    authenticateTestUser,
    signOutTestUser,
    createTestPMO,
    setActivePMO,
    createLegacyRecord,
    cleanupTestData,
    loginViaBrowser,
    openNovoRegistro,
} from '../helpers/supabase-setup';

test.describe('ManualRecordDialog - Unidades Legadas', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Teste - Unidades Legadas');
        pmoId = pmo.id;
        await setActivePMO(pmoId);
        // Registro existente com unidade fora da lista atual ("saca"): não pode
        // contaminar as opções oferecidas num registro novo.
        await createLegacyRecord(pmoId);
    });

    test.afterAll(async () => {
        await cleanupTestData(pmoId);
        await signOutTestUser();
    });

    test.beforeEach(async ({ page }) => {
        await loginViaBrowser(page);
    });

    test('não deve oferecer unidade legada ao criar novo registro', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Plantio');
        const opcoes = await form.getByLabel('Unidade').locator('option').allTextContents();
        expect(opcoes).not.toContain('saca');
    });

    test('deve mostrar as unidades padrão do plantio', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Plantio');
        const unidade = form.getByLabel('Unidade');
        await expect(unidade).toHaveValue('unid');
        const opcoes = await unidade.locator('option').allTextContents();
        expect(opcoes).toEqual(expect.arrayContaining(['unid', 'kg', 'g']));
    });
});
