import { describe, expect, it } from 'vitest';
import { initialFormData } from '../formData';
import { pmoParaPapel, SECOES, valorNoPapel } from '../pmoParaPapel';

/** Todos os campos do formulário vazio. Lista conta como um campo só. */
const campos = (v: any, caminho: string): string[] =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).flatMap(([k, x]) => campos(x, caminho ? `${caminho}.${k}` : k)) : [caminho];

// Formato antigo: a seção 2 grava em producao_primaria_vegetal.
const FORA = ['secao_2_atividades_produtivas_organicas.s2_1_producao_primaria_vegetal'];

const resposta = (dados: any, secao: number, titulo: RegExp) =>
    pmoParaPapel(dados).find(s => s.numero === secao)!.respostas.find(r => titulo.test(r.titulo));

describe('pmoParaPapel', () => {
    it('todo campo do formulário tem lugar no papel', () => {
        const cobertos = new Set(SECOES.flatMap(s => s.perguntas.flatMap(p => [...p.em, ...(p.complementos ?? [])].map(c => `${s.chave}.${c}`))));
        const faltando = Object.entries(initialFormData)
            .filter(([chave]) => /^secao_\d+_/.test(chave))
            .flatMap(([chave, v]) => campos(v, chave))
            .filter(c => !cobertos.has(c) && !FORA.includes(c));
        expect(faltando).toEqual([]);
    });

    it('plano vazio: nenhuma seção com texto livre aparece como preenchida', () => {
        const papel = pmoParaPapel({});
        expect(papel).toHaveLength(18);
        expect(papel.some(s => s.preenchida)).toBe(false);
        expect(pmoParaPapel(null)).toHaveLength(18);
    });

    it('CPF, endereço e insumos saem', () => {
        const dados = {
            secao_1_descricao_propriedade: { dados_cadastrais: { cpf: '000.000.000-00', endereco_propriedade_base_fisica_produtiva: 'Estrada 1', data_preenchimento: '2026-12-01' } },
            secao_8_insumos_equipamentos: { insumos_melhorar_fertilidade: [{ produto_ou_manejo: 'Composto', onde: ['Alface', 'Couve'], dose_valor: '2', dose_unidade: 'kg/ha' }] },
        };
        expect(resposta(dados, 1, /^CPF/)?.texto).toBe('000.000.000-00');
        expect(resposta(dados, 1, /^Endereço da/)?.texto).toBe('Estrada 1');
        expect(resposta(dados, 1, /^Data/)?.texto).toBe('01/12/2026');
        expect(resposta(dados, 8, /^8\.1/)?.tabela?.linhas).toEqual([['Composto', 'Alface, Couve', '', '2 kg/ha', '', '', '']]);
    });

    it('junta a mesma cultura e soma por unidade', () => {
        const dados = { secao_2_atividades_produtivas_organicas: { producao_primaria_vegetal: { produtos_primaria_vegetal: [
            { produto: 'Alface', area_plantada: '50', area_plantada_unidade: 'm²', producao_esperada_ano: '600', producao_unidade: 'kg', talhoes_canteiros: { talhao_nome: 'Talhão 1' } },
            { produto: 'alface ', area_plantada: 70, area_plantada_unidade: 'm²', producao_esperada_ano: '600,5', producao_unidade: 'kg', talhoes_canteiros: { talhao_nome: 'Talhão 1' } },
            { produto: 'Couve', talhoes_canteiros: 'Horta' },
        ] } } };
        expect(resposta(dados, 2, /^2\.1/)?.tabela?.linhas).toEqual([
            ['ALFACE', 'Talhão 1 (2)', '0,012 ha', '1,201 ton'],
            ['COUVE', 'Horta', '', ''],
        ]);
    });

    it('sim, não e o complemento', () => {
        const dados = { secao_6_aspectos_ambientais: { ha_risco_contaminacao_agua: true, qual_risco_contaminacao_agua: 'Vizinho', compostagem: '' } };
        expect(resposta(dados, 6, /^6\.4/)?.texto).toBe('Sim — Vizinho');
        expect(resposta(dados, 6, /^6\.8/)).toEqual({ titulo: '6.8. Compostagem', tabela: undefined, texto: undefined });
        expect(valorNoPapel(false)).toBe('Não');
        expect(valorNoPapel(null)).toBe('');
        expect(valorNoPapel(0)).toBe('0');
    });
});
