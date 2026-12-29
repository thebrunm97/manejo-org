import { GUIAS } from '../../src/components/Common/passosDoGuia';
import { createClient } from '@supabase/supabase-js';
import { Page, expect } from '@playwright/test';

// Validações de segurança
if (process.env.NODE_ENV === 'production') {
    throw new Error('❌ E2E tests cannot run in production environment!');
}

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
const testUserEmail = process.env.E2E_TEST_USER_EMAIL;
const testUserPassword = process.env.E2E_TEST_USER_PASSWORD;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env.test');
}

if (!testUserEmail || !testUserPassword) {
    throw new Error('Missing E2E_TEST_USER_EMAIL or E2E_TEST_USER_PASSWORD in .env.test');
}

// Cliente Supabase com anon key (respeitará RLS) — o mesmo acesso do app.
export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Preparação e limpeza de dados com a service role do STAGING.
//
// O usuário autenticado não tem mais INSERT/UPDATE/DELETE direto em pmos,
// talhoes, caderno_campo etc. (grants revogados; o app escreve via RPC), então
// os helpers que montam o cenário de teste não conseguiam criar nada
// ("permission denied for table pmos"). O navegador continua testando o app
// com a anon key e RLS; só o setup/cleanup usa o cliente admin.
const PROD_PROJECT_REF = 'hejewayflbuemnffrhae';
if (supabaseUrl.includes(PROD_PROJECT_REF)) {
    throw new Error('❌ E2E tests cannot run against the production Supabase project!');
}

const serviceKey = process.env.E2E_SUPABASE_SERVICE_KEY;
if (!serviceKey) {
    throw new Error('Missing E2E_SUPABASE_SERVICE_KEY in .env.test (service role do staging, só para setup/cleanup)');
}

const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
});

let testUserId: string | null = null;
let testPropriedadeId: number | null = null;

async function requireTestUser(): Promise<{ userId: string; propriedadeId: number }> {
    if (!testUserId) {
        const { data } = await supabase.auth.getSession();
        testUserId = data.session?.user?.id ?? null;
    }
    if (!testUserId) {
        throw new Error('No authenticated user - call authenticateTestUser() first');
    }
    if (!testPropriedadeId) {
        const { data, error } = await admin
            .from('propriedades')
            .select('id')
            .eq('user_id', testUserId)
            .order('id')
            .limit(1)
            .maybeSingle();
        if (error || !data) {
            throw new Error(`Test user has no propriedade: ${error?.message ?? 'not found'}`);
        }
        testPropriedadeId = data.id;
    }
    return { userId: testUserId, propriedadeId: testPropriedadeId! };
}

/**
 * Autentica como usuário de teste via SDK
 * Usado para operações de setup/cleanup de dados
 */
export async function authenticateTestUser(): Promise<string> {
    const { data, error } = await supabase.auth.signInWithPassword({
        email: testUserEmail!,
        password: testUserPassword!,
    });

    if (error) {
        throw new Error(`Failed to authenticate test user: ${error.message}`);
    }

    if (!data.user) {
        throw new Error('Authentication succeeded but no user returned');
    }

    console.log(`✅ Authenticated as test user: ${data.user.email}`);
    return data.user.id;
}

/** Os tutoriais abrem na primeira visita a cada tela e cobririam os botões do teste. */
async function desligarGuias(page: Page) {
    await page.evaluate(
        chaves => chaves.forEach(chave => localStorage.setItem(chave, 'true')),
        Object.values(GUIAS).map(guia => guia.chave),
    );
}

/**
 * Login via Browser (formulário web)
 * Deve ser chamado em cada teste para autenticar no browser
 */
