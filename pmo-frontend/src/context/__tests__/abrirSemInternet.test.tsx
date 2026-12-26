import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../AuthContext';
import { RouteGuard } from '../../routes/RouteGuard';
import { supabase } from '../../supabaseClient';

vi.unmock('../AuthContext');
vi.mock('../../components/DashboardLayout', () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock('../../supabaseClient', () => ({
    supabase: {
        auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() },
        from: vi.fn(),
        rpc: vi.fn(async () => ({ data: false, error: null }))
    }
}));

const USER = { id: 'user-a', email: 'a@exemplo.com' };
const CHAVE = 'sb-localhost-auth-token';
const online = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });
let aoMudar: (evento: string, sessao: unknown) => void;

/** Responde às consultas de `profiles` (single) e `propriedades` (order). */
const servidor = (perfil: unknown, propriedades: unknown) => {
    vi.mocked(supabase.from).mockImplementation(((tabela: string) => {
        const consulta: any = {
            select: () => consulta,
            eq: () => consulta,
            single: async () => perfil,
            order: async () => (tabela === 'propriedades' ? propriedades : { data: [], error: null })
        };
        return consulta;
    }) as any);
};
const SITIO = { id: 5, nome: 'Sítio', car: 'segredo' };
const PERFIL = { id: 'user-a', nome: 'Ana', telefone: '000', propriedade_ativa_id: 5 };
const FORA = { data: null, error: { message: 'TypeError: Failed to fetch' } };

const abrir = () => render(
    <MemoryRouter initialEntries={['/caderno']}>
        <AuthProvider>
            <Routes>
                <Route path="/login" element={<p>tela de login</p>} />
                <Route element={<RouteGuard />}>
                    <Route path="/onboarding" element={<p>tela de cadastro</p>} />
                    <Route path="/caderno" element={<p>meu caderno</p>} />
                </Route>
            </Routes>
        </AuthProvider>
    </MemoryRouter>
);

describe('abrir o app sem internet', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(supabase.auth.onAuthStateChange).mockImplementation(((cb: any) => {
            aoMudar = cb;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
        }) as any);
        vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: USER } }, error: null } as any);
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    const usarUmaVezComInternet = async () => {
        online(true);
        servidor({ data: PERFIL, error: null }, { data: [SITIO], error: null });
        const tela = abrir();
        await screen.findByText('meu caderno');
        tela.unmount();
        localStorage.setItem(CHAVE, JSON.stringify({ refresh_token: 'r', user: USER }));
    };

    it('com o token vencido, abre com a cópia do aparelho em vez do login', async () => {
        await usarUmaVezComInternet();
        online(false);
        servidor(FORA, FORA);
        // O SDK só responde depois de insistir na renovação.
        vi.mocked(supabase.auth.getSession).mockReturnValue(new Promise(() => {}) as any);

        abrir();
        expect(await screen.findByText('meu caderno')).toBeInTheDocument();
        act(() => aoMudar('INITIAL_SESSION', null));
        expect(screen.getByText('meu caderno')).toBeInTheDocument();
    });

    it('a cópia não leva telefone nem CAR, e some ao sair', async () => {
        await usarUmaVezComInternet();
        const copia = localStorage.getItem('offline-perfil')!;
        expect(copia).toContain('Sítio');
        expect(copia).not.toContain('segredo');
        expect(copia).not.toContain('telefone');

        servidor({ data: PERFIL, error: null }, { data: [SITIO], error: null });
        abrir();
        await screen.findByText('meu caderno');
        localStorage.removeItem(CHAVE); // o SDK apaga antes de avisar
        act(() => aoMudar('SIGNED_OUT', null));

        expect(await screen.findByText('tela de login')).toBeInTheDocument();
        expect(localStorage.getItem('offline-perfil')).toBeNull();
    });

    it('falha ao ler, sem cópia: avisa em vez de mandar para o cadastro', async () => {
        online(true);
        servidor({ data: PERFIL, error: null }, FORA);

        abrir();
        const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
        expect(screen.queryByText('tela de cadastro')).toBeNull();

        servidor({ data: PERFIL, error: null }, { data: [SITIO], error: null });
        act(() => tentar.click());
        await waitFor(() => expect(screen.getByText('meu caderno')).toBeInTheDocument());
    });

    it('quem não tem propriedade continua indo para o cadastro', async () => {
        online(true);
        servidor({ data: PERFIL, error: null }, { data: [], error: null });
        abrir();
        expect(await screen.findByText('tela de cadastro')).toBeInTheDocument();
    });
});
