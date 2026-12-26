/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        VitePWA({
            registerType: 'autoUpdate',
            injectRegister: 'auto',
            workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
                // Telas da administração e de desenvolvimento não vão para o celular do produtor.
                globIgnores: ['**/{AdminDashboard,LiveChatMonitor,DesignLab,TesteMapa}-*'],
                runtimeCaching: [
                    {
                        urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
                        handler: 'CacheFirst',
                        options: {
                            cacheName: 'google-fonts-cache',
                            expiration: {
                                maxEntries: 10,
                                maxAgeSeconds: 60 * 60 * 24 * 365 // <== 365 days
                            },
                            cacheableResponse: {
                                statuses: [0, 200]
                            }
                        }
                    },
                    {
                        urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
                        handler: 'CacheFirst',
                        options: {
                            cacheName: 'gstatic-fonts-cache',
                            expiration: {
                                maxEntries: 10,
                                maxAgeSeconds: 60 * 60 * 24 * 365 // <== 365 days
                            },
                            cacheableResponse: {
                                statuses: [0, 200]
                            }
                        }
                    }
                ]
            },
            manifest: {
                name: 'ManejoOrg - Gestão Rural Sustentável',
                short_name: 'ManejoOrg',
                description: 'Sistema de ManejoOrg & Rastreabilidade Rural',
                theme_color: '#16a34a', // Forest Green Tailwind 600
                background_color: '#ffffff',
                display: 'standalone',
                orientation: 'portrait',
                icons: [
                    {
                        src: '/icon-192x192.png',
                        sizes: '192x192',
                        type: 'image/png'
                    },
                    {
                        src: '/icon-512x512.png',
                        sizes: '512x512',
                        type: 'image/png'
                    },
                    {
                        src: '/icon-512x512.png',
                        sizes: '512x512',
                        type: 'image/png',
                        purpose: 'any maskable'
                    }
                ]
            }
        })
    ],
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: './src/setupTests.ts',
        // F28: exclui specs do Playwright (e2e/**) do glob padrão do vitest —
        // sem isso, vitest tentava coletar e rodar arquivos que usam a API do
        // Playwright, não a do vitest.
        exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    },
    resolve: {
        alias: [
            { find: '@', replacement: path.resolve(__dirname, './src') },
            { find: '@utils', replacement: path.resolve(__dirname, './src/utils') },
            { find: '@services', replacement: path.resolve(__dirname, './src/services') },
            { find: '@components', replacement: path.resolve(__dirname, './src/components') },
            { find: '@types', replacement: path.resolve(__dirname, './src/types') }
        ],
        dedupe: ['react', 'react-dom', 'react-router-dom']
    },
    build: {
        chunkSizeWarningLimit: 600,
        commonjsOptions: {
            include: [/node_modules/],
            exclude: [/react-map-gl/, /@vis\.gl/],
            transformMixedEsModules: true,
        },
        rollupOptions: {
            output: {
                manualChunks: {
                    'vendor-react': ['react', 'react-dom', 'react-router-dom'],
                    'vendor-ui': ['lucide-react', 'clsx', 'tailwind-merge'],
                    'vendor-shared': ['use-sync-external-store', 'use-sync-external-store/shim'],
                    'vendor-charts': ['recharts'],
                    'vendor-supabase': ['@supabase/supabase-js']
                }
            }
        }
    },
    optimizeDeps: {
        include: ['maplibre-gl', 'react-map-gl/maplibre']
    }
})
