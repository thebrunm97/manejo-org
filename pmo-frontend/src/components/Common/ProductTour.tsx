import React, { useEffect } from 'react';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './ProductTour.css';
import { ALVO_BOTAO_MENU, EVENTO_MENU_DO_GUIA, acharAlvo, paraDriver, passosDaTela } from './passosDoGuia';

interface ProductTourProps {
    ready?: boolean;
}

/** Um pouco mais que a animação de abrir o menu (300 ms): antes disso o alvo ainda está andando. */
const ESPERA_MENU_MS = 350;

const pedirMenu = (aberto: boolean) =>
    window.dispatchEvent(new CustomEvent(EVENTO_MENU_DO_GUIA, { detail: aberto }));

export const ProductTour: React.FC<ProductTourProps> = ({ ready = true }) => {
    useEffect(() => {
        const hasSeenTour = localStorage.getItem('hasSeenTour');

        // Só inicia se: não viu o tour E a página está pronta (ready=true)
        if (hasSeenTour || !ready) return;

        let fecharGuia: (() => void) | undefined;

        // Delay seguro para evitar layout shift
        const timer = setTimeout(() => {
            const passos = passosDaTela();
            if (passos.length === 0) return;

            const botaoMenu = acharAlvo(ALVO_BOTAO_MENU);
            let menuAberto = false;
            let espera: ReturnType<typeof setTimeout> | undefined;

            // A biblioteca só confere se o alvo cabe na janela. Num menu com rolagem ele
            // pode "caber" e estar escondido atrás do rodapé: rolamos nós mesmos.
            const mostrar = (indice: number) => {
                if (passos[indice].noMenu) {
                    acharAlvo(passos[indice].alvo)?.scrollIntoView({ block: 'center', behavior: 'instant' });
                }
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
                localStorage.setItem('hasSeenTour', 'true');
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

            driverObj.drive();
        }, 1500);

        return () => {
            clearTimeout(timer);
            // Ao sair do painel, o guia não pode continuar por cima da outra tela.
            fecharGuia?.();
        };
    }, [ready]);

    return null;
};

// Adiciona export default para compatibilidade
export default ProductTour;
