import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { LEGAL_PRELIMINAR, dataDaVersao } from './legalConfig';

interface LegalLayoutProps {
    titulo: string;
    children: React.ReactNode;
}

/** Moldura comum dos Termos de Uso e da Política de Privacidade: páginas públicas, sem login. */
const LegalLayout: React.FC<LegalLayoutProps> = ({ titulo, children }) => {
    React.useEffect(() => {
        document.title = `${titulo} | ManejoORG`;
    }, [titulo]);

    return (
        <div className="min-h-screen bg-slate-50">
            <div className="max-w-3xl mx-auto px-5 py-10">
                <Link to="/home" className="inline-flex items-center gap-2 text-sm text-emerald-700 font-semibold hover:underline min-h-[44px]">
                    <ArrowLeft className="w-4 h-4" /> ManejoORG
                </Link>

                <h1 className="mt-4 font-outfit text-3xl font-bold text-stone-900 tracking-tight">{titulo}</h1>
                <p className="mt-1 text-sm text-stone-500">Versão de {dataDaVersao()}</p>

                {LEGAL_PRELIMINAR && (
                    <div role="note" className="mt-6 flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                        <AlertTriangle className="w-5 h-5 shrink-0" />
                        <p>
                            Versão preliminar: os dados do responsável ainda estão sendo completados e o texto
                            passa por revisão jurídica.
                        </p>
                    </div>
                )}

                <article className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 sm:p-8 space-y-6 text-stone-700 leading-relaxed [&_h2]:font-outfit [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-stone-900 [&_h2]:mt-8 [&_h2]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-2 [&_a]:text-emerald-700 [&_a]:underline">
                    {children}
                </article>
            </div>
        </div>
    );
};

export default LegalLayout;
