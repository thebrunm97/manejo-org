/**
 * @file pmoService.ts
 * @description Serviço de dados para PMO (Plano de ManejoOrg).
 * 
 * Encapsula todas as operações de persistência do Supabase.
 * Componentes React NÃO devem chamar Supabase diretamente.
 */

import { supabase } from '../supabaseClient';
import { goApiRpc } from './goApiClient';
import type {
    PmoPayload,
    PmoRecord,
    PmoListItem,
    SaveResult,
    FetchResult
} from '../domain/pmo/pmoTypes';
import { CODIGO_CONFLITO, MSG_CONFLITO, secoesAlteradas, type Secoes } from '../utils/planoPorSecao';

// ==================================================================
// ||                    NEW PMO OPERATIONS                        ||
// ==================================================================

/**
 * Busca um PMO por ID.
 * 
 * @param pmoId - ID do PMO a buscar
 * @returns FetchResult com PmoRecord ou erro
 */
export async function fetchPmoById(pmoId: string): Promise<FetchResult<PmoRecord>> {
    try {
        const { data, error } = await supabase
            .from('pmos')
            .select('*')
            .eq('id', pmoId)
            .single();

        if (error) {
            return { success: false, error: error.message };
        }

        if (!data) {
            return { success: false, error: `PMO com ID ${pmoId} não encontrado.` };
        }

        return { success: true, data: data as PmoRecord };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao buscar PMO';
        return { success: false, error: message };
    }
}

/**
 * Busca detalhes MINIMOS de um PMO para exibição no Dashboard.
 * Ignora propositalmente a coluna `form_data` (JSONB) que pode conter megabytes de texto.
 * 
 * @param pmoId - ID do PMO a buscar
 * @returns FetchResult com nome_identificador, version e id.
 */
export async function fetchDashboardPmoDetails(pmoId: string): Promise<FetchResult<{ id: string, nome_identificador: string, version: number }>> {
    try {
        const { data, error } = await supabase
            .from('pmos')
            .select('id, nome_identificador, version')
            .eq('id', pmoId)
            .single();

        if (error) {
            return { success: false, error: error.message };
        }

        if (!data) {
            return { success: false, error: `PMO Dashboard Info com ID ${pmoId} não encontrado.` };
        }

        return { success: true, data };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao buscar Detalhes do PMO';
        return { success: false, error: message };
    }
}

/**
 * Busca detalhes simplificados de um PMO (útil para resolução de propriedade_id e nome).
 * 
 * @param pmoId - ID do PMO
 * @returns FetchResult com propriedade_id e nomePropriedade ou erro
 */
export async function getPmoDetails(pmoId: string | number): Promise<FetchResult<{ propriedade_id: number | null; nomePropriedade: string | null }>> {
    try {
        const { data, error } = await supabase
            .from('pmos')
            .select('*, propriedades(id, nome)')
            .eq('id', pmoId)
            .single();

        if (error) {
            console.error('Erro ao buscar detalhes do PMO:', error);
            return { success: false, error: error.message };
        }

        // Normaliza o retorno
        const propriedadeId = data.propriedade_id || data.propriedades?.id;
        const nomePropriedade = data.propriedades?.nome;

        return {
            success: true,
            data: {
                propriedade_id: propriedadeId ?? null,
                nomePropriedade: nomePropriedade ?? null,
                ...data // Mantém outros dados se necessário
            }
        };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao buscar detalhes do PMO';
        return { success: false, error: message };
    }
}

/**
 * Cria um novo PMO no Supabase.
 * 
 * @param payload - Dados do PMO (sem ID, será gerado pelo banco)
 * @returns SaveResult com novo pmoId ou erro
 */
export async function createPmo(
    payload: Omit<PmoPayload, 'id'>
): Promise<SaveResult> {
    try {
        const { data, error } = await goApiRpc<any>('create_pmo', { p_payload: payload });

        if (error) {
            return { success: false, error: error.message, errorCode: error.code, errorStatus: error.status };
        }

        return {
            success: true,
            // O banco devolve número; o resto do app trata o id como texto.
            pmoId: data?.id != null ? String(data.id) : undefined
        };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao criar PMO';
        return { success: false, error: message };
    }
}

/**
 * Atualiza um PMO existente.
 * 
 * @param pmoId - ID do PMO a atualizar
 * @param payload - Dados parciais para atualização
 * @returns SaveResult indicando sucesso ou erro
 */
export async function updatePmo(
    pmoId: string,
    payload: Partial<PmoPayload>
): Promise<SaveResult> {
    try {
        // Remove o id do payload para não conflitar com a condição eq()
        const { id, ...updateData } = payload as PmoPayload;

        const { error } = await goApiRpc('update_pmo', {
            p_id: pmoId,
            p_payload: updateData
        });

        if (error) {
            return { success: false, error: error.message, errorCode: error.code, errorStatus: error.status };
        }

        return { success: true, pmoId };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao atualizar PMO';
        return { success: false, error: message };
    }
}

/**
 * Salva só as seções alteradas. `base` são as mesmas seções como vieram do
 * servidor. Se alguma mudou lá, nada é salvo e o resultado traz `conflito`.
 */
