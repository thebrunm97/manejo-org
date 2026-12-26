import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { usePmoFormLogic } from '../usePmoFormLogic';
import EscolherVersaoDoPlano from '../../../components/PmoForm/EscolherVersaoDoPlano';
import { fila, limparBanco } from '../../../test/localDbEmMemoria';
import { goApiRpc } from '../../../services/goApiClient';

vi.mock('../../../utils/db', async () => (await import('../../../test/localDbEmMemoria')).moduloDb);
vi.mock('../../../services/cadernoService', () => ({ cadernoService: {} }));
vi.mock('../../useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('../../../services/goApiClient', () => ({ goApiRpc: vi.fn() }));
vi.mock('../../../context/AuthCoreContext', () => ({ useAuthCore: () => ({ user: { id: 'user-a' } }) }));

const sac = (x: string) => ({ formas_reclamacoes_criticas: { formas_reclamacoes_criticas: x } });
const colheita = (x: string) => ({ controle_colheita_organicos: { controle_colheita_organicos: x } });
/** O servidor de mentira, com a mesma regra de `salvar_plano`. */
let servidor: Record<string, any>;
vi.mock('../../../supabaseClient', () => ({
    supabase: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({
        data: { id: 6, nome_identificador: 'Sítio', form_data: structuredClone(servidor) }, error: null
    }) }) }) }) }
}));

const online = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });
const abrir = async () => {
    const hook = renderHook(() => usePmoFormLogic(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <MemoryRouter initialEntries={['/pmo/6/editar']}>
                <Routes><Route path="/pmo/:pmoId/editar" element={children} /></Routes>
            </MemoryRouter>
        )
    });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    return hook.result;
};
const chamadas = () => vi.mocked(goApiRpc).mock.calls;

describe('plano mudado pelo WhatsApp com o formulário aberto', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        limparBanco();
        online(true);
        servidor = { secao_11_colheita: colheita('antes'), secao_16_sac: sac('antes') };
        vi.mocked(goApiRpc).mockImplementation(async (nome, p: any) => {
            expect(nome).toBe('salvar_plano');
            const j = (v: unknown) => JSON.stringify(v);
            const secoes = Object.fromEntries(Object.keys(p.p_secoes)
                .filter(k => j(servidor[k]) !== j(p.p_base[k]) && j(servidor[k]) !== j(p.p_secoes[k]))
                .map(k => [k, servidor[k]]));
            if (Object.keys(secoes).length) return { data: { status: 'conflito', secoes } as any, error: null };
            servidor = { ...servidor, ...structuredClone(p.p_secoes) };
            return { data: { status: 'salvo' } as any, error: null };
        });
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('seções diferentes: as duas mudanças ficam', async () => {
        const r = await abrir();
        servidor.secao_11_colheita = colheita('do zap');
        act(() => r.current.updateSection('secao_16_sac', sac('do app')));
        await act(async () => { expect((await r.current.saveDraft()).success).toBe(true); });

        expect(Object.keys((chamadas()[0][1] as any).p_secoes)).toEqual(['secao_16_sac']);
        expect(servidor).toMatchObject({ secao_11_colheita: colheita('do zap'), secao_16_sac: sac('do app') });

        // A tela ainda mostra a colheita antiga: mexer nela precisa avisar.
        act(() => r.current.updateSection('secao_11_colheita', colheita('do app')));
        await act(async () => { await r.current.saveDraft(); });
        expect(r.current.conflito?.secoes.map(s => s.chave)).toEqual(['secao_11_colheita']);
    });

    it.each([['daqui', 'do app'], ['servidor', 'do zap']] as const)('mesma seção: fica a versão escolhida (%s)', async (escolha, final) => {
        const r = await abrir();
        servidor.secao_16_sac = sac('do zap');
        act(() => r.current.updateSection('secao_16_sac', sac('do app')));
        await act(async () => { await r.current.saveDraft(); });

        expect(servidor.secao_16_sac).toEqual(sac('do zap'));
        expect(r.current.conflito?.secoes).toHaveLength(1);
        expect(r.current.isSaving).toBe(false);
        expect(fila()).toHaveLength(1); // se sair agora, nada se perde

        await act(async () => { await r.current.resolverConflito({ secao_16_sac: escolha }); });

        expect(r.current.conflito).toBeNull();
        expect(servidor.secao_16_sac).toMatchObject(sac(final));
        expect(r.current.formData.secao_16_sac).toMatchObject(sac(final));
        expect(fila()).toEqual([]);
    });

    it('sem internet: ao reabrir e salvar, a mudança do WhatsApp é percebida', async () => {
        const antes = await abrir();
        online(false);
        act(() => antes.current.updateSection('secao_16_sac', sac('na roça')));
        await act(async () => { await antes.current.saveDraft(); });
        servidor.secao_16_sac = sac('do zap');

        online(true);
        const r = await abrir();
        expect(r.current.formData.secao_16_sac).toMatchObject(sac('na roça'));
        await act(async () => { await r.current.saveDraft(); });
        expect(r.current.conflito?.secoes[0].doServidor).toEqual(sac('do zap'));
    });

    it('a fila enviou a versão daqui com o plano aberto: não é conflito', async () => {
        const r = await abrir();
        online(false);
        act(() => r.current.updateSection('secao_16_sac', sac('v1')));
        await act(async () => { await r.current.saveDraft(); });
        servidor.secao_16_sac = structuredClone(fila()[0].payload.form_data.secao_16_sac);

        online(true);
        act(() => r.current.updateSection('secao_16_sac', sac('v2')));
        await act(async () => { expect((await r.current.saveDraft()).success).toBe(true); });
        expect(servidor.secao_16_sac).toMatchObject(sac('v2'));
    });

    it('a tela de escolha mostra as duas respostas e só salva depois da escolha', () => {
        const onEscolher = vi.fn();
        render(<EscolherVersaoDoPlano
            conflito={{ status: 'RASCUNHO', secoes: [{ chave: 'secao_16_sac', daqui: sac('Na feira'), doServidor: sac('Por telefone') }] }}
            onEscolher={onEscolher} onDepois={vi.fn()}
        />);
        expect(screen.getByText('16. Atendimento ao consumidor')).toBeTruthy();
        expect(screen.getByText('Na feira')).toBeTruthy();
        const salvar = screen.getByRole('button', { name: 'Salvar com esta escolha' }) as HTMLButtonElement;
        expect(salvar.disabled).toBe(true);
        fireEvent.click(screen.getByText('Por telefone'));
        fireEvent.click(salvar);
        expect(onEscolher).toHaveBeenCalledWith({ secao_16_sac: 'servidor' });
    });
});
