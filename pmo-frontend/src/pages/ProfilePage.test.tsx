import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProfilePage from './ProfilePage';
import { fetchUserProfile, updateUserProfile } from '../services/profileService';
import { generateWhatsappCode } from '../services/whatsappService';

vi.mock('../services/profileService', () => ({
    fetchUserProfile: vi.fn(),
    updateUserProfile: vi.fn(async () => ({ success: true })),
    uploadAvatar: vi.fn(),
    obterUrlAssinadaAvatar: vi.fn(async () => null)
}));

vi.mock('../services/whatsappService', () => ({
    generateWhatsappCode: vi.fn(async () => 'ABC123'),
    getWhatsappBotNumber: () => '550000000000'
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

    it('o número não é digitado: troca pelo código, sem perder o que não foi salvo', async () => {
        await abrir('');
        const campo = screen.getByRole('textbox', { name: /WhatsApp/ });
        expect(campo).toHaveAttribute('readonly');
        fireEvent.change(screen.getByLabelText(/Nome Completo/), { target: { value: 'Ana Maria' } });

        fireEvent.click(screen.getByRole('button', { name: 'Conectar' }));
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Gerar Código/ })); });
        expect(generateWhatsappCode).toHaveBeenCalled();
        expect(screen.getByRole('link', { name: /Enviar para o WhatsApp/ })).toHaveAttribute('href', expect.stringContaining('CONECTAR%20ABC123'));

        vi.mocked(fetchUserProfile).mockResolvedValue({ success: true, data: { id: 'user123', nome: 'Ana', telefone: '258841234567' } as any });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Fechar' })); });
        expect((campo as HTMLInputElement).value.replace(/\D/g, '')).toBe('258841234567');
        expect(screen.getByRole('button', { name: 'Trocar número' })).toBeInTheDocument();
        expect(screen.getByLabelText(/Nome Completo/)).toHaveValue('Ana Maria');
        expect(updateUserProfile).not.toHaveBeenCalled();
    });

    it('escolhe como o bot responde', async () => {
        await abrir('258841234567');
        expect(screen.getByLabelText(/Só texto/)).toBeChecked();
        fireEvent.click(screen.getByLabelText(/Texto e áudio/));
        expect((await salvar()).preferencia_resposta).toBe('audio');
    });
});
