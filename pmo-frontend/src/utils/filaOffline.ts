/**
 * @file filaOffline.ts
 * @description Regras da fila offline: como um registro entra, como é enviado
 * e o que fazer com cada tipo de erro. Ver docs/frontend/offline.md.
 */

import { v4 as uuidv4 } from 'uuid';
import { localDb, SYNC_QUEUE_STORE, type SyncQueueItem, type TipoItemFila } from './db';
import { cadernoService } from '../services/cadernoService';
import { createPmo, salvarAlteracoes, updatePmo } from '../services/pmoService';
import type { PmoPayload, SaveResult } from '../domain/pmo/pmoTypes';

const PREFIXO = 'offline_';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Disparado quando algo entra, sai ou muda na fila. */
export const EVENTO_FILA_MUDOU = 'fila-offline:mudou';
/** Disparado quando pelo menos um registro da fila chegou ao servidor. */
export const EVENTO_FILA_ENVIADA = 'fila-offline:enviada';

export const avisarFila = (evento: string) => window.dispatchEvent(new Event(evento));

/** Id local de um registro novo. O UUID é o id com que ele nasce no servidor. */
export const novoIdLocal = () => `${PREFIXO}${uuidv4()}`;

export const ehIdLocal = (id: unknown): boolean => String(id ?? '').startsWith(PREFIXO);

/** `offline_<uuid>` → `<uuid>`; ids de versões antigas do app não têm UUID. */
export const uuidDoIdLocal = (id: string): string | null => {
    const resto = id.slice(PREFIXO.length);
    return ehIdLocal(id) && UUID.test(resto) ? resto : null;
};

/**
 * Executa `fn` com exclusividade sobre um registro, inclusive entre abas: duas
 * abas abertas não enviam o mesmo item, e um salvamento direto não corre junto
 * com o envio da versão antiga. Navegador sem Web Locks segue sem a trava.
 */
export async function comTrava<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (!navigator.locks) return fn();
    return await navigator.locks.request(`fila-offline:${id}`, fn);
}

/**
 * - `rede`: não chegou ou o servidor está fora; tentar de novo resolve.
 * - `sessao`: precisa entrar de novo.
 * - `repetido`: o registro já tinha sido gravado (a resposta é que se perdeu).
 * - `recusado`: o servidor entendeu e disse não.
 */
export type TipoErro = 'rede' | 'sessao' | 'repetido' | 'recusado';

// Chrome: "Failed to fetch"; Firefox: "NetworkError…"; Safari (iPhone): "Load failed".
const TEXTO_REDE = /failed to fetch|networkerror|load failed|network request failed|connection|timed? ?out|aborted/i;
const TEXTO_SESSAO = /jwt|unauthorized|sess[aã]o expirada|n[aã]o autenticado|^n[aã]o autorizado$/i;
const STATUS_TEMPORARIO = [408, 425, 429, 502, 503, 504];

export function classificarErro(erro: unknown): TipoErro {
    const e = (erro ?? {}) as { message?: string; code?: string; status?: number };
    const texto = e.message ?? '';

    if (e.code === '23505' && /_pkey/.test(texto)) return 'repetido';
    if (e.status === 401 || e.code === 'PGRST301') return 'sessao';
    if (e.status !== undefined && STATUS_TEMPORARIO.includes(e.status)) return 'rede';
    if (!e.status && TEXTO_REDE.test(texto)) return 'rede';
    if (TEXTO_SESSAO.test(texto)) return 'sessao';
    return navigator.onLine ? 'recusado' : 'rede';
}

// Mensagem crua do banco ou do código, em inglês: só serve para o suporte.
const TEXTO_TECNICO = /\b(record|column|relation|violates|syntax|null value|function|constraint|undefined|unexpected|invalid input|permission denied|HTTP \d)/i;

/** O motivo da recusa, se foi escrito para a pessoa ler; senão, null. */
export const motivoLegivel = (mensagem?: string | null): string | null =>
    mensagem && !TEXTO_TECNICO.test(mensagem) ? mensagem : null;

/** Guarda (ou substitui) um registro na fila. */
export async function enfileirar(
    type: TipoItemFila,
    payload: SyncQueueItem['payload'],
    userId?: string
): Promise<void> {
    const item: SyncQueueItem = {
        id: payload.id,
        type,
        payload,
        timestamp: new Date().toISOString(),
        retries: 0,
        status: 'pending',
        userId,
        revisao: uuidv4()
    };
    await localDb.set(item, SYNC_QUEUE_STORE);
    avisarFila(EVENTO_FILA_MUDOU);
}

