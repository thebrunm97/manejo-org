import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PrivacidadePage from '../PrivacidadePage';
import TermosPage from '../TermosPage';
import { CONTROLADOR, LEGAL_PRELIMINAR, TERMOS_VERSAO, dataDaVersao } from '../legalConfig';

const renderizar = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('páginas legais', () => {
    it('Política mostra versão, contato e os fornecedores que recebem dados', () => {
        renderizar(<PrivacidadePage />);
        expect(screen.getByRole('heading', { level: 1, name: 'Política de Privacidade' })).toBeTruthy();
        expect(screen.getByText(`Versão de ${dataDaVersao()}`)).toBeTruthy();
        expect(screen.getAllByRole('link', { name: CONTROLADOR.email }).length).toBeGreaterThan(0);
        for (const fornecedor of ['Groq:', 'Google (Gemini) e OpenRouter:', 'Supabase:', 'Meta (WhatsApp):']) {
            expect(screen.getByText(fornecedor)).toBeTruthy();
        }
        expect(screen.getByRole('link', { name: 'Termos de Uso' }).getAttribute('href')).toBe('/termos');
    });

    it('Termos apontam para a Política e explicam o ACEITO do WhatsApp', () => {
        renderizar(<TermosPage />);
        expect(screen.getByRole('heading', { level: 1, name: 'Termos de Uso' })).toBeTruthy();
        expect(screen.getAllByRole('link', { name: 'Política de Privacidade' })[0].getAttribute('href')).toBe('/privacidade');
        expect(document.body.textContent).toContain('"ACEITO"');
    });

    it('aviso de versão preliminar aparece enquanto faltar dado do responsável', () => {
        renderizar(<TermosPage />);
        expect(Boolean(screen.queryByRole('note'))).toBe(LEGAL_PRELIMINAR);
    });

    it('versão no formato AAAA-MM-DD, igual à do bot', () => {
        expect(TERMOS_VERSAO).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});
