import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { AlertTriangle, CloudUpload } from 'lucide-react';
import { ResponsiveModal } from './Common/ResponsiveModal';
import type { SyncQueueItem } from '../utils/db';
import {
    descartarDaFila,
    itensDaFila,
    reativarItem,
    EVENTO_FILA_ENVIADA,
    EVENTO_FILA_MUDOU
} from '../utils/filaOffline';

interface Props {
    userId: string;
    onEnviarAgora: () => Promise<void>;
}

const descrever = ({ type, payload }: SyncQueueItem): string => {
    if (type === 'PMODATA_SAVE') return `Plano: ${payload.nome_identificador || 'sem nome'}`;
    const atividade = payload.tipo_atividade || 'Registro';
    return payload.produto ? `${atividade}: ${payload.produto}` : atividade;
};

const quando = (iso: string) => {
    const data = new Date(iso);
    return Number.isNaN(data.getTime())
        ? ''
        : data.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/**
 * Botão que só aparece quando há registro guardado no aparelho e ainda não
 * enviado. Abre a lista, com o motivo de cada recusa.
 */
export function PendenciasOffline({ userId, onEnviarAgora }: Props) {
    const [itens, setItens] = useState<SyncQueueItem[]>([]);
    const [aberto, setAberto] = useState(false);
    const [enviando, setEnviando] = useState(false);
    const [confirmando, setConfirmando] = useState<string | null>(null);

    const recarregar = useCallback(() => {
        itensDaFila(userId)
            .then(setItens)
            .catch(erro => console.error('[PendenciasOffline] Falha ao ler a fila:', erro));
    }, [userId]);

    useEffect(() => {
        recarregar();
        window.addEventListener(EVENTO_FILA_MUDOU, recarregar);
        window.addEventListener(EVENTO_FILA_ENVIADA, recarregar);
        document.addEventListener('visibilitychange', recarregar);
        return () => {
            window.removeEventListener(EVENTO_FILA_MUDOU, recarregar);
            window.removeEventListener(EVENTO_FILA_ENVIADA, recarregar);
            document.removeEventListener('visibilitychange', recarregar);
        };
    }, [recarregar]);

    if (itens.length === 0) return null;

    const temRecusado = itens.some(item => item.status === 'failed');

    const enviarAgora = async () => {
        if (!navigator.onLine) {
            toast.info('Sem internet agora. Os registros continuam guardados neste aparelho.');
            return;
        }
        setEnviando(true);
        try {
            for (const item of itens) {
                if (item.status === 'failed') await reativarItem(item.id);
            }
            await onEnviarAgora();
        } finally {
            setEnviando(false);
            recarregar();
        }
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setAberto(true)}
                className={`fixed bottom-20 right-4 z-[90] flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-lg md:bottom-4 ${
                    temRecusado ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'
                }`}
            >
                {temRecusado ? <AlertTriangle size={18} aria-hidden /> : <CloudUpload size={18} aria-hidden />}
                Esperando envio: {itens.length}
            </button>

            <ResponsiveModal
                isOpen={aberto}
                onOpenChange={setAberto}
                title="Esperando envio"
                description="Guardado neste aparelho. Vai para a nuvem sozinho quando houver internet."
            >
                <ul className="divide-y divide-slate-100">
                    {itens.map(item => (
                        <li key={item.id} className="py-3">
                            <p className="font-semibold text-slate-800">{descrever(item)}</p>
                            <p className="text-sm text-slate-500">Salvo em {quando(item.timestamp)}</p>
                            {item.status === 'failed' && (
                                <p className="mt-1 text-sm text-red-700">
                                    O servidor não aceitou: {item.error || 'motivo não informado'}
                                </p>
                            )}
                            <div className="mt-1 flex flex-wrap gap-2">
                                {item.type === 'PMODATA_SAVE' && (
                                    <Link
                                        to={`/pmo/${item.id}/editar`}
                                        onClick={() => setAberto(false)}
                                        className="flex min-h-11 items-center px-2 text-sm font-semibold text-emerald-700"
                                    >
                                        Abrir plano
                                    </Link>
                                )}
                                {confirmando === item.id ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                await descartarDaFila(item.id);
                                                setConfirmando(null);
                                            }}
                                            className="min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white"
                                        >
                                            Apagar de vez
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setConfirmando(null)}
                                            className="min-h-11 px-4 text-sm font-semibold text-slate-600"
                                        >
                                            Não apagar
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setConfirmando(item.id)}
                                        className="min-h-11 px-2 text-sm font-semibold text-red-700"
                                    >
                                        Apagar
                                    </button>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
                <button
                    type="button"
                    onClick={enviarAgora}
                    disabled={enviando}
                    className="my-4 min-h-11 w-full rounded-xl bg-emerald-600 font-semibold text-white disabled:opacity-60"
                >
                    {enviando ? 'Enviando...' : 'Enviar agora'}
                </button>
            </ResponsiveModal>
        </>
    );
}
