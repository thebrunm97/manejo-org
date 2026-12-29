import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { Loader2, Trash2 } from 'lucide-react';
import { getMembros, addMembro, removeMembro, getOrganizacaoBySlug } from '../../services/organizacaoService';
import { fetchAllPropriedades } from '../../services/propriedadeService'; // Reaproveitando busca global
import { Organizacao } from '../../domain/organizacao/orgTypes';
import { Propriedade } from '../../domain/pmo/pmoTypes';
import { useAppNavigation } from '../../hooks/navigation/useAppNavigation';
import { ProductTour } from '../../components/Common/ProductTour';
import { areaDoTalhao } from '../../utils/areaDoTalhao';
import { CabecalhoOrganizacao, Janela } from './partes';
import { botaoPrincipal, botaoSecundario, cabecalhoTabela, campo, rotulo } from './estilos';
import { toast } from 'react-toastify';

/** A área do cadastro costuma estar vazia; nesse caso soma os talhões desenhados. */
const areaDaPropriedade = (prop: any): string => {
    const ha = Number(prop?.area_total_ha) || (prop?.talhoes ?? []).reduce((total: number, t: any) => total + areaDoTalhao(t), 0) / 10000;
    return ha ? `${ha.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ha` : 'Não informada';
};

const OrganizacaoDetailsPage: React.FC = () => {
    const { slug } = useParams<{ slug: string }>();
    const { goBack } = useAppNavigation();

    const [organizacao, setOrganizacao] = useState<Organizacao | null>(null);
    const [membros, setMembros] = useState<any[]>([]);
    const [profilesMap, setProfilesMap] = useState<Record<string, string>>({});
    const [isLoading, setIsLoading] = useState(true);
    
    // Member Linking State
    const [isLinkingModalOpen, setIsLinkingModalOpen] = useState(false);
    const [availablePropriedades, setAvailablePropriedades] = useState<Propriedade[]>([]);
    const [propSearchTerm, setPropSearchTerm] = useState('');
    const [isLinking, setIsLinking] = useState(false);
    const [propToUnlink, setPropToUnlink] = useState<number | null>(null);

    const loadData = useCallback(async () => {
        if (!slug) return;
        setIsLoading(true);
        
        try {
            const orgRes = await getOrganizacaoBySlug(slug);
            if (orgRes.success && orgRes.data) {
                setOrganizacao(orgRes.data);
                
                // Buscamos membros usando o ID real
                const membrosRes = await getMembros(orgRes.data.id);
                if (membrosRes.success) {
                    const listaMembros = membrosRes.data || [];
                    setMembros(listaMembros);

                    // Buscar nomes dos perfis
                    const userIds = listaMembros
                        .map((m: any) => m.propriedades?.user_id)
                        .filter(Boolean);
                    
                    if (userIds.length > 0) {
                        const { data: profs } = await supabase
                            .from('profiles')
                            .select('id, nome')
                            .in('id', userIds);
                        
                        if (profs) {
                            const map: Record<string, string> = {};
                            profs.forEach(p => map[p.id] = p.nome);
                            setProfilesMap(map);
                        }
                    }
                }
            } else {
                toast.error('Organização não encontrada');
            }
        } catch (err) {
            toast.error('Erro ao carregar dados');
        }
        
        setIsLoading(false);
    }, [slug]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const loadPropriedades = async () => {
        // Obter todas as propriedades (contexto administrativo pode precisar de ajuste global, mas para MVP usamos as do user se ele for o gestor)
        // Em um CRM real, buscaríamos propriedades via RPC global se for Super Admin, ou apenas as acessíveis.
        // Simulando busca do Juarez (User ID fixo ou logado)
        // Aqui assumimos que o gestor pode ver as propriedades para vincular
        const res = await fetchAllPropriedades(''); // Passando vazio para buscar (pode precisar de ajuste no RLS)
        setAvailablePropriedades(res || []);
    };

    useEffect(() => {
        if (isLinkingModalOpen) {
            loadPropriedades();
        }
    }, [isLinkingModalOpen]);

    const handleLinkPropriedade = async (propId: number) => {
        if (!organizacao) return;
        setIsLinking(true);
        const res = await addMembro(organizacao.id, propId);
        if (res.success) {
            toast.success('Propriedade vinculada com sucesso!');
            setIsLinkingModalOpen(false);
            loadData();
        } else {
            toast.error('Erro ao vincular: Já é membro ou erro técnico.');
        }
        setIsLinking(false);
    };

    const confirmUnlink = (propId: number) => {
        setPropToUnlink(propId);
    };

    const executeUnlink = async () => {
        if (!organizacao || !propToUnlink) return;
        
        const res = await removeMembro(organizacao.id, propToUnlink);
        if (res.success) {
            toast.success('Vínculo removido');
            loadData();
        } else {
            toast.error('Erro ao desvincular');
        }
        setPropToUnlink(null);
    };

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[400px]">
                <Loader2 className="w-10 h-10 text-emerald-600 animate-spin mb-4" />
                <p className="text-slate-500 font-medium">Carregando detalhes da organização...</p>
            </div>
        );
    }

    if (!organizacao) {
        return (
            <div className="p-8 text-center">
                <p className="text-red-500">Organização não encontrada.</p>
                <button onClick={goBack} className="mt-4 text-emerald-600 font-semibold">Voltar</button>
            </div>
        );
    }

    const disponiveis = availablePropriedades
        .filter(p => !membros.some(m => m.propriedade_id === p.id))
        .filter(p => p.nome.toLowerCase().includes(propSearchTerm.toLowerCase()));

    return (
        <div className="mx-auto max-w-5xl py-2 md:p-8">
            <ProductTour tela="cooperativaMembros" />
            <CabecalhoOrganizacao slug={slug ?? ''} organizacao={organizacao} aba="membros" />

            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-slate-900">
                    {membros.length === 1 ? '1 propriedade participa' : `${membros.length} propriedades participam`}
                </h2>
                <button type="button" data-guia="org-vincular" onClick={() => setIsLinkingModalOpen(true)} className={botaoPrincipal}>
                    Adicionar propriedade
                </button>
            </div>

            {membros.length > 0 ? (
                <table data-guia="org-lista" className="tabela-empilhada w-full border-collapse rounded-lg bg-white text-left">
                    <thead>
                        <tr>
                            <th className={`${cabecalhoTabela} pt-4 lg:pl-5`}>Propriedade</th>
                            <th className={`${cabecalhoTabela} pt-4`}>Responsável</th>
                            <th className={`${cabecalhoTabela} pt-4 text-right`}>Área</th>
                            <th className={`${cabecalhoTabela} pt-4`}><span className="sr-only">Remover</span></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                        {membros.map((membro: any) => {
                            const prop = membro.propriedades;
                            return (
                                <tr key={membro.propriedade_id}>
                                    <td className="px-3 py-3 text-base font-semibold text-slate-900 lg:pl-5">{prop?.nome || 'Sem nome'}</td>
                                    <td className="px-3 py-3 text-slate-800" data-rotulo="Responsável">{profilesMap[prop?.user_id] || 'Não identificado'}</td>
                                    <td className="px-3 py-3 whitespace-nowrap text-right tabular-nums text-slate-800" data-rotulo="Área">{areaDaPropriedade(prop)}</td>
                                    <td className="px-3 py-3 text-right">
                                        <button type="button" onClick={() => confirmUnlink(membro.propriedade_id)}
                                            aria-label={`Remover ${prop?.nome || 'propriedade'}`}
                                            className="inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm font-semibold text-slate-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-700">
                                            <Trash2 size={18} aria-hidden /> <span className="lg:sr-only">Remover</span>
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            ) : (
                <p data-guia="org-lista" className="rounded-lg bg-white px-5 py-8 text-slate-700">
                    Ninguém participa ainda. Adicione a primeira propriedade para ela receber as demandas no mural.
                </p>
            )}

            {isLinkingModalOpen && (
                <Janela titulo="Adicionar propriedade" descricao="Ela passa a ver as demandas desta organização no mural." onClose={() => setIsLinkingModalOpen(false)}>
                    <div className="px-5 py-4">
                        <label htmlFor="busca-propriedade" className={rotulo}>Nome da propriedade</label>
                        <input id="busca-propriedade" type="search" value={propSearchTerm} onChange={(e) => setPropSearchTerm(e.target.value)} className={campo} />
                        <ul className="mt-3 max-h-72 divide-y divide-slate-200 overflow-y-auto border-y border-slate-200">
                            {disponiveis.map(prop => (
                                <li key={prop.id} className="flex items-center justify-between gap-3 py-2">
                                    <span className="min-w-0">
                                        <span className="block font-semibold text-slate-900 [overflow-wrap:anywhere]">{prop.nome}</span>
                                        <span className="text-sm text-slate-700">{prop.area_total_ha ? `${prop.area_total_ha.toLocaleString('pt-BR')} ha` : 'Área não informada'}</span>
                                    </span>
                                    <button type="button" onClick={() => handleLinkPropriedade(prop.id)} disabled={isLinking} aria-label={`Adicionar ${prop.nome}`} className={botaoSecundario}>Adicionar</button>
                                </li>
                            ))}
                            {disponiveis.length === 0 && <li className="py-6 text-slate-700">Nenhuma propriedade encontrada com esse nome.</li>}
                        </ul>
                    </div>
                </Janela>
            )}

            {propToUnlink !== null && (
                <Janela titulo="Remover propriedade?" onClose={() => setPropToUnlink(null)}>
                    <div className="px-5 py-4">
                        <p className="text-slate-800">
                            {membros.find(m => m.propriedade_id === propToUnlink)?.propriedades?.nome || 'A propriedade'} deixa de ver as demandas desta organização. Você pode adicionar de novo quando quiser.
                        </p>
                        <div className="mt-5 flex flex-wrap justify-end gap-2">
                            <button type="button" onClick={() => setPropToUnlink(null)} className={botaoSecundario}>Cancelar</button>
                            <button type="button" onClick={executeUnlink} className="min-h-11 rounded-md bg-red-700 px-5 text-sm font-semibold text-white hover:bg-red-800">Remover</button>
                        </div>
                    </div>
                </Janela>
            )}
        </div>
    );
};

export default OrganizacaoDetailsPage;
