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

const ATIVIDADES = ['Plantio', 'Manejo', 'Colheita', 'Vendas', 'Limpeza', 'Composto', 'Compras', 'Outro'] as const;

test.describe('ManualRecordDialog - Abertura', () => {
    let pmoId: number;

    test.beforeAll(async () => {
        await authenticateTestUser();
        const pmo = await createTestPMO('PMO Teste - Abertura Diálogo');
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

    test('deve abrir diálogo ao clicar em "Novo Registro"', async ({ page }) => {
        const dialog = await openNovoRegistro(page);
        await expect(dialog.getByRole('heading', { name: 'Novo Registro', exact: true })).toBeVisible();
    });

    test('deve mostrar os cartões das 8 atividades', async ({ page }) => {
        const dialog = await openNovoRegistro(page);
        for (const atividade of ATIVIDADES) {
            await expect(dialog.getByRole('button', { name: atividade, exact: true })).toBeVisible();
        }
    });

    test('deve fechar diálogo ao clicar em Cancelar', async ({ page }) => {
        const dialog = await openNovoRegistro(page);
        await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    test('cada cartão abre o formulário da atividade e Voltar retorna ao seletor', async ({ page }) => {
        const secoes: Array<[typeof ATIVIDADES[number], string]> = [
            ['Plantio', 'Detalhes do Plantio'],
            ['Manejo', 'Operação de Manejo'],
            ['Colheita', 'Rastreabilidade da Colheita'],
            ['Outro', 'Atividade Geral de Manejo'],
        ];

        await openNovoRegistro(page);
        for (const [atividade, secao] of secoes) {
            const seletor = page.getByRole('dialog', { name: 'Novo Registro', exact: true });
            await seletor.getByRole('button', { name: atividade, exact: true }).click();

            const form = page.getByRole('dialog', { name: `Novo Registro > ${atividade}` });
            await expect(form.getByRole('heading', { name: secao })).toBeVisible();

            await form.getByRole('button', { name: 'Voltar' }).click();
            await expect(seletor.getByText('Qual atividade você deseja registrar?')).toBeVisible();
        }
    });
});
