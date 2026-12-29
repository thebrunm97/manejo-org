import React from 'react';
import { useParams } from 'react-router-dom';
import { Download, Loader2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { exportarOrganizacao } from '../../services/coopExportService';
import { useCoopDashboard } from '../../hooks/coop/useCoopDashboard';
import { useAppNavigation } from '../../hooks/navigation/useAppNavigation';
import { getOrganizacaoBySlug } from '../../services/organizacaoService';
import { ProductTour } from '../../components/Common/ProductTour';
import type { Organizacao } from '../../domain/organizacao/orgTypes';
import { siglaUnidade } from '../../utils/colheitas';
import { formatDateBR } from '../../utils/formatters';
import { useTranslation } from 'react-i18next';
import { CabecalhoOrganizacao } from './partes';
import { botaoPrincipal, botaoSecundario, cabecalhoTabela } from './estilos';

const hectares = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ha`;

const CoopDashboardPage: React.FC = () => {
    const { t } = useTranslation('dashboard');
    const { slug } = useParams<{ slug: string }>();
    const [organizacao, setOrganizacao] = React.useState<Organizacao | null>(null);
    const orgId = organizacao?.id ?? null;
    const { stats, loading: statsLoading, error, isGestor } = useCoopDashboard(orgId);
    const { goBack } = useAppNavigation();
    const [orgLoading, setOrgLoading] = React.useState(true);
    const [exportando, setExportando] = React.useState(false);

    const handleExportar = async () => {
        if (!orgId || exportando) return;
        setExportando(true);
        const res = await exportarOrganizacao(orgId);
        setExportando(false);
        if (res.success) {
            toast.success(t('overview.exportSuccess', { resumo: res.resumo }));
        } else {
            toast.error(t('overview.exportError'));
        }
    };

    React.useEffect(() => {
        if (!slug) return;
        const resolveSlug = async () => {
            setOrgLoading(true);
            const res = await getOrganizacaoBySlug(slug);
            if (res.success && res.data) {
                setOrganizacao(res.data);
            }
            setOrgLoading(false);
        };
        resolveSlug();
    }, [slug]);

    const loading = orgLoading || statsLoading;

    const semAcesso = !loading && (error || !stats || isGestor === false);
    const culturas = [...(stats?.area_por_cultura ?? [])]
        .map(c => ({ nome: c.cultura || 'Sem cultura informada', area: Number(c.area) || 0 }))
        .filter(c => c.area > 0)
        .sort((x, y) => y.area - x.area);
    const maior = culturas[0]?.area ?? 0;

    return (
        <div className="mx-auto max-w-5xl py-2 md:p-8">
            <ProductTour tela="cooperativaProducao" ready={!loading && !semAcesso} />
            <CabecalhoOrganizacao slug={slug ?? ''} organizacao={organizacao} aba="producao" />

            {loading && (
                <p role="status" className="flex items-center gap-2 py-10 text-slate-700"><Loader2 size={20} className="animate-spin" aria-hidden /> Somando os dados das propriedades…</p>
            )}

            {semAcesso && (
                <div className="rounded-lg bg-white px-5 py-8">
                    <h2 className="text-lg font-bold text-slate-900">{isGestor === false ? t('overview.restrictedAccess') : t('overview.errorLoading')}</h2>
                    <p className="mt-1 text-slate-700">{isGestor === false ? 'Só a coordenação desta organização vê a produção do grupo.' : error}</p>
                    <button type="button" onClick={goBack} className={`${botaoSecundario} mt-4`}>{t('overview.goBack')}</button>
                </div>
            )}

            {!loading && !semAcesso && stats && (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <p data-guia="producao-resumo" className="max-w-xl text-lg leading-relaxed text-slate-800">
                            {stats.total_membros === 1 ? <><strong>1 propriedade</strong> participa</> : <><strong>{stats.total_membros} propriedades</strong> participam</>}
                            {stats.area_total_vinculada > 0 && <>, com <strong>{hectares(stats.area_total_vinculada)}</strong> no cadastro</>}.
                        </p>
                        <button type="button" data-guia="producao-exportar" onClick={handleExportar} disabled={exportando} title={t('overview.exportHint')} className={`${botaoPrincipal} w-full sm:w-auto`}>
                            {exportando ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Download size={18} aria-hidden />}
                            {exportando ? t('overview.exporting') : t('overview.exportData')}
                        </button>
                    </div>

                    <section data-guia="producao-culturas" className="mt-8">
                        <h2 className="text-lg font-bold text-slate-900">Área de cada cultura</h2>
                        {culturas.length > 0 ? (
                            <ul className="mt-3 space-y-3">
                                {culturas.map(c => (
                                    <li key={c.nome} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 lg:grid-cols-[12rem_1fr_6rem] lg:items-center">
                                        <span className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{c.nome}</span>
                                        <span aria-hidden className="order-last col-span-2 h-3.5 overflow-hidden rounded-full bg-stone-200 lg:order-none lg:col-span-1">
                                            <span className="block h-full rounded-full bg-emerald-700" style={{ width: `${(c.area / maior) * 100}%` }} />
                                        </span>
                                        <span className="text-right tabular-nums text-slate-800">{hectares(c.area)}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="mt-2 text-slate-700">Os talhões das propriedades ainda não têm cultura e área informadas.</p>
                        )}
                    </section>

                    <section data-guia="producao-colheitas" className="mt-10">
                        <h2 className="text-lg font-bold text-slate-900">Últimas colheitas do grupo</h2>
                        {stats.producao_recente.length > 0 ? (
                            <table className="tabela-empilhada mt-3 w-full border-collapse rounded-lg bg-white text-left">
                                <thead>
                                    <tr>
                                        <th className={`${cabecalhoTabela} pt-4 lg:pl-5`}>Produto</th>
                                        <th className={`${cabecalhoTabela} pt-4`}>Propriedade</th>
                                        <th className={`${cabecalhoTabela} pt-4 text-right`}>Quantidade</th>
                                        <th className={`${cabecalhoTabela} pt-4 text-right lg:pr-5`}>Data</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                    {stats.producao_recente.map((item) => (
                                        <tr key={item.id}>
                                            <td className="px-3 py-3 font-semibold text-slate-900 lg:pl-5">{item.produto}</td>
                                            <td className="px-3 py-3 text-slate-800" data-rotulo="Propriedade">{item.propriedade_nome}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-slate-800" data-rotulo="Quantidade">{Number(item.quantidade_valor).toLocaleString('pt-BR')} {siglaUnidade(item.quantidade_unidade)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-slate-800 lg:pr-5" data-rotulo="Data">{formatDateBR(item.data_registro, { day: '2-digit', month: '2-digit', year: 'numeric' })}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <p className="mt-2 text-slate-700">Nenhuma colheita anotada ainda. Elas aparecem aqui quando os membros registram no caderno ou no WhatsApp.</p>
                        )}
                    </section>
                </>
            )}
        </div>
    );
};

export default CoopDashboardPage;
