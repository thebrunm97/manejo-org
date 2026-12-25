import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import Secao18 from './Secao18';

// Mock AuthContext
vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 'user123' } })
}));

// Mock Supabase Client
const mockUpload = vi.fn();
const mockRemove = vi.fn();

vi.mock('../../supabaseClient', () => ({
    supabase: {
        storage: {
            from: () => ({
                upload: mockUpload,
                remove: mockRemove
            })
        }
    }
}));

const mockPickDocument = vi.fn();
vi.mock('../../services/media/WebMediaPicker', () => ({
    mediaPicker: { pickDocument: () => mockPickDocument(), pickImage: vi.fn() }
}));

describe('Secao18', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUpload.mockResolvedValue({ error: null });
        mockRemove.mockResolvedValue({ error: null });
    });

    test('deve realizar upload de arquivo com sucesso', async () => {
        const mockOnSectionChange = vi.fn();
        const data = { lista_anexos: [] };

        render(<Secao18 data={data} onSectionChange={mockOnSectionChange} />);

        const file = new File(['dummy content'], 'documento.pdf', { type: 'application/pdf' });
        mockPickDocument.mockResolvedValue({ uri: 'blob:x', name: file.name, type: 'document', mimeType: file.type, file });
        fireEvent.click(screen.getByRole('button', { name: 'Anexar Documento' }));

        // O nome do documento vem do nome do arquivo.
        expect(await screen.findByDisplayValue('documento')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Salvar Anexo' }));

        await waitFor(() => {
            expect(mockUpload).toHaveBeenCalled();
            expect(mockOnSectionChange).toHaveBeenCalled();
        });

        const calledData = mockOnSectionChange.mock.calls[0][0];
        expect(calledData.lista_anexos).toHaveLength(1);
        // O caminho gravado é o do arquivo enviado: é por ele que o anexo abre e é apagado.
        const caminhoEnviado = mockUpload.mock.calls[0][0];
        expect(caminhoEnviado).toMatch(/^user123\/.+\.pdf$/);
        expect(calledData.lista_anexos[0].path_arquivo).toBe(caminhoEnviado);
    });

    test('deve remover anexo', async () => {
        const mockOnSectionChange = vi.fn();
        const data = {
            lista_anexos: [{
                nome_documento: 'Doc 1',
                url_arquivo: 'url1',
                path_arquivo: 'path/doc1.pdf'
            }]
        };

        render(<Secao18 data={data} onSectionChange={mockOnSectionChange} />);

        const btnDelete = screen.getByRole('button', { name: 'Excluir Doc 1' });
        fireEvent.click(btnDelete);

        await waitFor(() => {
            expect(mockRemove).toHaveBeenCalledWith(['path/doc1.pdf']);
            expect(mockOnSectionChange).toHaveBeenCalled();
        });

        const calledData = mockOnSectionChange.mock.calls[0][0];
        expect(calledData.lista_anexos).toHaveLength(0);
    });
});
