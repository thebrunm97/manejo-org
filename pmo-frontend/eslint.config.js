import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules', 'playwright-report', 'test-results', 'supabase', 'scripts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.serviceworker },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrors: 'none',
        ignoreRestSiblings: true,
      }],
      // Dado de produtor não vai para o console do navegador. warn e error ficam.
      'no-console': ['error', { allow: ['warn', 'error'] }],
      // São centenas, herdados. Ligar aos poucos, por pasta.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    // Contexto com o seu hook, variante com o seu botão: é o padrão do projeto.
    // A regra só melhora o recarregamento durante o desenvolvimento.
    files: ['src/context/**', 'src/components/ui/**', 'src/pages/AuthCallback.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: ['**/*.config.{js,ts}', 'e2e/**', 'scripts/**', '**/*.{cjs,mjs}'],
    languageOptions: { globals: globals.node },
    rules: { 'no-console': 'off', 'react-hooks/rules-of-hooks': 'off' },
  },
)
