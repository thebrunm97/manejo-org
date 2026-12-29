import type { OrganizacaoTipo } from '../../domain/organizacao/orgTypes';

export const foco = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700';

/** Uma ação principal por tela; as outras ficam discretas. */
export const botaoPrincipal = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors ${foco}`;
export const botaoSecundario = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-60 transition-colors ${foco}`;
export const campo = 'block min-h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base text-stone-900 placeholder:text-stone-400 focus:border-emerald-700 focus:outline-2 focus:outline-emerald-700';
export const rotulo = 'mb-1 block text-sm font-semibold text-stone-700';
export const cabecalhoTabela = 'border-b-2 border-stone-200 px-3 pb-2 text-sm font-semibold text-stone-700';

export const nomeDoTipo: Record<OrganizacaoTipo, string> = {
    cooperativa: 'Cooperativa',
    associacao: 'Associação',
    spg: 'Sistema Participativo de Garantia',
    grupo_informal: 'Grupo informal',
};
