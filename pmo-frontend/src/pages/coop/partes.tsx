import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import { useAppNavigation } from '../../hooks/navigation/useAppNavigation';
import { SCREENS } from '../../routes/routeNames';
import type { Organizacao } from '../../domain/organizacao/orgTypes';
import { cn } from '../../utils/cn';
import { foco, nomeDoTipo } from './estilos';

const ABAS = [
    { id: 'membros', nome: 'Membros', tela: SCREENS.COOP_ORGANIZACAO_DETAILS },
    { id: 'demandas', nome: 'Demandas', tela: SCREENS.COOP_DEMANDAS },
    { id: 'producao', nome: 'Produção', tela: SCREENS.COOP_DASHBOARD },
] as const;

interface CabecalhoProps {
    slug: string;
    organizacao: Organizacao | null;
    aba: typeof ABAS[number]['id'];
}

export const CabecalhoOrganizacao: React.FC<CabecalhoProps> = ({ slug, organizacao, aba }) => {
    const { navigateTo } = useAppNavigation();
    return (
        <header className="mb-6">
            <button type="button" onClick={() => navigateTo(SCREENS.COOP_ORGANIZACOES)} className={cn('-ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-semibold text-stone-700 hover:text-emerald-700 transition-colors', foco)}>
                <ArrowLeft size={16} aria-hidden /> Todas as organizações
            </button>
            <h1 className="mt-1 font-outfit text-2xl font-bold leading-tight tracking-tight text-stone-900 [overflow-wrap:anywhere] md:text-[2rem]">
                {organizacao?.nome ?? 'Carregando…'}
            </h1>
            <p className="mt-1 text-sm text-stone-600">
                {organizacao && `${nomeDoTipo[organizacao.tipo] ?? 'Organização'}, ${organizacao.cnpj ? `CNPJ ${organizacao.cnpj}` : 'sem CNPJ cadastrado'}`}
            </p>
            <nav aria-label="Partes da organização" data-guia="org-abas" className="mt-5 flex border-b border-stone-200">
                {ABAS.map(a => (
                    <button key={a.id} type="button" aria-current={a.id === aba ? 'page' : undefined}
                        onClick={() => navigateTo(a.tela, { slug })}
                        className={cn('-mb-px min-h-11 flex-1 border-b-[3px] px-3 text-base font-semibold transition-colors sm:flex-none sm:px-5', foco,
                            a.id === aba ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-stone-600 hover:text-stone-900')}>
                        {a.nome}
                    </button>
                ))}
            </nav>
        </header>
    );
};

interface JanelaProps {
    titulo: string;
    descricao?: string;
    onClose: () => void;
    children: React.ReactNode;
    larga?: boolean;
}

/** Fica fora da página (portal): dentro dela, o menu lateral passava por cima da borda. */
export const Janela: React.FC<JanelaProps> = ({ titulo, descricao, onClose, children, larga }) => {
    useEffect(() => {
        const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', aoTeclar);
        return () => window.removeEventListener('keydown', aoTeclar);
    }, [onClose]);

    return createPortal(
        <div className="fixed inset-0 z-[3000] flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4">
            <div role="dialog" aria-modal="true" aria-labelledby="titulo-janela"
                className={cn('max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-stone-200 bg-white shadow-xl sm:rounded-2xl', larga ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
                <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4">
                    <div className="min-w-0">
                        <h2 id="titulo-janela" className="font-outfit text-xl font-bold text-stone-900 [overflow-wrap:anywhere]">{titulo}</h2>
                        {descricao && <p className="mt-0.5 text-sm text-stone-600">{descricao}</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Fechar" className={cn('-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100', foco)}>
                        <X size={20} aria-hidden />
                    </button>
                </div>
                {children}
            </div>
        </div>,
        document.body,
    );
};
