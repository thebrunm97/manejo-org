import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { CURRENCY_SYMBOL } from '../../utils/currency';
import { Loader2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { DemandaColetiva, DemandaStatus } from '../../domain/coletivo/coletivoTypes';
import { getOrganizacaoBySlug } from '../../services/organizacaoService';
import { formatarPrazo } from '../../services/demandasService';
import { ProductTour } from '../../components/Common/ProductTour';
import OfertasDemandaModal from './OfertasDemandaModal';
import { CabecalhoOrganizacao, Janela } from './partes';
import { botaoPrincipal, botaoSecundario, cabecalhoTabela, campo, rotulo } from './estilos';

const SITUACAO: Record<DemandaStatus, string> = { aberta: 'Aberta', em_captacao: 'Recebendo ofertas', fechada: 'Encerrada', cancelada: 'Cancelada' };
const numero = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

const CoopDemandasPage: React.FC = () => {
    const { slug } = useParams<{ slug: string }>();
    
    const [organizacao, setOrganizacao] = useState<any>(null);
    const [demandas, setDemandas] = useState<DemandaColetiva[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [demandaOfertas, setDemandaOfertas] = useState<DemandaColetiva | null>(null);

    // Form State
    const [formData, setFormData] = useState({
        titulo: '',
        cultura: '',
        volume_necessario: '',
        unidade_medida: 'kg',
        data_limite_entrega: '',
        preco_referencia: '',
        modalidade_exigida: 'ORGANICO' as 'ORGANICO' | 'CONVENCIONAL' | 'TRANSICAO'
    });

    const fetchOrgAndDemandas = useCallback(async () => {
        if (!slug) return;
        setLoading(true);
        try {
            const res = await getOrganizacaoBySlug(slug);
            if (res.success && res.data) {
                setOrganizacao(res.data);
                
                const { data, error } = await supabase
                    .from('demandas_coletivas')
                    .select('*')
                    .eq('cooperativa_id', res.data.id)
                    .order('data_entrega', { ascending: true });

                if (error) throw error;
                setDemandas(data || []);
            }
        } catch (error: any) {
            toast.error('Erro ao buscar dados: ' + error.message);
        } finally {
            setLoading(false);
        }
    }, [slug]);

    useEffect(() => {
        fetchOrgAndDemandas();
    }, [fetchOrgAndDemandas]);

    const handleCreateDemanda = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!organizacao) return;
        setSubmitting(true);
        try {
            const { error } = await supabase.rpc('create_demanda_coletiva', {
                p_payload: {
                    titulo: formData.titulo,
                    cultura: formData.cultura,
                    quantidade_total: parseFloat(formData.volume_necessario),
                    unidade: formData.unidade_medida,
                    preco_referencia: formData.preco_referencia ? parseFloat(formData.preco_referencia) : null,
                    modalidade_exigida: formData.modalidade_exigida,
                    cooperativa_id: organizacao.id,
                    data_entrega: formData.data_limite_entrega,
                    status: 'aberta'
                }
            });

            if (error) throw error;

            toast.success('Demanda publicada! Os produtores serão avisados no WhatsApp.');
            setIsModalOpen(false);
            setFormData({
                titulo: '',
                cultura: '',
                volume_necessario: '',
                unidade_medida: 'kg',
                data_limite_entrega: '',
                preco_referencia: '',
                modalidade_exigida: 'ORGANICO'
            });
            fetchOrgAndDemandas();
        } catch (error: any) {
            toast.error('Erro ao criar demanda: ' + error.message);
        } finally {
            setSubmitting(false);
        }
    };

    const filteredDemandas = demandas.filter(d => 
        d.titulo.toLowerCase().includes(searchTerm.toLowerCase()) || 
        d.cultura.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const mudar = (nome: keyof typeof formData) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        setFormData(atual => ({ ...atual, [nome]: e.target.value }));

    return (
        <div className="mx-auto max-w-5xl py-2 md:p-8">
            <ProductTour tela="cooperativaDemandas" ready={!loading} />
            <CabecalhoOrganizacao slug={slug ?? ''} organizacao={organizacao} aba="demandas" />

            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div className="w-full sm:w-72">
                    <label htmlFor="busca-demanda" className={rotulo}>Procurar demanda</label>
                    <input id="busca-demanda" type="search" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className={campo} />
                </div>
                <button type="button" data-guia="demandas-nova" onClick={() => setIsModalOpen(true)} className={`${botaoPrincipal} w-full sm:w-auto`}>
                    Nova demanda
                </button>
            </div>

            {loading && demandas.length === 0 ? (
                <p role="status" className="flex items-center gap-2 py-10 text-slate-700"><Loader2 size={20} className="animate-spin" aria-hidden /> Buscando as demandas…</p>
            ) : filteredDemandas.length === 0 ? (
                <p data-guia="demandas-lista" className="rounded-lg bg-white px-5 py-8 text-slate-700">
                    {searchTerm ? 'Nenhuma demanda com esse nome.' : 'Nenhuma demanda ainda. Publique a primeira: ela aparece no mural e os produtores são avisados no WhatsApp.'}
                </p>
            ) : (
                <table data-guia="demandas-lista" className="tabela-empilhada w-full border-collapse rounded-lg bg-white text-left">
                    <thead>
                        <tr>
                            <th className={`${cabecalhoTabela} pt-4 lg:pl-5`}>Demanda</th>
                            <th className={`${cabecalhoTabela} pt-4`}>Quanto já foi aceito</th>
                            <th className={`${cabecalhoTabela} pt-4`}>Entrega</th>
                            <th className={`${cabecalhoTabela} pt-4`}>Situação</th>
                            <th className={`${cabecalhoTabela} pt-4`}><span className="sr-only">Ofertas</span></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                        {filteredDemandas.map((demanda) => {
                            const total = demanda.quantidade_total || 0;
                            const aceita = demanda.quantidade_assumida || 0;
                            const parte = total ? Math.min(aceita / total, 1) : 0;
                            const encerrada = demanda.status === 'fechada' || demanda.status === 'cancelada';
                            return (
                                <tr key={demanda.id}>
                                    <td className="px-3 py-4 lg:pl-5">
                                        <span className="block text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{demanda.titulo}</span>
                                        <span className="text-sm text-slate-700">{demanda.cultura}</span>
                                    </td>
                                    <td className="px-3 py-4 lg:min-w-52">
                                        <span className="text-sm tabular-nums text-slate-800"><strong>{numero(aceita)}</strong> de {numero(total)} {demanda.unidade}</span>
                                        <span aria-hidden className="mt-1.5 block h-2.5 w-full overflow-hidden rounded-full bg-stone-200">
                                            <span className="block h-full rounded-full bg-emerald-700" style={{ width: `${parte * 100}%` }} />
                                        </span>
                                    </td>
                                    <td className="px-3 py-4 tabular-nums text-stone-800" data-rotulo="Entrega">{formatarPrazo(demanda.data_entrega)}</td>
                                    <td className={`px-3 py-4 font-semibold ${encerrada ? 'text-stone-500' : 'text-emerald-800'}`} data-rotulo="Situação">{SITUACAO[demanda.status]}</td>
                                    <td className="px-3 py-4 text-right">
                                        <button type="button" data-guia="demandas-ofertas" onClick={() => setDemandaOfertas(demanda)} className={`${botaoSecundario} w-full whitespace-nowrap lg:w-auto`}>Ver ofertas</button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}

            {demandaOfertas && (
                <OfertasDemandaModal demanda={demandaOfertas} onClose={() => setDemandaOfertas(null)} onChange={fetchOrgAndDemandas} />
            )}

            {isModalOpen && (
                <Janela titulo="Nova demanda" descricao="Diga o que a organização precisa. Os produtores respondem com quanto podem entregar." onClose={() => setIsModalOpen(false)}>
                    <form onSubmit={handleCreateDemanda} className="space-y-4 px-5 py-4">
                        <div>
                            <label htmlFor="demanda-titulo" className={rotulo}>Nome da demanda</label>
                            <input id="demanda-titulo" required type="text" placeholder="PNAE, cenoura de julho" value={formData.titulo} onChange={mudar('titulo')} className={campo} />
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="min-w-0">
                                <label htmlFor="demanda-produto" className={rotulo}>Produto</label>
                                <input id="demanda-produto" required type="text" placeholder="Cenoura" value={formData.cultura} onChange={mudar('cultura')} className={campo} />
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="demanda-modalidade" className={rotulo}>Tipo de produção</label>
                                <select id="demanda-modalidade" value={formData.modalidade_exigida} onChange={mudar('modalidade_exigida')} className={campo}>
                                    <option value="ORGANICO">Orgânica</option>
                                    <option value="TRANSICAO">Em transição</option>
                                    <option value="CONVENCIONAL">Convencional</option>
                                </select>
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="demanda-quantidade" className={rotulo}>Quantidade</label>
                                <div className="flex">
                                    <input id="demanda-quantidade" required type="number" min="0" step="any" inputMode="decimal" placeholder="500" value={formData.volume_necessario} onChange={mudar('volume_necessario')} className={`${campo} flex-1 rounded-r-none`} />
                                    <select aria-label="Unidade" value={formData.unidade_medida} onChange={mudar('unidade_medida')} className={`${campo} !w-28 shrink-0 rounded-l-none border-l-0`}>
                                        <option value="kg">kg</option>
                                        <option value="ton">ton</option>
                                        <option value="sacas">sacas</option>
                                        <option value="caixas">caixas</option>
                                        <option value="unid">unid</option>
                                        <option value="maco">maço</option>
                                    </select>
                                </div>
                            </div>
                            <div className="min-w-0">
                                <label htmlFor="demanda-preco" className={rotulo}>Preço por {formData.unidade_medida === 'maco' ? 'maço' : formData.unidade_medida} ({CURRENCY_SYMBOL}), se já souber</label>
                                <input id="demanda-preco" type="number" min="0" step="0.01" inputMode="decimal" value={formData.preco_referencia} onChange={mudar('preco_referencia')} className={campo} />
                            </div>
                        </div>
                        <div>
                            <label htmlFor="demanda-prazo" className={rotulo}>Data da entrega</label>
                            <input id="demanda-prazo" required type="date" value={formData.data_limite_entrega} onChange={mudar('data_limite_entrega')} className={campo} />
                        </div>
                        <p className="text-sm text-slate-700">Ao publicar, os produtores da organização são avisados no WhatsApp.</p>
                        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
                            <button type="button" onClick={() => setIsModalOpen(false)} className={botaoSecundario}>Cancelar</button>
                            <button type="submit" disabled={submitting} className={botaoPrincipal}>{submitting ? 'Publicando…' : 'Publicar demanda'}</button>
                        </div>
                    </form>
                </Janela>
            )}
        </div>
    );
};

export default CoopDemandasPage;
