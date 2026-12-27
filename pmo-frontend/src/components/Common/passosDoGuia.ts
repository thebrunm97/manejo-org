import type { DriveStep } from 'driver.js';

/** Pede ao layout para abrir (true) ou fechar (false) o menu lateral do celular. */
export const EVENTO_MENU_DO_GUIA = 'guia:menu';

/** Pedido do botão "?" para reabrir o tutorial da tela atual. */
export const EVENTO_ABRIR_GUIA = 'guia:abrir';

export const ALVO_BOTAO_MENU = 'menu-botao';

export interface PassoDoGuia {
    /** valor de data-guia do elemento apontado */
    alvo: string;
    titulo: string;
    texto: string;
    /** O alvo fica dentro do menu lateral: no celular, o menu precisa estar aberto. */
    noMenu?: boolean;
}

const PAINEL: PassoDoGuia[] = [
    { alvo: 'boas-vindas', titulo: 'Bem-vindo ao ManejoORG', texto: 'Este é o seu painel. Em poucos passos, veja onde fica cada coisa.' },
    { alvo: 'novo-registro', titulo: 'Anote o dia a dia', texto: 'Plantio, manejo, colheita: este botão registra no caderno de campo.' },
    { alvo: 'plano-atual', titulo: 'Plano de Manejo', texto: 'Aqui você abre e edita o plano da sua propriedade.' },
    { alvo: 'whatsapp', titulo: 'Assistente no WhatsApp', texto: 'Mande um áudio ou texto contando o que fez, e o assistente ajuda a registrar.' },
    // No computador o menu está sempre à vista e este botão não existe.
    { alvo: ALVO_BOTAO_MENU, titulo: 'Menu', texto: 'As outras telas ficam neste menu. Toque em Próximo para ver as principais.' },
    { alvo: 'menu-caderno', noMenu: true, titulo: 'Caderno de Campo', texto: 'Todos os seus registros ficam guardados aqui.' },
    { alvo: 'menu-financeiro', noMenu: true, titulo: 'Financeiro', texto: 'Veja receitas, despesas e lucro da propriedade.' },
    { alvo: 'menu-mapa', noMenu: true, titulo: 'Mapa da Propriedade', texto: 'Desenhe e veja os seus talhões no mapa.' },
    { alvo: 'menu-propriedade', noMenu: true, titulo: 'Dados da Propriedade', texto: 'Cadastro, documentos e pessoas da propriedade.' },
    { alvo: 'menu-perfil', noMenu: true, titulo: 'Meu Perfil', texto: 'Seus dados e as preferências da sua conta.' },
    { alvo: 'menu-mural', noMenu: true, titulo: 'Mural de Demandas', texto: 'Veja o que as suas organizações procuram e ofereça a sua produção.' },
    { alvo: 'menu-cooperativa', noMenu: true, titulo: 'Painel Cooperativa', texto: 'Cooperativas, associações e grupos ficam aqui.' },
];

const CADERNO: PassoDoGuia[] = [
    { alvo: 'caderno-novo', titulo: 'Anote o que você fez', texto: 'Plantio, manejo, colheita, compra ou venda: comece sempre por este botão.' },
    // O filtro é uma caixa no celular e o título das colunas no computador.
    { alvo: 'caderno-filtro', titulo: 'Encontre um registro', texto: 'Escolha uma atividade para ver só os registros dela.' },
    { alvo: 'caderno-colunas', titulo: 'Encontre um registro', texto: 'Clique no título da coluna para filtrar por data, atividade, produto ou local.' },
    { alvo: 'caderno-vazio', titulo: 'Seus registros aparecem aqui', texto: 'O que você anotar, aqui ou pelo WhatsApp, entra nesta lista.' },
    { alvo: 'caderno-acoes', titulo: 'Veja ou corrija', texto: 'Errou alguma coisa? Edite. Se excluir, o registro fica guardado como cancelado.' },
    { alvo: 'caderno-selo', titulo: 'Selo da colheita', texto: 'Gera um QR code para mostrar a quem compra de onde veio o produto.' },
];

