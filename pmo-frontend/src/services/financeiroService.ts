import { supabase } from '../supabaseClient';
import { CanteiroDoBanco, LinhaFinanceira, montarLinhas, TransacaoDoBanco } from '../domain/financeiro/lucro';

const POR_PAGINA = 1000; // limite de linhas do Supabase por resposta

/** Só o que foi pago, pela data de competência: a mesma regra do demonstrativo do bot. */
export const getLancamentosDoAno = async (
    propriedadeId: number, ano: number
): Promise<{ success: true; data: LinhaFinanceira[] } | { success: false; error: string }> => {
    try {
        const transacoes: TransacaoDoBanco[] = [];
        for (let de = 0; ; de += POR_PAGINA) {
            const { data, error } = await supabase
                .from('transacoes_financeiras')
                .select(`id, tipo, valor_total, data_competencia,
                    transacao_alocacoes (talhao_id, valor_alocado, talhoes (nome),
                        caderno_campo (tipo_atividade, produto, talhao_canteiro, canteiro_ids))`)
                .eq('propriedade_id', propriedadeId)
                .eq('status_pagamento', 'PAGO')
                .gte('data_competencia', `${ano}-01-01`)
                .lte('data_competencia', `${ano}-12-31`)
                .order('data_competencia').order('id')
                .range(de, de + POR_PAGINA - 1);
            if (error) throw error;
            transacoes.push(...(data as unknown as TransacaoDoBanco[]));
            if (data.length < POR_PAGINA) break;
        }

        const ids = [...new Set(transacoes.flatMap(t => (t.transacao_alocacoes ?? []).flatMap(a => a.caderno_campo?.canteiro_ids ?? [])))];
        const canteiros: CanteiroDoBanco[] = [];
        // Em partes: a lista vai na URL, que tem tamanho máximo.
        for (let i = 0; i < ids.length; i += 100) {
            const { data, error } = await supabase.from('canteiros').select('id, nome, talhao_id').in('id', ids.slice(i, i + 100));
            if (error) throw error;
            canteiros.push(...data);
        }
        return { success: true, data: montarLinhas(transacoes, canteiros) };
    } catch (error: any) {
        console.error('[financeiroService] getLancamentosDoAno:', error.message);
        return { success: false, error: error.message };
    }
};

export const getCategorias = async () => {
    try {
        const { data, error } = await supabase
            .from('categorias_financeiras')
            .select('*')
            .order('tipo', { ascending: true })
            .order('nome', { ascending: true });

        if (error) throw error;
        return { success: true, data };
    } catch (error: any) {
        console.error('[financeiroService] getCategorias:', error.message);
        return { success: false, error: error.message, data: [] };
    }
};

export interface TransacaoPayload {
    propriedade_id: number;
    tipo: 'RECEITA' | 'DESPESA';
    valor_total: number;
    categoria_id?: string;
    fornecedor_cliente?: string;
    user_id?: string;
    pmo_id?: number;
    data_competencia?: string;
    alocacoes?: { talhao_id: number; valor_alocado: number }[];
}

export const registrarTransacaoPura = async (payload: TransacaoPayload) => {
    try {
        const { data, error } = await supabase.rpc('rpc_registrar_transacao_com_rateio', {
            p_payload: payload
        });

        if (error) throw error;

        // RPC returns JSONB with { status, message, transacao_id }
        if (data && data.status === 'error') {
            throw new Error(data.message || 'Erro na RPC de registro financeiro');
        }

        return { success: true, data };
    } catch (error: any) {
        console.error('[financeiroService] registrarTransacaoPura:', error.message);
        return { success: false, error: error.message };
    }
};
