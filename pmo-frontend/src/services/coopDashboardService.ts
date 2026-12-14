import { supabase } from '../supabaseClient';

export interface RecentProduction {
    id: string;
    data_registro: string;
    produto: string;
    quantidade_valor: number;
    quantidade_unidade: string;
    propriedade_nome: string;
}

export interface CoopDashboardStats {
    total_membros: number;
    area_total_vinculada: number;
    area_por_cultura: Array<{ cultura: string; area: number }>;
    producao_recente: RecentProduction[];
    last_updated: string;
}

/**
 * Busca as estatísticas agregadas para o Dashboard da Cooperativa via RPC.
 */
export const getDashboardStats = async (orgId: number) => {
    try {
        const { data, error } = await supabase.rpc('get_coop_dashboard_stats', { 
            p_organizacao_id: orgId 
        });

        if (error) throw error;
        
        return { 
            success: true, 
            data: data as CoopDashboardStats 
        };
    } catch (error: any) {
        console.error('[coopDashboardService] getDashboardStats:', error.message);
        return { 
            success: false, 
            error: error.message 
        };
    }
};

/**
 * Verifica se o usuário atual é gestor de uma organização: coordenação
 * vinculada por usuário (organizacao_usuarios), gestor por propriedade ou
 * admin. A regra fica no banco (is_gestor_organizacao), a mesma usada pelo
 * painel e pela exportação.
 */
export const checkIfGestor = async (orgId: number): Promise<boolean> => {
    const { data, error } = await supabase.rpc('is_gestor_organizacao', { p_organizacao_id: orgId });
    if (error) {
        console.error('[coopDashboardService] checkIfGestor:', error.message);
        return false;
    }
    return data === true;
};
