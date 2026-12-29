import { cleanup, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import IconeClima from './IconeClima';

test('cada condição que o bot grava tem o seu desenho, sem imagem de fora', () => {
    const casos = {
        'Céu limpo': 'sun', 'Parcialmente nublado': 'cloud-sun', Nublado: 'cloud', Nevoeiro: 'cloud-fog',
        'Chuva leve/Chuvisco': 'cloud-drizzle', Chuva: 'cloud-rain', 'Pancadas de chuva': 'cloud-rain',
        Tempestade: 'cloud-lightning', 'Tempestade com granizo': 'cloud-hail', 'Chuva moderada com trovoada': 'cloud-lightning',
    };
    for (const [condicao, desenho] of Object.entries(casos)) {
        const { container } = render(<IconeClima condicao={condicao} />);
        expect(screen.getByRole('img', { name: condicao })).toHaveClass(`lucide-${desenho}`);
        expect(container.querySelector('img')).toBeNull();
        cleanup();
    }
});

test('condição desconhecida não quebra a tela', () => {
    render(<IconeClima condicao={null} />);
    expect(screen.getByRole('img', { name: 'Condição não informada' })).toBeInTheDocument();
});
