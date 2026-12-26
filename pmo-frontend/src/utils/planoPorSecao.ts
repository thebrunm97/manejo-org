/**
 * O plano é salvo por seção: só vai para o servidor o que mudou neste aparelho.
 * Assim, o que o WhatsApp (ou outro aparelho) gravou nas outras seções fica.
 */
import { cleanFormDataForSubmission } from '../domain/pmo/pmoTransformers';
import type { PMOFormData } from '../domain/pmo/pmoTypes';
import { deepMerge } from './deepMerge';
import { initialFormData } from './formData';

export const CODIGO_CONFLITO = 'PLANO_MUDOU';
export const MSG_CONFLITO = 'Uma parte do plano também mudou pelo WhatsApp ou em outro aparelho. Abra o plano e toque em salvar para escolher qual vale.';

export type Secoes = Record<string, unknown>;

/** O banco devolve as chaves em outra ordem: a comparação não pode depender dela. */
const canonico = (v: unknown): string => JSON.stringify(v, (_chave, valor) =>
    valor && typeof valor === 'object' && !Array.isArray(valor)
        ? Object.fromEntries(Object.entries(valor).sort(([a], [b]) => (a < b ? -1 : 1)))
        : valor) ?? 'null';

export const iguais = (a: unknown, b: unknown) => canonico(a) === canonico(b);

/** O plano do servidor como o formulário o mostra, com os campos vazios. */
export const abrirPlano = (doServidor: unknown): PMOFormData =>
    deepMerge(initialFormData, (doServidor ?? {}) as object) as unknown as PMOFormData;

/**
 * As seções de `formData` (já limpo) que diferem de `base`, o plano como veio
 * do servidor. Os campos vazios que o formulário acrescenta não contam.
 */
export function secoesAlteradas(formData: PMOFormData, base: Secoes): Secoes {
    const antes = cleanFormDataForSubmission(abrirPlano(base)) as unknown as Secoes;
    return Object.fromEntries(Object.entries(formData).filter(([chave, valor]) => !iguais(valor, antes[chave])));
}