export async function salvarSecoes(
    pmoId: string,
    dados: Partial<Pick<PmoPayload, 'nome_identificador' | 'status'>>,
    secoes: Secoes,
    base: Secoes
): Promise<SaveResult> {
    const { data, error } = await goApiRpc<{ status: string; secoes?: Secoes }>('salvar_plano', {
        p_id: pmoId,
        p_dados: dados,
        p_secoes: secoes,
        p_base: Object.fromEntries(Object.keys(secoes).filter(k => k in base).map(k => [k, base[k]]))
    });
    if (error) return { success: false, error: error.message, errorCode: error.code, errorStatus: error.status };
    if (data?.status === 'conflito') {
        return { success: false, error: MSG_CONFLITO, errorCode: CODIGO_CONFLITO, conflito: data.secoes ?? {} };
    }
    return { success: true, pmoId };
}

/** Salva o plano aberto a partir de `base`, mandando só o que mudou. */
export async function salvarAlteracoes(pmoId: string, plano: Omit<PmoPayload, 'id'>, base: Secoes): Promise<SaveResult> {
    const { nome_identificador, status, form_data } = plano;
    return salvarSecoes(pmoId, { nome_identificador, status }, secoesAlteradas(form_data, base), base);
}

// ==================================================================
// ||                   PMO LIST OPERATIONS                        ||
// ==================================================================

/**
 * Busca todos os PMOs de uma propriedade específica (lista leve, sem form_data).
 * Ordenados por data de criação (mais recente primeiro).
 * 
 * @param propriedadeId - ID da propriedade para filtrar os planos
 * @param userId - Opcional: ID do usuário para filtrar adicionalmente
 * @returns FetchResult com array de PmoListItem
 */
export async function fetchAllPmos(propriedadeId: number, userId?: string): Promise<FetchResult<PmoListItem[]>> {
    try {
        let query = supabase
            .from('pmos')
            .select('id, nome_identificador, status, version, created_at')
            .eq('propriedade_id', propriedadeId)
            .order('created_at', { ascending: false });

        // Se userId for fornecido, filtra explicitamente
        if (userId) {
            query = query.eq('user_id', userId);
        }

        const { data, error } = await query;

        if (error) {
            return { success: false, error: error.message };
        }

        return { success: true, data: (data || []) as PmoListItem[] };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao buscar lista de PMOs';
        return { success: false, error: message };
    }
}

/**
 * Exclui um PMO pelo ID.
 * 
 * @param pmoId - ID do PMO a excluir
 * @returns SaveResult indicando sucesso ou erro
 */
export async function deletePmo(pmoId: string): Promise<SaveResult> {
    try {
        const { error } = await goApiRpc('delete_pmo', { p_id: pmoId });

        if (error) {
            return { success: false, error: error.message };
        }

        return { success: true, pmoId };
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao excluir PMO';
        return { success: false, error: message };
    }
}

// ==================================================================
// ||           PROFILE OPERATIONS (Moved to profileService.ts)    ||
// ==================================================================

/**
 * Busca sugestões de planejamento pendentes do bot.
 */
export async function fetchPlanningSuggestions(userId: string): Promise<FetchResult<Record<string, unknown>[]>> {
    try {
        const { data, error } = await supabase
            .from('logs_treinamento')
            .select('*')
            .eq('user_id', userId)
            .ilike('tipo_atividade', 'planejamento')
            .eq('processado', false) // Garante que só vemos o que é novo
            .order('created_at', { ascending: false });

        if (error) return { success: false, error: error.message };
        return { success: true, data: data || [] };
    } catch (err) {
        return { success: false, error: 'Erro ao buscar sugestões' };
    }
}

/**
 * Marca uma sugestão como processada (ao Aplicar ou Ignorar).
 */
export async function markSuggestionAsProcessed(logId: string): Promise<SaveResult> {
    try {
        const { error } = await supabase.rpc('update_log_treinamento', {
            p_id: logId,
            p_payload: { processado: true }
        });

        if (error) return { success: false, error: error.message };
        return { success: true, pmoId: logId };
    } catch (err) {
        return { success: false, error: 'Erro ao atualizar sugestão' };
    }
}

/**
 * Registra o feedback do usuário sobre uma sugestão (Loop de Treinamento).
 * Atualiza o log com a versão corrigida (Ground Truth).
 */
export async function logFeedback(
    logId: string,
    finalData: Record<string, unknown>,
    foiEditado: boolean = false
): Promise<SaveResult> {
    try {
        const updatePayload = {
            json_corrigido: finalData,
            foi_editado: foiEditado,
            status_validacao: foiEditado ? 'corrigido_humano' : 'validado_humano',
            processado: true // Garante que saiu da lista de pendentes
        };

        const { error } = await supabase.rpc('update_log_treinamento', {
            p_id: logId,
            p_payload: updatePayload
        });

        if (error) {
            console.error('[ML-Loop] Erro ao salvar feedback:', error);
            return { success: false, error: error.message };
        }

        return { success: true };
    } catch (err) {
        return { success: false, error: 'Erro de conexão no feedback loop' };
    }
}

/**
 * Salva uma sugestão refinada pelo usuário.
 * 
 * @param logId - ID do log de treinamento
 * @param finalData - Dados finais corrigidos pelo usuário
 */
export async function saveRefinedSuggestion(
    logId: string,
    finalData: Record<string, unknown>
): Promise<SaveResult> {
    try {
        const updatePayload = {
            processado: true,
            json_corrigido: finalData,
            foi_editado: true,
            status_validacao: 'corrigido_humano' // Manter consistência com ML loop
        };

        const { error } = await supabase.rpc('update_log_treinamento', {
            p_id: logId,
            p_payload: updatePayload
        });

        if (error) {
            console.error('[PMO-Bot] Erro ao salvar refinamento:', error);
            return { success: false, error: error.message };
        }

        return { success: true };
    } catch (err) {
        return { success: false, error: 'Erro ao salvar refinamento' };
    }
}

