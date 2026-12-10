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

    webServer: {
        command: 'npm run build && npx vite preview --port 5173',
        url: 'http://localhost:5173',
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000, // 2 minutos para iniciar
    },
});