const MAPA: PassoDoGuia[] = [
    { alvo: 'mapa-visao', titulo: 'Duas formas de ver', texto: 'Croqui mostra os talhões em cartões. Satélite mostra a terra vista de cima.' },
    { alvo: 'mapa-novo', titulo: 'Desenhe um talhão', texto: 'Este botão abre o satélite para você marcar a área com o dedo.' },
    { alvo: 'mapa-gerenciar', titulo: 'Cuide de cada talhão', texto: 'Em Gerenciar ficam a cultura, os canteiros e a análise de solo.' },
    { alvo: 'mapa-camadas', titulo: 'Camadas do mapa', texto: 'Troque a imagem do mapa e veja a saúde da lavoura.' },
    { alvo: 'mapa-desenhar', titulo: 'Desenhe um talhão', texto: 'Toque no + para marcar uma área nova no mapa.' },
];

const DESENHO: PassoDoGuia[] = [
    { alvo: 'desenho-dica', titulo: 'Marque os cantos', texto: 'Toque no mapa em cada canto do talhão, um depois do outro. São pelo menos 3.' },
    { alvo: 'desenho-apagar', titulo: 'Errou um ponto?', texto: 'Este botão apaga o último ponto marcado.' },
    { alvo: 'desenho-finalizar', titulo: 'Terminou?', texto: 'Toque em Finalizar. Depois é só dar um nome ao talhão e salvar.' },
];

const PLANOS: PassoDoGuia[] = [
    { alvo: 'planos-novo', titulo: 'Comece um plano', texto: 'O plano de manejo descreve como a propriedade produz. Este botão abre um novo.' },
    { alvo: 'planos-vazio', titulo: 'Seus planos aparecem aqui', texto: 'Você ainda não tem nenhum. Crie o primeiro quando quiser.' },
    { alvo: 'planos-ativar', titulo: 'Plano ativo', texto: 'É o plano que o assistente do WhatsApp usa. Só um fica ativo por vez.' },
    { alvo: 'planos-editar', titulo: 'Continue de onde parou', texto: 'O lápis abre o plano para preencher ou corrigir.' },
    { alvo: 'planos-bloqueado', titulo: 'Só para produção orgânica', texto: 'Sua propriedade está como convencional. Para usar os planos, mude a modalidade no cadastro.' },
];

const FINANCEIRO: PassoDoGuia[] = [
    { alvo: 'financeiro-nova', titulo: 'Anote dinheiro que entrou ou saiu', texto: 'Vendas e custos do caderno já entram sozinhos. Use este botão para o resto.' },
    { alvo: 'financeiro-ano', titulo: 'Escolha o ano', texto: 'O resumo e os gráficos mudam conforme o ano escolhido.' },
    { alvo: 'financeiro-filtros', titulo: 'Veja só uma parte', texto: 'Escolha um talhão, canteiro, cultura ou tipo de produção, e as contas mudam junto.' },
    { alvo: 'financeiro-resumo', titulo: 'Resumo do ano', texto: 'Aqui começam os totais: receita, despesa, lucro e margem.' },
    { alvo: 'financeiro-lucro', titulo: 'O que dá mais lucro', texto: 'Compare áreas, canteiros, culturas e tipos de produção.' },
];

const PROPRIEDADE: PassoDoGuia[] = [
    { alvo: 'propriedade-geral', titulo: 'Partes do cadastro', texto: 'Cada botão deste quadro abre uma parte. Em Geral ficam o nome e o tipo de produção.' },
    { alvo: 'propriedade-documentacao', titulo: 'Documentos', texto: 'Guarde aqui os números de registro, como o CAR e a inscrição estadual.' },
    { alvo: 'propriedade-pessoas', titulo: 'Quem ajuda você', texto: 'Veja quem anota nesta propriedade e remova quem saiu.' },
    { alvo: 'propriedade-danger', titulo: 'Cópia dos seus dados', texto: 'Baixe um backup por aqui. Cuidado: excluir a propriedade também fica nesta parte.' },
    { alvo: 'propriedade-salvar', titulo: 'Não esqueça de salvar', texto: 'O que você mudar só vale depois de tocar neste botão.' },
];

