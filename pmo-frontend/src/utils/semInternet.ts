/**
 * O mínimo guardado no aparelho para o app ABRIR sem internet: quem é a pessoa
 * e quais são as propriedades dela. Os registros em si ficam na fila offline
 * (docs/frontend/offline.md). Tudo daqui é apagado ao sair da conta.
 */
import type { User } from '@supabase/supabase-js';
import type { Propriedade, UserProfile } from '../domain/pmo/pmoTypes';

const CHAVE_PERFIL = 'offline-perfil';
const CHAVE_PMO = 'offline-pmo-por-propriedade';

export interface PerfilGuardado {
    profile: UserProfile;
    propriedades: Propriedade[];
}

function ler<T>(chave: string): T | null {
    try {
        const texto = localStorage.getItem(chave);
        return texto ? (JSON.parse(texto) as T) : null;
    } catch {
        return null;
    }
}

function gravar(chave: string, valor: unknown) {
    try {
        localStorage.setItem(chave, JSON.stringify(valor));
    } catch {
        // Armazenamento cheio ou bloqueado: o app só não abre sem internet.
    }
}

/**
 * A pessoa da última sessão, lida direto do que o Supabase guarda. O token
 * vence em 1 hora e, sem internet, não há como renovar: o SDK responde "sem
 * sessão" e o app mandava para o login quem só estava sem sinal.
 *
 * Serve para mostrar as telas; não dá acesso a nada no servidor. Quando a
 * sessão é encerrada de verdade, o SDK apaga essa chave.
 */
export function usuarioDaUltimaSessao(): User | null {
    try {
        const chave = Object.keys(localStorage).find(k => /^sb-.+-auth-token$/.test(k));
        const sessao = chave ? ler<{ refresh_token?: string; user?: User }>(chave) : null;
        return sessao?.refresh_token && sessao.user?.id ? sessao.user : null;
    } catch {
        return null;
    }
}

/** Guarda só o que as telas precisam para abrir: sem telefone, CAR ou matrícula. */
export function guardarPerfil(profile: UserProfile, propriedades: Propriedade[]) {
    const { id, nome, avatar_url, pmo_ativo_id, propriedade_ativa_id, role, plan_tier, consentimento_replay_sessao } = profile;
    gravar(CHAVE_PERFIL, {
        profile: { id, nome, avatar_url, pmo_ativo_id, propriedade_ativa_id, role, plan_tier, consentimento_replay_sessao },
        propriedades: propriedades.map(p => ({
            id: p.id,
            nome: p.nome,
            area_total_ha: p.area_total_ha,
            tem_producao_paralela: p.tem_producao_paralela,
            modalidade_predominante: p.modalidade_predominante,
            user_id: p.user_id,
            latitude: p.latitude,
            longitude: p.longitude
        }))
    } satisfies PerfilGuardado);
}

export function perfilGuardado(userId: string): PerfilGuardado | null {
    const guardado = ler<PerfilGuardado>(CHAVE_PERFIL);
    return guardado?.profile?.id === userId && Array.isArray(guardado.propriedades) ? guardado : null;
}

/** O plano a que os registros do caderno pertencem, por propriedade. */
export function guardarPmoDaPropriedade(propriedadeId: number, pmoId: number) {
    gravar(CHAVE_PMO, { ...ler<Record<string, number>>(CHAVE_PMO), [propriedadeId]: pmoId });
}

export function pmoGuardadoDaPropriedade(propriedadeId: number): number | undefined {
    return ler<Record<string, number>>(CHAVE_PMO)?.[propriedadeId];
}

export function apagarDadosDeAbertura() {
    try {
        localStorage.removeItem(CHAVE_PERFIL);
        localStorage.removeItem(CHAVE_PMO);
    } catch {
        // Sem armazenamento, não há o que apagar.
    }
}
