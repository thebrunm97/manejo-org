import type { DriveStep } from 'driver.js';

/** Pede ao layout para abrir (true) ou fechar (false) o menu lateral do celular. */
export const EVENTO_MENU_DO_GUIA = 'guia:menu';

export const ALVO_BOTAO_MENU = 'menu-botao';

export interface PassoDoGuia {
    /** valor de data-guia do elemento apontado */
    alvo: string;
    titulo: string;
    texto: string;
    /** O alvo fica dentro do menu lateral: no celular, o menu precisa estar aberto. */
    noMenu?: boolean;
}

export const PASSOS: PassoDoGuia[] = [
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

/**
 * O menu lateral existe duas vezes na página (celular e computador) e só uma
 * cópia ocupa espaço; a outra está com display: none.
 */
export const acharAlvo = (alvo: string): Element | undefined =>
    [...document.querySelectorAll(`[data-guia="${alvo}"]`)].find(el => {
        const { width, height } = el.getBoundingClientRect();
        return width > 0 && height > 0;
    });

/** Passo sem alvo na tela vira um balão solto, que não aponta para nada: fica de fora. */
export const passosDaTela = (existe: (alvo: string) => boolean = alvo => !!acharAlvo(alvo)): PassoDoGuia[] =>
    PASSOS.filter(p => existe(p.alvo));

export const paraDriver = (p: PassoDoGuia): DriveStep => ({
    element: () => acharAlvo(p.alvo) as Element,
    popover: { title: p.titulo, description: p.texto },
});
