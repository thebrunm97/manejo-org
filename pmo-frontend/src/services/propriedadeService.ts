import { supabase } from '../supabaseClient';
import { goApiRpc } from './goApiClient';
import { Propriedade } from '../domain/pmo/pmoTypes';

export const fetchPropriedade = async (id: number) => {
    try {
        const { data, error } = await supabase
            .from('propriedades')
            .select('*')
            .eq('id', id)
            .single();

        if (error) throw error;
        return { success: true, data };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
};

/** Lança em caso de erro: "não consegui ler" não pode virar "não tem nenhuma". */
export const buscarPropriedades = async (userId?: string): Promise<Propriedade[]> => {
    let query = supabase.from('propriedades').select('*');
    if (userId) {
        query = query.eq('user_id', userId);
    }

    const { data, error } = await query.order('nome', { ascending: true });

    if (error) throw error;
    return (data as Propriedade[]) || [];
};

export const fetchAllPropriedades = async (userId?: string): Promise<Propriedade[]> => {
    try {
        return await buscarPropriedades(userId);
    } catch (error: any) {
        console.error('[propriedadeService] fetchAllPropriedades:', error.message);
        return [];
    }
};

export const updatePropriedade = async (id: number, updates: Partial<Propriedade> & { car?: string, inscricao_estadual?: string, matricula?: string, endereco_cadastral?: string }) => {
    try {
        // DT-59, fatia 3: via gateway Go — ver internal/gateway/rpc_proxy.go.
        // O contrato JSONB {status,message,code,data} continua vindo intacto
        // no corpo, mesmo com status HTTP 200 — só error (goApiRpc) muda de
        // fonte, para falha de rede/HTTP, não de negócio.
        const { data: result, error } = await goApiRpc<any>('rpc_update_propriedade', {
            p_id: id,
            p_updates: updates
        });

        if (error) throw error; // Erro de rede ou Postgrest

        // O contrato JSONB retorna 'status', 'message', 'code'
        if (result && result.status === 'error') {
            throw new Error(result.message || 'Erro na RPC ao atualizar propriedade');
        }

        return { success: true, data: result?.data };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
};

export const updateActivePropriedade = async (_userId: string, propriedadeId: number | null) => {
    try {
        const { error } = await supabase.rpc('update_profile', {
            p_updates: { propriedade_ativa_id: propriedadeId }
        });

        if (error) throw error;
        return { success: true };
    } catch (error: any) {
        console.error('[propriedadeService] updateActivePropriedade:', error.message);
        return { success: false, error: error.message };
    }
};

/**
 * Deleta uma propriedade e todos os seus vínculos de forma atômica via RPC.
 * @param id ID da propriedade
 */
export const deletePropriedade = async (id: number): Promise<{ success: boolean; error?: string }> => {
    try {
        // Usamos a RPC atômica para limpar todas as dependências primeiro
        const { error } = await supabase.rpc('delete_propriedade_cascade', { 
            p_propriedade_id: id 
        });

        if (error) throw error;
        return { success: true };
    } catch (error: any) {
        console.error('Erro ao deletar propriedade (Cascade):', error);
        return { 
            success: false, 
            error: error.message || 'Erro ao realizar exclusão em cascata.' 
        };
    }
};

export const getPropriedadeMetrics = async (id: number) => {
    try {
        const { data, error } = await supabase
            .rpc('get_propriedade_metrics', { p_propriedade_id: id });

        if (error) throw error;
        return { success: true, data };
    } catch (error: any) {
        return { success: false, error: error.message };
    }
};

