/**
 * O plano de manejo na ordem do formulário, pronto para o papel.
 *
 * `SECOES` diz onde cada resposta fica no `form_data`. Campo novo no formulário
 * precisa entrar aqui: o teste `pmoParaPapel.test.ts` falha se faltar algum de
 * `initialFormData`.
 */

type Obj = Record<string, any>;

interface Coluna { id: string; nome: string; unidade?: string }
interface Pergunta {
    titulo: string;
    /** Caminhos dentro da seção. O primeiro com conteúdo vale; os outros são formatos antigos. */
    em: string[];
    /** Texto do "Outros, citar", somado à resposta. */
    complementos?: string[];
    colunas?: Coluna[];
    tipo?: 'vegetais' | 'alimentacao' | 'anexos';
    /** Só aparece se houver resposta (depende de um "sim" anterior). */
    soSeHouver?: boolean;
}
interface Secao { numero: number; chave: string; titulo: string; perguntas: Pergunta[] }

export interface Tabela { colunas: string[]; linhas: string[][] }
export interface Resposta { titulo: string; texto?: string; tabela?: Tabela }
export interface SecaoNoPapel { numero: number; titulo: string; preenchida: boolean; respostas: Resposta[] }

const col = (id: string, nome: string, unidade?: string): Coluna => ({ id, nome, unidade });
const texto = (titulo: string, ...em: string[]): Pergunta => ({ titulo, em });
/** Campo guardado como { nome: { nome: valor } }. */
const duplo = (titulo: string, nome: string): Pergunta => ({ titulo, em: [`${nome}.${nome}`] });

const PRODUCAO = col('producao_esperada_ano', 'Produção esperada/ano', 'producao_unidade');
const ANIMAIS = [
    col('especie', 'Espécie'), col('n_de_animais', 'Nº de animais'), col('area_externa', 'Área externa'),
    col('area_interna_instalacoes', 'Área interna'), col('exploracao', 'Exploração'),
    col('estagio_de_vida', 'Estágio de vida'), col('media_de_peso_vivo', 'Peso vivo médio'), PRODUCAO,
];
const PROCESSADOS = [
    col('produto', 'Produto'), col('frequencia_producao', 'Frequência'), col('epoca_producao', 'Época'), PRODUCAO,
];
const SEMENTES = [
    col('tipo', 'Tipo'), col('especies', 'Espécie/cultivar'), col('origem', 'Origem'),
    col('quantidade', 'Quantidade'), col('data_compra', 'Data da compra'),
];
export const COLUNAS_INSUMOS = [
    col('produto_ou_manejo', 'Insumo ou manejo'), col('onde', 'Onde'), col('quando', 'Quando'),
    col('dosagem', 'Dose'), col('procedencia', 'Procedência'), col('composicao', 'Composição'), col('marca', 'Marca'),
];
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const cadastro = (titulo: string, nome: string, soSeHouver = false): Pergunta =>
    ({ titulo, em: [`dados_cadastrais.${nome}`], soSeHouver });
const area = (titulo: string, nome: string): Pergunta => ({ titulo, em: [`area_propriedade.${nome}_hectares`] });

