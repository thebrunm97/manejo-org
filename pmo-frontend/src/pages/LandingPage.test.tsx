import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test, vi } from 'vitest';
import LandingPage from './LandingPage';

let user: { id: string } | null = null;
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user }) }));

const abrir = (quem: typeof user) => {
    user = quem;
    return render(<MemoryRouter><LandingPage /></MemoryRouter>).container;
};

test('visitante vai para o cadastro e quem tem conta abre o caderno', () => {
    abrir(null);
    screen.getAllByRole('link', { name: 'Criar meu caderno' }).forEach(l => expect(l).toHaveAttribute('href', '/cadastro'));
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
    cleanup();
    abrir({ id: 'u' });
    screen.getAllByRole('link', { name: 'Abrir meu caderno' }).forEach(l => expect(l).toHaveAttribute('href', '/caderno'));
});

test('nenhum link vazio e nenhuma imagem de fora', () => {
    const pagina = abrir(null);
    pagina.querySelectorAll('a').forEach(a => expect(a.getAttribute('href')).toMatch(/^(\/\w|mailto:)/));
    expect(pagina.innerHTML).not.toContain('unsplash');
});

test('o vídeo de demonstração só baixa quando a pessoa aperta o play', () => {
    const video = abrir(null).querySelector('video')!;
    expect(video).toHaveAttribute('preload', 'none');
    expect(video).not.toHaveAttribute('autoplay');
    expect(video.getAttribute('src')).toBe('/video/demo-celular.mp4');
});