export async function loginViaBrowser(page: Page) {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Verificar se já está logado (procurar por elemento do dashboard)
    const dashboardElement = page.locator('button:has-text("Novo Registro"), button:has-text("Gerenciar Planos")');
    if (await dashboardElement.isVisible({ timeout: 2000 }).catch(() => false)) {
        console.log('✅ Already logged in');
        // Garantir que o tour está desabilitado
        await desligarGuias(page);
        return;
    }

    // Fazer login pelo formulário
    console.log('🔐 Logging in via browser...');

    // Se estiver na Landing Page, clicar em Entrar
    const loginLink = page.locator('header a[href="/login"]');
    if (await loginLink.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
        console.log('➡️ Clicking Entrar on Landing Page...');
        await loginLink.click();
        await page.waitForURL('**/login', { timeout: 10000 });
    }

    // Preencher email
    const emailInput = page.locator('input[type="email"], input[placeholder*="E-mail"], input[placeholder*="email"]').first();
    await emailInput.fill(testUserEmail!);

    // Preencher senha
    const passwordInput = page.locator('input[type="password"]').first();
    await passwordInput.fill(testUserPassword!);

    // Clicar em Entrar
    const loginButton = page.locator('button:has-text("Entrar"), button[type="submit"]').first();
    await loginButton.click();

    // Aguardar redirecionamento para o dashboard
    // Aguardar redirecionamento para o dashboard ou home
    try {
        await page.waitForURL(url => url.pathname === '/' || url.pathname.includes('dashboard'), { timeout: 30000 });
    } catch (err) {
        const errorText = await page.locator('.text-red-500, .bg-red-50').textContent().catch(() => '');
        if (errorText) {
            console.error(`❌ Login failed with error visible on page: ${errorText.trim()}`);
        }
        throw err;
    }
    await page.waitForLoadState('networkidle');

    // Desabilitar tour via localStorage
    await desligarGuias(page);

    // Fechar tour de onboarding (driver.js) se ainda assim aparecer (fallback)
    const driverClose = page.locator('.driver-popover-close-btn, button[aria-label="Close tour"]').first();
    try {
        await driverClose.waitFor({ state: 'visible', timeout: 5000 });
        await driverClose.click();
        console.log('👋 Dismissed onboarding tour');
    } catch (e) {
        // Ignorar se não aparecer
    }

    console.log('✅ Logged in via browser');
}

/**
 * Desautentica o usuário de teste
 */
export async function signOutTestUser() {
    await supabase.auth.signOut();
    console.log('🔓 Signed out test user');
}

/**
 * Cria um PMO de teste do usuário de teste (via admin: sem grant de INSERT).
 */
export async function createTestPMO(nomePmo = 'PMO Teste E2E Playwright') {
    const { userId, propriedadeId } = await requireTestUser();

    const { data, error } = await admin
        .from('pmos')
        .insert({
            nome_identificador: nomePmo,
            form_data: {},
            status: 'RASCUNHO',
            user_id: userId,
            propriedade_id: propriedadeId,
        })
        .select()
        .single();

    if (error) {
        throw new Error(`Failed to create test PMO: ${error.message}`);
    }

    console.log(`✅ Created test PMO: ${data.nome_identificador} (ID: ${data.id})`);
    return data;
}

/**
 * Define o PMO ativo no perfil do usuário de teste.
 */
export async function setActivePMO(pmoId: number) {
    const { userId, propriedadeId } = await requireTestUser();

    const { error } = await admin
        .from('profiles')
        .update({
            pmo_ativo_id: pmoId,
            propriedade_ativa_id: propriedadeId,
            // Já respondido: senão o modal "Consentimento de gravação de
            // sessão" abre em todo login e fica por cima do que o teste clica.
            consentimento_replay_sessao: false,
            updated_at: new Date().toISOString(),
        })
        .eq('id', userId);

    if (error) {
        throw new Error(`Failed to set active PMO: ${error.message}`);
    }
    console.log(`✅ Set active PMO to: ${pmoId}`);
}

/**
 * Limpa dados de teste do PMO especificado.
 * Ordem pelas FKs: perfil → dependentes do caderno → caderno_campo → talhoes
 * (canteiros em cascade) → pmo.
 */
