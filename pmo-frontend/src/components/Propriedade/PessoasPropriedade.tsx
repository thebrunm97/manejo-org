import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Info, Users } from 'lucide-react';
import { toast } from 'react-toastify';
import { listarPessoas, nomeDaPessoa, PessoaPropriedade, removerPessoa } from '../../services/ajudantesService';
import { getWhatsappBotNumber } from '../../services/whatsappService';

const dia = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

const PessoasPropriedade: React.FC<{ propriedadeId: number }> = ({ propriedadeId }) => {
    const [pessoas, setPessoas] = useState<PessoaPropriedade[] | null>(null);
    const [falhou, setFalhou] = useState(false);
    const [confirmando, setConfirmando] = useState<string | null>(null);
    const [removendo, setRemovendo] = useState(false);

    const carregar = useCallback(async () => {
        try {
            const todas = await listarPessoas(propriedadeId);
            setPessoas(todas.filter(p => p.situacao !== 'saiu'));
            setFalhou(false);
        } catch (error) {
            console.error('Erro ao carregar as pessoas da propriedade:', error);
            setFalhou(true);
        }
    }, [propriedadeId]);

    useEffect(() => { carregar(); }, [carregar]);

    const remover = async (pessoa: PessoaPropriedade) => {
        setRemovendo(true);
        try {
            await removerPessoa(pessoa);
            toast.success(pessoa.situacao === 'convidado' ? 'Convite cancelado.' : `${nomeDaPessoa(pessoa)} não anota mais nesta propriedade.`);
            setConfirmando(null);
            await carregar();
        } catch (error) {
            console.error('Erro ao remover pessoa da propriedade:', error);
            toast.error('Não foi possível remover agora. Tente de novo.');
        } finally {
            setRemovendo(false);
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-lg font-black text-slate-800 tracking-tight flex items-center gap-2">
                    <Users size={20} className="text-emerald-600" /> Quem anota com você
                </h3>
                <p className="text-sm text-slate-500 mt-1">Estas pessoas registram o trabalho do sítio pelo WhatsApp delas.</p>
            </div>

            {falhou ? (
                <div className="p-5 rounded-3xl bg-red-50 border border-red-100 text-sm text-red-800">
                    Não foi possível carregar a lista.{' '}
                    <button type="button" onClick={carregar} className="font-bold underline min-h-11">Tentar de novo</button>
                </div>
            ) : pessoas === null ? (
                <div className="h-20 rounded-3xl bg-slate-100 animate-pulse" aria-label="Carregando" />
            ) : pessoas.length === 0 ? (
                <p className="py-10 px-6 text-center text-slate-500 bg-slate-50 rounded-3xl border-2 border-dashed border-slate-200">
                    Só você anota nesta propriedade.
                </p>
            ) : (
                <ul className="space-y-3">
                    {pessoas.map(pessoa => {
                        const convite = pessoa.situacao === 'convidado';
                        const nome = nomeDaPessoa(pessoa);
                        return (
                            <li key={pessoa.id} className="p-5 rounded-3xl bg-white border border-slate-200">
                                <div className="flex items-center gap-4">
                                    <div className="w-11 h-11 shrink-0 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600">
                                        {convite ? <Clock size={20} /> : <Users size={20} />}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="font-bold text-slate-800 break-words">{nome}</p>
                                        <p className="text-xs text-slate-500">
                                            {convite && pessoa.ate ? `Convite sem resposta, vale até ${dia(pessoa.ate)}` : `Desde ${dia(pessoa.desde)}`}
                                            {pessoa.nome && pessoa.telefone_final && `, final ${pessoa.telefone_final}`}
                                        </p>
                                    </div>
                                    {confirmando !== pessoa.id && (
                                        <button
                                            type="button"
                                            onClick={() => setConfirmando(pessoa.id)}
                                            aria-label={convite ? `Cancelar convite de ${nome}` : `Remover ${nome}`}
                                            className="min-h-11 px-4 rounded-xl text-sm font-bold text-red-700 hover:bg-red-50"
                                        >
                                            {convite ? 'Cancelar' : 'Remover'}
                                        </button>
                                    )}
                                </div>
                                {confirmando === pessoa.id && (
                                    <div className="mt-4 pt-4 border-t border-slate-100">
                                        <p className="text-sm text-slate-700">
                                            {convite
                                                ? `Cancelar o convite de ${nome}?`
                                                : `Remover ${nome}? A pessoa para de anotar na hora e é avisada no WhatsApp. O que ela já anotou continua no caderno.`}
                                        </p>
                                        <div className="mt-3 flex flex-wrap gap-2">
                                            <button type="button" disabled={removendo} onClick={() => remover(pessoa)} className="min-h-11 px-5 rounded-xl text-sm font-bold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                                                {removendo ? 'Aguarde…' : convite ? 'Sim, cancelar' : 'Sim, remover'}
                                            </button>
                                            <button type="button" disabled={removendo} onClick={() => setConfirmando(null)} className="min-h-11 px-5 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-100">
                                                Voltar
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            <div className="bg-blue-50 rounded-3xl p-5 border border-blue-100 flex items-start gap-3 text-sm text-blue-900">
                <Info size={18} className="shrink-0 mt-0.5 text-blue-500" />
                <p>
                    Para convidar alguém, mande <strong>adicionar ajudante</strong> para o assistente no WhatsApp.{' '}
                    <a href={`https://wa.me/${getWhatsappBotNumber()}?text=adicionar%20ajudante`} target="_blank" rel="noreferrer" className="font-bold underline">
                        Abrir o WhatsApp
                    </a>
                </p>
            </div>
        </div>
    );
};

export default PessoasPropriedade;
