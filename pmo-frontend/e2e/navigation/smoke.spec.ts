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

test.describe('Navegação (Smoke Test)', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Smoke E2E');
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

    test('deve navegar para a lista de planos', async ({ page }) => {
        await page.getByRole('button', { name: 'Gerenciar Planos' }).click();
        await expect(page).toHaveURL(/\/planos/);
        await expect(page.getByRole('heading', { level: 1, name: 'Gerenciar Planos' })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'PMO Smoke E2E' })).toBeVisible();
    });

    test('deve navegar para o caderno de campo', async ({ page }) => {
        await page.getByRole('button', { name: 'Caderno de Campo' }).click();
        await expect(page).toHaveURL(/\/caderno/);
        await expect(page.getByRole('heading', { name: 'Diário de Campo' })).toBeVisible();
    });

    test('deve abrir o diálogo de novo registro', async ({ page }) => {
        await openNovoRegistro(page);
    });

    test('deve navegar para a página de culturas', async ({ page }) => {
        await page.getByRole('button', { name: 'Minhas Culturas' }).click();
        await expect(page).toHaveURL(/\/culturas/);
        await expect(page.getByRole('heading', { name: 'Gestão de Culturas' })).toBeVisible();
    });
});
