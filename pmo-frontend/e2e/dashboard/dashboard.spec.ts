import { test, expect } from '@playwright/test';
import {
    authenticateTestUser,
    signOutTestUser,
    createTestPMO,
    setActivePMO,
    cleanupTestData,
    loginViaBrowser,
} from '../helpers/supabase-setup';

test.describe('Dashboard (Visualização)', () => {
    let pmoId: number;
    const nomePmo = `PMO Dashboard E2E ${Date.now()}`;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO(nomePmo);
        pmoId = pmo.id;
        await setActivePMO(pmoId);
    });

    test.afterAll(async () => {
        await cleanupTestData(pmoId);
        await signOutTestUser();
    });

    test('deve renderizar os widgets principais', async ({ page }) => {
        await loginViaBrowser(page);
        await expect(page).toHaveURL(/\/dashboard/);

        // Saudação conforme a hora do dia ("Bom dia, …", "Boa tarde, …", "Boa noite, …")
        await expect(page.getByRole('heading', { level: 2, name: /^Bo[am] (dia|tarde|noite),/ })).toBeVisible();

        await expect(page.getByRole('button', { name: 'Gerenciar Planos' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Novo Registro' })).toBeVisible();

        // Card do plano ativo
        await expect(page.getByText('PLANO ATUAL')).toBeVisible();
        await expect(page.getByRole('heading', { level: 3, name: nomePmo })).toBeVisible();

        await expect(page.getByRole('heading', { name: 'Assistente de I.A.' })).toBeVisible();
    });
});