export const SECOES: Secao[] = [
    {
        numero: 1, chave: 'secao_1_descricao_propriedade', titulo: 'Descrição da propriedade', perguntas: [
            cadastro('Produtor', 'nome_produtor'),
            cadastro('CPF', 'cpf'),
            cadastro('Identidade', 'identidade', true),
            cadastro('DAP', 'dap', true),
            cadastro('Representante legal', 'nome_representante_legal', true),
            cadastro('Endereço da propriedade', 'endereco_propriedade_base_fisica_produtiva'),
            cadastro('Endereço para correspondência', 'endereco_correspondencia', true),
            cadastro('Telefone', 'telefone'),
            cadastro('E-mail', 'email'),
            cadastro('Responsável pelo preenchimento', 'responsavel_preenchimento'),
            cadastro('Data de preenchimento', 'data_preenchimento'),
            texto('1.2. Roteiro de acesso', 'roteiro_acesso_propriedade.roteiro_acesso'),
            texto('1.2. Mapa ou croqui', 'mapa_propriedade_croqui.mapa_croqui_propriedade', 'mapa_propriedade_croqui.mapa_croqui'),
            texto('1.3. Latitude', 'coordenadas_geograficas.latitude'),
            texto('1.3. Longitude', 'coordenadas_geograficas.longitude'),
            area('Área de produção orgânica (ha)', 'area_producao_organica'),
            area('Área não orgânica (ha)', 'area_producao_nao_organica'),
            area('Área em conversão (ha)', 'area_producao_em_conversao'),
            area('Áreas protegidas (ha)', 'areas_protegidas'),
            area('Área de instalações (ha)', 'area_ocupada_instalacoes_benfeitorias'),
            area('Área total (ha)', 'area_total_propriedade'),
            duplo('1.4. Histórico da propriedade', 'historico_propriedade_producao_organica'),
            texto('1.5. Situação da propriedade', 'situacao_propriedade_relacao_producao_organica.situacao_propriedade_producao_organica'),
            {
                titulo: '1.6. Separação de áreas (produção paralela)',
                em: ['separacao_areas_producao_paralela.descricao_separacao_areas_producao_paralela'],
                complementos: ['separacao_areas_producao_paralela.descricao_separacao_areas_producao_paralela_outros'],
            },
        ],
    },
    {
        numero: 2, chave: 'secao_2_atividades_produtivas_organicas', titulo: 'Atividades produtivas orgânicas', perguntas: [
            { titulo: '2.1. Produção primária vegetal', em: ['producao_primaria_vegetal.produtos_primaria_vegetal'], tipo: 'vegetais' },
            { titulo: '2.2. Produção primária animal', em: ['producao_primaria_animal.animais_primaria_animal'], colunas: ANIMAIS },
            { titulo: '2.3. Processamento de produtos de origem vegetal', em: ['processamento_produtos_origem_vegetal.produtos_processamento_vegetal'], colunas: PROCESSADOS },
            { titulo: '2.4. Processamento de produtos de origem animal', em: ['processamento_produtos_origem_animal.produtos_processamento_animal'], colunas: PROCESSADOS },
        ],
    },
    {
        numero: 3, chave: 'secao_3_atividades_produtivas_nao_organicas', titulo: 'Atividades produtivas não orgânicas', perguntas: [
            texto('Há atividades não orgânicas (convencionais)?', 'produtos_nao_certificados'),
            { titulo: '3.1. Produção primária vegetal', em: ['producao_primaria_vegetal_nao_organica.produtos_primaria_vegetal_nao_organica'], tipo: 'vegetais' },
            { titulo: '3.2. Produção primária animal', em: ['producao_primaria_animal_nao_organica.animais_primaria_animal_nao_organica'], colunas: ANIMAIS },
            { titulo: '3.3. Processamento de produtos de origem vegetal', em: ['processamento_produtos_origem_vegetal_nao_organico.produtos_processamento_vegetal_nao_organico'], colunas: PROCESSADOS },
            { titulo: '3.4. Processamento de produtos de origem animal', em: ['processamento_produtos_origem_animal_nao_organico.produtos_processamento_animal_nao_organico'], colunas: PROCESSADOS },
        ],
    },
    {
        numero: 4, chave: 'secao_4_animais_servico_subsistencia_companhia', titulo: 'Animais de serviço, subsistência, companhia e outros', perguntas: [
            duplo('Há esses animais na propriedade?', 'ha_animais_servico_subsistencia_companhia'),
            {
                titulo: '4.1.1. Animais de serviço', em: ['animais_servico.lista_animais_servico', 'animais_servico.descricao_animais_servico'],
                colunas: [col('especie', 'Espécie'), col('quantidade', 'Quantidade'), col('manejo', 'Manejo'), col('insumos', 'Insumos'), col('tratamento_dejetos', 'Tratamento dos dejetos')],
            },
            {
                titulo: '4.1.2. Animais de subsistência, companhia e outros',
                em: ['animais_subsistencia_companhia_ornamentais.lista_animais_subsistencia', 'animais_subsistencia_companhia_ornamentais.descricao_animais_subsistencia_companhia_ornamentais'],
                colunas: [col('tipo', 'Tipo'), col('especie', 'Espécie'), col('quantidade', 'Quantidade'), col('insumos', 'Insumos'), col('tratamento_dejetos', 'Tratamento dos dejetos'), col('circulacao_area_organica', 'Circulação na área orgânica')],
            },
        ],
    },
    {
        numero: 5, chave: 'secao_5_producao_terceirizada', titulo: 'Produção terceirizada', perguntas: [{
            titulo: '5.1. Produtos adquiridos de terceiros', em: ['produtos_terceirizados', 'aquisicao_produtos_terceiros.produtos_terceirizados'],
            colunas: [col('fornecedor', 'Fornecedor'), col('localidade', 'Localidade'), col('produto', 'Produto'), col('quantidade_ano', 'Quantidade/ano'), col('processamento', 'Processamento')],
        }],
    },
    {
        numero: 6, chave: 'secao_6_aspectos_ambientais', titulo: 'Aspectos ambientais', perguntas: [
            texto('6.1. Como promove a biodiversidade, conserva o solo e a água e protege as fontes e nascentes', 'promocao_biodiversidade'),
            { titulo: '6.2. Fonte de água utilizada', em: ['fonte_agua'], complementos: ['fonte_agua_subterranea_especificacao'] },
            texto('6.3. Controle do uso da água', 'controle_uso_agua'),
            { titulo: '6.4. Há risco de contaminação da água?', em: ['ha_risco_contaminacao_agua'], complementos: ['qual_risco_contaminacao_agua'] },
            texto('6.5. Principais riscos de contaminação da unidade', 'riscos_contaminacao_unidade_producao'),
            texto('6.6. Como pretende diminuir ou eliminar os riscos', 'medidas_minimizar_riscos_contaminacao'),
            texto('6.7. Manejo de resíduos orgânicos', 'praticas_manejo_residuos_organicos'),
            texto('6.8. Compostagem', 'compostagem'),
            texto('6.9. Tratamento do lixo', 'tratamento_lixo'),
        ],
    },
    {
        numero: 7, chave: 'secao_7_aspectos_sociais', titulo: 'Aspectos sociais', perguntas: [
            { titulo: '7.1. Membros da família envolvidos na produção', em: ['membros_familia_producao'], colunas: [col('nome', 'Nome'), col('parentesco', 'Parentesco'), col('funcao', 'Função')] },
            texto('7.2. Há mão de obra que não seja da família?', 'ha_mao_de_obra_nao_familiar'),
            { titulo: 'Quantas pessoas', em: ['quantidade_mao_de_obra'], soSeHouver: true },
            { titulo: 'Relação trabalhista', em: ['relacao_trabalhista'], soSeHouver: true },
            { titulo: '7.3. Atividades educativas que incentiva', em: ['incentivo_atividades_educativas'], complementos: ['incentivo_atividades_outros'] },
            texto('7.4. Relação com outros produtores e atividades culturais', 'relacionamento_outros_produtores'),
        ],
    },
    {
        numero: 8, chave: 'secao_8_insumos_equipamentos', titulo: 'Insumos e equipamentos', perguntas: [
            { titulo: '8.1. Insumos e manejos para melhorar a fertilidade do sistema orgânico', em: ['insumos_melhorar_fertilidade'], colunas: COLUNAS_INSUMOS },
            duplo('8.2. Insumos utilizados na produção não orgânica', 'insumos_producao_nao_organica'),
            duplo('8.3. Controle de insumos e equipamentos na produção paralela', 'controle_insumos_producao_paralela'),
        ],
    },
    {
        numero: 9, chave: 'secao_9_propagacao_vegetal', titulo: 'Propagação vegetal', perguntas: [
            { titulo: '9.1. Sementes e mudas da produção orgânica', em: ['sementes_mudas_organicas', 'origem_sementes_mudas_organicas.sementes_mudas_organicas'], colunas: SEMENTES },
            duplo('9.2. Tratamento das sementes e mudas', 'tratamento_sementes_mudas'),
            duplo('9.3. Manejo de produção própria', 'manejo_producao_propria'),
            { titulo: '9.4. Sementes e mudas do cultivo paralelo (não orgânico)', em: ['sementes_mudas_nao_organicas', 'origem_sementes_mudas_nao_organicas.sementes_mudas_nao_organicas'], colunas: SEMENTES },
            { titulo: 'Sementes e mudas sem informação de certificação', em: ['sementes_mudas_nao_informadas'], colunas: SEMENTES, soSeHouver: true },
            duplo('9.5. Postura sobre transgênicos (orgânico)', 'postura_uso_materiais_transgenicos_organica'),
            duplo('9.6. Cuidados com transgênicos (não orgânico)', 'cuidados_uso_materiais_transgenicos_nao_organica'),
        ],
    },
    {
        numero: 10, chave: 'secao_10_fitossanidade', titulo: 'Manejo fitossanitário', perguntas: [
            {
                titulo: 'Controle de pragas e doenças', em: ['lista_fitossanidade', 'controle_pragas_doencas'],
                colunas: [col('produto_ou_manejo', 'Produto ou manejo'), col('alvo_principal', 'Alvo'), col('onde', 'Onde'), col('quando', 'Quando'), col('dosagem', 'Dose'), col('procedencia', 'Procedência'), col('composicao', 'Composição'), col('marca', 'Marca')],
            },
            { titulo: 'Manejo de plantas daninhas', em: ['manejo_plantas_daninhas'], complementos: ['manejo_plantas_daninhas_outros'], soSeHouver: true },
        ],
    },
    {
        numero: 11, chave: 'secao_11_colheita', titulo: 'Colheita', perguntas: [
            duplo('11.1. Controle da colheita dos produtos orgânicos', 'controle_colheita_organicos'),
            duplo('11.2. Controle da colheita dos não orgânicos e separação (produção paralela)', 'controle_colheita_nao_organicos'),
        ],
    },
    {
        numero: 12, chave: 'secao_12_pos_colheita', titulo: 'Pós-colheita, processamento e transporte', perguntas: [
            duplo('12.1. Higienização dos produtos orgânicos', 'higienizacao_produtos_organicos'),
            { titulo: '12.2. Processamento na produção orgânica?', em: ['ha_processamento_producao_organica'], complementos: ['descricao_processamento_producao_organica.descricao_processamento_producao_organica'] },
            { titulo: '12.3. Processamento na produção paralela (não orgânica)?', em: ['ha_processamento_producao_paralela'], complementos: ['descricao_processamento_producao_paralela.descricao_processamento_producao_paralela'] },
            duplo('12.4. Higienização de equipamentos e instalações', 'higienizacao_equipamentos_instalacoes'),
            { titulo: '12.5. Produtos embalados ou envasados', em: ['acondicionamento_produtos.embalados_envasados_produtos'], complementos: ['acondicionamento_produtos.embalados_envasados_descricao'] },
            { titulo: '12.5. Produtos a granel', em: ['acondicionamento_produtos.granel_produtos'], complementos: ['acondicionamento_produtos.granel_descricao'] },
            { titulo: '12.6. Produtos são rotulados?', em: ['produtos_sao_rotulados'], complementos: ['descricao_rotulagem.descricao_rotulagem'] },
            { titulo: '12.7. Procedimentos de armazenamento', em: ['procedimentos_armazenamento'], complementos: ['procedimentos_armazenamento_outros'] },
            duplo('12.8. Controle de pragas em instalações', 'controle_pragas_instalacoes'),
            duplo('12.9. Transporte dos produtos orgânicos', 'transporte_produtos_organicos'),
        ],
    },
    {
        numero: 13, chave: 'secao_13_producao_animal', titulo: 'Produção animal', perguntas: [
            { titulo: '13.1. Técnicas para melhoria de pastos', em: ['tecnicas_melhoria_pastos'], complementos: ['tecnicas_melhoria_pastos_outros'] },
            { titulo: '13.2. Reprodução', em: ['reproducao_animais'], complementos: ['reproducao_animais_monta_natural_detalhes', 'reproducao_animais_metodos_artificiais_detalhes', 'reproducao_animais_outros'] },
            { titulo: '13.3. Aquisição de animais', em: ['aquisicao_animais.sistema_producao_aquisicao'], complementos: ['aquisicao_animais.especificacao_aquisicao_animais.especificacao_aquisicao_animais'], soSeHouver: true },
            { titulo: '13.4. Evolução do plantel', em: ['evolucao_plantel'], colunas: [col('tipo_animal', 'Tipo de animal'), col('numero_atual', 'Nº atual'), col('em_1_ano', 'Em 1 ano'), col('em_3_anos', 'Em 3 anos'), col('em_5_anos', 'Em 5 anos')] },
            {
                titulo: '13.5. Nutrição animal', em: ['nutricao_animal'],
                colunas: [col('animal', 'Animal'), col('identificacao_ingrediente', 'Ingrediente'), col('origem_transgenica', 'Transgênica?'), col('descricao', 'Descrição'), col('procedencia', 'Procedência'), col('frequencia', 'Frequência'), col('quantidade', 'Quantidade')],
            },
            { titulo: '13.6. Plano anual de alimentação', em: ['plano_anual_alimentacao_animal'], tipo: 'alimentacao' },
            duplo('13.7. Alimentação de mamíferos jovens', 'alimentacao_mamiferos_jovens'),
            { titulo: '13.8. Bem-estar dos animais', em: ['bem_estar_animais'], complementos: ['bem_estar_animais_manejo_cama', 'bem_estar_animais_outras_formas'] },
            texto('13.9.1. Promoção da saúde animal', 'manejo_sanitario_animal.promocao_saude_animal.promocao_saude_animal'),
            texto('13.9.2. Controle de vermes e parasitas', 'manejo_sanitario_animal.controle_vermes_parasitas.controle_vermes_parasitas'),
            {
                titulo: '13.9.3. Tratamentos realizados', em: ['manejo_sanitario_animal.tratamento_animais_doentes'],
                colunas: [col('animal_lote', 'Animal/lote'), col('diagnostico', 'Diagnóstico'), col('tratamento', 'Tratamento'), col('periodo_carencia', 'Período de carência')],
            },
            { titulo: 'Castração', em: ['manejo_sanitario_animal.castracao_animais.castracao_animais'], soSeHouver: true },
            { titulo: 'Corte de chifres, mochamento e marcações', em: ['manejo_sanitario_animal.corte_chifres_mochamento_marcacoes.corte_chifres_mochamento_marcacoes'], soSeHouver: true },
            { titulo: 'Vacinação', em: ['manejo_sanitario_animal.vacinacao_animais.vacinacao_animais'], soSeHouver: true },
        ],
    },
    {
        numero: 14, chave: 'secao_14_comercializacao', titulo: 'Comercialização', perguntas: [
            texto('14.1. Canais de comercialização', 'canais_comercializacao'),
            { titulo: 'Atacadistas e varejistas', em: ['canais_atacadistas_quais'], soSeHouver: true },
            { titulo: 'Feiras', em: ['canais_feiras_quais'], soSeHouver: true },
            { titulo: 'Cooperativas e associações', em: ['canais_cooperativas_quais'], soSeHouver: true },
            { titulo: 'Outros canais', em: ['canais_outros_quais'], soSeHouver: true },
        ],
    },
    {
        numero: 15, chave: 'secao_15_rastreabilidade', titulo: 'Rastreabilidade', perguntas: [
            duplo('15.1. Registros adotados para comprovar a rastreabilidade', 'registros_rastreabilidade'),
            { titulo: '15.2. Frequência dos registros', em: ['frequencia_registros_anotacoes'], complementos: ['frequencia_registros_anotacoes_outros'] },
        ],
    },
    {
        numero: 16, chave: 'secao_16_sac', titulo: 'Atendimento ao consumidor', perguntas: [
            duplo('16.1. Formas de receber reclamações ou críticas', 'formas_reclamacoes_criticas'),
            duplo('16.2. Tratamento das reclamações ou críticas', 'tratamento_reclamacoes_criticas'),
        ],
    },
    {
        numero: 17, chave: 'secao_17_opiniao', titulo: 'Opinião', perguntas: [
            duplo('17.1. Principais problemas na produção orgânica', 'principais_problemas_producao_organica'),
            duplo('17.2. Principais vantagens da produção orgânica', 'principais_vantagens_producao_organica'),
            duplo('17.3. Outras informações', 'outras_informacoes_necessarias'),
        ],
    },
    {
        numero: 18, chave: 'secao_18_anexos', titulo: 'Anexos', perguntas: [{ titulo: 'Documentos anexados no sistema', em: ['lista_anexos'], tipo: 'anexos' }],
    },
];

