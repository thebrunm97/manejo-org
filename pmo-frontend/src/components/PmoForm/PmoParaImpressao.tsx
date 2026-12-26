// src/components/PmoForm/PmoParaImpressao.tsx

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, Printer, X } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { pmoParaPapel, Resposta } from '../../utils/pmoParaPapel';

interface PmoParaImpressaoProps {
    dadosPmo: Record<string, any> | null;
    /** Plano já no servidor: busca também as sementes e mudas registradas pelo WhatsApp. */
    pmoId?: string | number | null;
    nomePlano?: string;
    onClose: () => void;
}

// Fora do layout do app (portal), para a folha não ser cortada pela área de rolagem.
const css = `
.pmo-papel { position: fixed; inset: 0; z-index: 9998; overflow: auto; background: #525659; padding: 72px 8px 40px; }
.pmo-folha { background: #fff; color: #000; max-width: 210mm; margin: 0 auto; padding: 12mm; box-sizing: border-box; font: 12px/1.45 Arial, sans-serif; }
.pmo-folha h1 { font-size: 20px; font-weight: bold; margin: 0; }
.pmo-folha h2 { font-size: 14px; font-weight: bold; background: #e0e0e0; border: 1px solid #000; padding: 4px 6px; margin: 18px 0 8px; break-after: avoid; }
.pmo-folha h3 { font-size: 12px; font-weight: bold; margin: 8px 0 2px; break-after: avoid; }
.pmo-folha p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.pmo-folha .vazio { color: #555; font-style: italic; }
.pmo-folha table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; font-size: 11px; }
.pmo-folha th, .pmo-folha td { border: 1px solid #000; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
.pmo-folha th { background: #f0f0f0; }
.pmo-folha tr { break-inside: avoid; }
@media print {
  .pmo-papel { position: static; overflow: visible; background: none; padding: 0; }
  .pmo-folha { max-width: none; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .pmo-papel .nao-imprimir { display: none !important; }
}
`;

const LISTAS_SEMENTES = ['sementes_mudas_organicas', 'sementes_mudas_nao_organicas', 'sementes_mudas_nao_informadas'] as const;

const Bloco: React.FC<{ resposta: Resposta }> = ({ resposta: { titulo, texto, tabela } }) => (
    <div>
        <h3>{titulo}</h3>
        {texto && <p>{texto}</p>}
        {tabela && (
            <table>
                <thead><tr>{tabela.colunas.map(c => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>{tabela.linhas.map((l, i) => <tr key={i}>{l.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
            </table>
        )}
        {!texto && !tabela && <p className="vazio">Não informado</p>}
    </div>
);

const PmoParaImpressao: React.FC<PmoParaImpressaoProps> = ({ dadosPmo, pmoId, nomePlano, onClose }) => {
    const noServidor = !!pmoId && !String(pmoId).startsWith('offline_');
    const [sementes, setSementes] = useState<any[] | null>(null);
    const [situacao, setSituacao] = useState<'buscando' | 'pronto' | 'falhou'>(noServidor ? 'buscando' : 'pronto');

    useEffect(() => {
        if (!noServidor) return;
        let ativo = true;
        const buscar = async () => {
            try {
                const { data, error } = await supabase.from('pmo_propagacao')
                    .select('id, tipo, especies, origem, quantidade, sistema_organico, data_compra').eq('pmo_id', Number(pmoId));
                if (error) throw error;
                if (ativo) { setSementes(data ?? []); setSituacao('pronto'); }
            } catch {
                if (ativo) setSituacao('falhou');
            }
        };
        buscar();
        return () => { ativo = false; };
    }, [pmoId, noServidor]);

    const secoes = useMemo(() => {
        const dados = dadosPmo ?? {};
        if (!sementes) return pmoParaPapel(dados);
        // A tabela manda; do plano só entra o que ainda não foi para ela (sem id).
        const s9 = dados.secao_9_propagacao_vegetal ?? {};
        const daTabela = {
            sementes_mudas_organicas: sementes.filter(s => s.sistema_organico === true),
            sementes_mudas_nao_organicas: sementes.filter(s => s.sistema_organico === false),
            sementes_mudas_nao_informadas: sementes.filter(s => s.sistema_organico == null),
        };
        const listas = Object.fromEntries(LISTAS_SEMENTES.map(chave => [
            chave, [...daTabela[chave], ...(Array.isArray(s9[chave]) ? s9[chave] : []).filter((i: any) => !i?.id)],
        ]));
        return pmoParaPapel({ ...dados, secao_9_propagacao_vegetal: { ...s9, ...listas } });
    }, [dadosPmo, sementes]);

    if (!dadosPmo) return null;

    return createPortal(
        <div className="pmo-papel folha-de-impressao" role="dialog" aria-label="Plano de manejo para imprimir">
            <style>{css}</style>
            <div className="nao-imprimir fixed top-3 right-3 z-[9999] flex gap-2">
                <button
                    type="button"
                    onClick={() => window.print()}
                    disabled={situacao === 'buscando'}
                    className="inline-flex items-center gap-2 min-h-11 px-4 py-2.5 bg-green-600 text-white rounded-md font-medium shadow-lg hover:bg-green-700 disabled:opacity-60"
                >
                    {situacao === 'buscando' ? <Loader2 size={18} className="animate-spin" /> : <Printer size={18} />}
                    Imprimir / Salvar PDF
                </button>
                <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex items-center gap-2 min-h-11 px-4 py-2.5 bg-gray-700 text-white rounded-md font-medium shadow-lg hover:bg-gray-800"
                >
                    <X size={18} />
                    Fechar
                </button>
            </div>

            {situacao === 'falhou' && (
                <p role="alert" className="nao-imprimir flex items-start gap-2 max-w-[210mm] mx-auto mb-3 p-3 rounded-md bg-amber-50 text-amber-900 text-sm">
                    <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                    Não foi possível buscar as sementes e mudas registradas pelo WhatsApp. A seção 9 pode estar incompleta.
                </p>
            )}

            <article className="pmo-folha">
                <header>
                    <h1>Plano de Manejo Orgânico</h1>
                    {nomePlano && <p>{nomePlano}</p>}
                    <p>Emitido em {new Date().toLocaleDateString('pt-BR')}</p>
                </header>
                {secoes.map(s => (
                    <section key={s.numero}>
                        <h2>{s.numero}. {s.titulo}</h2>
                        {s.preenchida
                            ? s.respostas.map((r, i) => <Bloco key={i} resposta={r} />)
                            : <p className="vazio">Seção não preenchida.</p>}
                    </section>
                ))}
            </article>
        </div>,
        document.body
    );
};

export default PmoParaImpressao;