export async function cleanupTestData(pmoId: number) {
    if (!pmoId) {
        console.warn('⚠️ No PMO ID provided for cleanup');
        return;
    }

    if (testUserId) {
        const { error } = await admin
            .from('profiles')
            .update({ pmo_ativo_id: null })
            .eq('id', testUserId)
            .eq('pmo_ativo_id', pmoId);
        if (error) console.warn(`⚠️ Failed to unlink PMO from profile: ${error.message}`);
    }

    // Agora que os testes gravam de verdade (pelo gateway Go), surgem linhas
    // que apontam para o registro ou para o PMO sem ON DELETE CASCADE.
    // pmo_limpeza e caderno_campo_canteiros têm cascade e saem sozinhas.
    const { data: registros } = await admin.from('caderno_campo').select('id').eq('pmo_id', pmoId);
    const registroIds = (registros ?? []).map(r => r.id);

    const steps: Array<[string, () => PromiseLike<{ error: { message: string } | null }>]> = [
        ['lotes_rastreabilidade', () => admin.from('lotes_rastreabilidade').delete().in('caderno_campo_id', registroIds)],
        ['transacao_alocacoes', () => admin.from('transacao_alocacoes').delete().in('caderno_campo_id', registroIds)],
        ['transacoes_financeiras', () => admin.from('transacoes_financeiras').delete().eq('pmo_id', pmoId)],
        ['caderno_campo', () => admin.from('caderno_campo').delete().eq('pmo_id', pmoId)],
        ['talhoes', () => admin.from('talhoes').delete().eq('pmo_id', pmoId)],
        ['pmos', () => admin.from('pmos').delete().eq('id', pmoId)],
    ];
    for (const [tabela, run] of steps) {
        const { error } = await run();
        if (error) console.warn(`⚠️ Failed to delete ${tabela} of PMO ${pmoId}: ${error.message}`);
    }
    console.log(`🗑️ Cleaned up test PMO: ${pmoId}`);
}

/**
 * Registros do caderno com este produto, de QUALQUER usuário (lê com o admin).
 * Para os testes de segurança verificarem que uma gravação forjada não caiu
 * na conta de outro usuário, o que a leitura com RLS não conseguiria ver.
 */
export async function findRegistrosAdmin(produto: string) {
    const { data, error } = await admin
        .from('caderno_campo')
        .select('id, user_id, pmo_id, produto')
        .eq('produto', produto);
    if (error) throw new Error(`Failed to read caderno_campo: ${error.message}`);
    return data ?? [];
}

/** Limpezas do PMO com este item/área (lê com o admin). */
export async function findLimpezasAdmin(pmoId: number, itemArea: string) {
    const { data, error } = await admin
        .from('pmo_limpeza')
        .select('id, pmo_id, item_area, tipo_limpeza, responsavel')
        .eq('pmo_id', pmoId)
        .eq('item_area', itemArea);
    if (error) throw new Error(`Failed to read pmo_limpeza: ${error.message}`);
    return data ?? [];
}

/**
 * Cria um registro com unidade legada para testar fallback
 */
export async function createLegacyRecord(pmoId: number) {
    return createRecord(pmoId, {
        tipo_atividade: 'PLANTIO',
        produto: 'Tomate',
        quantidade_unidade: 'saca',
        quantidade_valor: 10,
        observacao_original: 'Registro legado para teste',
    });
}

/**
 * Helper para aguardar e verificar se registro foi salvo
 */
export async function waitForRecordInDatabase(
    pmoId: number,
    produto: string,
    maxAttempts = 5
): Promise<boolean> {
    for (let i = 0; i < maxAttempts; i++) {
        const { data } = await supabase
            .from('caderno_campo')
            .select('*')
            .eq('pmo_id', pmoId)
            .eq('produto', produto)
            .maybeSingle();

        if (data) {
            console.log(`✅ Record found in database: ${produto}`);
            return true;
        }

        await new Promise(resolve => setTimeout(resolve, 500));
    }

    console.warn(`⚠️ Record not found after ${maxAttempts} attempts: ${produto}`);
    return false;
}


/**
 * Cria um registro genérico no caderno de campo
 */