const ler = (obj: unknown, caminho: string): unknown =>
    caminho.split('.').reduce<any>((o, chave) => (o && typeof o === 'object' ? o[chave] : undefined), obj);

/** Um valor do formulário como a pessoa o leria. Vazio vira ''. */
export function valorNoPapel(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (v === true || v === 'true') return 'Sim';
    if (v === false || v === 'false') return 'Não';
    if (Array.isArray(v)) return v.map(valorNoPapel).filter(Boolean).join(', ');
    if (typeof v === 'object') {
        const o = v as Obj;
        return valorNoPapel(o._display) || [o.talhao_nome, o.canteiro_nome].filter(Boolean).join(' › ');
    }
    const s = String(v).trim();
    const data = /^(\d{4})-(\d{2})-(\d{2})(T.*)?$/.exec(s);
    return data ? `${data[3]}/${data[2]}/${data[1]}` : s;
}

function dose(item: Obj): string {
    return item.dose_valor ? `${item.dose_valor} ${item.dose_unidade || ''}`.trim() : valorNoPapel(item.dosagem);
}

function celula(item: Obj, { id, unidade }: Coluna): string {
    if (id === 'dosagem') return dose(item);
    if (id === 'alvo_principal') return valorNoPapel(item.alvo_principal || item.qual_praga_doenca);
    const valor = valorNoPapel(item[id]);
    return valor && unidade && item[unidade] ? `${valor} ${item[unidade]}` : valor;
}

