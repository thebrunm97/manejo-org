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

test.describe('ManualRecordDialog - Formulários', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Teste - Salvamento');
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

    test('o seletor de atividade não tem botão de salvar', async ({ page }) => {
        const dialog = await openNovoRegistro(page);
        await expect(dialog.getByRole('button', { name: 'Salvar Registro' })).toHaveCount(0);
    });

    test('PLANTIO: mostra detalhes e o botão Salvar Registro', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Plantio');
        await expect(form.getByRole('heading', { name: 'Detalhes do Plantio' })).toBeVisible();
        await expect(form.getByRole('button', { name: 'Salvar Registro' })).toBeVisible();
    });

    test('MANEJO: mostra a operação de manejo', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Manejo');
        await expect(form.getByRole('heading', { name: 'Operação de Manejo' })).toBeVisible();
    });

    test('COLHEITA: mostra a rastreabilidade', async ({ page }) => {
        const form = await openNovoRegistro(page, 'Colheita');
        await expect(form.getByRole('heading', { name: 'Rastreabilidade da Colheita' })).toBeVisible();
    });
});