export async function createRecord(
    pmoId: number,
    data: {
        tipo_atividade: string;
        produto: string;
        quantidade_valor?: number;
        quantidade_unidade?: string;
        detalhes_tecnicos?: any;
        observacao_original?: string;
        data_registro?: string;
        talhao_canteiro?: string;
    }
) {
    const { userId, propriedadeId } = await requireTestUser();
    const { data: record, error } = await admin
        .from('caderno_campo')
        .insert({
            pmo_id: pmoId,
            user_id: userId,
            propriedade_id: propriedadeId,
            tipo_atividade: data.tipo_atividade,
            produto: data.produto,
            quantidade_valor: data.quantidade_valor || 0,
            quantidade_unidade: data.quantidade_unidade || 'Unidade',
            detalhes_tecnicos: data.detalhes_tecnicos || {},
            observacao_original: data.observacao_original || 'Registro criado via API de teste',
            data_registro: data.data_registro || new Date().toISOString(),
            talhao_canteiro: data.talhao_canteiro || 'Canteiro E2E',
        })
        .select()
        .single();

    if (error) {
        throw new Error(`Failed to create record: ${error.message}`);
    }

    console.log(`✅ Created record: ${data.tipo_atividade} - ${data.produto}`);
    return record;
}

/**
 * Cria infraestrutura de teste (Talhão e Canteiro) para um PMO
 */
export async function createInfrastructure(pmoId: number, talhaoNome = 'Talhão E2E', canteiroNome = 'Canteiro E2E') {
    const { userId, propriedadeId } = await requireTestUser();

    // 1. Criar Talhão
    const { data: talhao, error: talhaoError } = await admin
        .from('talhoes')
        .insert({
            pmo_id: pmoId,
            user_id: userId,
            propriedade_id: propriedadeId,
            nome: talhaoNome,
            active: true,
            geometry: {
                type: "Feature",
                geometry: {
                    type: "Polygon",
                    coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]
                },
                properties: {}
            }
        })
        .select()
        .single();

    if (talhaoError) {
        throw new Error(`Failed to create test talhao: ${talhaoError.message}`);
    }

    // 2. Criar Canteiro
    const { data: canteiro, error: canteiroError } = await admin
        .from('canteiros')
        .insert({
            talhao_id: talhao.id,
            nome: canteiroNome,
            status: 'livre'
        })
        .select()
        .single();

    if (canteiroError) {
        throw new Error(`Failed to create test canteiro: ${canteiroError.message}`);
    }

    console.log(`✅ Created infrastructure: ${talhaoNome} > ${canteiroNome}`);
    return { talhao, canteiro };
}

/** Atividades do seletor "Qual atividade você deseja registrar?" do diálogo. */
export type Atividade =
    | 'Plantio' | 'Manejo' | 'Colheita' | 'Vendas'
    | 'Limpeza' | 'Composto' | 'Compras' | 'Outro';

/**
 * Abre o diálogo "Novo Registro" pelo botão do dashboard e, se `atividade` for
 * dada, escolhe o cartão dela. Devolve o locator do diálogo.
 *
 * O diálogo não tem mais abas: primeiro mostra os cartões das atividades, e o
 * título vira "Novo Registro > <Atividade>" (Composto abre "Compostagem").
 */
export async function openNovoRegistro(page: Page, atividade?: Atividade) {
    await page.getByRole('button', { name: 'Novo Registro' }).first().click();
    const seletor = page.getByRole('dialog', { name: 'Novo Registro', exact: true });
    await expect(seletor.getByText('Qual atividade você deseja registrar?')).toBeVisible();
    if (!atividade) return seletor;

    await seletor.getByRole('button', { name: atividade, exact: true }).click();
    const titulo = atividade === 'Composto' ? 'Compostagem' : atividade;
    const form = page.getByRole('dialog', { name: `Novo Registro > ${titulo}` });
    await expect(form).toBeVisible();
    return form;
}

/**
 * Marca locais no seletor "Selecionar Locais" a partir do campo de
 * Talhões/Canteiros já visível no formulário.
 */
export async function selecionarLocais(page: Page, ...nomes: string[]) {
    await page.getByText(/Toque para selecionar Talhões ou Canteiros/).click();
    await expect(page.getByRole('heading', { name: 'Selecionar Locais' })).toBeVisible();
    for (const nome of nomes) {
        await page.getByRole('checkbox', { name: nome }).check();
    }
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByRole('heading', { name: 'Selecionar Locais' })).toBeHidden();
}
