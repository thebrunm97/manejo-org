import { render, screen } from '@testing-library/react';
import { test, expect, vi } from 'vitest';
import PropagacaoCard from './PropagacaoCard';

test.each([[true, 'Orgânico'], [false, 'Convencional'], [null, 'Orgânica? Não informado'], [undefined, 'Orgânica? Não informado']])(
    'sistema_organico %s mostra "%s"', (valor, texto) => {
        render(<PropagacaoCard item={{ especies: 'Couve', sistema_organico: valor }} onEdit={vi.fn()} onDelete={vi.fn()} />);
        expect(screen.getByText(texto)).toBeInTheDocument();
    });
