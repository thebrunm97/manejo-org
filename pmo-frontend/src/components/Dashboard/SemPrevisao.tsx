import React from 'react';
import { CloudOff, CloudSun } from 'lucide-react';

export type SituacaoDoClima = 'carregando' | 'pronto' | 'erro';

const AVISOS = {
    carregando: { titulo: 'Buscando a previsão do tempo...', texto: null },
    erro: {
        titulo: 'Não deu para buscar a previsão',
        texto: 'Confira a internet e abra o painel de novo.',
    },
    // O serviço busca a cada 3 horas, para os planos com localização ou com talhão desenhado.
    pronto: {
        titulo: 'Previsão do tempo indisponível',
        texto: 'Ela depende da localização no plano de manejo ou de um talhão desenhado no mapa. Depois de preencher, pode levar algumas horas para aparecer.',
    },
};

/** O que o painel mostra no lugar da previsão, dizendo o motivo. */
const SemPrevisao: React.FC<{ situacao: SituacaoDoClima }> = ({ situacao }) => {
    const { titulo, texto } = AVISOS[situacao];
    const Icone = situacao === 'carregando' ? CloudSun : CloudOff;
    return (
        <div role="status" className="col-span-1 flex items-start gap-3 rounded-3xl border border-slate-200 bg-slate-50 p-4 shadow-sm lg:p-8 xl:col-span-2">
            <Icone size={24} className={situacao === 'carregando' ? 'mt-0.5 animate-pulse text-cyan-600' : 'mt-0.5 text-slate-500'} aria-hidden />
            <div>
                <h4 className="text-base font-bold text-slate-800">{titulo}</h4>
                {texto && <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-600">{texto}</p>}
            </div>
        </div>
    );
};

export default SemPrevisao;
