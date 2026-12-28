import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import pacote from '../../package.json';
import { changelogData, formatDate } from '../data/changelog';
import ChangelogPage from './ChangelogPage';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

describe('Novidades', () => {
    it('mostra o dia certo, sem recuar um por causa do fuso', () => {
        expect(formatDate('2026-09-08')).toBe('8 de setembro de 2026');
        expect(formatDate('29 de Março de 2026')).toBe('29 de Março de 2026');
    });

    it('a versão do aplicativo tem a sua entrada no topo', () => {
        expect(changelogData[0].version).toBe(pacote.version);
    });

    it('tem no máximo uma versão por dia, da mais nova para a mais antiga', () => {
        const datas = changelogData.map(v => v.date).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
        expect(datas).toEqual([...new Set(datas)].sort().reverse());
    });

    it('abre com as versões recentes e mostra as antigas a pedido', () => {
        render(<MemoryRouter><ChangelogPage /></MemoryRouter>);
        const antiga = changelogData[changelogData.length - 1].title;
        expect(screen.queryByText(antiga)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Ver versões anteriores' }));
        expect(screen.getByText(antiga)).toBeInTheDocument();
    });

    it('filtra versões por busca e exibe estado vazio com botão de limpar', () => {
        render(<MemoryRouter><ChangelogPage /></MemoryRouter>);
        const campoBusca = screen.getByRole('searchbox', { name: 'Buscar versões, novidades ou correções' });

        fireEvent.change(campoBusca, { target: { value: 'termo-que-nao-existe-xyz' } });
        expect(screen.getByText('Nenhuma atualização encontrada')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
        expect(screen.getByText(changelogData[0].title)).toBeInTheDocument();
    });

    it('permite filtrar por categoria e expandir ou recolher todas as seções', () => {
        render(<MemoryRouter><ChangelogPage /></MemoryRouter>);

        const segundoItem = changelogData[1]?.sections[0]?.items[0];
        if (segundoItem) {
            expect(screen.queryByText(segundoItem)).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: 'Expandir tudo' }));
            expect(screen.getByText(segundoItem)).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: 'Recolher tudo' }));
            expect(screen.queryByText(segundoItem)).toBeNull();
        }

        const btnCorrecoes = screen.getByRole('button', { name: 'Correções' });
        fireEvent.click(btnCorrecoes);
        expect(btnCorrecoes).toHaveAttribute('aria-pressed', 'true');
    });
});
