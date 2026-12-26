import type { OrganizacaoTipo } from '../../domain/organizacao/orgTypes';

export const foco = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-agro-floresta';

/** Uma ação principal por tela; as outras ficam discretas. */
export const botaoPrincipal = `inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-agro-floresta px-5 text-sm font-semibold text-white hover:bg-[#122b25] disabled:opacity-60 ${foco}`;
export const botaoSecundario = `inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-agro-floresta hover:border-agro-floresta disabled:opacity-60 ${foco}`;
export const campo = 'block min-h-11 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-500 focus:border-agro-floresta focus:outline-2 focus:outline-agro-floresta';
export const rotulo = 'mb-1 block text-sm font-semibold text-slate-800';
export const cabecalhoTabela = 'border-b-2 border-agro-floresta px-3 pb-2 text-sm font-semibold text-slate-700';

export const nomeDoTipo: Record<OrganizacaoTipo, string> = {
    cooperativa: 'Cooperativa',
    associacao: 'Associação',
    spg: 'Sistema Participativo de Garantia',
    grupo_informal: 'Grupo informal',
};
