import { strToU8, zipSync } from 'fflate';
import { supabase } from '../supabaseClient';
import { insumosDoPlano } from '../utils/pmoParaPapel';

/**
 * Exportação consolidada de uma organização (auditoria do piloto, B3).
 *
 * A RPC `rpc_exportar_organizacao` devolve tudo num JSON; aqui ele vira um
 * .zip com o JSON completo (inclui form_data do PMO e geometria dos talhões)
 * e um CSV por tabela, para abrir em planilha.
 */

type Linha = Record<string, unknown>;

export interface ExportacaoOrganizacao {
    formato: string;
    versao: number;
    gerado_em: string;
    organizacao: { id: number; nome: string; cnpj: string | null; tipo: string | null; slug: string | null };
    propriedades: Linha[];
    pmos: Linha[];
    talhoes: Linha[];
    pmo_insumos: Linha[];
    pmo_manejo: Linha[];
    caderno_campo: Linha[];
}

// Colunas de cada CSV, na ordem em que aparecem. Campos que só fazem sentido
// no JSON (form_data, geometry) ficam fora.
const COLUNAS = {
    propriedades: [
        'id', 'nome', 'produtor', 'papel_na_organizacao', 'data_filiacao', 'area_total_ha',
        'cidade', 'uf', 'pais', 'modalidade_predominante', 'tem_producao_paralela', 'car',
        'inscricao_estadual', 'matricula', 'endereco_cadastral', 'latitude', 'longitude', 'criado_em',
    ],
    pmos: ['id', 'propriedade_id', 'propriedade', 'nome_identificador', 'status', 'versao', 'criado_em'],
    talhoes: [
        'id', 'propriedade_id', 'propriedade', 'pmo_id', 'nome', 'tipo', 'cultura', 'area_ha',
        'area_total_m2', 'modalidade_producao', 'status_certificacao', 'ativo', 'ph_agua', 'ph_solo',
        'materia_organica', 'fosforo', 'potassio', 'v_percent', 'teor_argila', 'silte', 'areia', 'criado_em',
    ],
    pmo_insumos: [
        'id', 'propriedade_id', 'propriedade', 'pmo_id', 'produto_manejo', 'cultura_destino',
        'epoca_frequencia', 'procedencia', 'composicao', 'marca', 'dosagem', 'criado_em',
    ],
    pmo_manejo: [
        'id', 'propriedade_id', 'propriedade', 'pmo_id', 'insumo', 'fonte', 'quantidade',
        'data_aplicacao', 'metodo_aplicacao', 'talhoes_aplicados', 'modalidade_aplicada', 'criado_em',
    ],
    caderno_campo: [
        'id', 'propriedade_id', 'propriedade', 'produtor', 'pmo_id', 'data_registro', 'tipo_atividade',
        'tipo_operacao', 'produto', 'talhao_id', 'talhao_canteiro', 'quantidade_valor', 'quantidade_unidade',
        'lote', 'destino', 'classificacao', 'fornecedor', 'nota_fiscal', 'origem', 'valor_total',
        'houve_descartes', 'qtd_descartes', 'unidade_descartes', 'responsavel', 'equipamentos',
        'modalidade_aplicada', 'sistema', 'status', 'observacao_original', 'detalhes_tecnicos',
        'atividades', 'criado_em',
    ],
} as const;

type Tabela = keyof typeof COLUNAS;

const COLUNAS_INSUMOS_DO_PLANO = [
    'propriedade_id', 'propriedade', 'produtor', 'pmo_id', 'produto_ou_manejo', 'onde', 'quando', 'dosagem',
    'procedencia', 'composicao', 'marca',
];

