import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

// Carregar variáveis de ambiente para testes
dotenv.config({ path: '.env.test' });

// Validar variáveis necessárias
const requiredEnvVars = [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
    'E2E_TEST_USER_EMAIL',
    'E2E_TEST_USER_PASSWORD',
    'E2E_SUPABASE_SERVICE_KEY',
];

const missingVars = requiredEnvVars.filter(v => !process.env[v]);
if (missingVars.length > 0) {
    console.error(
        `⚠️ Missing required environment variables in .env.test:\n${missingVars.join('\n')}`
    );
    console.error('Please create .env.test with the required variables.');
}

export default defineConfig({
    testDir: './e2e',
    fullyParallel: false, // Evitar race conditions com Supabase
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: 1, // Um worker para testes com DB
    // No CI, 'list' imprime cada teste e o erro no log do job; só com 'html'
    // o log não mostrava nada e, num job cancelado por timeout, nem o
    // relatório chegava a ser enviado.
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'html',

    use: {
        baseURL: 'http://localhost:5173',
        // O i18n detecta o idioma pelo navigator (src/i18n.ts); o Chromium do
        // CI vem em en-US e o app abria em inglês ("Sign In"), enquanto os
        // seletores procuram os textos em português ("Entrar", "Novo Registro").
        locale: 'pt-BR',
        // Com o service worker ativo, toda sessão nova mostra o aviso "App
        // pronto para offline" (ReloadPrompt, z-[9999]) no canto inferior
        // direito, por cima do botão "Salvar Registro" do diálogo: os cliques
        // esperavam até o timeout. O teste offline usa context.setOffline com
        // a página já carregada e não depende do SW.
        serviceWorkers: 'block',
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
    },

    projects: [
        {
            name: 'chromium',
            use: { 
                ...devices['Desktop Chrome'],
                // workaround: CDN do Playwright 1.57.0 indisponível para win32, ver DT-18/Browser fallback
                channel: process.env.CI ? undefined : 'chrome' 
            },
        },
    ],

    webServer: [
        ...goGatewayServer(),
        {
            command: 'npm run build && npx vite preview --port 5173',
            url: 'http://localhost:5173',
            reuseExistingServer: !process.env.CI,
            timeout: 120 * 1000, // 2 minutos para iniciar
        },
    ],
});

/**
 * Backend Go (pmo-bot-go) para o gateway /api/v1/rpc/*.
 *
 * O app grava caderno, talhões, PMOs e propriedade por ele (goApiClient.ts);
 * sem o Go, todo salvamento caía na fila offline e nunca chegava ao banco.
 * Sobe só quando E2E_GO_SERVER_BIN aponta para o binário já compilado (o
 * workflow compila antes): localmente, quem quiser testar gravação sobe o Go
 * por conta própria e define VITE_API_URL.
 *
 * O gateway repassa o JWT do próprio usuário ao PostgREST, então a RLS vale
 * como no app. As chaves de LLM e WhatsApp são fictícias: o servidor exige que
 * existam para subir, mas nenhum teste do frontend passa por elas.
 */
function goGatewayServer() {
    const bin = process.env.E2E_GO_SERVER_BIN;
    if (!bin) return [];
    const port = new URL(process.env.VITE_API_URL ?? 'http://localhost:8080').port || '8080';
    return [{
        command: bin,
        cwd: '../pmo-bot-go', // o servidor lê ./knowledge (OKF) a partir daqui
        port: Number(port),
        reuseExistingServer: false,
        timeout: 60 * 1000,
        stdout: 'ignore' as const,
        stderr: 'pipe' as const,
        env: {
            PORT: port,
            GIN_MODE: 'release',
            SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? '',
            SUPABASE_KEY: process.env.E2E_SUPABASE_SERVICE_KEY ?? '',
            GROQ_API_KEY: 'e2e-dummy',
            GEMINI_API_KEY: 'e2e-dummy',
            EVOLUTION_BASE_URL: 'http://127.0.0.1:9',
            EVOLUTION_INSTANCE_NAME: 'e2e',
            EVOLUTION_API_KEY: 'e2e-dummy',
        },
    }];
}