const PERFIL: PassoDoGuia[] = [
    { alvo: 'perfil-whatsapp', titulo: 'Seu WhatsApp', texto: 'É por este número que o assistente reconhece você. Conecte ou troque por este botão.' },
    { alvo: 'perfil-respostas', titulo: 'Texto ou áudio', texto: 'Escolha como o assistente responde. Só texto gasta menos internet.' },
    { alvo: 'perfil-salvar', titulo: 'Salve as mudanças', texto: 'Nome e forma de resposta só mudam depois de salvar.' },
];

const MURAL: PassoDoGuia[] = [
    { alvo: 'mural-busca', titulo: 'Procure uma demanda', texto: 'Escreva o nome do produto para ver só os pedidos dele.' },
    { alvo: 'mural-detalhes', titulo: 'Veja e ofereça', texto: 'Abra para ver prazo e preço e dizer quanto você pode entregar.' },
    { alvo: 'mural-vazio', titulo: 'Os pedidos aparecem aqui', texto: 'Quando uma organização de que você participa publicar um pedido, ele entra nesta lista.' },
];

const COOPERATIVA: PassoDoGuia[] = [
    { alvo: 'cooperativa-nova', titulo: 'Cadastre uma organização', texto: 'Pode ser cooperativa, associação, grupo de certificação ou grupo informal.' },
    { alvo: 'cooperativa-busca', titulo: 'Encontre a sua', texto: 'Procure pelo nome ou pelo CNPJ.' },
    { alvo: 'cooperativa-cartao', titulo: 'Entre na organização', texto: 'Toque no nome para ver os membros, as demandas e a produção.' },
    { alvo: 'cooperativa-vazio', titulo: 'As organizações aparecem aqui', texto: 'Ainda não há nenhuma para mostrar.' },
];

const COOPERATIVA_MEMBROS: PassoDoGuia[] = [
    { alvo: 'org-abas', titulo: 'Três partes', texto: 'Membros são as propriedades do grupo. Demandas são os pedidos. Produção mostra o que o grupo planta e colhe.' },
    { alvo: 'org-vincular', titulo: 'Junte as propriedades', texto: 'Quem entra no grupo passa a ver as demandas no mural e recebe o aviso no WhatsApp.' },
    { alvo: 'org-lista', titulo: 'Quem participa', texto: 'Aqui ficam o responsável e a área de cada propriedade. Remover tira do grupo, mas não apaga nada dela.' },
];

const COOPERATIVA_DEMANDAS: PassoDoGuia[] = [
    { alvo: 'demandas-nova', titulo: 'Publique o que o grupo precisa', texto: 'Diga produto, quantidade e data. Os produtores são avisados no WhatsApp.' },
    { alvo: 'demandas-lista', titulo: 'Acompanhe os pedidos', texto: 'Cada demanda mostra quanto já foi aceito, a data de entrega e a situação.' },
    { alvo: 'demandas-ofertas', titulo: 'Responda às ofertas', texto: 'Veja quem se ofereceu e quanto pode entregar. Só conta o que você aceitar. Aqui também se encerra a demanda.' },
];

const COOPERATIVA_PRODUCAO: PassoDoGuia[] = [
    { alvo: 'producao-resumo', titulo: 'O tamanho do grupo', texto: 'Quantas propriedades participam e a área somada do cadastro delas.' },
    { alvo: 'producao-culturas', titulo: 'O que o grupo planta', texto: 'A área de cada cultura vem dos talhões. Ajuda a saber se dá para atender um pedido.' },
    { alvo: 'producao-colheitas', titulo: 'O que saiu do campo', texto: 'As colheitas que os membros anotaram no caderno ou no WhatsApp.' },
    { alvo: 'producao-exportar', titulo: 'Leve os dados', texto: 'Baixa um arquivo com cadernos, planos, talhões e insumos de todas as propriedades. Guarde com cuidado.' },
];

