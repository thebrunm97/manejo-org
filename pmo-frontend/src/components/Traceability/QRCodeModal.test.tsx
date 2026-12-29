import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import QRCodeModal from './QRCodeModal';

describe('etiqueta do lote', () => {
    it('informa a origem e não afirma certificação', () => {
        render(<QRCodeModal isOpen onClose={() => {}} publicUrl="https://manejo.fyto.io/trace/X" cultura="Tomate" codigoLote="X" />);
        expect(screen.getByText('Origem registrada')).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/certifica/i);
    });
});
