import { test, expect } from '@playwright/test';
import {
    loginViaBrowser,
    authenticateTestUser,
    createTestPMO,
    setActivePMO,
    cleanupTestData,
    openNovoRegistro,
    findLimpezasAdmin,
} from '../helpers/supabase-setup';

test.describe('Sync Engine - Offline Persistence & Airplane Mode', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('Sync Engine E2E');
        pmoId = Number(pmo.id);
        await setActivePMO(pmoId);
    });

    test.afterAll(async () => {
        if (pmoId) await cleanupTestData(pmoId);
    });

    test('deve salvar registro de LIMPEZA offline e sincronizar ao voltar online', async ({ page, context }) => {
        await loginViaBrowser(page);
        const item = `Galpão de Insumos ${Date.now()}`;

        await context.setOffline(true);

        const form = await openNovoRegistro(page, 'Limpeza');
        await form.getByLabel('Item ou Área Higienizada').fill(item);
        await form.getByLabel('Tipo de Limpeza').selectOption('Úmida / Lavagem');
        await form.getByLabel('Responsável').fill('QA Tester');
        await form.getByRole('button', { name: 'Salvar Registro' }).click();

        // Fica na fila local (IndexedDB) e nada chega ao banco
        await expect(page.getByText('Salvo OFFLINE!')).toBeVisible();
        expect(await findLimpezasAdmin(pmoId, item)).toHaveLength(0);

        // Ao voltar a rede, o SyncEngine (evento 'online') envia a fila.
        // Não há toast de sincronização: o sinal é a resposta da RPC.
        const sincronizou = page.waitForResponse(
            r => r.url().includes('/rpc/create_limpeza_registro') && r.request().method() === 'POST',
        );
        await context.setOffline(false);
        expect((await sincronizou).ok()).toBe(true);

        await expect.poll(async () => (await findLimpezasAdmin(pmoId, item)).length).toBe(1);
    });
});