export type TelaComGuia =
    | 'painel' | 'caderno' | 'mapa' | 'desenho' | 'planos'
    | 'financeiro' | 'propriedade' | 'perfil' | 'mural' | 'cooperativa'
    | 'cooperativaMembros' | 'cooperativaDemandas' | 'cooperativaProducao';

export const GUIAS: Record<TelaComGuia, { passos: PassoDoGuia[]; chave: string }> = {
    // A chave do painel é a antiga: quem já viu o guia não o recebe de novo.
    painel: { passos: PAINEL, chave: 'hasSeenTour' },
    caderno: { passos: CADERNO, chave: 'guiaVisto:caderno' },
    mapa: { passos: MAPA, chave: 'guiaVisto:mapa' },
    desenho: { passos: DESENHO, chave: 'guiaVisto:desenho' },
    planos: { passos: PLANOS, chave: 'guiaVisto:planos' },
    financeiro: { passos: FINANCEIRO, chave: 'guiaVisto:financeiro' },
    propriedade: { passos: PROPRIEDADE, chave: 'guiaVisto:propriedade' },
    perfil: { passos: PERFIL, chave: 'guiaVisto:perfil' },
    mural: { passos: MURAL, chave: 'guiaVisto:mural' },
    cooperativa: { passos: COOPERATIVA, chave: 'guiaVisto:cooperativa' },
    cooperativaMembros: { passos: COOPERATIVA_MEMBROS, chave: 'guiaVisto:cooperativa-membros' },
    cooperativaDemandas: { passos: COOPERATIVA_DEMANDAS, chave: 'guiaVisto:cooperativa-demandas' },
    cooperativaProducao: { passos: COOPERATIVA_PRODUCAO, chave: 'guiaVisto:cooperativa-producao' },
};

const TELAS_COM_GUIA = [
    '/dashboard', '/caderno', '/mapa', '/planos', '/financeiro',
    '/propriedade', '/perfil', '/mural', '/coop/organizacoes',
];

/** Telas em que o botão "?" aparece. */
export const temGuia = (caminho: string): boolean =>
    TELAS_COM_GUIA.includes(caminho.replace(/\/$/, '')) || /^\/coop\/organizacao\/[^/]+(\/(dashboard|demandas))?\/?$/.test(caminho);

export const abrirGuia = () => window.dispatchEvent(new Event(EVENTO_ABRIR_GUIA));

/**
 * O menu lateral existe duas vezes na página (celular e computador) e só uma
 * cópia ocupa espaço; a outra está com display: none.
 */
export const acharAlvo = (alvo: string): Element | undefined =>
    [...document.querySelectorAll(`[data-guia="${alvo}"]`)].find(el => {
        const { width, height } = el.getBoundingClientRect();
        return width > 0 && height > 0;
    });

/** O alvo está inteiro à vista, ou parte dele ficou fora de alguma área de rolagem? */
export const estaCortado = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) return true;
    for (let pai = el.parentElement; pai && pai !== document.body; pai = pai.parentElement) {
        if (getComputedStyle(pai).overflowY === 'visible') continue;
        const area = pai.getBoundingClientRect();
        if (r.top < area.top - 1 || r.bottom > area.bottom + 1) return true;
    }
    return false;
};

/** Há uma janela ou o menu aberto por cima do alvo. */
export const estaCoberto = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const naFrente = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!naFrente && !el.contains(naFrente) && !naFrente.contains(el);
};

/** Passo sem alvo na tela vira um balão solto, que não aponta para nada: fica de fora. */
export const passosDaTela = (
    tela: TelaComGuia,
    existe: (alvo: string) => boolean = alvo => !!acharAlvo(alvo),
): PassoDoGuia[] => GUIAS[tela].passos.filter(p => existe(p.alvo));

export const paraDriver = (p: PassoDoGuia): DriveStep => ({
    element: () => acharAlvo(p.alvo) as Element,
    popover: { title: p.titulo, description: p.texto },
});
