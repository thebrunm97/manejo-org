import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SemPrevisao from './SemPrevisao';

describe('SemPrevisao', () => {
    it('só diz que está buscando enquanto está buscando', () => {
        const { rerender } = render(<SemPrevisao situacao="carregando" />);
        expect(screen.getByRole('status')).toHaveTextContent('Buscando');
        rerender(<SemPrevisao situacao="pronto" />);
        expect(screen.getByRole('status')).toHaveTextContent(/indisponível.*localização/);
        rerender(<SemPrevisao situacao="erro" />);
        expect(screen.getByRole('status')).toHaveTextContent(/Confira a internet/);
    });
});
