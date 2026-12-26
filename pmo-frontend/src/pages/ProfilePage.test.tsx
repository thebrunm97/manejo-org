import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfilePage from './ProfilePage';
import { fetchUserProfile, updateUserProfile } from '../services/profileService';

vi.mock('../services/profileService', () => ({
    fetchUserProfile: vi.fn(),
    updateUserProfile: vi.fn(async () => ({ success: true })),
    uploadAvatar: vi.fn(),
    obterUrlAssinadaAvatar: vi.fn(async () => null)
}));

const abrir = async (telefone: string) => {
    vi.mocked(fetchUserProfile).mockResolvedValue({ success: true, data: { id: 'user123', nome: 'Ana', telefone } as any });
    render(<MemoryRouter><ProfilePage /></MemoryRouter>);
    await screen.findByDisplayValue('Ana');
};
const salvar = async () => {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Salvar Alterações/ })); });
    await waitFor(() => expect(updateUserProfile).toHaveBeenCalled());
    return vi.mocked(updateUserProfile).mock.calls[0][1];
};

describe('ProfilePage: telefone', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it('salvar outra coisa não regrava o número', async () => {
        await abrir('258841234567');
        fireEvent.change(screen.getByLabelText(/Nome Completo/), { target: { value: 'Ana Maria' } });
        const enviado = await salvar();
        expect(enviado.nome).toBe('Ana Maria');
        expect(enviado).not.toHaveProperty('telefone');
        expect(enviado).not.toHaveProperty('preferencia_resposta');
    });

    it('número novo de Moçambique é gravado inteiro', async () => {
        await abrir('');
        fireEvent.change(screen.getByLabelText(/WhatsApp/), { target: { value: '+258 84 123 4567' } });
        expect((await salvar()).telefone).toBe('258841234567');
    });

    it('escolhe como o bot responde', async () => {
        await abrir('258841234567');
        expect(screen.getByLabelText(/Só texto/)).toBeChecked();
        fireEvent.click(screen.getByLabelText(/Texto e áudio/));
        expect((await salvar()).preferencia_resposta).toBe('audio');
    });
});