function tabelaDe(itens: Obj[], colunas: Coluna[]): Tabela | undefined {
    const linhas = itens.filter(i => i && typeof i === 'object').map(i => colunas.map(c => celula(i, c))).filter(l => l.some(Boolean));
    return linhas.length ? { colunas: colunas.map(c => c.nome), linhas } : undefined;
}

const numero = (v: unknown) => parseFloat(String(v ?? '').replace(',', '.')) || 0;

function somas(porUnidade: Record<string, number>): string {
    const n = (v: number, max: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: max });
    return Object.entries(porUnidade).filter(([, v]) => v > 0).map(([unidade, v]) => {
        const u = unidade.toLowerCase();
        if (u === 'kg' && v >= 1000) return `${n(v / 1000, 3)} ton`;
        if ((u === 'm²' || u === 'm2') && v >= 100) return `${n(v / 10000, 4)} ha`;
        return `${n(v, 2)} ${unidade}`;
    }).join(' + ');
}

/** A mesma cultura em vários canteiros vira uma linha, com os locais e as somas. */
function tabelaVegetais(itens: Obj[]): Tabela | undefined {
    interface Grupo { nome: string; locais: Map<string, number>; area: Record<string, number>; producao: Record<string, number> }
    const grupos = new Map<string, Grupo>();
    for (const item of itens) {
        const nome = valorNoPapel(item?.produto).toUpperCase();
        if (!nome) continue;
        const g: Grupo = grupos.get(nome) ?? { nome, locais: new Map(), area: {}, producao: {} };
        grupos.set(nome, g);
        const local = item.talhoes_canteiros || item.localizacao;
        const nomeLocal = valorNoPapel(local?.descricao?.talhao_nome || local?.talhao_nome || local?.label || local) || 'Não informado';
        g.locais.set(nomeLocal, (g.locais.get(nomeLocal) ?? 0) + 1);
        const ua = item.area_plantada_unidade || 'm²';
        g.area[ua] = (g.area[ua] ?? 0) + numero(item.area_plantada);
        const up = item.producao_unidade || 'kg';
        g.producao[up] = (g.producao[up] ?? 0) + numero(item.producao_esperada_ano);
    }
    if (!grupos.size) return undefined;
    return {
        colunas: ['Cultura/produto', 'Locais', 'Área total', 'Produção esperada/ano'],
        linhas: [...grupos.values()].map(g => [
            g.nome, [...g.locais].map(([l, q]) => (q > 1 ? `${l} (${q})` : l)).join(', '), somas(g.area), somas(g.producao),
        ]),
    };
}

