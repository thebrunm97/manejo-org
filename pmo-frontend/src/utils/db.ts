import { openDB, DBSchema, IDBPDatabase } from 'idb';

const DB_NAME = 'pmo-digital-db';
const STORE_NAME = 'pending-pmos';
const DB_VERSION = 2;

export const CADERNO_STORE = 'pending-caderno';
export const SYNC_QUEUE_STORE = 'offline-sync-queue';

export type TipoItemFila = 'CADERNO_SAVE' | 'LIMPEZA_SAVE' | 'COMPOSTAGEM_SAVE' | 'PMODATA_SAVE';

/** Um registro guardado no aparelho, esperando para ir ao servidor. */
export interface SyncQueueItem {
    /** `offline_<uuid>` para registro novo; o id do servidor para edição. */
    id: string;
    type: TipoItemFila;
    // O formato varia por tipo (caderno, limpeza, plano) e é o mesmo que a RPC
    // recebe; quem envia (utils/filaOffline.ts) é quem interpreta.
    payload: Record<string, any> & { id: string };
    timestamp: string; // ISO string
    retries: number;
    /** `failed` = o servidor recusou várias vezes; só volta a tentar a pedido. */
    status: 'pending' | 'failed';
    lastAttempt?: string;
    error?: string;
    /** Dono do registro. Num aparelho dividido, só ele envia. */
    userId?: string;
    /**
     * Muda a cada salvamento. É o que impede apagar da fila uma edição feita
     * enquanto a versão anterior estava sendo enviada.
     */
    revisao?: string;
    /** UUID com que o registro novo nasce no servidor (itens de versões antigas do app). */
    idNoServidor?: string;
}

interface PMODatabase extends DBSchema {
    [STORE_NAME]: {
        key: string;
        value: any;
    };
    [CADERNO_STORE]: {
        key: string;
        value: any;
    };
    [SYNC_QUEUE_STORE]: {
        key: string;
        value: SyncQueueItem;
    };
}

// Inicializa o banco de dados e a object store
const dbPromise: Promise<IDBPDatabase<PMODatabase>> = openDB<PMODatabase>(DB_NAME, DB_VERSION, {
    upgrade(db) {
        // Cria store para PMOs
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }

        // Cria store para Caderno de Campo (Registros Manuais)
        if (!db.objectStoreNames.contains(CADERNO_STORE)) {
            db.createObjectStore(CADERNO_STORE, { keyPath: 'id' });
        }

        // Cria store para Fila de Sincronização Unificada
        if (!db.objectStoreNames.contains(SYNC_QUEUE_STORE)) {
            db.createObjectStore(SYNC_QUEUE_STORE, { keyPath: 'id' });
        }
    },
});

/**
 * Um wrapper para interagir com o IndexedDB de forma simples.
 */
export const localDb = {
    /**
     * Salva um valor na store.
     */
    async set(value: any, storeName: typeof STORE_NAME | typeof CADERNO_STORE | typeof SYNC_QUEUE_STORE = STORE_NAME) {
        return (await dbPromise).put(storeName, value);
    },

    /**
     * Obtém um valor pela chave.
     */
    async get(id: string, storeName: typeof STORE_NAME | typeof CADERNO_STORE | typeof SYNC_QUEUE_STORE = STORE_NAME) {
        return (await dbPromise).get(storeName, id);
    },

    /**
     * Remove um valor da store.
     */
    async delete(id: string, storeName: typeof STORE_NAME | typeof CADERNO_STORE | typeof SYNC_QUEUE_STORE = STORE_NAME) {
        return (await dbPromise).delete(storeName, id);
    },

    /**
     * Obtém todos os valores da store.
     */
    async getAll(storeName: typeof STORE_NAME | typeof CADERNO_STORE | typeof SYNC_QUEUE_STORE = STORE_NAME) {
        return (await dbPromise).getAll(storeName);
    },

    /**
     * Limpa todos os valores da store.
     */
    async clear(storeName: typeof STORE_NAME | typeof CADERNO_STORE | typeof SYNC_QUEUE_STORE = STORE_NAME) {
        return (await dbPromise).clear(storeName);
    },

    /**
     * Troca (ou remove, com `null`) um item da fila só se ele ainda for a
     * mesma revisão. Devolve false se alguém salvou por cima nesse meio-tempo.
     */
    async trocarNaFila(id: string, revisao: string | undefined, novo: SyncQueueItem | null): Promise<boolean> {
        const tx = (await dbPromise).transaction(SYNC_QUEUE_STORE, 'readwrite');
        const atual = await tx.store.get(id);
        const mesma = !!atual && atual.revisao === revisao;
        if (mesma) {
            if (novo) await tx.store.put(novo);
            else await tx.store.delete(id);
        }
        await tx.done;
        return mesma;
    }
};