function celula(valor: unknown): string {
    if (valor === null || valor === undefined) return '';
    const texto = typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
    // Planilhas executam células que começam com = + - @ (injeção de fórmula).
    // Números negativos são legítimos e ficam como estão.
    const seguro = /^[=+\-@\t\r]/.test(texto) && !/^-?\d+([.,]\d+)?$/.test(texto) ? `'${texto}` : texto;
    return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

/**
 * CSV com separador ";" e BOM UTF-8: é o que o Excel em pt-BR abre direto,
 * com acentos e sem juntar tudo numa coluna.
 */
export function paraCsv(linhas: Linha[], colunas: readonly string[]): string {
    const corpo = linhas.map((l) => colunas.map((c) => celula(l[c])).join(';'));
    return '﻿' + [colunas.join(';'), ...corpo].join('\r\n') + '\r\n';
}

/** Acrescenta o nome da propriedade e do produtor às linhas, para o CSV ser legível sozinho. */
function comNomes(dados: ExportacaoOrganizacao, tabela: Tabela): Linha[] {
    const props = new Map(dados.propriedades.map((p) => [p.id, p]));
    return (dados[tabela] as Linha[]).map((linha) => {
        if (tabela === 'propriedades') return linha;
        const prop = props.get(linha.propriedade_id);
        return { ...linha, propriedade: prop?.nome ?? '', produtor: prop?.produtor ?? '' };
    });
}

/** Seção 8 do plano: fica dentro do form_data, então vira linhas aqui. */
function insumosDosPlanos(dados: ExportacaoOrganizacao): Linha[] {
    const nomes = comNomes(dados, 'pmos');
    return nomes.flatMap((pmo) => insumosDoPlano(pmo.form_data).map((insumo) => ({
        ...insumo, pmo_id: pmo.id, propriedade_id: pmo.propriedade_id, propriedade: pmo.propriedade, produtor: pmo.produtor,
    })));
}

function slug(texto: string): string {
    return texto
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .toLowerCase() || 'organizacao';
}

const LEIA_ME = `Exportação consolidada da organização

Arquivos:
- dados.json: tudo, inclusive o formulário completo de cada PMO (form_data)
  e o desenho dos talhões (geometry).
- caderno_campo.csv: todos os registros do caderno de campo das propriedades,
  inclusive os marcados como CANCELADO, que fazem parte do histórico.
- insumos_do_plano.csv: insumos e manejos da seção 8 de cada plano, como o
  produtor preencheu no formulário.
- propriedades.csv, pmos.csv, talhoes.csv.
- pmo_insumos.csv e pmo_manejo.csv: insumos e manejos do plano registrados
  pelo WhatsApp.

Os CSVs usam ";" como separador e UTF-8, e abrem direto no Excel e no
LibreOffice. A coluna propriedade_id liga os arquivos entre si.

PMOs antigos sem propriedade vinculada entram quando o produtor tem uma
única propriedade. Se ele tiver mais de uma, não há como saber de qual é o
PMO, e ele fica de fora para não expor dados de fora da organização.
`;

export function montarZip(dados: ExportacaoOrganizacao): Uint8Array {
    const arquivos: Record<string, Uint8Array> = {
        'LEIA-ME.txt': strToU8(LEIA_ME),
        'dados.json': strToU8(JSON.stringify(dados, null, 2)),
    };
    for (const tabela of Object.keys(COLUNAS) as Tabela[]) {
        arquivos[`${tabela}.csv`] = strToU8(paraCsv(comNomes(dados, tabela), COLUNAS[tabela]));
    }
    arquivos['insumos_do_plano.csv'] = strToU8(paraCsv(insumosDosPlanos(dados), COLUNAS_INSUMOS_DO_PLANO));
    return zipSync(arquivos, { level: 6 });
}

export function nomeDoArquivo(dados: ExportacaoOrganizacao): string {
    const data = dados.gerado_em.slice(0, 10);
    return `exportacao_${slug(dados.organizacao.slug || dados.organizacao.nome)}_${data}.zip`;
}

/** Busca os dados, monta o .zip e dispara o download no navegador. */
export async function exportarOrganizacao(orgId: number): Promise<{ success: true; resumo: string } | { success: false; error: string }> {
    const { data, error } = await supabase.rpc('rpc_exportar_organizacao', { p_organizacao_id: orgId });
    if (error || !data) {
        console.error('[coopExportService] exportarOrganizacao:', error?.message);
        return { success: false, error: error?.message ?? 'Resposta vazia do servidor' };
    }
    const dados = data as unknown as ExportacaoOrganizacao;

    const blob = new Blob([montarZip(dados) as BlobPart], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeDoArquivo(dados);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return {
        success: true,
        resumo: `${dados.propriedades.length} propriedades, ${dados.caderno_campo.length} registros do caderno`,
    };
}