function responder(secao: Obj, p: Pergunta): Resposta {
    const candidatos = p.em.map(c => ler(secao, c));
    const lista = candidatos.find(v => Array.isArray(v) && v.length > 0) as Obj[] | undefined;
    let tabela: Tabela | undefined;
    if (lista) {
        if (p.tipo === 'vegetais') tabela = tabelaVegetais(lista);
        else if (p.tipo === 'alimentacao') {
            const linhas = lista.filter(i => i?.alimento).map(i => [valorNoPapel(i.alimento), MESES.filter(m => i[m]).join(', ')]);
            if (linhas.length) tabela = { colunas: ['Alimento', 'Meses'], linhas };
        } else if (p.tipo === 'anexos') {
            const linhas = lista.filter(i => i?.nome_documento).map(i => [valorNoPapel(i.nome_documento)]);
            if (linhas.length) tabela = { colunas: ['Documento'], linhas };
        } else if (p.colunas) tabela = tabelaDe(lista, p.colunas);
    }
    const principal = candidatos.filter(v => !Array.isArray(v)).map(valorNoPapel).find(Boolean) ?? '';
    const extras = (p.complementos ?? []).map(c => valorNoPapel(ler(secao, c))).filter(Boolean);
    return { titulo: p.titulo, tabela, texto: [principal, ...extras].filter(Boolean).join(' — ') || undefined };
}

export function pmoParaPapel(formData: unknown): SecaoNoPapel[] {
    return SECOES.map(({ numero: n, chave, titulo, perguntas }) => {
        const secao = (ler(formData, chave) ?? {}) as Obj;
        const respostas = perguntas
            .map(p => ({ p, r: responder(secao, p) }))
            .filter(({ p, r }) => !p.soSeHouver || r.texto || r.tabela)
            .map(({ r }) => r);
        return { numero: n, titulo, preenchida: respostas.some(r => r.tabela || (r.texto && r.texto !== '0')), respostas };
    });
}

/** Insumos da seção 8 de um plano, uma linha por insumo, para planilha. */
export function insumosDoPlano(formData: unknown): Record<string, string>[] {
    const lista = ler(formData, 'secao_8_insumos_equipamentos.insumos_melhorar_fertilidade');
    if (!Array.isArray(lista)) return [];
    return lista
        .filter(i => i && typeof i === 'object')
        .map(i => Object.fromEntries(COLUNAS_INSUMOS.map(c => [c.id, celula(i, c)])))
        .filter(l => Object.values(l).some(Boolean));
}
