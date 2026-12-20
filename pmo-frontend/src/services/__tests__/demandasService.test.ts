import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../../supabaseClient';
import { formatarPrazo, ofertarDemanda, responderOferta } from '../demandasService';

vi.mock('../../supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));

describe('demandasService', () => {
    beforeEach(() => vi.mocked(supabase.rpc).mockReset());

    it('mostra o dia do prazo sem passar pelo fuso', () => {
        expect(formatarPrazo('2026-05-20')).toBe('20/05/2026');
        expect(formatarPrazo(null)).toBe('A combinar');
    });

    it('oferta pela RPC, sem informar status', async () => {
        vi.mocked(supabase.rpc).mockResolvedValue({ data: {}, error: null } as never);
        await ofertarDemanda('d1', 7, 10);
        expect(supabase.rpc).toHaveBeenCalledWith('ofertar_demanda', { p_demanda_id: 'd1', p_propriedade_id: 7, p_quantidade: 10 });
    });

    it('mostra o motivo do banco sem o código interno', async () => {
        vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { message: 'OFERTA_ACEITA: A cooperativa já aceitou.' } } as never);
        await expect(responderOferta('o1', true)).rejects.toThrow(/^A cooperativa já aceitou\.$/);
    });
});
