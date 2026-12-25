import { supabase } from '../supabaseClient';

// Ajudantes da propriedade (ADR-012). O convite é feito pelo WhatsApp; aqui o
// dono vê quem participa e remove. As funções só respondem ao dono.

export interface PessoaPropriedade {
    id: string;
    user_id: string | null;
    nome: string | null;
    telefone_final: string | null;
    situacao: 'ativo' | 'saiu' | 'convidado';
    desde: string;
    ate: string | null;
}

export const listarPessoas = async (propriedadeId: number): Promise<PessoaPropriedade[]> => {
    const { data, error } = await supabase.rpc('pessoas_da_propriedade', { p_propriedade_id: propriedadeId });
    if (error) throw error;
    return (data ?? []) as PessoaPropriedade[];
};

/** Remove o ajudante ou cancela o convite. "Não encontrado" quer dizer que já saiu. */
export const removerPessoa = async (pessoa: PessoaPropriedade): Promise<void> => {
    const { error } = pessoa.situacao === 'convidado'
        ? await supabase.rpc('cancelar_convite_app', { p_convite: pessoa.id })
        : await supabase.rpc('remover_ajudante_app', { p_membro: pessoa.id });
    if (error) throw error;
};

export const nomeDaPessoa = (p: PessoaPropriedade): string =>
    p.nome || (p.telefone_final ? `Número com final ${p.telefone_final}` : 'Pessoa sem nome');

/** Nomes por conta, para dizer no caderno quem registrou. Inclui quem já saiu. */
export const nomesPorConta = (pessoas: PessoaPropriedade[]): Record<string, string> =>
    Object.fromEntries(pessoas.filter(p => p.user_id).map(p => [p.user_id as string, nomeDaPessoa(p)]));
