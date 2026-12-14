import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../../supabaseClient';

vi.mock('../../supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));

import { checkIfGestor } from '../coopDashboardService';

const rpc = supabase.rpc as unknown as ReturnType<typeof vi.fn>;

describe('checkIfGestor', () => {
    beforeEach(() => rpc.mockReset());

    it('pergunta ao banco pela organização certa', async () => {
        rpc.mockResolvedValue({ data: true, error: null });
        await expect(checkIfGestor(7)).resolves.toBe(true);
        expect(rpc).toHaveBeenCalledWith('is_gestor_organizacao', { p_organizacao_id: 7 });
    });

    it('nega quando o banco responde false ou dá erro', async () => {
        rpc.mockResolvedValue({ data: false, error: null });
        await expect(checkIfGestor(7)).resolves.toBe(false);
        rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
        await expect(checkIfGestor(7)).resolves.toBe(false);
    });
});
