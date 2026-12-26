import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import { AlertTriangle, CloudUpload } from 'lucide-react';
import { ResponsiveModal } from './Common/ResponsiveModal';
import type { SyncQueueItem } from '../utils/db';
import {
    descartarDaFila,
    itensDaFila,
    motivoLegivel,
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
    const noMapa = useLocation().pathname === '/mapa'; // embaixo ele cobria o "+"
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
            {!aberto && (
                <button
                    type="button"
                    onClick={() => setAberto(true)}
                    className={`fixed right-4 z-40 flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-lg ${noMapa ? 'top-20' : 'bottom-20 md:bottom-4'} ${
                        temRecusado ? 'bg-red-700 text-white' : 'bg-amber-100 text-amber-900'
                    }`}
                >
                    {temRecusado ? <AlertTriangle size={18} aria-hidden /> : <CloudUpload size={18} aria-hidden />}
                    {temRecusado ? 'Não enviado' : 'Esperando envio'}: {itens.length}
                </button>
            )}

            <ResponsiveModal
                isOpen={aberto}
                onOpenChange={abrir => { setAberto(abrir); setConfirmando(null); }}
                title={temRecusado ? 'Ainda não foi para a nuvem' : 'Esperando internet'}
                description={temRecusado
                    ? 'Nada se perdeu: está guardado neste aparelho. Toque em "Enviar agora" para tentar de novo.'
                    : 'Está guardado neste aparelho e vai para a nuvem sozinho quando houver internet.'}
            >
                <ul className="space-y-3">
                    {itens.map(item => {
                        const motivo = motivoLegivel(item.error);
                        return (
                            <li key={item.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                                <p className="text-base font-semibold text-slate-900">{descrever(item)}</p>
                                <p className="text-sm text-slate-600">Guardado em {quando(item.timestamp)}</p>
                                {item.status === 'failed' && (
                                    <div className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                                        {motivo
                                            ? <p>Não foi aceito: {motivo}</p>
                                            : <p>Houve um erro do nosso lado. Tente de novo mais tarde; se continuar, avise o suporte.</p>}
                                        {!motivo && item.error && (
                                            <details className="mt-1">
                                                <summary className="flex min-h-11 cursor-pointer items-center font-medium">Detalhe para o suporte</summary>
                                                <code className="block break-words text-xs">{item.error}</code>
                                            </details>
                                        )}
                                    </div>
                                )}
                                {confirmando === item.id ? (
                                    <div className="mt-3 border-t border-slate-200 pt-3">
                                        <p className="text-sm text-slate-800">
                                            {item.type === 'PMODATA_SAVE'
                                                ? 'Apagar o que mudou no plano e ainda não foi enviado? O que já está na nuvem continua lá.'
                                                : 'Apagar o que ainda não foi enviado? Não dá para desfazer.'}
                                        </p>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setConfirmando(null)}
                                                className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700"
                                            >
                                                Não apagar
                                            </button>
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    await descartarDaFila(item.id);
                                                    setConfirmando(null);
                                                }}
                                                className="min-h-11 rounded-lg bg-red-700 px-3 text-sm font-semibold text-white"
                                            >
                                                Apagar de vez
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="mt-3 flex gap-2">
                                        {item.type === 'PMODATA_SAVE' && (
                                            <Link
                                                to={`/pmo/${item.id}/editar`}
                                                onClick={() => setAberto(false)}
                                                className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700"
                                            >
                                                Abrir plano
                                            </Link>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setConfirmando(item.id)}
                                            className="min-h-11 flex-1 rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-700"
                                        >
                                            Apagar
                                        </button>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
                <button
                    type="button"
                    onClick={enviarAgora}
                    disabled={enviando}
                    className="my-4 min-h-12 w-full rounded-xl bg-emerald-700 text-base font-semibold text-white disabled:opacity-60"
                >
                    {enviando ? 'Enviando...' : 'Enviar agora'}
                </button>
            </ResponsiveModal>
        </>
    );
}
