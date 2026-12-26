import { describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';

vi.mock('../../supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));

import { montarZip, nomeDoArquivo, paraCsv, type ExportacaoOrganizacao } from '../coopExportService';

const dados: ExportacaoOrganizacao = {
    formato: 'manejo-org/exportacao-organizacao',
    versao: 1,
    gerado_em: '2026-12-11T10:00:00Z',
    organizacao: { id: 7, nome: 'OPAC Serra Verde', cnpj: null, tipo: 'spg', slug: null },
    propriedades: [{ id: 1, nome: 'Sítio Boa Esperança', produtor: 'Ana' }],
    pmos: [{ id: 10, propriedade_id: 1, nome_identificador: 'PMO 2026', form_data: {
        secao_8_insumos_equipamentos: { insumos_melhorar_fertilidade: [
            { _id: 'a', produto_ou_manejo: 'Bokashi', onde: ['Alface', 'Couve'], dose_valor: 2, dose_unidade: 'kg/ha', procedencia: 'Interna' },
            { _id: 'b' },
        ] },
    } }],
    talhoes: [],
    pmo_insumos: [{ id: 'i1', propriedade_id: 1, pmo_id: 10, produto_manejo: 'Bokashi' }],
    pmo_manejo: [],
    caderno_campo: [
        {
            id: 'c1', propriedade_id: 1, pmo_id: 10, data_registro: '2026-11-01', tipo_atividade: 'Plantio',
            produto: 'Alface; crespa', quantidade_valor: 200, observacao_original: 'disse "200 mudas"\nno talhão 3',
            detalhes_tecnicos: { metodo_propagacao: 'muda' }, equipamentos: ['enxada'],
        },
    ],
};

describe('paraCsv', () => {
    it('usa ; como separador, BOM UTF-8 e aspas onde precisa', () => {
        const csv = paraCsv([{ a: 'x;y', b: 'diz "oi"', c: null, d: 3 }], ['a', 'b', 'c', 'd']);
        expect(csv.startsWith('﻿')).toBe(true);
        expect(csv.slice(1)).toBe('a;b;c;d\r\n"x;y";"diz ""oi""";;3\r\n');
    });

    it('neutraliza injeção de fórmula mas mantém número negativo', () => {
        const csv = paraCsv([{ a: '=HYPERLINK("x")', b: '-12.5', c: '@SUM(A1)', d: -3 }], ['a', 'b', 'c', 'd']);
        const linha = csv.split('\r\n')[1];
        expect(linha).toBe(`"'=HYPERLINK(""x"")";-12.5;'@SUM(A1);-3`);
    });

    it('serializa objetos e listas como JSON', () => {
        const csv = paraCsv([{ a: { k: 1 }, b: ['x', 'y'] }], ['a', 'b']);
        expect(csv.split('\r\n')[1]).toBe('"{""k"":1}";"[""x"",""y""]"');
    });
});

describe('montarZip', () => {
    const arquivos = unzipSync(montarZip(dados));

    it('traz o JSON completo, um CSV por tabela e o LEIA-ME', () => {
        expect(Object.keys(arquivos).sort()).toEqual([
            'LEIA-ME.txt', 'caderno_campo.csv', 'dados.json', 'insumos_do_plano.csv', 'pmo_insumos.csv', 'pmo_manejo.csv',
            'pmos.csv', 'propriedades.csv', 'talhoes.csv',
        ]);
        expect(JSON.parse(strFromU8(arquivos['dados.json']))).toEqual(dados);
    });

    it('acrescenta propriedade e produtor no caderno e preserva acentos', () => {
        const bytes = arquivos['caderno_campo.csv'];
        expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // BOM UTF-8
        const csv = strFromU8(bytes).replace(/^\uFEFF/, '');
        const [cabecalho, linha] = csv.split('\r\n');
        const cols = cabecalho.split(';');
        expect(cols.slice(0, 5)).toEqual(['id', 'propriedade_id', 'propriedade', 'produtor', 'pmo_id']);
        expect(linha.startsWith('c1;1;Sítio Boa Esperança;Ana;10;2026-11-01;Plantio;')).toBe(true);
        expect(csv).toContain('"Alface; crespa"');
        expect(csv).toContain('"disse ""200 mudas""\nno talhão 3"');
    });

    it('traz os insumos da seção 8 do plano, sem as linhas vazias', () => {
        const linhas = strFromU8(arquivos['insumos_do_plano.csv']).trim().split('\r\n');
        expect(linhas.slice(1)).toEqual(['1;Sítio Boa Esperança;Ana;10;Bokashi;Alface, Couve;;2 kg/ha;Interna;;']);
    });

    it('deixa form_data fora do CSV de PMOs', () => {
        const csv = strFromU8(arquivos['pmos.csv']);
        expect(csv).not.toContain('form_data');
        expect(csv).toContain('10;1;Sítio Boa Esperança;PMO 2026');
    });
});

describe('nomeDoArquivo', () => {
    it('usa o nome sem acento quando não há slug', () => {
        expect(nomeDoArquivo(dados)).toBe('exportacao_opac-serra-verde_2026-12-11.zip');
    });
});
