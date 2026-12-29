import React, { useEffect, useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { getOrganizacoes, createOrganizacao } from '../../services/organizacaoService';
import { Organizacao, OrganizacaoTipo } from '../../domain/organizacao/orgTypes';
import { useAppNavigation } from '../../hooks/navigation/useAppNavigation';
import { toast } from 'react-toastify';
import { ProductTour } from '../../components/Common/ProductTour';
import { Janela } from './partes';
import { botaoPrincipal, botaoSecundario, campo, nomeDoTipo, rotulo } from './estilos';

const OrganizacoesPage: React.FC = () => {
    const [organizacoes, setOrganizacoes] = useState<Organizacao[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    
    // Modal Form State
    const [newOrgName, setNewOrgName] = useState('');
    const [newOrgCnpj, setNewOrgCnpj] = useState('');
    const [newOrgTipo, setNewOrgTipo] = useState<OrganizacaoTipo>('cooperativa');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const { goToCoopOrganizacaoDetails } = useAppNavigation();

    const loadOrganizacoes = async () => {
        setIsLoading(true);
        const res = await getOrganizacoes();
        if (res.success && res.data) {
            setOrganizacoes(res.data);
        } else {
            toast.error('Erro ao carregar organizações');
        }
        setIsLoading(false);
    };

    useEffect(() => {
        loadOrganizacoes();
    }, []);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newOrgName) return;

        setIsSubmitting(true);
        const slug = newOrgName.toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)+/g, '');

        const res = await createOrganizacao({
            nome: newOrgName,
            cnpj: newOrgCnpj || undefined,
            tipo: newOrgTipo,
            slug: slug
        });

        if (res.success) {
            toast.success('Organização criada com sucesso!');
            setIsModalOpen(false);
            setNewOrgName('');
            setNewOrgCnpj('');
            loadOrganizacoes();
        } else {
            toast.error('Erro ao criar: ' + res.error);
        }
        setIsSubmitting(false);
    };

    const filteredOrgs = organizacoes.filter(org => 
        org.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
        org.cnpj?.includes(searchTerm)
    );

    if (isLoading) {
        return <p role="status" className="flex items-center gap-2 p-8 text-slate-700"><Loader2 size={20} className="animate-spin" aria-hidden /> Carregando as organizações…</p>;
    }

    return (
        <div className="mx-auto max-w-5xl py-2 md:p-8">
            <ProductTour tela="cooperativa" />
            <h1 className="font-outfit text-2xl font-bold tracking-tight text-stone-900 md:text-[2rem]">Minhas organizações</h1>
            <p className="mt-1 text-sm text-stone-600">Cooperativas, associações e grupos de que você cuida.</p>

            <div className="mb-4 mt-6 flex flex-wrap items-end justify-between gap-3">
                <div data-guia="cooperativa-busca" className="w-full sm:w-80">
                    <label htmlFor="busca-organizacao" className={rotulo}>Procurar por nome ou CNPJ</label>
                    <input id="busca-organizacao" type="search" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className={campo} />
                </div>
                <button type="button" data-guia="cooperativa-nova" onClick={() => setIsModalOpen(true)} className={`${botaoPrincipal} w-full sm:w-auto`}>Nova organização</button>
            </div>

            {filteredOrgs.length > 0 ? (
                <ul className="divide-y divide-stone-200 overflow-hidden rounded-2xl border border-stone-200 bg-white">
                    {filteredOrgs.map((org) => (
                        <li key={org.id}>
                            <button type="button" data-guia="cooperativa-cartao" onClick={() => goToCoopOrganizacaoDetails(org.slug || org.id.toString())}
                                className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700 md:px-5 transition-colors">
                                <span className="min-w-0">
                                    <span className="block font-outfit text-lg font-bold text-stone-900 [overflow-wrap:anywhere]">{org.nome}</span>
                                    <span className="text-sm text-stone-600">{nomeDoTipo[org.tipo] ?? 'Organização'}, {org.cnpj ? `CNPJ ${org.cnpj}` : 'sem CNPJ cadastrado'}</span>
                                </span>
                                <ChevronRight size={20} className="shrink-0 text-stone-400" aria-hidden />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : (
                <p data-guia="cooperativa-vazio" className="rounded-2xl border-2 border-dashed border-stone-300 bg-white px-5 py-8 text-sm text-stone-600">
                    {searchTerm ? 'Nenhuma organização com esse nome ou CNPJ.' : 'Você ainda não tem nenhuma organização. Crie a primeira para juntar as propriedades do grupo.'}
                </p>
            )}

            {isModalOpen && (
                <Janela titulo="Nova organização" onClose={() => setIsModalOpen(false)}>
                    <form onSubmit={handleCreate} className="space-y-4 px-5 py-4">
                        <div>
                            <label htmlFor="org-nome" className={rotulo}>Nome</label>
                            <input id="org-nome" required type="text" value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} className={campo} />
                        </div>
                        <div>
                            <label htmlFor="org-tipo" className={rotulo}>Tipo</label>
                            <select id="org-tipo" value={newOrgTipo} onChange={(e) => setNewOrgTipo(e.target.value as OrganizacaoTipo)} className={campo}>
                                {Object.entries(nomeDoTipo).map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="org-cnpj" className={rotulo}>CNPJ, se tiver</label>
                            <input id="org-cnpj" type="text" inputMode="numeric" placeholder="00.000.000/0000-00" value={newOrgCnpj} onChange={(e) => setNewOrgCnpj(e.target.value)} className={campo} />
                        </div>
                        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
                            <button type="button" onClick={() => setIsModalOpen(false)} className={botaoSecundario}>Cancelar</button>
                            <button type="submit" disabled={isSubmitting} className={botaoPrincipal}>{isSubmitting ? 'Criando…' : 'Criar organização'}</button>
                        </div>
                    </form>
                </Janela>
            )}
        </div>
    );
};

export default OrganizacoesPage;
