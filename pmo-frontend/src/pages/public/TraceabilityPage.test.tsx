import { readFileSync } from 'node:fs';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TraceabilityPage from './TraceabilityPage';
import { getTraceDataByCode } from '../../services/traceabilityService';

vi.mock('../../services/traceabilityService', () => ({ getTraceDataByCode: vi.fn() }));

const abrir = (modalidade: string) => {
    vi.mocked(getTraceDataByCode).mockResolvedValue({
        lote: { id: '1', codigo_lote: 'LOT-20261201-ABC', cultura: 'Tomate', data_colheita: '2026-12-01', created_at: '2026-12-01' },
        propriedade: { cidade: 'Uberlândia', uf: 'MG', modalidade_predominante: modalidade },
        historico_manejo: [],
    });
    return render(
        <MemoryRouter initialEntries={['/trace/LOT-20261201-ABC']}>
            <Routes><Route path="/trace/:codigoLote" element={<TraceabilityPage />} /></Routes>
        </MemoryRouter>,
    );
};

describe('página pública do lote', () => {
    beforeEach(() => {
        vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
    });

    it.each([
        ['ORGANICO', 'Orgânico'],
        ['CONVENCIONAL', 'Convencional'],
        ['TRANSICAO', 'Em transição para orgânico'],
    ])('%s aparece como informado pelo produtor, sem selo nem garantia', async (modalidade, rotulo) => {
        const { container } = abrir(modalidade);
        expect(await screen.findByText(rotulo)).toBeInTheDocument();
        expect(screen.getByText('Manejo informado pelo produtor')).toBeInTheDocument();
        expect(container.textContent).not.toMatch(/ativo|e-cert|validad|garanti|criptogr/i);
        // "certificado" só na frase que diz que a página não é um.
        expect(container.textContent?.match(/certificad/gi)).toHaveLength(1);
    });

    // A página ficou em branco no ar: o texto entrava escondido e o estilo que o mostra não existia.
    it('o texto fica visível quando entra na tela', async () => {
        vi.stubGlobal('IntersectionObserver', class {
            constructor(private avisa: (e: { isIntersecting: boolean }[]) => void) {}
            observe() { this.avisa([{ isIntersecting: true }]); }
            unobserve() {}
            disconnect() {}
        });
        abrir('ORGANICO');
        const secao = (await screen.findByText('Orgânico')).closest('.animate-reveal');
        await waitFor(() => expect(secao).toHaveClass('active'));
        expect(readFileSync('src/index.css', 'utf8')).toMatch(/\.animate-reveal\.active\s*{[^}]*opacity:\s*1/);
    });
});
