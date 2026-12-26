import React, { useEffect } from 'react';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './ProductTour.css';
import {
    ALVO_BOTAO_MENU, EVENTO_ABRIR_GUIA, EVENTO_MENU_DO_GUIA, GUIAS,
    acharAlvo, estaCoberto, estaCortado, paraDriver, passosDaTela, type TelaComGuia,
} from './passosDoGuia';

interface ProductTourProps {
    tela?: TelaComGuia;
    /** A tela terminou de carregar e pode receber o guia. */
    ready?: boolean;
}

/** Um pouco mais que a animação de abrir o menu (300 ms): antes disso o alvo ainda está andando. */
const ESPERA_MENU_MS = 350;

const pedirMenu = (aberto: boolean) =>
    window.dispatchEvent(new CustomEvent(EVENTO_MENU_DO_GUIA, { detail: aberto }));

export const ProductTour: React.FC<ProductTourProps> = ({ tela = 'painel', ready = true }) => {
    useEffect(() => {
        if (!ready) return;

        const { chave } = GUIAS[tela];
        let fecharGuia: (() => void) | undefined;

        const iniciar = (pedidoPelaPessoa: boolean) => {
            if (fecharGuia) return; // já está aberto
            const passos = passosDaTela(tela);
            if (passos.length === 0) return;

            // Ninguém pediu o guia: se já há uma janela aberta, fica para a próxima visita.
            const primeiro = acharAlvo(passos[0].alvo);
            if (!pedidoPelaPessoa && primeiro && !estaCortado(primeiro) && estaCoberto(primeiro)) return;

            const botaoMenu = acharAlvo(ALVO_BOTAO_MENU);
            let menuAberto = false;
            let espera: ReturnType<typeof setTimeout> | undefined;

            // A biblioteca só confere se o alvo cabe na janela. Numa área com rolagem ele
            // pode "caber" e estar escondido atrás do rodapé: rolamos nós mesmos.
            const trazerParaVista = (indice: number) => {
                const el = acharAlvo(passos[indice].alvo);
                if (el && estaCortado(el)) el.scrollIntoView({ block: 'center', behavior: 'instant' });
            };
            const mostrar = (indice: number) => {
                trazerParaVista(indice);
                driverObj.moveTo(indice);
            };

            const irPara = (indice: number) => {
                if (espera) return; // menu ainda abrindo ou fechando
                if (!passos[indice]) return encerrar();

                const precisaMenu = !!botaoMenu && !!passos[indice].noMenu;
                if (precisaMenu === menuAberto) return mostrar(indice);

                menuAberto = precisaMenu;
                pedirMenu(menuAberto);
                espera = setTimeout(() => {
                    espera = undefined;
                    mostrar(indice);
                }, ESPERA_MENU_MS);
            };
            const avancar = () => irPara((driverObj.getActiveIndex() ?? 0) + 1);
            const voltar = () => irPara((driverObj.getActiveIndex() ?? 0) - 1);

            // Tocar no próprio botão do menu também avança: o guia abre o menu.
            const aoTocarNoMenu = (e: Event) => {
                e.stopPropagation();
                if (passos[driverObj.getActiveIndex() ?? -1]?.alvo === ALVO_BOTAO_MENU) avancar();
            };
            botaoMenu?.addEventListener('click', aoTocarNoMenu);

            fecharGuia = () => {
                clearTimeout(espera);
                botaoMenu?.removeEventListener('click', aoTocarNoMenu);
                if (menuAberto) pedirMenu(false);
                driverObj.destroy();
                fecharGuia = undefined;
            };
            const encerrar = () => {
                localStorage.setItem(chave, 'true');
                fecharGuia?.();
            };

            const driverObj = driver({
                showProgress: true,
                progressText: '{{current}} de {{total}}',
                animate: true,
                allowClose: true,
                // Toque fora do balão é fácil de acontecer sem querer no celular e
                // encerrava o guia para sempre. Para sair, há o X.
                overlayClickBehavior: () => {},
                stagePadding: 6,
                stageRadius: 12,
                popoverClass: 'guia-manejo',
                doneBtnText: 'Concluir',
                nextBtnText: 'Próximo',
                prevBtnText: 'Anterior',
                onPopoverRender: ({ closeButton }) => closeButton.setAttribute('aria-label', 'Fechar guia'),
                onNextClick: avancar,
                onPrevClick: voltar,
                // O que está em destaque não abre outra tela por baixo do guia.
                steps: passos.map(p => ({ ...paraDriver(p), disableActiveInteraction: p.alvo !== ALVO_BOTAO_MENU })),
                onDestroyStarted: encerrar,
            });

            trazerParaVista(0);
            driverObj.drive();
        };

        const aoPedir = () => iniciar(true);
        window.addEventListener(EVENTO_ABRIR_GUIA, aoPedir);
        // Sozinho, só na primeira visita. A espera evita que a tela ainda esteja se mexendo.
        const timer = localStorage.getItem(chave) ? undefined : setTimeout(() => iniciar(false), 1500);

        return () => {
            clearTimeout(timer);
            window.removeEventListener(EVENTO_ABRIR_GUIA, aoPedir);
            // Ao sair da tela, o guia não pode continuar por cima da outra tela.
            fecharGuia?.();
        };
    }, [tela, ready]);

    return null;
};

// Adiciona export default para compatibilidade
export default ProductTour;
