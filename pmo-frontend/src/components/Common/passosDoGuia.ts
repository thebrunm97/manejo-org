import type { DriveStep } from 'driver.js';

interface PassoDoGuia {
    /** id do elemento apontado */
    alvo: string;
    titulo: string;
    texto: string;
}

const PASSOS: PassoDoGuia[] = [
    { alvo: 'tour-welcome', titulo: 'Bem-vindo ao ManejoORG', texto: 'Este é o seu painel. Em poucos passos, veja onde fica cada coisa.' },
    { alvo: 'tour-new-record', titulo: 'Anote o dia a dia', texto: 'Plantio, manejo, colheita: toque aqui para registrar no caderno de campo.' },
    { alvo: 'tour-pmo-card', titulo: 'Plano de Manejo', texto: 'Aqui você abre e edita o plano da sua propriedade.' },
    // Só um dos dois aparece: no celular o menu lateral fica escondido atrás do botão.
    { alvo: 'tour-menu-button', titulo: 'Menu', texto: 'Toque aqui para abrir o menu. É nele que ficam o caderno, o mapa e os dados da propriedade.' },
    { alvo: 'tour-sidebar-map', titulo: 'Mapa da Propriedade', texto: 'Desenhe e veja os seus talhões no mapa.' },
    { alvo: 'tour-whatsapp-card', titulo: 'Assistente no WhatsApp', texto: 'Mande um áudio ou texto contando o que fez, e o assistente ajuda a registrar.' },
];

const estaVisivel = (id: string): boolean => {
    const el = document.getElementById(id);
    if (!el) return false;
    const { width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0;
};

/** Passo sem alvo na tela vira um balão solto, que não aponta para nada: fica de fora. */
export const montarPassos = (visivel: (id: string) => boolean = estaVisivel): DriveStep[] =>
    PASSOS.filter(p => visivel(p.alvo)).map(p => ({
        element: `#${p.alvo}`,
        popover: { title: p.titulo, description: p.texto },
    }));