export async function descartarDaFila(id: string): Promise<void> {
    await localDb.delete(id, SYNC_QUEUE_STORE);
    avisarFila(EVENTO_FILA_MUDOU);
}

/**
 * Depois de um salvamento direto: uma versão mais antiga ainda na fila
 * sobrescreveria a que acabou de ser gravada. Falhar aqui não é falha do
 * salvamento, que já aconteceu.
 */
export async function tirarVersaoAntigaDaFila(id: string): Promise<void> {
    try {
        if (await localDb.get(id, SYNC_QUEUE_STORE)) await descartarDaFila(id);
    } catch (erro) {
        console.error('[FilaOffline] Não consegui limpar a versão antiga:', erro);
    }
}

/** Itens deste usuário (os sem dono vêm de versões antigas do app). */
export async function itensDaFila(userId: string): Promise<SyncQueueItem[]> {
    const todos: SyncQueueItem[] = (await localDb.getAll(SYNC_QUEUE_STORE)) || [];
    return todos
        .filter(item => !item.userId || item.userId === userId)
        .sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
}

/** Volta a tentar um item que o servidor recusou. */
export async function reativarItem(id: string): Promise<void> {
    const item: SyncQueueItem | undefined = await localDb.get(id, SYNC_QUEUE_STORE);
    if (!item) return;
    await localDb.trocarNaFila(id, item.revisao, { ...item, status: 'pending', retries: 0, lastAttempt: undefined });
    avisarFila(EVENTO_FILA_MUDOU);
}

/**
 * Cria um registro do caderno (ou de limpeza) com o UUID escolhido aqui. Se ele
 * já existir, é porque uma tentativa anterior gravou e a resposta se perdeu:
 * atualiza em vez de duplicar.
 */
export async function criarRegistroUmaVez(uuid: string, payload: Record<string, any>): Promise<void> {
    try {
        await cadernoService.addRegistro({ ...payload, id: uuid });
    } catch (erro) {
        if (classificarErro(erro) !== 'repetido') throw erro;
        await cadernoService.updateRegistro(uuid, payload);
    }
}

const erroDoSalvamento = (r: SaveResult) =>
    Object.assign(new Error(r.error || 'Erro ao salvar o plano'), { code: r.errorCode, status: r.errorStatus });

/**
 * Cria um plano que nasceu neste aparelho. `create_pmo` devolve o plano já
 * criado quando a chave se repete, SEM gravar o conteúdo novo — por isso o
 * update em seguida: sem ele, o que foi escrito depois da primeira tentativa
 * se perderia.
 */
export async function criarPlanoUmaVez(idLocal: string, dados: Omit<PmoPayload, 'id'>): Promise<string> {
    const criado = await createPmo({ ...dados, idempotency_key: idLocal });
    if (!criado.success || !criado.pmoId) throw erroDoSalvamento(criado);
    const atualizado = await updatePmo(criado.pmoId, dados);
    if (!atualizado.success) throw erroDoSalvamento(atualizado);
    return criado.pmoId;
}

/** Envia um item ao servidor. Lança o erro original quando não consegue. */
export async function enviarItem(item: SyncQueueItem): Promise<void> {
    // `synced`, `updated_at` e `base` (o plano como veio do servidor) são de uso local.
    const { id, synced: _synced, updated_at: _updatedAt, base, ...payload } = item.payload;

    if (item.type === 'PMODATA_SAVE') {
        if (ehIdLocal(id)) {
            await criarPlanoUmaVez(id, payload as Omit<PmoPayload, 'id'>);
        } else {
            // Sem `base`: item de versão antiga do app, que só sabia mandar o plano inteiro.
            const result = base
                ? await salvarAlteracoes(id, payload as Omit<PmoPayload, 'id'>, base)
                : await updatePmo(id, payload as Partial<PmoPayload>);
            if (!result.success) throw erroDoSalvamento(result);
        }
        return;
    }

    if (!ehIdLocal(id)) {
        await cadernoService.updateRegistro(id, payload);
        return;
    }

    let uuid = uuidDoIdLocal(id) ?? item.idNoServidor;
    if (!uuid) {
        // Item de versão antiga do app: escolhe o UUID e grava na fila ANTES
        // de enviar, para a próxima tentativa usar o mesmo.
        uuid = uuidv4();
        await localDb.trocarNaFila(item.id, item.revisao, { ...item, idNoServidor: uuid });
    }
    await criarRegistroUmaVez(uuid, payload);
}
