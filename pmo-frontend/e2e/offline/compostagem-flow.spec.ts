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

test.describe('Fluxo do Módulo de Compostagem', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Compostagem E2E');
        pmoId = Number(pmo.id);
        await setActivePMO(pmoId);
    });

    test.afterAll(async () => {
        if (pmoId) await cleanupTestData(pmoId);
    });

    test('Deve registrar a montagem de uma nova pilha de compostagem', async ({ page }) => {
        await loginViaBrowser(page);
        const pilha = `Pilha E2E ${Date.now()}`;
        const form = await openNovoRegistro(page, 'Composto');

        await form.getByPlaceholder('Ex: Pilha 01').fill(pilha);
        // Só "Nova Pilha" mostra o campo de ingredientes
        await form.locator('select').first().selectOption('Nova Pilha');
        await form.getByPlaceholder(/Esterco bovino/).fill('Restos orgânicos, palha, folhas secas');
        await form.getByPlaceholder('Nome do responsável').fill('E2E Worker');

        await form.getByRole('button', { name: 'Salvar Registro' }).click();
        await expect(page.getByText('Registro salvo com sucesso')).toBeVisible();

        const { data, error } = await supabase
            .from('caderno_campo')
            .select('tipo_atividade, detalhes_tecnicos')
            .eq('pmo_id', pmoId)
            .eq('produto', `${pilha} (Nova Pilha)`)
            .single();
        expect(error).toBeNull();
        expect(data!.tipo_atividade).toBe('Compostagem');
        expect(data!.detalhes_tecnicos).toMatchObject({
            acao: 'Nova Pilha',
            n_pilha: pilha,
            ingredientes: 'Restos orgânicos, palha, folhas secas',
            responsavel: 'E2E Worker',
        });
    });
});
