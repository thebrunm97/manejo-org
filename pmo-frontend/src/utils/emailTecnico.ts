// Quem se cadastra pelo WhatsApp recebe um e-mail interno, que só serve para o
// link de acesso funcionar (pmo-bot-go/internal/supabase/auth_link.go). Ele não
// existe na internet e não deve aparecer para ninguém.
const DOMINIO_EMAIL_TECNICO = '@whatsapp.manejoorg.invalid';

export function emailVisivel(email?: string | null): string {
    if (!email || email.toLowerCase().endsWith(DOMINIO_EMAIL_TECNICO)) return '';
    return email;
}
