import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { toast } from 'react-toastify';
import { DemandaColetiva, OfertaDemanda } from '../../domain/coletivo/coletivoTypes';
import { encerrarDemanda, listarOfertas, responderOferta, rotuloOferta } from '../../services/demandasService';

interface Props {
    demanda: DemandaColetiva;
    onClose: () => void;
    /** Chamado depois de uma resposta ou do encerramento: a demanda mudou. */
    onChange: () => void;
}

const corStatus: Record<string, string> = {
    pendente: 'bg-amber-50 text-amber-700',
    recusada: 'bg-rose-50 text-rose-700',
};

const OfertasDemandaModal: React.FC<Props> = ({ demanda, onClose, onChange }) => {
    const [ofertas, setOfertas] = useState<OfertaDemanda[] | null>(null);
    const [respondendo, setRespondendo] = useState<string | null>(null);
    const [confirmandoFim, setConfirmandoFim] = useState(false);
    const [encerrando, setEncerrando] = useState(false);

    const recebeOfertas = ['aberta', 'em_captacao'].includes(demanda.status);
    const semResposta = (ofertas ?? []).filter((o) => o.status === 'pendente').length;

    const carregar = useCallback(async () => {
        try {
            setOfertas(await listarOfertas(demanda.id));
        } catch (e) {
            toast.error('Erro ao buscar as ofertas: ' + (e as Error).message);
            setOfertas([]);
        }
    }, [demanda.id]);

    useEffect(() => {
        carregar();
    }, [carregar]);

    const responder = async (oferta: OfertaDemanda, aceitar: boolean) => {
        setRespondendo(oferta.id);
        try {
            await responderOferta(oferta.id, aceitar);
            toast.success(`Oferta ${aceitar ? 'aceita' : 'recusada'}. O produtor será avisado no WhatsApp.`);
            await carregar();
            onChange();
        } catch (e) {
            toast.error('Não foi possível responder: ' + (e as Error).message);
        } finally {
            setRespondendo(null);
        }
    };

    const encerrar = async () => {
        setEncerrando(true);
        try {
            const avisados = await encerrarDemanda(demanda.id);
            toast.success(
                'Demanda encerrada.' +
                    (avisados === 1 ? ' 1 produtor será avisado no WhatsApp.' : avisados > 1 ? ` ${avisados} produtores serão avisados no WhatsApp.` : '')
            );
            onChange();
            onClose();
        } catch (e) {
            toast.error('Não foi possível encerrar: ' + (e as Error).message);
            setEncerrando(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 md:p-4 bg-slate-900/40 backdrop-blur-sm">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="titulo-ofertas"
                className="bg-white rounded-[24px] shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-100"
            >
                <div className="p-6 border-b border-slate-100 flex justify-between items-start gap-4">
                    <div>
                        <h3 id="titulo-ofertas" className="text-lg font-black text-slate-900">Ofertas para {demanda.titulo}</h3>
                        <p className="text-sm text-slate-500 mt-1">
                            {demanda.cultura}: a cooperativa precisa de {demanda.quantidade_total} {demanda.unidade}
                        </p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Fechar" className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-full">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {ofertas === null ? (
                    <div className="flex justify-center py-12">
                        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
                    </div>
                ) : ofertas.length === 0 ? (
                    <p className="py-12 px-6 text-center text-sm text-slate-500">Nenhum produtor ofertou ainda.</p>
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {ofertas.map((o) => (
                            <li key={o.id} className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div>
                                    <p className="font-bold text-slate-900">{o.produtor || 'Produtor sem nome'}</p>
                                    <p className="text-xs text-slate-500">{o.propriedade}</p>
                                    <p className="text-sm font-black text-slate-700 mt-1">
                                        {o.quantidade} {demanda.unidade}
                                        <span className={`ml-2 px-2 py-0.5 rounded-full text-[11px] font-bold ${corStatus[o.status] ?? 'bg-emerald-50 text-emerald-700'}`}>
                                            {rotuloOferta[o.status]}
                                        </span>
                                    </p>
                                    {o.observacao && <p className="text-xs text-slate-500 mt-1 italic">{o.observacao}</p>}
                                </div>
                                {['pendente', 'confirmada', 'recusada'].includes(o.status) && (
                                    <div className="flex gap-2">
                                        {o.status !== 'recusada' && (
                                            <button
                                                type="button"
                                                disabled={respondendo !== null}
                                                onClick={() => responder(o, false)}
                                                className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                                            >
                                                Recusar
                                            </button>
                                        )}
                                        {o.status !== 'confirmada' && (
                                            <button
                                                type="button"
                                                disabled={respondendo !== null}
                                                onClick={() => responder(o, true)}
                                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                            >
                                                {respondendo === o.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                                Aceitar
                                            </button>
                                        )}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                )}

                {recebeOfertas && ofertas !== null && (
                    <div className="p-6 border-t border-slate-100">
                        {!confirmandoFim ? (
                            <button
                                type="button"
                                disabled={respondendo !== null}
                                onClick={() => setConfirmandoFim(true)}
                                className="min-h-11 px-4 rounded-xl text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                                Encerrar demanda
                            </button>
                        ) : (
                            <>
                                <p className="text-sm text-slate-700">
                                    Encerrar esta demanda? Ela sai do mural e não recebe mais ofertas. As ofertas aceitas continuam valendo.
                                    {semResposta === 1 && ' A oferta sem resposta será recusada, e o produtor será avisado no WhatsApp.'}
                                    {semResposta > 1 && ` As ${semResposta} ofertas sem resposta serão recusadas, e os produtores serão avisados no WhatsApp.`}
                                </p>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        disabled={encerrando}
                                        onClick={encerrar}
                                        className="min-h-11 px-5 rounded-xl text-sm font-bold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                                    >
                                        {encerrando ? 'Aguarde…' : 'Sim, encerrar'}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={encerrando}
                                        onClick={() => setConfirmandoFim(false)}
                                        className="min-h-11 px-5 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100"
                                    >
                                        Voltar
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default OfertasDemandaModal;
