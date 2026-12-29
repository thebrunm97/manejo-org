// Quando sai uma versão nova do app, a aba aberta pode pedir um arquivo .js
// antigo que não existe mais no servidor. Recarrega a página uma vez para
// buscar os arquivos novos, sem cair em laço se o problema for de rede.

const CHAVE_RELOAD = 'pmo:recarregou-modulo-antigo';
const JANELA_BLOQUEIO_MS = 30_000;

const PADROES_MODULO_ANTIGO = [
    /failed to fetch dynamically imported module/i,
    /importing a module script failed/i,
    /error loading dynamically imported module/i,
    /unable to preload css/i,
    /loading chunk [\w-]+ failed/i,
    /chunkloaderror/i,
];

export function ehErroDeModuloAntigo(erro: unknown): boolean {
    if (!erro) return false;
    const texto =
        erro instanceof Error
            ? `${erro.name}: ${erro.message}`
            : typeof erro === 'string'
                ? erro
                : String(erro);
    return PADROES_MODULO_ANTIGO.some((re) => re.test(texto));
}

export interface OpcoesReloadModulo {
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
    recarregar?: () => void;
    online?: boolean;
    agora?: () => number;
}

export function tentarRecarregarPorModuloAntigo(opcoes: OpcoesReloadModulo = {}): boolean {
    const online = opcoes.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
    if (!online) return false;

    const agora = (opcoes.agora ?? Date.now)();
    const storage =
        opcoes.storage !== undefined
            ? opcoes.storage
            : typeof window !== 'undefined'
                ? window.sessionStorage
                : null;

    if (storage) {
        try {
            const ultimo = Number(storage.getItem(CHAVE_RELOAD) || '0');
            if (ultimo > 0 && agora - ultimo < JANELA_BLOQUEIO_MS) {
                return false;
            }
            storage.setItem(CHAVE_RELOAD, String(agora));
        } catch {
            // sessionStorage bloqueado: não recarrega para evitar laço infinito.
            return false;
        }
    }

    const recarregar = opcoes.recarregar ?? (() => window.location.reload());
    recarregar();
    return true;
}
