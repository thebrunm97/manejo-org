import { test, expect } from '@playwright/test';
import {
    authenticateTestUser,
    loginViaBrowser,
    createTestPMO,
    cleanupTestData,
    setActivePMO,
    createInfrastructure,
    openNovoRegistro,
    selecionarLocais,
    findLimpezasAdmin,
    supabase,
} from '../helpers/supabase-setup';

test.describe('ManualRecordDialog - Fluxo de Submissão', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Submissão E2E');
        pmoId = Number(pmo.id);
        await setActivePMO(pmoId);
        await createInfrastructure(pmoId, 'Gleba 1', 'Canteiro A');
    });

    test.afterAll(async () => {
        if (pmoId) await cleanupTestData(pmoId);
    });

    test.beforeEach(async ({ page }) => {
        await loginViaBrowser(page);
    });

    test('deve preencher e salvar um registro de PLANTIO com sucesso', async ({ page }) => {
        const produto = `Alface E2E ${Date.now()}`;
        const form = await openNovoRegistro(page, 'Plantio');

        await form.getByLabel('Cultura/Produto').fill(produto);
        await selecionarLocais(page, 'Canteiro A');
        await expect(form.getByText('Gleba 1 > Canteiro A')).toBeVisible();

        await form.getByLabel('Método').selectOption({ label: 'Semente (Semeadura)' });
        await form.getByLabel('Quantidade').fill('100');
        await form.getByLabel('Unidade').selectOption('kg');
        await form.getByLabel('Observações Adicionais').fill('Teste automatizado de submissão');

        await form.getByRole('button', { name: 'Salvar Registro' }).click();
        await expect(page.getByText('Registro salvo com sucesso')).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);

        // O que foi preenchido tem de chegar ao banco (antes o plantio era
        // gravado com quantidade 0, sem unidade e sem método).
        const { data, error } = await supabase
            .from('caderno_campo')
            .select('quantidade_valor, quantidade_unidade, detalhes_tecnicos, talhao_canteiro')
            .eq('pmo_id', pmoId)
            .eq('produto', produto)
            .single();
        expect(error).toBeNull();
        expect(Number(data!.quantidade_valor)).toBe(100);
        expect(data!.quantidade_unidade).toBe('kg');
        expect(data!.detalhes_tecnicos).toMatchObject({ metodo_propagacao: 'Semente' });
        expect(data!.talhao_canteiro).toContain('Canteiro A');
    });

    test('deve preencher e salvar um registro de LIMPEZA com sucesso', async ({ page }) => {
        const item = `Paredes do Galpão ${Date.now()}`;
        const form = await openNovoRegistro(page, 'Limpeza');

        await form.getByLabel('Item ou Área Higienizada').fill(item);
        await form.getByLabel('Tipo de Limpeza').selectOption('Desinfecção');
        await form.getByLabel('Responsável').fill('QA Specialist');
        await form.getByLabel('Dosagem').fill('N/A');

        await form.getByRole('button', { name: 'Salvar Registro' }).click();
        await expect(page.getByText('Registro salvo com sucesso')).toBeVisible();

        const limpezas = await findLimpezasAdmin(pmoId, item);
        expect(limpezas).toHaveLength(1);
        expect(limpezas[0]).toMatchObject({ tipo_limpeza: 'Desinfecção', responsavel: 'QA Specialist' });
    });
});
