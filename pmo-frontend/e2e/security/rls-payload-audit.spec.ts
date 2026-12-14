import { test, expect, Page } from '@playwright/test';
import {
    loginViaBrowser,
    authenticateTestUser,
    createTestPMO,
    setActivePMO,
    cleanupTestData,
    openNovoRegistro,
    findRegistrosAdmin,
    findLimpezasAdmin,
} from '../helpers/supabase-setup';

/**
 * As RPCs de escrita (create_caderno_registro, create_limpeza_registro) recebem
 * user_id e pmo_id no p_payload. Isso só é seguro porque elas ignoram o
 * user_id enviado (usam auth.uid()) e recusam PMO que não seja do usuário.
 * Estes testes adulteram a requisição que sai do navegador e conferem no
 * banco, com o cliente admin, que a adulteração não teve efeito.
 */

// Dono e PMO de OUTRO usuário: o produtor da fixture do bot
// (pmo-bot-go/e2e/fixture.sql). Mesmo sem a fixture, a RPC tem de recusar.
const OUTRO_USUARIO = '00000000-0000-4000-8000-00000000e2e0';
const PMO_DE_OUTRO = 9999;

/** Reescreve o p_payload das chamadas a `rpc` antes de saírem. */
async function adulterar(page: Page, rpc: string, campos: Record<string, unknown>) {
    let interceptado = false;
    await page.route(`**/rpc/${rpc}`, async (route) => {
        const req = route.request();
        if (req.method() !== 'POST') return route.continue();
        const body = req.postDataJSON();
        body.p_payload = { ...body.p_payload, ...campos };
        interceptado = true;
        await route.continue({ postData: JSON.stringify(body) });
    });
    return () => interceptado;
}

async function salvarCompra(page: Page, produto: string) {
    const form = await openNovoRegistro(page, 'Compras');
    await form.getByLabel('Produto Adquirido').fill(produto);
    await form.getByLabel('Fornecedor / Loja').fill('Auditoria');
    await form.getByLabel('Quantidade Adquirida').fill('1');
    await form.getByRole('button', { name: 'Salvar Registro' }).click();
}

test.describe('RLS - payload adulterado não muda dono nem PMO', () => {
    let userId: string;
    let pmoId: number;

    test.beforeAll(async () => {
        userId = await authenticateTestUser();
        const pmo = await createTestPMO('RLS Audit PMO');
        pmoId = Number(pmo.id);
        await setActivePMO(pmoId);
    });

    test.afterAll(async () => {
        if (pmoId) await cleanupTestData(pmoId);
    });

    test.beforeEach(async ({ page }) => {
        await loginViaBrowser(page);
    });

    test('caderno: user_id forjado é ignorado e o registro fica com o usuário logado', async ({ page }) => {
        const produto = `Auditoria user_id ${Date.now()}`;
        const foiInterceptado = await adulterar(page, 'create_caderno_registro', { user_id: OUTRO_USUARIO });

        await salvarCompra(page, produto);
        await expect(page.getByText('Registro salvo com sucesso')).toBeVisible();
        expect(foiInterceptado()).toBe(true);

        const registros = await findRegistrosAdmin(produto);
        expect(registros).toHaveLength(1);
        expect(registros[0].user_id).toBe(userId);
    });

    test('caderno: pmo_id de outro usuário é recusado', async ({ page }) => {
        const produto = `Auditoria pmo_id ${Date.now()}`;
        const foiInterceptado = await adulterar(page, 'create_caderno_registro', { pmo_id: PMO_DE_OUTRO });

        await salvarCompra(page, produto);
        await expect(page.getByText(/Erro ao salvar/)).toBeVisible();
        expect(foiInterceptado()).toBe(true);

        expect(await findRegistrosAdmin(produto)).toHaveLength(0);
    });

    test('limpeza: pmo_id de outro usuário é recusado', async ({ page }) => {
        const item = `Área Auditoria ${Date.now()}`;
        const foiInterceptado = await adulterar(page, 'create_limpeza_registro', { pmo_id: PMO_DE_OUTRO });

        const form = await openNovoRegistro(page, 'Limpeza');
        await form.getByLabel('Item ou Área Higienizada').fill(item);
        await form.getByLabel('Tipo de Limpeza').selectOption('Desinfecção');
        await form.getByLabel('Responsável').fill('Audit Agent');
        await form.getByRole('button', { name: 'Salvar Registro' }).click();

        await expect(page.getByText(/Erro ao salvar/)).toBeVisible();
        expect(foiInterceptado()).toBe(true);
        expect(await findLimpezasAdmin(PMO_DE_OUTRO, item)).toHaveLength(0);
    });
});
