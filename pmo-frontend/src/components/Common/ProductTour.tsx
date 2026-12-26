import React, { useEffect } from 'react';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './ProductTour.css';
import { montarPassos } from './passosDoGuia';

interface ProductTourProps {
    ready?: boolean;
}

export const ProductTour: React.FC<ProductTourProps> = ({ ready = true }) => {
    useEffect(() => {
        const hasSeenTour = localStorage.getItem('hasSeenTour');

        // Só inicia se: não viu o tour E a página está pronta (ready=true)
        if (hasSeenTour || !ready) return;

        let fecharGuia: (() => void) | undefined;

        // Delay seguro para evitar layout shift
        const timer = setTimeout(() => {
            const steps = montarPassos();
            if (steps.length === 0) return;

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
                steps,
                onDestroyStarted: () => {
                    localStorage.setItem('hasSeenTour', 'true');
                    driverObj.destroy();
                },
            });

            fecharGuia = () => driverObj.destroy();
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
