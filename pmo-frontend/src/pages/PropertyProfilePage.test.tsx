import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PropertyProfilePage from './PropertyProfilePage';
import { updatePropriedade } from '../services/propriedadeService';

const auth = vi.hoisted(() => ({ userId: 'dono' }));

vi.mock('../context/AuthContext', () => {
    const currentPropriedade = { id: 1, nome: 'Sítio Teste', user_id: 'dono' };
    const refreshProfile = vi.fn();
    return {
        useAuth: () => ({ currentPropriedade, refreshProfile, role: 'user', pmoAtivoId: '1', user: { id: auth.userId } }),
    };
});
vi.mock('../hooks/navigation/useAppNavigation', () => ({ useAppNavigation: () => ({ navigateTo: vi.fn() }) }));
vi.mock('../services/propriedadeService', () => ({
    fetchPropriedade: vi.fn().mockResolvedValue({ success: true, data: { id: 1, nome: 'Sítio Teste' } }),
    getPropriedadeMetrics: vi.fn().mockResolvedValue({ success: true, data: { area_total_ha: 2, total_talhoes: 3 } }),
    updatePropriedade: vi.fn(),
    deletePropriedade: vi.fn(),
}));
vi.mock('../services/organizacaoService', () => ({
    fetchPropriedadeOrganizacoes: vi.fn().mockResolvedValue({ success: true, data: [] }),
}));
vi.mock('../services/backupService', () => ({ exportarBackupPropriedade: vi.fn() }));
vi.mock('../components/Propriedade/PessoasPropriedade', () => ({ default: () => <p>Lista de pessoas</p> }));
vi.mock('../supabaseClient', () => {
    const consulta: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit']) consulta[m] = () => consulta;
    consulta.maybeSingle = () => Promise.resolve({ data: null, error: null });
    consulta.single = () => Promise.resolve({ data: null, error: null });
    return { supabase: { from: () => consulta, rpc: vi.fn().mockResolvedValue({ data: null, error: null }) } };
});

describe('Abas do cadastro da propriedade', () => {
    beforeEach(() => { auth.userId = 'dono'; });

    it('mostra as sete abas ao dono, com a escolhida marcada', async () => {
        render(<PropertyProfilePage />);
        const abas = await screen.findAllByRole('tab');
        expect(abas.map(a => a.textContent)).toEqual([
            'Geral', 'Documentos', 'Localização', 'Pessoas', 'Cooperativas', 'Assistente', 'Backup e exclusão',
        ]);
        expect(screen.getByRole('tab', { name: 'Geral' })).toHaveAttribute('aria-selected', 'true');

        fireEvent.click(screen.getByRole('tab', { name: 'Pessoas' }));
        expect(screen.getByText('Lista de pessoas')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Geral' })).toHaveAttribute('aria-selected', 'false');
    });

    it('não mostra Pessoas a quem não é dono', async () => {
        auth.userId = 'outra';
        render(<PropertyProfilePage />);
        expect(await screen.findAllByRole('tab')).toHaveLength(6);
        expect(screen.queryByRole('tab', { name: 'Pessoas' })).not.toBeInTheDocument();
    });

    it('salva o estado e a cidade', async () => {
        vi.mocked(updatePropriedade).mockResolvedValue({ success: true, data: null });
        render(<PropertyProfilePage />);
        fireEvent.click(await screen.findByRole('tab', { name: 'Localização' }));
        fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'SP' } });
        fireEvent.change(screen.getByLabelText('Cidade'), { target: { value: 'Ibiúna' } });
        fireEvent.submit(screen.getByLabelText('Cidade').closest('form')!);
        await waitFor(() => expect(updatePropriedade).toHaveBeenCalledWith(1, expect.objectContaining({ uf: 'SP', pais: 'BR', cidade: 'Ibiúna' })));
    });
});
