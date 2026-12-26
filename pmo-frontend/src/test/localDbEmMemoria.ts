/** Substituto do IndexedDB nos testes: guarda de verdade, para a fila poder ser conferida. */
import type { SyncQueueItem } from '../utils/db';

export const FILA = 'offline-sync-queue';
export const CADERNO_ANTIGO = 'pending-caderno';

const lojas = new Map<string, Map<string, any>>();
const loja = (nome = 'pending-pmos') => {
    if (!lojas.has(nome)) lojas.set(nome, new Map());
    return lojas.get(nome)!;
};
const copia = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export const limparBanco = () => lojas.clear();
export const fila = (): SyncQueueItem[] => [...loja(FILA).values()].map(copia);
export const porNaFila = (item: Partial<SyncQueueItem> & { id: string }) =>
    loja(FILA).set(item.id, copia({ status: 'pending', retries: 0, timestamp: '2026-12-26T10:00:00Z', ...item }));
export const porNoAntigo = (item: any) => loja(CADERNO_ANTIGO).set(item.id, copia(item));
export const antigos = () => [...loja(CADERNO_ANTIGO).values()];

export const moduloDb = {
    CADERNO_STORE: CADERNO_ANTIGO,
    SYNC_QUEUE_STORE: FILA,
    localDb: {
        set: async (v: any, nome?: string) => { loja(nome).set(v.id, copia(v)); },
        get: async (id: string, nome?: string) => copia(loja(nome).get(id)),
        delete: async (id: string, nome?: string) => { loja(nome).delete(id); },
        getAll: async (nome?: string) => [...loja(nome).values()].map(copia),
        clear: async (nome?: string) => { loja(nome).clear(); },
        trocarNaFila: async (id: string, revisao: string | undefined, novo: any) => {
            const atual = loja(FILA).get(id);
            if (!atual || atual.revisao !== revisao) return false;
            if (novo) loja(FILA).set(id, copia(novo));
            else loja(FILA).delete(id);
            return true;
        }
    }
};
