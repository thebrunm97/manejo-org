import { describe, it, expect } from 'vitest';
import { emailVisivel } from '../emailTecnico';

describe('emailVisivel', () => {
    it('esconde só o e-mail interno de quem veio do WhatsApp', () => {
        expect(emailVisivel('0b1c@whatsapp.manejoorg.invalid')).toBe('');
        expect(emailVisivel('maria@exemplo.org')).toBe('maria@exemplo.org');
        expect(emailVisivel(undefined)).toBe('');
    });
});
